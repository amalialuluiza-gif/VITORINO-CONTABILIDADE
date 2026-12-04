import { useMemo, useState } from 'react';
import { CalendarCheck2, CheckCircle2, ExternalLink } from 'lucide-react';
import type {
  CategoriaAba,
  Cliente,
  Feriado,
  MemberPrivate,
  Obrigacao,
  RegraObrigacao,
} from '../types';
import {
  competenciaAnterior,
  competenciaAtualSaoPaulo,
  formatarCompetenciaBR,
  formatarDataBR,
  formatarRegimeBR,
  NOME_CATEGORIA_ABA,
  planejarGeracaoMensal,
  resumirDistribuicaoCategorias,
} from '../lib/fiscalEngine';
import { gravarObrigacoesEmLote } from '../services/firestoreService';

interface GerarCompetenciaProps {
  clientes: Cliente[];
  regras: RegraObrigacao[];
  feriados: Feriado[];
  obrigacoes: Obrigacao[];
  currentUser: MemberPrivate;
  memberUids: string[];
  onConcluido: () => void;
  onGerado?: (competencia: string) => void;
  onAbrirAbaCategoria?: (categoria: Exclude<CategoriaAba, 'outras'>) => void;
}

export function GerarCompetencia({
  clientes,
  regras,
  feriados,
  obrigacoes,
  currentUser,
  memberUids,
  onConcluido,
  onGerado,
  onAbrirAbaCategoria,
}: GerarCompetenciaProps) {
  const [competencia, setCompetencia] = useState(() =>
    competenciaAnterior(competenciaAtualSaoPaulo())
  );
  const [gerando, setGerando] = useState(false);
  const [resultadoMsg, setResultadoMsg] = useState('');
  const [erroGeracao, setErroGeracao] = useState('');
  const [ultimaDistribuicao, setUltimaDistribuicao] = useState<
    Array<{ id: Exclude<CategoriaAba, 'outras'>; label: string; count: number }>
  >([]);

  const existentesSet = useMemo(() => new Set(obrigacoes.map((o) => o.id)), [obrigacoes]);

  const plano = useMemo(() => {
    return planejarGeracaoMensal({
      competenciaMensal: competencia,
      clientes,
      regras,
      feriados,
      obrigacoesExistentesIds: existentesSet,
      obrigacoesExistentes: obrigacoes,
      autorUid: currentUser.uid,
      autorNome: currentUser.nome,
      memberUids,
    });
  }, [competencia, clientes, regras, feriados, existentesSet, obrigacoes, currentUser, memberUids]);

  const distribuicaoPreview = useMemo(
    () => resumirDistribuicaoCategorias(plano.novas.map((n) => n.data)),
    [plano.novas]
  );

  const clientesAtivos = useMemo(() => clientes.filter((c) => c.ativo).length, [clientes]);

  const handleGerar = async () => {
    if (plano.novas.length === 0) return;
    setGerando(true);
    setResultadoMsg('');
    setErroGeracao('');
    const distAtual = distribuicaoPreview;
    try {
      const total = await gravarObrigacoesEmLote(
        plano.novas,
        currentUser.uid,
        currentUser.nome,
        memberUids,
        formatarCompetenciaBR(competencia)
      );
      setUltimaDistribuicao(distAtual);
      if (onGerado) onGerado(competencia);
      setResultadoMsg(
        `Geradas ${total} novas obrigações para ${formatarCompetenciaBR(competencia)} e distribuídas automaticamente nas abas correspondentes. ${plano.ignoradasExistentes} obrigações já existentes foram preservadas sem duplicação.`
      );
    } catch (err) {
      setErroGeracao(
        err instanceof Error
          ? err.message
          : 'Erro ao gravar as obrigações no banco de dados. Tente novamente.'
      );
    } finally {
      setGerando(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Geração Mensal por Competência</h2>
          <p className="text-sm text-slate-600">
            Gera obrigações na base única conforme regime e perfil de cada cliente ativo,
            alimentando automaticamente todas as abas por categoria sem duplicar registros.
          </p>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Competência de apuração (AAAA-MM)
            </label>
            <input
              type="month"
              value={competencia}
              onChange={(e) => {
                setCompetencia(e.target.value);
                setResultadoMsg('');
                setErroGeracao('');
                setUltimaDistribuicao([]);
              }}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-tabular"
            />
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <div className="text-xs text-slate-500">Clientes ativos avaliados</div>
            <div className="text-lg font-bold text-slate-900 font-mono-tabular">
              {clientesAtivos}
            </div>
          </div>

          <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
            <div className="text-xs text-blue-800">Novas obrigações a gerar</div>
            <div className="text-lg font-bold text-blue-900 font-mono-tabular">
              {plano.novas.length}
            </div>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <div className="text-xs text-slate-500">Já existentes (preservadas)</div>
            <div className="text-lg font-bold text-slate-900 font-mono-tabular">
              {plano.ignoradasExistentes}
            </div>
          </div>
        </div>

        {/* Resumo da distribuição prevista por aba */}
        {plano.novas.length > 0 && (
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
            <div className="text-xs font-semibold text-slate-700">
              Distribuição automática prevista entre as abas:
            </div>
            <div className="flex flex-wrap gap-2">
              {distribuicaoPreview.map((item) => (
                <span
                  key={item.id}
                  className={`px-2.5 py-1 text-xs rounded-md border font-medium ${
                    item.count > 0
                      ? 'bg-white border-slate-300 text-slate-800'
                      : 'bg-slate-100 border-slate-200 text-slate-400'
                  }`}
                >
                  {item.label}: <strong className="font-mono-tabular">{item.count}</strong>
                </span>
              ))}
            </div>
          </div>
        )}

        {plano.clientesComRegimeIndefinido.length > 0 && (
          <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
            <strong>{plano.clientesComRegimeIndefinido.length} cliente(s)</strong> estão com regime
            tributário <strong>Indefinido</strong> (
            {plano.clientesComRegimeIndefinido
              .slice(0, 5)
              .map((c) => c.razaoSocial)
              .join(', ')}
            {plano.clientesComRegimeIndefinido.length > 5 ? '...' : ''}) — obrigações exclusivas
            de regime não foram planejadas. Revise o cadastro desses clientes.
          </div>
        )}

        {erroGeracao && (
          <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
            {erroGeracao}
          </div>
        )}

        {resultadoMsg && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2.5 text-sm text-emerald-900">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                <span>{resultadoMsg}</span>
              </div>
              <button
                type="button"
                onClick={onConcluido}
                className="px-3 py-1.5 text-xs font-semibold text-emerald-900 bg-white border border-emerald-300 rounded-md hover:bg-emerald-100 whitespace-nowrap cursor-pointer"
              >
                Ver no Painel Inicial
              </button>
            </div>

            {ultimaDistribuicao.length > 0 && onAbrirAbaCategoria && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-emerald-200/80">
                <span className="text-xs font-medium text-emerald-900">
                  Acessar abas atualizadas:
                </span>
                {ultimaDistribuicao
                  .filter((d) => d.count > 0)
                  .map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => onAbrirAbaCategoria(d.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-emerald-900 bg-white border border-emerald-300 rounded-md hover:bg-emerald-100 cursor-pointer"
                    >
                      <span>
                        {d.label} ({d.count})
                      </span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  ))}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <p className="text-xs text-slate-500">
            Regras de março/junho/julho geram automaticamente DEFIS, ECD e ECF do ano-calendário
            anterior; novembro e dezembro incluem 13º e DCTFWeb anual.
          </p>
          <button
            type="button"
            disabled={gerando || plano.novas.length === 0}
            onClick={handleGerar}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <CalendarCheck2 className="w-4 h-4" />
            {gerando
              ? 'Gerando obrigações...'
              : `Gerar ${plano.novas.length} obrigações`}
          </button>
        </div>
      </div>

      {/* Prévia */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Prévia das novas obrigações ({plano.novas.length})
          </h3>
          <span className="text-xs text-slate-500">
            Ordenado por vencimento calculado
          </span>
        </div>

        {plano.novas.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Todas as obrigações aplicáveis para {formatarCompetenciaBR(competencia)} já foram
            geradas ou não há clientes ativos elegíveis.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="py-2.5 px-4">Vencimento</th>
                  <th className="py-2.5 px-4">Cliente</th>
                  <th className="py-2.5 px-4">Obrigação</th>
                  <th className="py-2.5 px-4">Aba Destino</th>
                  <th className="py-2.5 px-4">Comp.</th>
                  <th className="py-2.5 px-4">Responsável</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {plano.novas
                  .slice()
                  .sort((a, b) => a.data.vencimentoAtual.localeCompare(b.data.vencimentoAtual))
                  .slice(0, 200)
                  .map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono-tabular text-slate-900">
                        {formatarDataBR(item.data.vencimentoAtual)}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{item.data.clienteNome}</div>
                        <div className="text-xs text-slate-500 font-mono-tabular">
                          {item.data.clienteCnpj} · {formatarRegimeBR(item.data.regime, true)}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-800">{item.data.nome}</td>
                      <td className="py-2.5 px-4 text-xs font-medium text-blue-800">
                        {NOME_CATEGORIA_ABA[item.data.categoriaAba || 'outras']}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-slate-600">
                        {formatarCompetenciaBR(item.data.competencia)}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700">
                        {item.data.responsavelNome}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
