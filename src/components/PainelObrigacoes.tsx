import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  FilePlus2,
  Paperclip,
  Search,
  X,
} from 'lucide-react';
import type {
  CategoriaAba,
  Cliente,
  DocumentoObrigacao,
  Feriado,
  MemberPrivate,
  Obrigacao,
  RegraObrigacao,
  StaffMember,
  StatusObrigacao,
} from '../types';
import {
  CATEGORIAS_ABAS,
  classificarCategoriaObrigacao,
  classificarObrigacao,
  competenciaAnterior,
  competenciaAtualSaoPaulo,
  diferencaDiasIso,
  formatarCompetenciaBR,
  formatarDataBR,
  formatarDataHoraBR,
  formatarRegimeBR,
  hojeSaoPaulo,
  NOME_CATEGORIA_ABA,
  planejarGeracaoMensal,
  planejarSaneamentoTributario,
  resumirDistribuicaoCategorias,
} from '../lib/fiscalEngine';
import {
  downloadArquivoTexto,
  exportarObrigacoesCsv,
  sanitizarClienteParaBackup,
} from '../lib/csvUtils';
import {
  atualizarObrigacao,
  criarTarefaAvulsa,
  executarSaneamentoTributario,
  gravarObrigacoesEmLote,
} from '../services/firestoreService';
import { DocumentosObrigacaoModal } from './DocumentosObrigacaoModal';
import { EditarObrigacaoModal } from './EditarObrigacaoModal';
import { StatusObrigacaoControl } from './StatusObrigacaoControl';

interface PainelObrigacoesProps {
  obrigacoes: Obrigacao[];
  documentos: DocumentoObrigacao[];
  clientes: Cliente[];
  regras: RegraObrigacao[];
  feriados: Feriado[];
  staff: StaffMember[];
  currentUser: MemberPrivate;
  memberUids: string[];
  filtroCliente: string;
  onChangeFiltroCliente: (clienteId: string) => void;
  filtroCompetencia: string;
  onChangeFiltroCompetencia: (competencia: string) => void;
  onNavigateGerar: () => void;
  onGerado?: (competencia: string) => void;
  onAbrirAbaCategoria?: (
    categoria: Exclude<CategoriaAba, 'outras'>,
    clienteId?: string
  ) => void;
  onAbrirFichaCliente?: (clienteId: string) => void;
}

type FiltroPrazo = 'todos' | 'atrasada' | 'vencendo_5_dias' | 'no_prazo' | 'enviada';

const STATUS_LABELS: Record<StatusObrigacao, string> = {
  pendente: 'Pendente',
  em_andamento: 'Em andamento',
  enviado: 'Concluída',
  dispensado: 'Dispensado',
};

export function PainelObrigacoes({
  obrigacoes,
  documentos,
  clientes,
  regras,
  feriados,
  staff,
  currentUser,
  memberUids,
  filtroCliente,
  onChangeFiltroCliente,
  filtroCompetencia,
  onChangeFiltroCompetencia,
  onNavigateGerar,
  onGerado,
  onAbrirAbaCategoria,
  onAbrirFichaCliente,
}: PainelObrigacoesProps) {
  const hoje = hojeSaoPaulo();

  const [busca, setBusca] = useState('');
  const [filtroPrazo, setFiltroPrazo] = useState<FiltroPrazo>('todos');
  const [filtroCategoria, setFiltroCategoria] = useState<'todas' | CategoriaAba>('todas');
  const [filtroObrigacao, setFiltroObrigacao] = useState('todas');
  const [filtroResponsavel, setFiltroResponsavel] = useState('todos');
  const [filtroStatus, setFiltroStatus] = useState<string>('todos');

  // Gerador rápido integrado no Painel Inicial
  const [compGerar, setCompGerar] = useState(() =>
    competenciaAnterior(competenciaAtualSaoPaulo())
  );
  const [gerandoComp, setGerandoComp] = useState(false);
  const [resumoGeracao, setResumoGeracao] = useState<{
    competencia: string;
    total: number;
    preservadas: number;
    distribuicao: Array<{ id: Exclude<CategoriaAba, 'outras'>; label: string; count: number }>;
  } | null>(null);

  const [editandoObId, setEditandoObId] = useState<string | null>(null);
  const [atualizandoId, setAtualizandoId] = useState<string | null>(null);
  const [erroAcao, setErroAcao] = useState('');

  const [modalAvulsa, setModalAvulsa] = useState(false);
  const [avulsaClienteId, setAvulsaClienteId] = useState('');
  const [avulsaNome, setAvulsaNome] = useState('');
  const [avulsaCategoria, setAvulsaCategoria] = useState<'auto' | CategoriaAba>('auto');
  const [avulsaCompetencia, setAvulsaCompetencia] = useState(competenciaAtualSaoPaulo());
  const [avulsaVencimento, setAvulsaVencimento] = useState(hoje);
  const [avulsaRespId, setAvulsaRespId] = useState(currentUser.uid);
  const [avulsaObs, setAvulsaObs] = useState('');
  const [salvandoAvulsa, setSalvandoAvulsa] = useState(false);
  const [erroModal, setErroModal] = useState('');

  const [modalDocsObId, setModalDocsObId] = useState<string | null>(null);
  const [promptAnexoObId, setPromptAnexoObId] = useState<string | null>(null);
  const [executandoSaneamento, setExecutandoSaneamento] = useState(false);
  const [saneamentoMsg, setSaneamentoMsg] = useState('');

  const existentesSet = useMemo(() => new Set(obrigacoes.map((o) => o.id)), [obrigacoes]);

  const planoGeracao = useMemo(() => {
    return planejarGeracaoMensal({
      competenciaMensal: compGerar,
      clientes,
      regras,
      feriados,
      obrigacoesExistentesIds: existentesSet,
      obrigacoesExistentes: obrigacoes,
      autorUid: currentUser.uid,
      autorNome: currentUser.nome,
      memberUids,
    });
  }, [compGerar, clientes, regras, feriados, existentesSet, obrigacoes, currentUser, memberUids]);

  const saneamentoPlano = useMemo(() => {
    return planejarSaneamentoTributario({
      clientes,
      obrigacoes,
      documentos,
      autorUid: currentUser.uid,
      autorNome: currentUser.nome,
      memberUids,
    });
  }, [clientes, obrigacoes, documentos, currentUser, memberUids]);

  const clientesAtivosCount = useMemo(
    () => clientes.filter((c) => c.ativo).length,
    [clientes]
  );

  const clientesMap = useMemo(() => new Map(clientes.map((c) => [c.id, c])), [clientes]);

  const docsPorObrigacao = useMemo(() => {
    const map = new Map<string, DocumentoObrigacao[]>();
    for (const d of documentos) {
      const list = map.get(d.obrigacaoId) || [];
      list.push(d);
      map.set(d.obrigacaoId, list);
    }
    for (const [, list] of map) {
      list.sort((a, b) => b.enviadoEmIso.localeCompare(a.enviadoEmIso));
    }
    return map;
  }, [documentos]);

  const obrigacaoModalDocs = useMemo(
    () => (modalDocsObId ? obrigacoes.find((o) => o.id === modalDocsObId) || null : null),
    [modalDocsObId, obrigacoes]
  );

  const obrigacaoEditando = useMemo(
    () => (editandoObId ? obrigacoes.find((o) => o.id === editandoObId) || null : null),
    [editandoObId, obrigacoes]
  );

  const obrigacaoPromptAnexo = useMemo(
    () => (promptAnexoObId ? obrigacoes.find((o) => o.id === promptAnexoObId) || null : null),
    [promptAnexoObId, obrigacoes]
  );

  const competenciasDisponiveis = useMemo(() => {
    const set = new Set(obrigacoes.map((o) => o.competencia));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [obrigacoes]);

  const nomesObrigacoesDisponiveis = useMemo(() => {
    const set = new Set(obrigacoes.map((o) => o.nome));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [obrigacoes]);

  // Base filtrada por cliente, competência, categoria, obrigação, responsável e busca (para contadores coerentes)
  const baseFiltrada = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return obrigacoes.filter((ob) => {
      const cliRegime = clientesMap.get(ob.clienteId)?.regime;
      if (filtroCliente !== 'todos' && ob.clienteId !== filtroCliente) return false;
      if (filtroCompetencia !== 'todas' && ob.competencia !== filtroCompetencia) return false;
      if (
        filtroCategoria !== 'todas' &&
        classificarCategoriaObrigacao(ob, cliRegime) !== filtroCategoria
      ) {
        return false;
      }
      if (filtroObrigacao !== 'todas' && ob.nome !== filtroObrigacao) return false;
      if (filtroResponsavel !== 'todos' && ob.responsavelId !== filtroResponsavel) return false;
      if (filtroStatus !== 'todos' && ob.status !== filtroStatus) return false;
      if (termo) {
        const hay = `${ob.clienteNome} ${ob.clienteCnpj} ${ob.nome} ${ob.recibo} ${ob.responsavelNome}`.toLowerCase();
        if (!hay.includes(termo)) return false;
      }
      return true;
    });
  }, [
    obrigacoes,
    clientesMap,
    busca,
    filtroCliente,
    filtroCompetencia,
    filtroCategoria,
    filtroObrigacao,
    filtroResponsavel,
    filtroStatus,
  ]);

  const contadores = useMemo(() => {
    let atrasadas = 0;
    let vencendo5 = 0;
    let noPrazo = 0;
    let enviadas = 0;

    for (const ob of baseFiltrada) {
      const c = classificarObrigacao(ob, hoje);
      if (c === 'atrasada') atrasadas++;
      else if (c === 'vencendo_5_dias') vencendo5++;
      else if (c === 'no_prazo') noPrazo++;
      else if (c === 'enviada') enviadas++;
    }
    return { atrasadas, vencendo5, noPrazo, enviadas };
  }, [baseFiltrada, hoje]);

  const listaOrdenada = useMemo(() => {
    return baseFiltrada
      .filter((ob) => {
        if (filtroPrazo === 'todos') return true;
        return classificarObrigacao(ob, hoje) === filtroPrazo;
      })
      .sort((a, b) => {
        const cmpDate = a.vencimentoAtual.localeCompare(b.vencimentoAtual);
        if (cmpDate !== 0) return cmpDate;
        return a.clienteNome.localeCompare(b.clienteNome, 'pt-BR');
      });
  }, [baseFiltrada, filtroPrazo, hoje]);

  const handleGerarCompetenciaRapida = async () => {
    if (planoGeracao.novas.length === 0) return;
    setGerandoComp(true);
    setErroAcao('');
    const dist = resumirDistribuicaoCategorias(planoGeracao.novas.map((n) => n.data));
    try {
      const total = await gravarObrigacoesEmLote(
        planoGeracao.novas,
        currentUser.uid,
        currentUser.nome,
        memberUids,
        formatarCompetenciaBR(compGerar)
      );
      setResumoGeracao({
        competencia: compGerar,
        total,
        preservadas: planoGeracao.ignoradasExistentes,
        distribuicao: dist,
      });
      setFiltroPrazo('todos');
      setFiltroStatus('todos');
      setFiltroCategoria('todas');
      setFiltroObrigacao('todas');
      if (onGerado) onGerado(compGerar);
    } catch (err) {
      setErroAcao(
        err instanceof Error
          ? err.message
          : 'Não foi possível gerar as obrigações da competência.'
      );
    } finally {
      setGerandoComp(false);
    }
  };

  const handleExecutarSaneamento = async () => {
    if (currentUser.papel !== 'admin' || saneamentoPlano.pendenciasTotal === 0) return;
    setExecutandoSaneamento(true);
    setErroAcao('');
    setSaneamentoMsg('');
    try {
      // Gera e baixa cópia de segurança lógica antes de aplicar a correção na base
      const backupPayload = {
        sistema: 'ContábilPrazo',
        versaoSchema: 1,
        exportadoEm: new Date().toISOString(),
        motivo: 'Backup preventivo antes da revisão tributária e unificação PGDAS-D / DAS',
        clientes: clientes.map(sanitizarClienteParaBackup),
        obrigacoes: obrigacoes.map(({ memberUids: _m, ...rest }) => rest),
        regras: regras.map(({ memberUids: _m, ...rest }) => rest),
        feriados: feriados.map(({ memberUids: _m, ...rest }) => rest),
      };
      downloadArquivoTexto(
        JSON.stringify(backupPayload, null, 2),
        `backup_preventivo_contabilprazo_${hoje}.json`,
        'application/json;charset=utf-8;'
      );

      const res = await executarSaneamentoTributario({
        plano: saneamentoPlano,
        autorUid: currentUser.uid,
        autorNome: currentUser.nome,
        memberUids,
      });
      setSaneamentoMsg(
        `Base corrigida com backup baixado: ${res.consolidadas} PGDAS-D / DAS unificadas (${res.documentosPreservados} documento(s) preservado(s)), ${res.removidas} incompatíveis removidas, ${res.dispensadas} dispensadas com histórico e ${res.atualizadasRegime} regimes sincronizados.`
      );
    } catch (err) {
      setErroAcao(
        err instanceof Error ? err.message : 'Erro ao corrigir a base de obrigações.'
      );
    } finally {
      setExecutandoSaneamento(false);
    }
  };

  const handleAlterarStatusInline = async (ob: Obrigacao, novoStatus: StatusObrigacao) => {
    if (novoStatus === ob.status) return;
    setAtualizandoId(ob.id);
    setErroAcao('');
    try {
      await atualizarObrigacao(
        ob.id,
        {
          status: novoStatus,
          dataEnvio: novoStatus === 'enviado' ? ob.dataEnvio || hoje : ob.dataEnvio,
        },
        `${ob.nome} (${ob.clienteNome}) → ${STATUS_LABELS[novoStatus]}`,
        currentUser.uid,
        currentUser.nome,
        memberUids
      );
      if (novoStatus === 'enviado') {
        setPromptAnexoObId(ob.id);
      } else if (promptAnexoObId === ob.id) {
        setPromptAnexoObId(null);
      }
    } catch (err) {
      setErroAcao(
        err instanceof Error
          ? err.message
          : 'Erro ao salvar a alteração de status no banco de dados.'
      );
    } finally {
      setAtualizandoId(null);
    }
  };

  const handleCriarAvulsa = async (e: React.FormEvent) => {
    e.preventDefault();
    const cli = clientes.find((c) => c.id === avulsaClienteId);
    if (!cli) {
      setErroModal('Selecione um cliente.');
      return;
    }
    if (avulsaNome.trim().length < 2) {
      setErroModal('Informe o nome da tarefa avulsa (ex.: Guia ICMS, ISS, Parcelamento).');
      return;
    }
    const resp = staff.find((s) => s.uid === avulsaRespId);

    setSalvandoAvulsa(true);
    setErroModal('');
    try {
      await criarTarefaAvulsa(
        {
          clienteId: cli.id,
          clienteNome: cli.razaoSocial,
          clienteCnpj: cli.cnpj,
          regime: cli.regime,
          competencia: avulsaCompetencia.trim(),
          tipo: 'avulsa',
          codigoRegra: 'AVULSA',
          nome: avulsaNome.trim().slice(0, 140),
          categoriaAba: avulsaCategoria === 'auto' ? undefined : avulsaCategoria,
          vencimentoOriginal: avulsaVencimento,
          vencimentoAtual: avulsaVencimento,
          vencimentoEditadoManual: false,
          status: 'pendente',
          dataEnvio: '',
          recibo: '',
          observacao: avulsaObs.trim().slice(0, 600),
          responsavelId: resp?.uid || cli.responsavelId,
          responsavelNome: resp?.nome || cli.responsavelNome,
          alteradoPorUid: currentUser.uid,
          alteradoPorNome: currentUser.nome,
          memberUids,
        },
        currentUser.uid,
        currentUser.nome
      );
      setModalAvulsa(false);
      setAvulsaNome('');
      setAvulsaCategoria('auto');
      setAvulsaObs('');
    } catch (err) {
      setErroModal(err instanceof Error ? err.message : 'Falha ao criar tarefa avulsa.');
    } finally {
      setSalvandoAvulsa(false);
    }
  };

  const handleExportarCsv = () => {
    const csv = exportarObrigacoesCsv(listaOrdenada);
    downloadArquivoTexto(csv, `obrigacoes_${hoje}.csv`, 'text/csv;charset=utf-8;');
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho de ações */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Painel de Obrigações e Prazos</h2>
          <p className="text-sm text-slate-600">
            Referência hoje ({formatarDataBR(hoje)} · fuso America/Sao_Paulo). Base única
            sincronizada com todas as abas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportarCsv}
            disabled={listaOrdenada.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Exportar CSV ({listaOrdenada.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setAvulsaClienteId(
                filtroCliente !== 'todos' ? filtroCliente : clientes.find((c) => c.ativo)?.id || ''
              );
              setAvulsaRespId(currentUser.uid);
              setErroModal('');
              setModalAvulsa(true);
            }}
            disabled={clientes.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <FilePlus2 className="w-4 h-4" />
            Nova Tarefa Avulsa
          </button>
        </div>
      </div>

      {/* Geração Direta de Competência no Painel Inicial */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-slate-900">
              Gerar Obrigações da Competência
            </div>
            <p className="text-xs text-slate-600">
              Gera as obrigações de todos os {clientesAtivosCount} clientes ativos conforme o perfil
              e distribui automaticamente nas abas por categoria (sem duplicar existentes).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <input
              type="month"
              value={compGerar}
              onChange={(e) => {
                setCompGerar(e.target.value);
                setResumoGeracao(null);
              }}
              aria-label="Competência para gerar obrigações"
              className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg font-mono-tabular"
            />
            <button
              type="button"
              disabled={gerandoComp || planoGeracao.novas.length === 0}
              onClick={handleGerarCompetenciaRapida}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <CalendarCheck2 className="w-4 h-4" />
              {gerandoComp
                ? 'Gerando...'
                : planoGeracao.novas.length > 0
                  ? `Gerar ${planoGeracao.novas.length} obrigações (${formatarCompetenciaBR(compGerar)})`
                  : `${formatarCompetenciaBR(compGerar)} já gerada`}
            </button>
            <button
              type="button"
              onClick={onNavigateGerar}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap"
            >
              Prévia detalhada
            </button>
          </div>
        </div>

        {resumoGeracao && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs text-emerald-900">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>
                  Geradas <strong>{resumoGeracao.total}</strong> obrigações para{' '}
                  <strong>{formatarCompetenciaBR(resumoGeracao.competencia)}</strong> e
                  distribuídas nas abas abaixo ({resumoGeracao.preservadas} existentes preservadas).
                </span>
              </div>
              <button
                type="button"
                onClick={() => setResumoGeracao(null)}
                className="p-0.5 text-emerald-800 hover:text-emerald-950 cursor-pointer"
                aria-label="Fechar resumo da geração"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {resumoGeracao.distribuicao
                .filter((d) => d.count > 0)
                .map((d) =>
                  onAbrirAbaCategoria ? (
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
                  ) : (
                    <span
                      key={d.id}
                      className="px-2.5 py-1 text-xs font-medium text-emerald-900 bg-white border border-emerald-200 rounded-md"
                    >
                      {d.label}: {d.count}
                    </span>
                  )
                )}
            </div>
          </div>
        )}

        {planoGeracao.clientesComRegimeIndefinido.length > 0 && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
            <strong>Revisão cadastral necessária:</strong>{' '}
            {planoGeracao.clientesComRegimeIndefinido.length} cliente(s) estão com regime
            tributário <strong>Indefinido</strong> (
            {planoGeracao.clientesComRegimeIndefinido
              .slice(0, 4)
              .map((c) => c.razaoSocial)
              .join(', ')}
            {planoGeracao.clientesComRegimeIndefinido.length > 4 ? '...' : ''}) e não receberam
            obrigações exclusivas de Simples, Presumido ou Real.
          </div>
        )}

        {saneamentoPlano.pendenciasTotal > 0 && (
          <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="text-xs text-amber-950 space-y-0.5">
              <div className="font-semibold">
                Revisão recomendada na base já gerada ({saneamentoPlano.pendenciasTotal}{' '}
                registro(s)):
              </div>
              <div>
                {saneamentoPlano.consolidacoesPgdasDas.length > 0 && (
                  <span>
                    {saneamentoPlano.consolidacoesPgdasDas.length} PGDAS-D / DAS para unificar{' '}
                    ({saneamentoPlano.totalDocumentosPreservados} documento(s) serão preservados){' '}
                  </span>
                )}
                {(saneamentoPlano.obrigacoesRegimeIncompativelRemover.length > 0 ||
                  saneamentoPlano.obrigacoesRegimeIncompativelDispensar.length > 0) && (
                  <span>
                    ·{' '}
                    {saneamentoPlano.obrigacoesRegimeIncompativelRemover.length +
                      saneamentoPlano.obrigacoesRegimeIncompativelDispensar.length}{' '}
                    obrigação(ões) incompatível(is) com o regime do cliente.
                  </span>
                )}
              </div>
            </div>
            {currentUser.papel === 'admin' && (
              <button
                type="button"
                disabled={executandoSaneamento}
                onClick={handleExecutarSaneamento}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-amber-800 rounded-lg hover:bg-amber-900 disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap"
              >
                {executandoSaneamento
                  ? 'Corrigindo base...'
                  : 'Baixar Backup JSON e Corrigir Base'}
              </button>
            )}
          </div>
        )}

        {saneamentoMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between gap-2 text-xs text-emerald-900">
            <span>{saneamentoMsg}</span>
            <button
              type="button"
              onClick={() => setSaneamentoMsg('')}
              className="p-0.5 text-emerald-800 hover:text-emerald-950 cursor-pointer"
              aria-label="Fechar aviso"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* 4 Contadores interativos */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setFiltroPrazo(filtroPrazo === 'atrasada' ? 'todos' : 'atrasada')}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            filtroPrazo === 'atrasada'
              ? 'bg-red-50 border-red-300'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-red-700">
            <span>Atrasadas</span>
            <AlertCircle className="w-4 h-4" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono-tabular">
            {contadores.atrasadas}
          </p>
          <p className="mt-1 text-xs text-slate-500">Vencidas e não concluídas</p>
        </button>

        <button
          type="button"
          onClick={() =>
            setFiltroPrazo(filtroPrazo === 'vencendo_5_dias' ? 'todos' : 'vencendo_5_dias')
          }
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            filtroPrazo === 'vencendo_5_dias'
              ? 'bg-amber-50 border-amber-300'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-amber-800">
            <span>Vencem em até 5 dias</span>
            <Clock className="w-4 h-4" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono-tabular">
            {contadores.vencendo5}
          </p>
          <p className="mt-1 text-xs text-slate-500">Prioridade imediata</p>
        </button>

        <button
          type="button"
          onClick={() => setFiltroPrazo(filtroPrazo === 'no_prazo' ? 'todos' : 'no_prazo')}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            filtroPrazo === 'no_prazo'
              ? 'bg-blue-50 border-blue-300'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-blue-800">
            <span>No prazo</span>
            <Clock className="w-4 h-4" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono-tabular">
            {contadores.noPrazo}
          </p>
          <p className="mt-1 text-xs text-slate-500">Acima de 5 dias</p>
        </button>

        <button
          type="button"
          onClick={() => setFiltroPrazo(filtroPrazo === 'enviada' ? 'todos' : 'enviada')}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            filtroPrazo === 'enviada'
              ? 'bg-emerald-50 border-emerald-300'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-emerald-700">
            <span>Concluídas</span>
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono-tabular">
            {contadores.enviadas}
          </p>
          <p className="mt-1 text-xs text-slate-500">Com baixa ou documentos registrados</p>
        </button>
      </div>

      {erroAcao && (
        <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
          {erroAcao}
        </div>
      )}

      {obrigacaoPromptAnexo && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-emerald-900">
            <strong>{obrigacaoPromptAnexo.nome}</strong> ({obrigacaoPromptAnexo.clienteNome}) marcada
            como <strong>Concluída</strong> e salva no banco de dados. Deseja anexar declarações,
            guias ou comprovantes?
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setModalDocsObId(obrigacaoPromptAnexo.id);
                setPromptAnexoObId(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
            >
              <Paperclip className="w-3.5 h-3.5" />
              Anexar Documentos
            </button>
            <button
              type="button"
              onClick={() => setPromptAnexoObId(null)}
              className="p-1 text-emerald-800 hover:text-emerald-950 cursor-pointer"
              aria-label="Dispensar aviso"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Barra de filtros */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar cliente, CNPJ/CPF, recibo ou guia..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>

          <select
            value={filtroCompetencia}
            onChange={(e) => onChangeFiltroCompetencia(e.target.value)}
            aria-label="Filtrar por competência"
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          >
            <option value="todas">Todas as competências</option>
            {competenciasDisponiveis.map((c) => (
              <option key={c} value={c}>
                {formatarCompetenciaBR(c)}
              </option>
            ))}
          </select>

          <select
            value={filtroCliente}
            onChange={(e) => onChangeFiltroCliente(e.target.value)}
            aria-label="Filtrar por cliente"
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          >
            <option value="todos">Todos os clientes</option>
            {clientes
              .slice()
              .sort((a, b) => a.razaoSocial.localeCompare(b.razaoSocial, 'pt-BR'))
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.razaoSocial}
                </option>
              ))}
          </select>

          <select
            value={filtroCategoria}
            onChange={(e) => setFiltroCategoria(e.target.value as 'todas' | CategoriaAba)}
            aria-label="Filtrar por categoria do menu"
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          >
            <option value="todas">Todas as abas / tipos</option>
            {CATEGORIAS_ABAS.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.label}
              </option>
            ))}
            <option value="outras">Outras</option>
          </select>

          <select
            value={filtroResponsavel}
            onChange={(e) => setFiltroResponsavel(e.target.value)}
            aria-label="Filtrar por responsável"
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          >
            <option value="todos">Todos os responsáveis</option>
            {staff.map((s) => (
              <option key={s.uid} value={s.uid}>
                {s.nome}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['todos', 'pendente', 'em_andamento', 'enviado', 'dispensado'] as const).map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setFiltroStatus(st)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      filtroStatus === st
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st === 'todos' ? 'Todos os status' : STATUS_LABELS[st]}
                  </button>
                )
              )}
            </div>

            <select
              value={filtroObrigacao}
              onChange={(e) => setFiltroObrigacao(e.target.value)}
              aria-label="Filtrar por obrigação específica"
              className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
            >
              <option value="todas">Todas as obrigações</option>
              {nomesObrigacoesDisponiveis.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>

          {(filtroPrazo !== 'todos' ||
            filtroCliente !== 'todos' ||
            filtroCompetencia !== 'todas' ||
            filtroCategoria !== 'todas' ||
            filtroObrigacao !== 'todas' ||
            filtroResponsavel !== 'todos' ||
            filtroStatus !== 'todos' ||
            busca) && (
            <button
              type="button"
              onClick={() => {
                setFiltroPrazo('todos');
                onChangeFiltroCliente('todos');
                onChangeFiltroCompetencia('todas');
                setFiltroCategoria('todas');
                setFiltroObrigacao('todas');
                setFiltroResponsavel('todos');
                setFiltroStatus('todos');
                setBusca('');
              }}
              className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
            >
              Limpar filtros
            </button>
          )}
        </div>
      </div>

      {/* Tabela / Lista ordenada por vencimento */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {listaOrdenada.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-slate-900">
              Nenhuma obrigação encontrada para os filtros selecionados.
            </p>
            <p className="text-xs text-slate-500">
              Selecione uma competência acima e clique em &ldquo;Gerar obrigações&rdquo; para
              iniciar o controle e alimentar todas as abas automaticamente.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Vencimento</th>
                  <th className="py-3 px-4">Cliente</th>
                  <th className="py-3 px-4">Obrigação</th>
                  <th className="py-3 px-4">Competência</th>
                  <th className="py-3 px-4">Situação / Status</th>
                  <th className="py-3 px-4">Envio / Recibo</th>
                  <th className="py-3 px-4">Responsável</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {listaOrdenada.map((ob) => {
                  const diff = diferencaDiasIso(hoje, ob.vencimentoAtual);
                  const docs = docsPorObrigacao.get(ob.id) || [];

                  let prazoTexto = '';
                  let prazoCor = 'text-slate-500';
                  if (ob.status === 'enviado') {
                    prazoTexto = 'Concluída';
                    prazoCor = 'text-emerald-700';
                  } else if (ob.status === 'dispensado') {
                    prazoTexto = 'Dispensada';
                    prazoCor = 'text-slate-500';
                  } else if (diff < 0) {
                    prazoTexto = `${Math.abs(diff)}d de atraso`;
                    prazoCor = 'text-red-700 font-semibold';
                  } else if (diff === 0) {
                    prazoTexto = 'Vence hoje';
                    prazoCor = 'text-amber-800 font-semibold';
                  } else if (diff <= 5) {
                    prazoTexto = `Vence em ${diff}d`;
                    prazoCor = 'text-amber-800 font-medium';
                  } else {
                    prazoTexto = `Em ${diff}d`;
                    prazoCor = 'text-slate-500';
                  }

                  return (
                    <tr key={ob.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono-tabular font-medium text-slate-900">
                          {formatarDataBR(ob.vencimentoAtual)}
                        </div>
                        <div className={`text-xs ${prazoCor}`}>
                          {prazoTexto}
                          {ob.vencimentoEditadoManual ? ' · Ajustado' : ''}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        {onAbrirFichaCliente ? (
                          <button
                            type="button"
                            onClick={() => onAbrirFichaCliente(ob.clienteId)}
                            className="font-medium text-slate-900 hover:text-blue-700 hover:underline text-left cursor-pointer"
                            title="Abrir ficha integrada do cliente"
                          >
                            {ob.clienteNome}
                          </button>
                        ) : (
                          <div className="font-medium text-slate-900">{ob.clienteNome}</div>
                        )}
                        <div className="text-xs text-slate-500 font-mono-tabular">
                          {ob.clienteCnpj} ·{' '}
                          {formatarRegimeBR(clientesMap.get(ob.clienteId)?.regime ?? ob.regime, true)}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{ob.nome}</div>
                        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5">
                          {(() => {
                            const cat = classificarCategoriaObrigacao(
                              ob,
                              clientesMap.get(ob.clienteId)?.regime
                            );
                            if (cat !== 'outras' && onAbrirAbaCategoria) {
                              return (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onAbrirAbaCategoria(
                                      cat,
                                      filtroCliente !== 'todos' ? filtroCliente : undefined
                                    )
                                  }
                                  className="text-blue-700 hover:underline font-medium cursor-pointer"
                                  title={`Ir para a aba ${NOME_CATEGORIA_ABA[cat]}`}
                                >
                                  {NOME_CATEGORIA_ABA[cat]}
                                </button>
                              );
                            }
                            return (
                              <span>
                                {ob.tipo === 'avulsa' ? 'Tarefa avulsa' : 'Obrigação periódica'}
                              </span>
                            );
                          })()}
                          {ob.observacao ? <span>· {ob.observacao}</span> : null}
                        </div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap font-mono-tabular text-slate-700">
                        {formatarCompetenciaBR(ob.competencia)}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusObrigacaoControl
                          status={ob.status}
                          loading={atualizandoId === ob.id}
                          onChange={(novoStatus) => handleAlterarStatusInline(ob, novoStatus)}
                        />
                      </td>

                      <td className="py-3 px-4">
                        <div className="text-xs text-slate-800 font-mono-tabular">
                          {ob.status === 'enviado' && ob.dataConclusao
                            ? `Conclusão: ${formatarDataHoraBR(ob.dataConclusao)}`
                            : ob.dataEnvio
                              ? `Envio: ${formatarDataBR(ob.dataEnvio)}`
                              : '—'}
                        </div>
                        <div className="text-xs text-slate-500 truncate max-w-[190px]">
                          {ob.recibo
                            ? `Recibo: ${ob.recibo}`
                            : ob.status === 'enviado' && ob.concluidoPorNome
                              ? `Por: ${ob.concluidoPorNome}`
                              : `Alt.: ${ob.alteradoPorNome}`}
                        </div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap text-xs text-slate-700">
                        {ob.responsavelNome}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setModalDocsObId(ob.id)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                              docs.length > 0
                                ? 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <Paperclip className="w-3.5 h-3.5" />
                            {docs.length > 0 ? `Docs (${docs.length})` : 'Anexar'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditandoObId(ob.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Editar
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Unificado de Baixa / Edição */}
      {obrigacaoEditando && (
        <EditarObrigacaoModal
          obrigacao={obrigacaoEditando}
          qtdDocumentos={(docsPorObrigacao.get(obrigacaoEditando.id) || []).length}
          staff={staff}
          currentUser={currentUser}
          memberUids={memberUids}
          onClose={() => setEditandoObId(null)}
          onAbrirDocumentos={(id) => setModalDocsObId(id)}
          onConcluida={(id) => setPromptAnexoObId(id)}
        />
      )}

      {/* Modal Tarefa Avulsa */}
      {modalAvulsa && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Nova Tarefa Avulsa</h3>
                <p className="text-xs text-slate-500">
                  ICMS, ISS, DIFAL, Parcelamentos ou demandas pontuais fora da regra mensal.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalAvulsa(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {erroModal && (
              <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                {erroModal}
              </div>
            )}

            <form onSubmit={handleCriarAvulsa} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Cliente</label>
                <select
                  value={avulsaClienteId}
                  onChange={(e) => setAvulsaClienteId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {clientes
                    .filter((c) => c.ativo)
                    .sort((a, b) => a.razaoSocial.localeCompare(b.razaoSocial, 'pt-BR'))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.razaoSocial} ({c.cnpj})
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nome da obrigação / guia
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={avulsaNome}
                    onChange={(e) => setAvulsaNome(e.target.value)}
                    placeholder="Ex.: Guia ICMS Próprio, DMS, Folha Complementar"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Aba / Categoria no menu
                  </label>
                  <select
                    value={avulsaCategoria}
                    onChange={(e) =>
                      setAvulsaCategoria(e.target.value as 'auto' | CategoriaAba)
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="auto">Classificação automática pelo nome</option>
                    {CATEGORIAS_ABAS.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                    <option value="outras">Outras</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Competência (AAAA-MM)
                  </label>
                  <input
                    type="month"
                    required
                    value={avulsaCompetencia}
                    onChange={(e) => setAvulsaCompetencia(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-tabular"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Vencimento
                  </label>
                  <input
                    type="date"
                    required
                    value={avulsaVencimento}
                    onChange={(e) => setAvulsaVencimento(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-tabular"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Responsável
                  </label>
                  <select
                    value={avulsaRespId}
                    onChange={(e) => setAvulsaRespId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {staff.map((s) => (
                      <option key={s.uid} value={s.uid}>
                        {s.nome}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Observação</label>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={avulsaObs}
                  onChange={(e) => setAvulsaObs(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalAvulsa(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvandoAvulsa}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {salvandoAvulsa ? 'Criando...' : 'Adicionar tarefa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Documentos / Guias */}
      {obrigacaoModalDocs && (
        <DocumentosObrigacaoModal
          obrigacao={obrigacaoModalDocs}
          documentos={docsPorObrigacao.get(obrigacaoModalDocs.id) || []}
          currentUser={currentUser}
          memberUids={memberUids}
          onClose={() => setModalDocsObId(null)}
        />
      )}
    </div>
  );
}
