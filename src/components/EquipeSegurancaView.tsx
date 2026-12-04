import { useState } from 'react';
import { RefreshCw, Shield, Trash2, UserPlus } from 'lucide-react';
import type {
  AuditoriaLog,
  Cliente,
  DocumentoObrigacao,
  Feriado,
  MemberPrivate,
  Obrigacao,
  OfficeInvite,
  PapelUsuario,
  RegraObrigacao,
  StaffMember,
} from '../types';
import {
  alternarStatusMembro,
  criarConviteEquipe,
  removerConviteEquipe,
  sincronizarAcessoEquipe,
} from '../services/firestoreService';

interface EquipeSegurancaViewProps {
  currentUser: MemberPrivate;
  staff: StaffMember[];
  invites: OfficeInvite[];
  auditoria: AuditoriaLog[];
  clientes: Cliente[];
  obrigacoes: Obrigacao[];
  documentos: DocumentoObrigacao[];
  regras: RegraObrigacao[];
  feriados: Feriado[];
  memberUids: string[];
}

export function EquipeSegurancaView({
  currentUser,
  staff,
  invites,
  auditoria,
  clientes,
  obrigacoes,
  documentos,
  regras,
  feriados,
  memberUids,
}: EquipeSegurancaViewProps) {
  const [email, setEmail] = useState('');
  const [nome, setNome] = useState('');
  const [papel, setPapel] = useState<PapelUsuario>('colaborador');
  const [enviando, setEnviando] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');

  const isAdmin = currentUser.papel === 'admin';
  const adminUids = staff.filter((s) => s.papel === 'admin' && s.ativo).map((s) => s.uid);

  const handleConvidar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setEnviando(true);
    setSyncMsg('');
    try {
      await criarConviteEquipe({
        email,
        nome,
        papel,
        adminUids: adminUids.length > 0 ? adminUids : [currentUser.uid],
        autorUid: currentUser.uid,
        autorNome: currentUser.nome,
        memberUids,
      });
      setEmail('');
      setNome('');
      setSyncMsg(
        'Convite salvo. Assim que o colega entrar com esse e-mail e senha cadastrados, o acesso compartilhado será liberado.'
      );
    } finally {
      setEnviando(false);
    }
  };

  const handleSync = async () => {
    if (!isAdmin) return;
    setEnviando(true);
    try {
      const count = await sincronizarAcessoEquipe({
        staff,
        clientes,
        obrigacoes,
        documentos,
        regras,
        feriados,
        autorUid: currentUser.uid,
        autorNome: currentUser.nome,
      });
      setSyncMsg(
        count > 0
          ? `Acesso compartilhado sincronizado em ${count} documentos.`
          : 'Todos os registros já estão sincronizados para os usuários ativos.'
      );
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Equipe, Acessos e Auditoria LGPD</h2>
          <p className="text-sm text-slate-600">
            Controle de acesso dos usuários do escritório. Sem armazenamento de senhas ou
            certificados digitais.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            disabled={enviando}
            onClick={handleSync}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-4 h-4" />
            Sincronizar Acesso da Equipe
          </button>
        )}
      </div>

      {syncMsg && (
        <div className="p-3.5 text-xs text-blue-900 bg-blue-50 border border-blue-200 rounded-lg">
          {syncMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Usuários Ativos */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-blue-700" />
            <h3 className="text-sm font-semibold text-slate-900">
              Usuários vinculados ({staff.length})
            </h3>
          </div>

          <div className="divide-y divide-slate-100">
            {staff.map((m) => (
              <div key={m.uid} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-slate-900">
                    {m.nome} {m.uid === currentUser.uid ? '(Você)' : ''}
                  </div>
                  <div className="text-xs text-slate-500">
                    {m.papel === 'admin' ? 'Administrador' : 'Colaborador'} ·{' '}
                    {m.ativo ? 'Ativo' : 'Inativo'}
                  </div>
                </div>
                {isAdmin && m.uid !== currentUser.uid && (
                  <button
                    type="button"
                    onClick={() =>
                      alternarStatusMembro(
                        m,
                        !m.ativo,
                        currentUser.uid,
                        currentUser.nome,
                        memberUids
                      )
                    }
                    className="px-2.5 py-1 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                  >
                    {m.ativo ? 'Desativar' : 'Reativar'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Convidar Colega (até 3 usuários ou mais) */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-slate-700" />
            <h3 className="text-sm font-semibold text-slate-900">Autorizar Novo Usuário</h3>
          </div>

          {!isAdmin ? (
            <p className="text-xs text-slate-500">
              Apenas usuários administradores podem autorizar ou revogar acessos de colegas.
            </p>
          ) : (
            <>
              <form onSubmit={handleConvidar} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Nome completo
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={nome}
                      onChange={(e) => setNome(e.target.value)}
                      placeholder="Ex.: Mariana Souza"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Papel</label>
                    <select
                      value={papel}
                      onChange={(e) => setPapel(e.target.value as PapelUsuario)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="colaborador">Colaborador (operacional)</option>
                      <option value="admin">Administrador (total)</option>
                    </select>
                  </div>
                </div>
                <div className="flex gap-2">
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="colega@escritorio.com.br"
                    className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                  <button
                    type="submit"
                    disabled={enviando}
                    className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    Autorizar E-mail
                  </button>
                </div>
              </form>

              {invites.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="text-xs font-semibold text-slate-600">Convites ativos</div>
                  {invites.map((inv) => (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between text-xs py-1.5 text-slate-700"
                    >
                      <span>
                        {inv.nome} · <span className="font-mono-tabular">{inv.email}</span> (
                        {inv.papel})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          removerConviteEquipe(
                            inv.id,
                            currentUser.uid,
                            currentUser.nome,
                            memberUids
                          )
                        }
                        className="p-1 text-red-700 hover:bg-red-50 rounded cursor-pointer"
                        aria-label="Revogar convite"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Trilha de Auditoria LGPD */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">
            Registro Imutável de Auditoria (últimas ações)
          </h3>
        </div>
        {auditoria.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">Nenhuma ação registrada ainda.</div>
        ) : (
          <div className="divide-y divide-slate-100 text-xs max-h-80 overflow-y-auto">
            {auditoria.slice(0, 50).map((log) => (
              <div key={log.id} className="px-4 py-2.5 flex items-start justify-between gap-4">
                <div>
                  <span className="font-semibold text-slate-900">{log.acao}:</span>{' '}
                  <span className="text-slate-700">{log.resumo}</span>
                </div>
                <span className="text-slate-500 whitespace-nowrap shrink-0">{log.autorNome}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
