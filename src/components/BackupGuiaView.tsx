import { useState } from 'react';
import { CheckCircle2, DatabaseBackup, Download, Upload } from 'lucide-react';
import type {
  Cliente,
  Feriado,
  MemberPrivate,
  Obrigacao,
  RegraObrigacao,
} from '../types';
import {
  downloadArquivoTexto,
  exportarObrigacoesCsv,
  sanitizarClienteParaBackup,
} from '../lib/csvUtils';
import { hojeSaoPaulo } from '../lib/fiscalEngine';
import { restaurarBackupJson } from '../services/firestoreService';

interface BackupGuiaViewProps {
  clientes: Cliente[];
  obrigacoes: Obrigacao[];
  regras: RegraObrigacao[];
  feriados: Feriado[];
  currentUser: MemberPrivate;
  memberUids: string[];
}

export function BackupGuiaView({
  clientes,
  obrigacoes,
  regras,
  feriados,
  currentUser,
  memberUids,
}: BackupGuiaViewProps) {
  const [statusMsg, setStatusMsg] = useState('');
  const [erroMsg, setErroMsg] = useState('');
  const [restaurando, setRestaurando] = useState(false);

  const hoje = hojeSaoPaulo();

  const handleBaixarBackupJson = () => {
    const payload = {
      sistema: 'ContábilPrazo',
      versaoSchema: 1,
      exportadoEm: new Date().toISOString(),
      fuso: 'America/Sao_Paulo',
      clientes: clientes.map(sanitizarClienteParaBackup),
      obrigacoes: obrigacoes.map(({ memberUids: _m, ...rest }) => rest),
      regras: regras.map(({ memberUids: _m, ...rest }) => rest),
      feriados: feriados.map(({ memberUids: _m, ...rest }) => rest),
    };
    downloadArquivoTexto(
      JSON.stringify(payload, null, 2),
      `backup_contabilprazo_${hoje}.json`,
      'application/json;charset=utf-8;'
    );
    setStatusMsg('Backup JSON completo baixado com sucesso.');
    setErroMsg('');
  };

  const handleRestaurarArquivo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || currentUser.papel !== 'admin') return;
    setRestaurando(true);
    setStatusMsg('');
    setErroMsg('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.clientes)) {
        throw new Error('Arquivo JSON incompatível com o formato de backup do ContábilPrazo.');
      }
      const res = await restaurarBackupJson({
        payload: parsed,
        autorUid: currentUser.uid,
        autorNome: currentUser.nome,
        memberUids,
      });
      setStatusMsg(
        `Backup restaurado: ${res.clientes} clientes, ${res.obrigacoes} obrigações, ${res.regras} regras e ${res.feriados} feriados.`
      );
    } catch (err) {
      setErroMsg(err instanceof Error ? err.message : 'Erro ao restaurar arquivo JSON.');
    } finally {
      setRestaurando(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Backup, Exportação e Publicação</h2>
        <p className="text-sm text-slate-600">
          Exporte cópias integrais do banco compartilhado para guarda local e consulte o guia de
          operação e publicação.
        </p>
      </div>

      {statusMsg && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {erroMsg && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
          {erroMsg}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Exportação e Backup */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
            <DatabaseBackup className="w-4 h-4 text-blue-700" />
            <span>Cópia de Segurança (JSON e CSV)</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            O backup JSON inclui clientes, obrigações, recibos, regras editadas e feriados.
            Recomenda-se baixar uma cópia semanal para armazenamento externo seguro.
          </p>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleBaixarBackupJson}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Baixar Backup JSON Completo
            </button>

            <button
              type="button"
              onClick={() =>
                downloadArquivoTexto(
                  exportarObrigacoesCsv(obrigacoes),
                  `relatorio_geral_obrigacoes_${hoje}.csv`,
                  'text/csv;charset=utf-8;'
                )
              }
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Exportar CSV Geral
            </button>
          </div>
        </div>

        {/* Restauração */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
            <Upload className="w-4 h-4 text-slate-700" />
            <span>Restaurar Backup JSON</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Disponível apenas para Administradores. Regrava clientes, regras, feriados e obrigações
            a partir de um arquivo <code className="font-mono">.json</code> exportado pelo sistema.
          </p>

          {currentUser.papel === 'admin' ? (
            <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>{restaurando ? 'Restaurando...' : 'Selecionar arquivo JSON'}</span>
              <input
                type="file"
                accept=".json,application/json"
                disabled={restaurando}
                onChange={handleRestaurarArquivo}
                className="hidden"
              />
            </label>
          ) : (
            <p className="text-xs text-amber-800">
              Solicite a um administrador para restaurar backups.
            </p>
          )}
        </div>
      </div>

      {/* Passo a passo de publicação e manutenção */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3 text-xs text-slate-700 leading-relaxed">
        <h3 className="text-sm font-semibold text-slate-900">
          Passo a passo de publicação e rotina operacional
        </h3>
        <ol className="list-decimal pl-5 space-y-1.5">
          <li>
            <strong>Build de produção:</strong> execute <code className="font-mono">npm install</code>{' '}
            e <code className="font-mono">npm run build</code> para gerar a pasta estática{' '}
            <code className="font-mono">dist/</code>.
          </li>
          <li>
            <strong>Publicação com PostgreSQL / Supabase:</strong> as migrations SQL completas
            estão disponíveis em <code className="font-mono">supabase/migrations/</code> (incluindo
            políticas RLS e bucket privado <code className="font-mono">obrigacao-documentos</code>).
            Configure <code className="font-mono">SUPABASE_URL</code> e{' '}
            <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code> no ambiente do servidor
            para operar diretamente no Supabase, ou utilize o banco PostgreSQL integrado.
          </li>
          <li>
            <strong>Cadastro da equipe:</strong> o administrador inicial acessa primeiro, abre{' '}
            <em>Equipe e Segurança</em>, cadastra os e-mails dos colegas registrados no Supabase
            Auth e gerencia permissões e desativações de acesso.
          </li>
          <li>
            <strong>Testes automatizados de prazos:</strong> execute{' '}
            <code className="font-mono">npx vitest run</code> para validar os cenários de
            vencimento (5º dia útil com sábado, antecipação/postergação, feriados, trimestrais,
            anuais e 13º salário).
          </li>
        </ol>
      </div>
    </div>
  );
}
