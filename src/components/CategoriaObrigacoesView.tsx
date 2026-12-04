import { useMemo, useState } from 'react';
import {
  Archive,
  ArrowUpDown,
  CalendarCheck2,
  Download,
  Edit3,
  FilePlus2,
  FolderOpen,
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
  clienteDeclaraDms,
  competenciaAnterior,
  competenciaAtualSaoPaulo,
  diferencaDiasIso,
  formatarCompetenciaBR,
  formatarDataBR,
  formatarDataHoraBR,
  formatarRegimeBR,
  hojeSaoPaulo,
  normalizarRegimeCliente,
  planejarGeracaoMensal,
  planejarSaneamentoTributario,
} from '../lib/fiscalEngine';
import { REGRAS_PADRAO } from '../lib/defaultRules';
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
import { baixarTodosDocumentosZip } from '../services/documentService';
import { DocumentosObrigacaoModal } from './DocumentosObrigacaoModal';
import { EditarObrigacaoModal } from './EditarObrigacaoModal';
import { StatusObrigacaoControl } from './StatusObrigacaoControl';

interface CategoriaObrigacoesViewProps {
  categoriaId: Exclude<CategoriaAba, 'outras'>;
  obrigacoes: Obrigacao[];
  documentos: DocumentoObrigacao[];
  clientes: Cliente[];
  regras?: RegraObrigacao[];
  feriados?: Feriado[];
  staff: StaffMember[];
  currentUser: MemberPrivate;
  memberUids: string[];
  filtroCliente: string;
  onChangeFiltroCliente: (clienteId: string) => void;
  filtroCompetencia: string;
  onChangeFiltroCompetencia: (competencia: string) => void;
  onAbrirFichaCliente?: (clienteId: string) => void;
  onNavigateClientes?: () => void;
  onNavigateGerar?: () => void;
}

const STATUS_LABELS: Record<StatusObrigacao, string> = {
  pendente: 'Pendente',
  em_andamento: 'Em andamento',
  enviado: 'Concluída',
  dispensado: 'Dispensado',
};

export function CategoriaObrigacoesView({
  categoriaId,
  obrigacoes,
  documentos,
  clientes,
  regras = [],
  feriados = [],
  staff,
  currentUser,
  memberUids,
  filtroCliente,
  onChangeFiltroCliente,
  filtroCompetencia,
  onChangeFiltroCompetencia,
  onAbrirFichaCliente,
  onNavigateClientes,
  onNavigateGerar,
}: CategoriaObrigacoesViewProps) {
  const hoje = hojeSaoPaulo();
  const categoriaInfo =
    CATEGORIAS_ABAS.find((c) => c.id === categoriaId) || CATEGORIAS_ABAS[0];

  const [busca, setBusca] = useState('');
  const [filtroStatus, setFiltroStatus] = useState<'todos' | StatusObrigacao>('todos');
  const [filtroResponsavel, setFiltroResponsavel] = useState('todos');
  const [dataInicio, setDataInicio] = useState('');
  const [dataFim, setDataFim] = useState('');
  const [ordenacao, setOrdenacao] = useState<'asc' | 'desc'>('asc');

  const [atualizandoId, setAtualizandoId] = useState<string | null>(null);
  const [baixandoZipId, setBaixandoZipId] = useState<string | null>(null);
  const [promptAnexoObId, setPromptAnexoObId] = useState<string | null>(null);
  const [erroAcao, setErroAcao] = useState('');
  const [executandoSaneamento, setExecutandoSaneamento] = useState(false);
  const [saneamentoMsg, setSaneamentoMsg] = useState('');
  const [compDmsGerar, setCompDmsGerar] = useState(() =>
    competenciaAnterior(competenciaAtualSaoPaulo())
  );
  const [gerandoDms, setGerandoDms] = useState(false);
  const [dmsGeracaoMsg, setDmsGeracaoMsg] = useState('');

  const [modalDocsObId, setModalDocsObId] = useState<string | null>(null);
  const [editandoObId, setEditandoObId] = useState<string | null>(null);

  // Modal de Nova Obrigação nesta categoria
  const [modalNova, setModalNova] = useState(false);
  const [novaClienteId, setNovaClienteId] = useState('');
  const [novaNome, setNovaNome] = useState(categoriaInfo.tarefaPadrao);
  const [novaCompetencia, setNovaCompetencia] = useState(competenciaAtualSaoPaulo());
  const [novaVencimento, setNovaVencimento] = useState(hoje);
  const [novaRespId, setNovaRespId] = useState(currentUser.uid);
  const [novaObs, setNovaObs] = useState('');
  const [salvandoNova, setSalvandoNova] = useState(false);
  const [erroModal, setErroModal] = useState('');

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

  const obrigacoesDaCategoria = useMemo(() => {
    return obrigacoes.filter((ob) => {
      const cli = clientesMap.get(ob.clienteId);
      const declaraDmsAtual = cli ? clienteDeclaraDms(cli) : false;
      if (classificarCategoriaObrigacao(ob, cli?.regime, declaraDmsAtual) !== categoriaId) {
        return false;
      }
      if (categoriaId === 'dms') {
        return declaraDmsAtual;
      }
      return true;
    });
  }, [obrigacoes, clientesMap, categoriaId]);

  const saneamentoPlano = useMemo(() => {
    if (categoriaId !== 'simples_nacional') return null;
    return planejarSaneamentoTributario({
      clientes,
      obrigacoes,
      documentos,
      autorUid: currentUser.uid,
      autorNome: currentUser.nome,
      memberUids,
    });
  }, [categoriaId, clientes, obrigacoes, documentos, currentUser, memberUids]);

  const clientesParaFiltro = useMemo(() => {
    const base =
      categoriaId === 'simples_nacional'
        ? clientes.filter((c) => normalizarRegimeCliente(c.regime) === 'simples_nacional')
        : categoriaId === 'dms'
          ? clientes.filter((c) => clienteDeclaraDms(c))
          : clientes;
    return base.slice().sort((a, b) => a.razaoSocial.localeCompare(b.razaoSocial, 'pt-BR'));
  }, [clientes, categoriaId]);

  const filtroClienteEfetivo = useMemo(() => {
    if (filtroCliente === 'todos') return 'todos';
    return clientesParaFiltro.some((c) => c.id === filtroCliente) ? filtroCliente : 'todos';
  }, [filtroCliente, clientesParaFiltro]);

  const clientesElegiveisNova = useMemo(() => {
    return clientesParaFiltro.filter((c) => c.ativo);
  }, [clientesParaFiltro]);

  const clientesDmsAtivos = useMemo(
    () => clientes.filter((c) => c.ativo && clienteDeclaraDms(c)),
    [clientes]
  );

  const dmsFaltantesNaComp = useMemo(() => {
    if (categoriaId !== 'dms' || clientesDmsAtivos.length === 0) return [];
    const regraDmsExistente = regras.find((r) => r.codigo.toUpperCase() === 'DMS');
    const regraDmsPadrao = REGRAS_PADRAO.find((r) => r.codigo === 'DMS');
    const regraDms: RegraObrigacao | undefined =
      regraDmsExistente ||
      (regraDmsPadrao
        ? { ...regraDmsPadrao, id: 'regra_dms', memberUids }
        : undefined);
    if (!regraDms || !regraDms.ativo) return [];
    const existentesIds = new Set(obrigacoes.map((o) => o.id));
    const plano = planejarGeracaoMensal({
      competenciaMensal: compDmsGerar,
      clientes: clientesDmsAtivos,
      regras: [regraDms],
      feriados,
      obrigacoesExistentesIds: existentesIds,
      obrigacoesExistentes: obrigacoes,
      autorUid: currentUser.uid,
      autorNome: currentUser.nome,
      memberUids,
    });
    return plano.novas;
  }, [
    categoriaId,
    clientesDmsAtivos,
    regras,
    feriados,
    obrigacoes,
    compDmsGerar,
    currentUser,
    memberUids,
  ]);

  const competenciasDisponiveis = useMemo(() => {
    const set = new Set(obrigacoesDaCategoria.map((o) => o.competencia));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [obrigacoesDaCategoria]);

  const baseSemStatus = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return obrigacoesDaCategoria.filter((ob) => {
      if (filtroClienteEfetivo !== 'todos' && ob.clienteId !== filtroClienteEfetivo) return false;
      if (filtroCompetencia !== 'todas' && ob.competencia !== filtroCompetencia) return false;
      if (filtroResponsavel !== 'todos' && ob.responsavelId !== filtroResponsavel) return false;
      if (dataInicio && ob.vencimentoAtual < dataInicio) return false;
      if (dataFim && ob.vencimentoAtual > dataFim) return false;
      if (termo) {
        const hay = `${ob.clienteNome} ${ob.clienteCnpj} ${ob.nome} ${ob.responsavelNome}`.toLowerCase();
        if (!hay.includes(termo)) return false;
      }
      return true;
    });
  }, [
    obrigacoesDaCategoria,
    busca,
    filtroClienteEfetivo,
    filtroCompetencia,
    filtroResponsavel,
    dataInicio,
    dataFim,
  ]);

  const indicadores = useMemo(() => {
    let pendentes = 0;
    let emAndamento = 0;
    let concluidas = 0;
    let totalDocs = 0;

    for (const ob of baseSemStatus) {
      if (ob.status === 'pendente') pendentes++;
      else if (ob.status === 'em_andamento') emAndamento++;
      else if (ob.status === 'enviado') concluidas++;
      totalDocs += (docsPorObrigacao.get(ob.id) || []).length;
    }

    return { pendentes, emAndamento, concluidas, totalDocs };
  }, [baseSemStatus, docsPorObrigacao]);

  const listaFiltrada = useMemo(() => {
    return baseSemStatus
      .filter((ob) => {
        if (filtroStatus !== 'todos' && ob.status !== filtroStatus) return false;
        return true;
      })
      .sort((a, b) => {
        const cmp =
          ordenacao === 'asc'
            ? a.vencimentoAtual.localeCompare(b.vencimentoAtual)
            : b.vencimentoAtual.localeCompare(a.vencimentoAtual);
        if (cmp !== 0) return cmp;
        return a.clienteNome.localeCompare(b.clienteNome, 'pt-BR');
      });
  }, [baseSemStatus, filtroStatus, ordenacao]);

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

  const handleStatusChange = async (ob: Obrigacao, novoStatus: StatusObrigacao) => {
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
        `[${categoriaInfo.label}] ${ob.nome} (${ob.clienteNome}) → ${STATUS_LABELS[novoStatus]}`,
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
      setErroAcao(err instanceof Error ? err.message : 'Erro ao atualizar status.');
    } finally {
      setAtualizandoId(null);
    }
  };

  const handleBaixarZipLinha = async (ob: Obrigacao, docs: DocumentoObrigacao[]) => {
    if (docs.length === 0) return;
    setBaixandoZipId(ob.id);
    setErroAcao('');
    try {
      await baixarTodosDocumentosZip(ob, docs, currentUser.uid);
    } catch (err) {
      setErroAcao(err instanceof Error ? err.message : 'Erro ao baixar documentos.');
    } finally {
      setBaixandoZipId(null);
    }
  };

  const handleExecutarSaneamento = async () => {
    if (
      currentUser.papel !== 'admin' ||
      !saneamentoPlano ||
      saneamentoPlano.pendenciasTotal === 0
    ) {
      return;
    }
    setExecutandoSaneamento(true);
    setErroAcao('');
    setSaneamentoMsg('');
    try {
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

  const handleGerarDmsPendentes = async () => {
    if (categoriaId !== 'dms' || dmsFaltantesNaComp.length === 0) return;
    setGerandoDms(true);
    setErroAcao('');
    setDmsGeracaoMsg('');
    try {
      const total = await gravarObrigacoesEmLote(
        dmsFaltantesNaComp,
        currentUser.uid,
        currentUser.nome,
        memberUids,
        `DMS ${formatarCompetenciaBR(compDmsGerar)}`
      );
      setDmsGeracaoMsg(
        `Geradas ${total} declarações DMS para a competência ${formatarCompetenciaBR(compDmsGerar)}.`
      );
      onChangeFiltroCompetencia(compDmsGerar);
    } catch (err) {
      setErroAcao(err instanceof Error ? err.message : 'Erro ao gerar DMS pendentes.');
    } finally {
      setGerandoDms(false);
    }
  };

  const handleCriarNovaNaCategoria = async (e: React.FormEvent) => {
    e.preventDefault();
    const cli = clientes.find((c) => c.id === novaClienteId);
    if (!cli) {
      setErroModal('Selecione um cliente.');
      return;
    }
    if (
      categoriaId === 'simples_nacional' &&
      normalizarRegimeCliente(cli.regime) !== 'simples_nacional'
    ) {
      setErroModal('Somente empresas do Simples Nacional podem receber obrigações nesta aba.');
      return;
    }
    if (categoriaId === 'dms' && !clienteDeclaraDms(cli)) {
      setErroModal('Somente clientes com DMS marcada no cadastro podem ser incluídos nesta aba.');
      return;
    }
    if (novaNome.trim().length < 2) {
      setErroModal('Informe o nome da obrigação ou guia.');
      return;
    }
    const resp = staff.find((s) => s.uid === novaRespId);

    setSalvandoNova(true);
    setErroModal('');
    try {
      await criarTarefaAvulsa(
        {
          clienteId: cli.id,
          clienteNome: cli.razaoSocial,
          clienteCnpj: cli.cnpj,
          regime: cli.regime,
          competencia: novaCompetencia.trim(),
          tipo: 'avulsa',
          codigoRegra: categoriaId.toUpperCase(),
          nome: novaNome.trim().slice(0, 140),
          categoriaAba: categoriaId,
          vencimentoOriginal: novaVencimento,
          vencimentoAtual: novaVencimento,
          vencimentoEditadoManual: false,
          status: 'pendente',
          dataEnvio: '',
          recibo: '',
          observacao: novaObs.trim().slice(0, 600),
          responsavelId: resp?.uid || cli.responsavelId,
          responsavelNome: resp?.nome || cli.responsavelNome,
          alteradoPorUid: currentUser.uid,
          alteradoPorNome: currentUser.nome,
          memberUids,
        },
        currentUser.uid,
        currentUser.nome
      );
      setModalNova(false);
      setNovaObs('');
    } catch (err) {
      setErroModal(err instanceof Error ? err.message : 'Falha ao cadastrar obrigação.');
    } finally {
      setSalvandoNova(false);
    }
  };

  const handleExportarCsv = () => {
    const csv = exportarObrigacoesCsv(listaFiltrada);
    downloadArquivoTexto(csv, `obrigacoes_${categoriaId}_${hoje}.csv`, 'text/csv;charset=utf-8;');
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho da Aba */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">{categoriaInfo.titulo}</h2>
          <p className="text-sm text-slate-600">{categoriaInfo.descricao}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportarCsv}
            disabled={listaFiltrada.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Exportar CSV ({listaFiltrada.length})
          </button>

          <button
            type="button"
            onClick={() => {
              const clienteSelecionado = clientesElegiveisNova.find(
                (c) => c.id === filtroClienteEfetivo
              );
              setNovaClienteId(clienteSelecionado?.id || clientesElegiveisNova[0]?.id || '');
              setNovaNome(categoriaInfo.tarefaPadrao);
              setNovaRespId(currentUser.uid);
              setErroModal('');
              setModalNova(true);
            }}
            disabled={clientesElegiveisNova.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <FilePlus2 className="w-4 h-4" />
            Nova em {categoriaInfo.label}
          </button>
        </div>
      </div>

      {/* Indicadores discretos (sem duplicar dados, sempre em tempo real) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setFiltroStatus(filtroStatus === 'pendente' ? 'todos' : 'pendente')}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            filtroStatus === 'pendente'
              ? 'bg-slate-100 border-slate-400'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-medium text-slate-600">Pendentes</div>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 font-mono-tabular">
            {indicadores.pendentes}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            setFiltroStatus(filtroStatus === 'em_andamento' ? 'todos' : 'em_andamento')
          }
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            filtroStatus === 'em_andamento'
              ? 'bg-amber-50 border-amber-300'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-medium text-amber-800">Em andamento</div>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 font-mono-tabular">
            {indicadores.emAndamento}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFiltroStatus(filtroStatus === 'enviado' ? 'todos' : 'enviado')}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            filtroStatus === 'enviado'
              ? 'bg-emerald-50 border-emerald-300'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-medium text-emerald-700">Concluídas</div>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 font-mono-tabular">
            {indicadores.concluidas}
          </p>
        </button>

        <div className="p-4 rounded-xl border border-slate-200 bg-white">
          <div className="text-xs font-medium text-blue-800">Documentos disponíveis</div>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 font-mono-tabular">
            {indicadores.totalDocs}
          </p>
        </div>
      </div>

      {saneamentoPlano && saneamentoPlano.pendenciasTotal > 0 && (
        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="text-xs text-amber-950 space-y-0.5">
            <div className="font-semibold">
              Base com registros legados ou incompatíveis detectados ({saneamentoPlano.pendenciasTotal}):
            </div>
            <div>
              Empresas do Lucro Presumido/Real já foram ocultadas desta aba. Clique ao lado para
              baixar o backup JSON e limpar/unificar PGDAS-D / DAS diretamente no banco de dados.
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

      {categoriaId === 'dms' && (
        <div className="p-4 bg-white border border-slate-200 rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="text-xs text-slate-700 space-y-0.5">
            <div className="font-semibold text-slate-900">
              Clientes com DMS no cadastro: {clientesDmsAtivos.length} ativo(s)
            </div>
            <div>
              Apenas empresas marcadas com <strong>Declara DMS</strong> no cadastro aparecem nesta
              aba. Marque como <strong>Concluída</strong> para liberar o anexo do{' '}
              <strong>boleto do ISS</strong>.
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              type="month"
              value={compDmsGerar}
              onChange={(e) => {
                setCompDmsGerar(e.target.value);
                setDmsGeracaoMsg('');
              }}
              aria-label="Competência para gerar DMS"
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono-tabular bg-white"
            />
            <button
              type="button"
              disabled={gerandoDms || dmsFaltantesNaComp.length === 0}
              onClick={handleGerarDmsPendentes}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <CalendarCheck2 className="w-3.5 h-3.5" />
              {gerandoDms
                ? 'Gerando DMS...'
                : dmsFaltantesNaComp.length > 0
                  ? `Gerar DMS faltantes (${dmsFaltantesNaComp.length})`
                  : `DMS ${formatarCompetenciaBR(compDmsGerar)} gerada`}
            </button>
          </div>
        </div>
      )}

      {dmsGeracaoMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between gap-2 text-xs text-emerald-900">
          <span>{dmsGeracaoMsg}</span>
          <button
            type="button"
            onClick={() => setDmsGeracaoMsg('')}
            className="p-0.5 text-emerald-800 hover:text-emerald-950 cursor-pointer"
            aria-label="Fechar aviso"
          >
            <X className="w-4 h-4" />
          </button>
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

      {erroAcao && (
        <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
          {erroAcao}
        </div>
      )}

      {obrigacaoPromptAnexo && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-emerald-900">
            <strong>{obrigacaoPromptAnexo.nome}</strong> ({obrigacaoPromptAnexo.clienteNome}) marcada
            como <strong>Concluída</strong>.{' '}
            {categoriaId === 'dms'
              ? 'Anexe agora o boleto do ISS e os comprovantes da DMS.'
              : 'Deseja anexar declarações, guias ou comprovantes?'}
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
              {categoriaId === 'dms' ? 'Anexar Boleto ISS' : 'Anexar Documentos'}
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

      {/* Barra de Filtros */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar cliente, CNPJ/CPF ou obrigação..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
            />
          </div>

          <select
            value={filtroClienteEfetivo}
            onChange={(e) => onChangeFiltroCliente(e.target.value)}
            aria-label="Filtrar por cliente"
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          >
            <option value="todos">
              {categoriaId === 'dms'
                ? 'Todos os clientes com DMS'
                : 'Todos os clientes'}
            </option>
            {clientesParaFiltro.map((c) => (
              <option key={c.id} value={c.id}>
                {c.razaoSocial}
              </option>
            ))}
          </select>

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
            value={filtroStatus}
            onChange={(e) => setFiltroStatus(e.target.value as 'todos' | StatusObrigacao)}
            aria-label="Filtrar por status"
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          >
            <option value="todos">Todos os status</option>
            <option value="pendente">Pendente</option>
            <option value="em_andamento">Em andamento</option>
            <option value="enviado">Concluída</option>
            <option value="dispensado">Dispensado</option>
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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

          <input
            type="date"
            value={dataInicio}
            onChange={(e) => setDataInicio(e.target.value)}
            aria-label="Vencimento a partir de"
            title="Vencimento a partir de"
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg font-mono-tabular"
          />

          <input
            type="date"
            value={dataFim}
            onChange={(e) => setDataFim(e.target.value)}
            aria-label="Vencimento até"
            title="Vencimento até"
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg font-mono-tabular"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <button
            type="button"
            onClick={() => setOrdenacao((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            Ordenar por prazo: {ordenacao === 'asc' ? 'Mais próximo primeiro' : 'Mais distante primeiro'}
          </button>

          {(busca ||
            filtroClienteEfetivo !== 'todos' ||
            filtroCompetencia !== 'todas' ||
            filtroStatus !== 'todos' ||
            filtroResponsavel !== 'todos' ||
            dataInicio ||
            dataFim) && (
            <button
              type="button"
              onClick={() => {
                setBusca('');
                onChangeFiltroCliente('todos');
                onChangeFiltroCompetencia('todas');
                setFiltroStatus('todos');
                setFiltroResponsavel('todos');
                setDataInicio('');
                setDataFim('');
              }}
              className="font-medium text-blue-700 hover:underline cursor-pointer"
            >
              Limpar filtros
            </button>
          )}
        </div>
      </div>

      {/* Tabela Centralizada da Categoria */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {listaFiltrada.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <FolderOpen className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-medium text-slate-900">
              Nenhuma obrigação de {categoriaInfo.label} encontrada para os filtros aplicados.
            </p>
            <p className="text-xs text-slate-500 max-w-lg mx-auto">
              As obrigações geradas na competência aparecem automaticamente aqui conforme o perfil
              dos clientes, ou você pode lançar uma demanda em &ldquo;Nova em {categoriaInfo.label}
              &rdquo;.
            </p>
            {(onNavigateClientes || onNavigateGerar) && (
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                {onNavigateClientes && (
                  <button
                    type="button"
                    onClick={onNavigateClientes}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    Configurar Clientes
                  </button>
                )}
                {onNavigateGerar && (
                  <button
                    type="button"
                    onClick={onNavigateGerar}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                  >
                    Gerar Competência
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Cliente</th>
                  <th className="py-3 px-4">CNPJ / CPF</th>
                  <th className="py-3 px-4">Competência</th>
                  <th className="py-3 px-4">Obrigação</th>
                  <th className="py-3 px-4">Prazo de entrega</th>
                  <th className="py-3 px-4">
                    {categoriaId === 'dms' ? 'Concluída?' : 'Status'}
                  </th>
                  <th className="py-3 px-4">Conclusão</th>
                  <th className="py-3 px-4">Responsável</th>
                  <th className="py-3 px-4 text-right">
                    {categoriaId === 'dms' ? 'Boleto do ISS / Docs' : 'Documentos'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {listaFiltrada.map((ob) => {
                  const docs = docsPorObrigacao.get(ob.id) || [];
                  const diff = diferencaDiasIso(hoje, ob.vencimentoAtual);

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
                        <div className="text-xs text-slate-500">
                          {formatarRegimeBR(clientesMap.get(ob.clienteId)?.regime ?? ob.regime)}
                        </div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap font-mono-tabular text-xs text-slate-700">
                        {ob.clienteCnpj}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap font-mono-tabular text-slate-700">
                        {formatarCompetenciaBR(ob.competencia)}
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{ob.nome}</div>
                        {ob.observacao && (
                          <div className="text-xs text-slate-500 truncate max-w-[220px]">
                            {ob.observacao}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono-tabular font-medium text-slate-900">
                          {formatarDataBR(ob.vencimentoAtual)}
                        </div>
                        <div className={`text-xs ${prazoCor}`}>{prazoTexto}</div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusObrigacaoControl
                          status={ob.status}
                          loading={atualizandoId === ob.id}
                          labels={
                            categoriaId === 'dms'
                              ? {
                                  pendente: 'Não concluída',
                                  em_andamento: 'Em andamento',
                                  enviado: 'Concluída',
                                }
                              : undefined
                          }
                          onChange={(novoStatus) => handleStatusChange(ob, novoStatus)}
                        />
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap text-xs">
                        {ob.status === 'enviado' ? (
                          <div>
                            <div className="font-mono-tabular text-slate-800">
                              {ob.dataConclusao
                                ? formatarDataHoraBR(ob.dataConclusao)
                                : ob.dataEnvio
                                  ? formatarDataBR(ob.dataEnvio)
                                  : 'Concluída'}
                            </div>
                            {ob.concluidoPorNome && (
                              <div className="text-slate-500">{ob.concluidoPorNome}</div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap text-xs text-slate-700">
                        {ob.responsavelNome}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {docs.length > 0 && (
                            <button
                              type="button"
                              disabled={baixandoZipId === ob.id}
                              onClick={() => handleBaixarZipLinha(ob, docs)}
                              title="Baixar todos os documentos desta obrigação"
                              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                            >
                              <Archive className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {categoriaId === 'dms' ? (
                            ob.status === 'enviado' ? (
                              <button
                                type="button"
                                onClick={() => setModalDocsObId(ob.id)}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border cursor-pointer ${
                                  docs.length > 0
                                    ? 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100'
                                    : 'bg-emerald-700 text-white border-emerald-700 hover:bg-emerald-800'
                                }`}
                              >
                                <Paperclip className="w-3.5 h-3.5" />
                                <span>
                                  {docs.length > 0
                                    ? `Boleto ISS (${docs.length})`
                                    : 'Anexar Boleto ISS'}
                                </span>
                              </button>
                            ) : docs.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => setModalDocsObId(ob.id)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100 cursor-pointer"
                              >
                                <Paperclip className="w-3.5 h-3.5" />
                                <span>Boleto ISS ({docs.length})</span>
                              </button>
                            ) : (
                              <span
                                title="Marque a DMS como Concluída para anexar o boleto do ISS"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-400 bg-slate-50 border border-slate-200 rounded-md"
                              >
                                Conclua p/ Boleto ISS
                              </span>
                            )
                          ) : (
                            <button
                              type="button"
                              onClick={() => setModalDocsObId(ob.id)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                                docs.length > 0
                                  ? 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              <Paperclip className="w-3.5 h-3.5" />
                              <span>
                                {docs.length > 0 ? `Docs (${docs.length})` : 'Anexar'}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setEditandoObId(ob.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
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

      {/* Modal de Documentos e Visualização */}
      {obrigacaoModalDocs && (
        <DocumentosObrigacaoModal
          obrigacao={obrigacaoModalDocs}
          documentos={docsPorObrigacao.get(obrigacaoModalDocs.id) || []}
          currentUser={currentUser}
          memberUids={memberUids}
          onClose={() => setModalDocsObId(null)}
        />
      )}

      {/* Modal de Edição Completa */}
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

      {/* Modal Nova Obrigação nesta Categoria */}
      {modalNova && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Nova Obrigação — {categoriaInfo.label}
                </h3>
                <p className="text-xs text-slate-500">
                  Será registrada na base única e refletida no Painel Geral e na ficha do cliente.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalNova(false)}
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

            <form onSubmit={handleCriarNovaNaCategoria} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Cliente</label>
                <select
                  value={novaClienteId}
                  onChange={(e) => setNovaClienteId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {clientesElegiveisNova.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.razaoSocial} ({c.cnpj})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nome da obrigação / documento
                </label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={novaNome}
                  onChange={(e) => setNovaNome(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Competência
                  </label>
                  <input
                    type="month"
                    required
                    value={novaCompetencia}
                    onChange={(e) => setNovaCompetencia(e.target.value)}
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
                    value={novaVencimento}
                    onChange={(e) => setNovaVencimento(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-tabular"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Responsável
                  </label>
                  <select
                    value={novaRespId}
                    onChange={(e) => setNovaRespId(e.target.value)}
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
                  value={novaObs}
                  onChange={(e) => setNovaObs(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalNova(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvandoNova}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {salvandoNova ? 'Salvando...' : 'Adicionar obrigação'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
