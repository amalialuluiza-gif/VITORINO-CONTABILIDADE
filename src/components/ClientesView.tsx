import { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CalendarCheck2,
  Download,
  Edit3,
  ExternalLink,
  FilePlus2,
  FolderOpen,
  Paperclip,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  CategoriaAba,
  Cliente,
  DocumentoObrigacao,
  Feriado,
  MemberPrivate,
  Obrigacao,
  RegimeTributario,
  RegraObrigacao,
  StaffMember,
  StatusObrigacao,
} from '../types';
import {
  downloadArquivoTexto,
  formatarCnpj,
  formatarCpf,
  gerarModeloCsvClientes,
  parseCsvClientes,
  validarCnpjDigitos,
  validarCpfDigitos,
  type CsvClienteRow,
} from '../lib/csvUtils';
import {
  CATEGORIAS_ABAS,
  classificarCategoriaObrigacao,
  competenciaAnterior,
  competenciaAtualSaoPaulo,
  formatarCompetenciaBR,
  formatarDataBR,
  formatarDataHoraBR,
  formatarRegimeBR,
  hojeSaoPaulo,
  NOME_CATEGORIA_ABA,
  normalizarRegimeCliente,
  planejarGeracaoMensal,
} from '../lib/fiscalEngine';
import {
  atualizarObrigacao,
  criarTarefaAvulsa,
  excluirCliente,
  gravarObrigacoesEmLote,
  importarClientesEmLote,
  salvarCliente,
} from '../services/firestoreService';
import { DocumentosObrigacaoModal } from './DocumentosObrigacaoModal';
import { EditarObrigacaoModal } from './EditarObrigacaoModal';
import { StatusObrigacaoControl } from './StatusObrigacaoControl';

interface ClientesViewProps {
  clientes: Cliente[];
  obrigacoes: Obrigacao[];
  documentos: DocumentoObrigacao[];
  regras: RegraObrigacao[];
  feriados: Feriado[];
  staff: StaffMember[];
  currentUser: MemberPrivate;
  memberUids: string[];
  clienteFocoId?: string | null;
  onClearClienteFoco?: () => void;
  onAbrirAbaCategoria?: (
    categoria: Exclude<CategoriaAba, 'outras'>,
    clienteId?: string
  ) => void;
}

export function ClientesView({
  clientes,
  obrigacoes,
  documentos,
  regras,
  feriados,
  staff,
  currentUser,
  memberUids,
  clienteFocoId,
  onClearClienteFoco,
  onAbrirAbaCategoria,
}: ClientesViewProps) {
  const hoje = hojeSaoPaulo();
  const [busca, setBusca] = useState('');
  const [filtroRegime, setFiltroRegime] = useState<'todos' | RegimeTributario>('todos');
  const [filtroAtivo, setFiltroAtivo] = useState<'ativos' | 'inativos' | 'todos'>('ativos');

  const [modalCliente, setModalCliente] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [razaoSocial, setRazaoSocial] = useState('');
  const [tipoDocumento, setTipoDocumento] = useState<'cnpj' | 'cpf'>('cnpj');
  const [cnpj, setCnpj] = useState('');
  const [regime, setRegime] = useState<RegimeTributario>('simples_nacional');
  const [temEmpregados, setTemEmpregados] = useState(false);
  const [temProLabore, setTemProLabore] = useState(true);
  const [entregaEfdReinf, setEntregaEfdReinf] = useState(false);
  const [obrigaEcd, setObrigaEcd] = useState(false);
  const [declaraDms, setDeclaraDms] = useState(false);
  const [declaraSpedIcms, setDeclaraSpedIcms] = useState(false);
  const [responsavelId, setResponsavelId] = useState(currentUser.uid);
  const [ativo, setAtivo] = useState(true);
  const [observacoes, setObservacoes] = useState('');
  const [erroForm, setErroForm] = useState('');
  const [salvando, setSalvando] = useState(false);

  const [modalCsv, setModalCsv] = useState(false);
  const [csvPreview, setCsvPreview] = useState<CsvClienteRow[]>([]);
  const [csvErros, setCsvErros] = useState<string[]>([]);
  const [importandoCsv, setImportandoCsv] = useState(false);

  // Ficha integrada de obrigações e documentos do cliente
  const [fichaClienteId, setFichaClienteId] = useState<string | null>(null);
  const [fichaComp, setFichaComp] = useState('todas');
  const [atualizandoObId, setAtualizandoObId] = useState<string | null>(null);
  const [modalDocsObId, setModalDocsObId] = useState<string | null>(null);
  const [editandoObId, setEditandoObId] = useState<string | null>(null);

  // Gerar obrigações faltantes para o cliente na ficha
  const [compGerarCliente, setCompGerarCliente] = useState(() =>
    competenciaAnterior(competenciaAtualSaoPaulo())
  );
  const [gerandoFaltantes, setGerandoFaltantes] = useState(false);
  const [fichaMsg, setFichaMsg] = useState('');
  const [erroFicha, setErroFicha] = useState('');
  const [promptAnexoFichaObId, setPromptAnexoFichaObId] = useState<string | null>(null);

  // Nova tarefa avulsa direta para o cliente
  const [novaTarefaAberta, setNovaTarefaAberta] = useState(false);
  const [novaTarefaNome, setNovaTarefaNome] = useState('');
  const [novaTarefaCat, setNovaTarefaCat] = useState<'auto' | CategoriaAba>('auto');
  const [novaTarefaComp, setNovaTarefaComp] = useState(competenciaAtualSaoPaulo());
  const [novaTarefaVenc, setNovaTarefaVenc] = useState(hoje);
  const [salvandoNovaTarefa, setSalvandoNovaTarefa] = useState(false);

  // Banner após salvar cliente sugerindo gerar/sincronizar obrigações
  const [ultimoClienteSalvo, setUltimoClienteSalvo] = useState<{
    id: string;
    nome: string;
  } | null>(null);

  useEffect(() => {
    if (clienteFocoId) {
      setFichaComp('todas');
      setFichaMsg('');
      setErroFicha('');
      setPromptAnexoFichaObId(null);
      setNovaTarefaAberta(false);
      setFichaClienteId(clienteFocoId);
      if (onClearClienteFoco) onClearClienteFoco();
    }
  }, [clienteFocoId, onClearClienteFoco]);

  const obrigacoesPorCliente = useMemo(() => {
    const map = new Map<string, Obrigacao[]>();
    for (const ob of obrigacoes) {
      const list = map.get(ob.clienteId) || [];
      list.push(ob);
      map.set(ob.clienteId, list);
    }
    for (const [, list] of map) {
      list.sort((a, b) => b.competencia.localeCompare(a.competencia) || a.vencimentoAtual.localeCompare(b.vencimentoAtual));
    }
    return map;
  }, [obrigacoes]);

  const docsPorObrigacao = useMemo(() => {
    const map = new Map<string, DocumentoObrigacao[]>();
    for (const d of documentos) {
      const list = map.get(d.obrigacaoId) || [];
      list.push(d);
      map.set(d.obrigacaoId, list);
    }
    return map;
  }, [documentos]);

  const fichaCliente = useMemo(
    () => (fichaClienteId ? clientes.find((c) => c.id === fichaClienteId) || null : null),
    [fichaClienteId, clientes]
  );

  const fichaObrigacoes = useMemo(() => {
    if (!fichaClienteId) return [];
    const list = obrigacoesPorCliente.get(fichaClienteId) || [];
    if (fichaComp === 'todas') return list;
    return list.filter((o) => o.competencia === fichaComp);
  }, [fichaClienteId, obrigacoesPorCliente, fichaComp]);

  const fichaCompetencias = useMemo(() => {
    if (!fichaClienteId) return [];
    const set = new Set((obrigacoesPorCliente.get(fichaClienteId) || []).map((o) => o.competencia));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [fichaClienteId, obrigacoesPorCliente]);

  const obrigacaoModalDocs = useMemo(
    () => (modalDocsObId ? obrigacoes.find((o) => o.id === modalDocsObId) || null : null),
    [modalDocsObId, obrigacoes]
  );

  const editandoObrigacao = useMemo(
    () => (editandoObId ? obrigacoes.find((o) => o.id === editandoObId) || null : null),
    [editandoObId, obrigacoes]
  );

  const promptAnexoFichaOb = useMemo(
    () =>
      promptAnexoFichaObId
        ? obrigacoes.find((o) => o.id === promptAnexoFichaObId) || null
        : null,
    [promptAnexoFichaObId, obrigacoes]
  );

  const existentesIds = useMemo(() => new Set(obrigacoes.map((o) => o.id)), [obrigacoes]);

  const faltantesParaFichaCliente = useMemo(() => {
    if (!fichaCliente || !fichaCliente.ativo) return [];
    const plano = planejarGeracaoMensal({
      competenciaMensal: compGerarCliente,
      clientes: [fichaCliente],
      regras,
      feriados,
      obrigacoesExistentesIds: existentesIds,
      obrigacoesExistentes: obrigacoes,
      autorUid: currentUser.uid,
      autorNome: currentUser.nome,
      memberUids,
    });
    return plano.novas;
  }, [fichaCliente, compGerarCliente, regras, feriados, existentesIds, obrigacoes, currentUser, memberUids]);

  const handleGerarFaltantesCliente = async () => {
    if (!fichaCliente || faltantesParaFichaCliente.length === 0) return;
    setGerandoFaltantes(true);
    setFichaMsg('');
    setErroFicha('');
    try {
      const total = await gravarObrigacoesEmLote(
        faltantesParaFichaCliente,
        currentUser.uid,
        currentUser.nome,
        memberUids,
        `${formatarCompetenciaBR(compGerarCliente)} (${fichaCliente.razaoSocial})`
      );
      setFichaMsg(
        `Geradas ${total} obrigações para ${formatarCompetenciaBR(compGerarCliente)} conforme o perfil do cliente. Já existentes foram preservadas.`
      );
    } catch (err) {
      setErroFicha(
        err instanceof Error ? err.message : 'Erro ao gerar obrigações faltantes do cliente.'
      );
    } finally {
      setGerandoFaltantes(false);
    }
  };

  const handleCriarTarefaCliente = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fichaCliente || novaTarefaNome.trim().length < 2) return;
    setSalvandoNovaTarefa(true);
    setFichaMsg('');
    setErroFicha('');
    try {
      await criarTarefaAvulsa(
        {
          clienteId: fichaCliente.id,
          clienteNome: fichaCliente.razaoSocial,
          clienteCnpj: fichaCliente.cnpj,
          regime: fichaCliente.regime,
          competencia: novaTarefaComp,
          tipo: 'avulsa',
          codigoRegra: 'AVULSA',
          nome: novaTarefaNome.trim().slice(0, 140),
          categoriaAba: novaTarefaCat === 'auto' ? undefined : novaTarefaCat,
          vencimentoOriginal: novaTarefaVenc,
          vencimentoAtual: novaTarefaVenc,
          vencimentoEditadoManual: false,
          status: 'pendente',
          dataEnvio: '',
          recibo: '',
          observacao: '',
          responsavelId: fichaCliente.responsavelId,
          responsavelNome: fichaCliente.responsavelNome,
          alteradoPorUid: currentUser.uid,
          alteradoPorNome: currentUser.nome,
          memberUids,
        },
        currentUser.uid,
        currentUser.nome
      );
      setNovaTarefaNome('');
      setNovaTarefaCat('auto');
      setNovaTarefaAberta(false);
      setFichaMsg('Obrigação criada e sincronizada com o Painel de Prazos e a aba da categoria.');
    } catch (err) {
      setErroFicha(err instanceof Error ? err.message : 'Erro ao criar obrigação para o cliente.');
    } finally {
      setSalvandoNovaTarefa(false);
    }
  };

  const handleStatusObrigacaoCliente = async (ob: Obrigacao, novoStatus: StatusObrigacao) => {
    if (novoStatus === ob.status) return;
    setAtualizandoObId(ob.id);
    setErroFicha('');
    const label =
      novoStatus === 'enviado'
        ? 'Concluída'
        : novoStatus === 'em_andamento'
          ? 'Em andamento'
          : novoStatus === 'dispensado'
            ? 'Dispensado'
            : 'Pendente';
    try {
      await atualizarObrigacao(
        ob.id,
        {
          status: novoStatus,
          dataEnvio: novoStatus === 'enviado' ? ob.dataEnvio || hoje : ob.dataEnvio,
        },
        `[Ficha Cliente] ${ob.nome} (${ob.clienteNome}) → ${label}`,
        currentUser.uid,
        currentUser.nome,
        memberUids
      );
      if (novoStatus === 'enviado') {
        setPromptAnexoFichaObId(ob.id);
      } else if (promptAnexoFichaObId === ob.id) {
        setPromptAnexoFichaObId(null);
      }
    } catch (err) {
      setErroFicha(err instanceof Error ? err.message : 'Erro ao atualizar status da obrigação.');
    } finally {
      setAtualizandoObId(null);
    }
  };

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return clientes
      .filter((c) => {
        const regNorm = normalizarRegimeCliente(c.regime);
        if (filtroRegime !== 'todos' && regNorm !== filtroRegime) return false;
        if (filtroAtivo === 'ativos' && !c.ativo) return false;
        if (filtroAtivo === 'inativos' && c.ativo) return false;
        if (q) {
          const hay = `${c.razaoSocial} ${c.cnpj} ${c.responsavelNome}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.razaoSocial.localeCompare(b.razaoSocial, 'pt-BR'));
  }, [clientes, busca, filtroRegime, filtroAtivo]);

  const clientesIndefinidos = useMemo(
    () => clientes.filter((c) => c.ativo && normalizarRegimeCliente(c.regime) === 'indefinido'),
    [clientes]
  );

  const abrirNovo = () => {
    setEditId(null);
    setRazaoSocial('');
    setTipoDocumento('cnpj');
    setCnpj('');
    setRegime('simples_nacional');
    setTemEmpregados(false);
    setTemProLabore(true);
    setEntregaEfdReinf(false);
    setObrigaEcd(false);
    setDeclaraDms(false);
    setDeclaraSpedIcms(false);
    setResponsavelId(currentUser.uid);
    setAtivo(true);
    setObservacoes('');
    setErroForm('');
    setModalCliente(true);
  };

  const abrirEditar = (c: Cliente) => {
    const digits = c.cnpj.replace(/\D/g, '');
    const regNorm = normalizarRegimeCliente(c.regime);
    setEditId(c.id);
    setRazaoSocial(c.razaoSocial);
    setTipoDocumento(digits.length === 11 ? 'cpf' : 'cnpj');
    setCnpj(c.cnpj);
    setRegime(regNorm);
    setTemEmpregados(c.temEmpregados);
    setTemProLabore(c.temProLabore);
    setEntregaEfdReinf(c.entregaEfdReinf);
    setObrigaEcd(regNorm === 'lucro_real' ? true : Boolean(c.obrigaEcd));
    setDeclaraDms(Boolean(c.declaraDms));
    setDeclaraSpedIcms(Boolean(c.declaraSpedIcms));
    setResponsavelId(c.responsavelId);
    setAtivo(c.ativo);
    setObservacoes(c.observacoes || '');
    setErroForm('');
    setModalCliente(true);
  };

  const handleSalvar = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = cnpj.replace(/\D/g, '');
    if (razaoSocial.trim().length < 2) {
      setErroForm('Informe a razão social ou nome completo do cliente.');
      return;
    }
    if (tipoDocumento === 'cnpj' && digits.length !== 14) {
      setErroForm('O CNPJ deve conter 14 dígitos.');
      return;
    }
    if (tipoDocumento === 'cpf' && digits.length !== 11) {
      setErroForm('O CPF deve conter 11 dígitos.');
      return;
    }

    const documentoFormatado =
      tipoDocumento === 'cpf' ? formatarCpf(digits) : formatarCnpj(digits);
    const resp = staff.find((s) => s.uid === responsavelId);
    setSalvando(true);
    setErroForm('');
    try {
      const savedId = await salvarCliente(
        {
          id: editId || undefined,
          razaoSocial: razaoSocial.trim(),
          cnpj: documentoFormatado,
          regime,
          temEmpregados,
          temProLabore,
          entregaEfdReinf,
          obrigaEcd:
            regime === 'lucro_presumido' || regime === 'lucro_real' ? obrigaEcd : false,
          declaraDms,
          declaraSpedIcms,
          responsavelId: resp?.uid || currentUser.uid,
          responsavelNome: resp?.nome || currentUser.nome,
          ativo,
          observacoes,
          memberUids,
          createdBy: currentUser.uid,
        },
        currentUser.uid,
        currentUser.nome,
        editId === null
      );
      setModalCliente(false);
      if (ativo) {
        setUltimoClienteSalvo({ id: savedId, nome: razaoSocial.trim() });
      }
    } catch (err) {
      setErroForm(err instanceof Error ? err.message : 'Erro ao salvar cliente.');
    } finally {
      setSalvando(false);
    }
  };

  const handleExcluir = async (c: Cliente) => {
    if (currentUser.papel !== 'admin') return;
    await excluirCliente(c, currentUser.uid, currentUser.nome, memberUids);
    setModalCliente(false);
  };

  const handleArquivoCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const { validos, erros } = parseCsvClientes(text);
    setCsvPreview(validos);
    setCsvErros(erros);
  };

  const confirmarImportacaoCsv = async () => {
    if (csvPreview.length === 0) return;
    setImportandoCsv(true);
    try {
      const cnpjsExistentes = new Set(clientes.map((c) => c.cnpj.replace(/\D/g, '')));
      const novos = csvPreview
        .filter((row) => !cnpjsExistentes.has(row.cnpj.replace(/\D/g, '')))
        .map((row) => {
          const respMatch = staff.find(
            (s) => s.nome.toLowerCase() === row.responsavelNome.toLowerCase()
          );
          return {
            razaoSocial: row.razaoSocial,
            cnpj: row.cnpj,
            regime: row.regime,
            temEmpregados: row.temEmpregados,
            temProLabore: row.temProLabore,
            entregaEfdReinf: row.entregaEfdReinf,
            obrigaEcd:
              row.regime === 'lucro_presumido' || row.regime === 'lucro_real'
                ? row.obrigaEcd
                : false,
            declaraDms: row.declaraDms,
            declaraSpedIcms: row.declaraSpedIcms,
            responsavelId: respMatch?.uid || currentUser.uid,
            responsavelNome: respMatch?.nome || currentUser.nome,
            ativo: row.ativo,
            observacoes: row.observacoes,
            memberUids,
            createdBy: currentUser.uid,
          };
        });

      if (novos.length === 0) {
        setCsvErros(['Todos os CNPJs/CPFs do CSV já estão cadastrados no sistema.']);
        return;
      }

      await importarClientesEmLote(novos, currentUser.uid, currentUser.nome, memberUids);
      setModalCsv(false);
      setCsvPreview([]);
      setCsvErros([]);
    } finally {
      setImportandoCsv(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Cadastro de Clientes</h2>
          <p className="text-sm text-slate-600">
            {clientes.filter((c) => c.ativo).length} empresas ativas ·{' '}
            {clientes.filter((c) => normalizarRegimeCliente(c.regime) === 'simples_nacional').length}{' '}
            Simples Nacional ·{' '}
            {clientes.filter((c) => normalizarRegimeCliente(c.regime) === 'lucro_presumido').length}{' '}
            Lucro Presumido ·{' '}
            {clientes.filter((c) => normalizarRegimeCliente(c.regime) === 'lucro_real').length}{' '}
            Lucro Real
            {clientesIndefinidos.length > 0
              ? ` · ${clientesIndefinidos.length} indefinido(s) para revisão`
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setCsvPreview([]);
              setCsvErros([]);
              setModalCsv(true);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            Importar CSV
          </button>
          <button
            type="button"
            onClick={abrirNovo}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Novo Cliente
          </button>
        </div>
      </div>

      {clientesIndefinidos.length > 0 && (
        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-amber-900">
            <strong>{clientesIndefinidos.length} cliente(s) ativo(s)</strong> estão com regime
            tributário <strong>Indefinido</strong> e precisam de revisão cadastral. Obrigações
            exclusivas de Simples Nacional, Lucro Presumido ou Lucro Real não são geradas até o
            enquadramento ser definido.
          </div>
          <button
            type="button"
            onClick={() => {
              setFiltroRegime('indefinido');
              setFiltroAtivo('ativos');
            }}
            className="px-3 py-1.5 text-xs font-semibold text-amber-900 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 cursor-pointer shrink-0"
          >
            Revisar ({clientesIndefinidos.length})
          </button>
        </div>
      )}

      {ultimoClienteSalvo && (
        <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-blue-900">
            Cadastro de <strong>{ultimoClienteSalvo.nome}</strong> salvo. Deseja abrir a ficha de
            obrigações para gerar ou conferir as declarações deste cliente?
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setFichaComp('todas');
                setFichaMsg('');
                setErroFicha('');
                setPromptAnexoFichaObId(null);
                setFichaClienteId(ultimoClienteSalvo.id);
                setUltimoClienteSalvo(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              <CalendarCheck2 className="w-3.5 h-3.5" />
              Gerar / Ver Obrigações
            </button>
            <button
              type="button"
              onClick={() => setUltimoClienteSalvo(null)}
              className="p-1 text-blue-800 hover:text-blue-950 cursor-pointer"
              aria-label="Fechar aviso"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Filtros */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por razão social/nome, CNPJ/CPF ou responsável..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filtroRegime}
            onChange={(e) => setFiltroRegime(e.target.value as 'todos' | RegimeTributario)}
            className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg bg-white"
          >
            <option value="todos">Todos os regimes</option>
            <option value="simples_nacional">Simples Nacional</option>
            <option value="lucro_presumido">Lucro Presumido</option>
            <option value="lucro_real">Lucro Real</option>
            <option value="indefinido">Indefinido (Revisar)</option>
          </select>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['ativos', 'inativos', 'todos'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFiltroAtivo(st)}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  filtroAtivo === st
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st === 'ativos' ? 'Ativos' : st === 'inativos' ? 'Inativos' : 'Todos'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Tabela */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtrados.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Building2 className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-medium text-slate-900">Nenhum cliente cadastrado.</p>
            <p className="text-xs text-slate-500">
              Cadastre manualmente ou importe sua carteira de ~80 empresas por CSV.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Cliente / CNPJ ou CPF</th>
                  <th className="py-3 px-4">Regime</th>
                  <th className="py-3 px-4">Perfil de Obrigações</th>
                  <th className="py-3 px-4">Responsável</th>
                  <th className="py-3 px-4">Situação</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtrados.map((c) => {
                  const regNorm = normalizarRegimeCliente(c.regime);
                  const perfis = [
                    c.temEmpregados ? 'Empregados' : null,
                    c.temProLabore ? 'Pró-labore' : null,
                    c.entregaEfdReinf ? 'EFD-Reinf' : null,
                    c.declaraDms ? 'DMS' : null,
                    c.declaraSpedIcms ? 'SPED ICMS' : null,
                    (regNorm === 'lucro_presumido' || regNorm === 'lucro_real') && c.obrigaEcd
                      ? 'ECD obrigatória'
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ');

                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{c.razaoSocial}</div>
                        <div className="text-xs text-slate-500 font-mono-tabular">{c.cnpj}</div>
                      </td>
                      <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                        {regNorm === 'indefinido' ? (
                          <span className="inline-block px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800">
                            {formatarRegimeBR(regNorm)}
                          </span>
                        ) : (
                          <span className="text-slate-700">{formatarRegimeBR(regNorm)}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {perfis || 'Sem folha/Reinf'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {c.responsavelNome}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <span className={c.ativo ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                          {c.ativo ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setFichaComp('todas');
                              setFichaMsg('');
                              setErroFicha('');
                              setPromptAnexoFichaObId(null);
                              setFichaClienteId(c.id);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 cursor-pointer"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                            Obrigações ({(obrigacoesPorCliente.get(c.id) || []).length})
                          </button>
                          <button
                            type="button"
                            onClick={() => abrirEditar(c)}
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

      {/* Modal Cliente */}
      {modalCliente && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {editId ? 'Editar Cliente' : 'Novo Cliente'}
              </h3>
              <button
                type="button"
                onClick={() => setModalCliente(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {erroForm && (
              <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                {erroForm}
              </div>
            )}

            <form onSubmit={handleSalvar} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Razão Social / Nome Completo
                </label>
                <input
                  type="text"
                  required
                  maxLength={180}
                  value={razaoSocial}
                  onChange={(e) => setRazaoSocial(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-slate-700">
                      {tipoDocumento === 'cnpj' ? 'CNPJ' : 'CPF'}
                    </label>
                    <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-md">
                      <button
                        type="button"
                        onClick={() => {
                          setTipoDocumento('cnpj');
                          setCnpj((prev) => formatarCnpj(prev.replace(/\D/g, '')));
                        }}
                        className={`px-2 py-0.5 text-[11px] font-semibold rounded cursor-pointer ${
                          tipoDocumento === 'cnpj'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        CNPJ
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTipoDocumento('cpf');
                          setCnpj((prev) => formatarCpf(prev.replace(/\D/g, '').slice(0, 11)));
                        }}
                        className={`px-2 py-0.5 text-[11px] font-semibold rounded cursor-pointer ${
                          tipoDocumento === 'cpf'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        CPF
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    required
                    maxLength={tipoDocumento === 'cpf' ? 14 : 18}
                    value={cnpj}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setCnpj(
                        tipoDocumento === 'cpf' ? formatarCpf(raw) : formatarCnpj(raw)
                      );
                    }}
                    placeholder={
                      tipoDocumento === 'cpf' ? '000.000.000-00' : '00.000.000/0001-00'
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-tabular"
                  />
                  {tipoDocumento === 'cnpj' &&
                    cnpj.replace(/\D/g, '').length === 14 &&
                    !validarCnpjDigitos(cnpj) && (
                      <span className="text-[11px] text-amber-700">
                        Aviso: dígito verificador de CNPJ incomum
                      </span>
                    )}
                  {tipoDocumento === 'cpf' &&
                    cnpj.replace(/\D/g, '').length === 11 &&
                    !validarCpfDigitos(cnpj) && (
                      <span className="text-[11px] text-amber-700">
                        Aviso: dígito verificador de CPF incomum
                      </span>
                    )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Regime Tributário
                  </label>
                  <select
                    value={regime}
                    onChange={(e) => {
                      const novoReg = e.target.value as RegimeTributario;
                      setRegime(novoReg);
                      if (novoReg === 'lucro_real') {
                        setObrigaEcd(true);
                      } else if (novoReg === 'simples_nacional' || novoReg === 'indefinido') {
                        setObrigaEcd(false);
                      }
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="simples_nacional">Simples Nacional</option>
                    <option value="lucro_presumido">Lucro Presumido</option>
                    <option value="lucro_real">Lucro Real</option>
                    <option value="indefinido">Indefinido (Revisar cadastro)</option>
                  </select>
                  {regime === 'indefinido' && (
                    <span className="text-[11px] text-amber-700">
                      Sem regime definido: obrigações exclusivas não serão geradas.
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Responsável interno
                  </label>
                  <select
                    value={responsavelId}
                    onChange={(e) => setResponsavelId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {staff.map((s) => (
                      <option key={s.uid} value={s.uid}>
                        {s.nome}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ativo}
                      onChange={(e) => setAtivo(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Cliente ativo para geração mensal
                  </label>
                </div>
              </div>

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                <div className="text-xs font-semibold text-slate-700">
                  Perfil fiscal e trabalhista
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
                  <label className="inline-flex items-center gap-2 text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={temEmpregados}
                      onChange={(e) => setTemEmpregados(e.target.checked)}
                    />
                    Tem empregados (CLT / FGTS / 13º)
                  </label>

                  <label className="inline-flex items-center gap-2 text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={temProLabore}
                      onChange={(e) => setTemProLabore(e.target.checked)}
                    />
                    Tem pró-labore (eSocial / INSS)
                  </label>

                  <label className="inline-flex items-center gap-2 text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={entregaEfdReinf}
                      onChange={(e) => setEntregaEfdReinf(e.target.checked)}
                    />
                    Entrega EFD-Reinf
                  </label>

                  <label className="inline-flex items-center gap-2 text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={declaraDms}
                      onChange={(e) => setDeclaraDms(e.target.checked)}
                    />
                    Declara DMS (ISS Municipal)
                  </label>

                  <label className="inline-flex items-center gap-2 text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={declaraSpedIcms}
                      onChange={(e) => setDeclaraSpedIcms(e.target.checked)}
                    />
                    Declara SPED ICMS (EFD-ICMS/IPI)
                  </label>

                  {(regime === 'lucro_presumido' || regime === 'lucro_real') && (
                    <label className="inline-flex items-center gap-2 text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={obrigaEcd}
                        onChange={(e) => setObrigaEcd(e.target.checked)}
                      />
                      {regime === 'lucro_real'
                        ? 'Obrigada à ECD (junho — Lucro Real)'
                        : 'Obrigada à ECD (junho)'}
                    </label>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Observações</label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                {editId && currentUser.papel === 'admin' ? (
                  <button
                    type="button"
                    onClick={() => {
                      const c = clientes.find((x) => x.id === editId);
                      if (c) handleExcluir(c);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    Excluir
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setModalCliente(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={salvando}
                    className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    {salvando ? 'Salvando...' : 'Salvar cliente'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Importação CSV */}
      {modalCsv && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Importação em Lote por CSV</h3>
                <p className="text-xs text-slate-500">
                  Importe clientes com CNPJ (14 dígitos) ou CPF (11 dígitos) na coluna{' '}
                  <code className="font-mono">cnpj</code>. Documentos já cadastrados são ignorados
                  automaticamente.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalCsv(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="text-xs text-slate-700">
                Use nosso modelo separado por ponto-e-vírgula (<code className="font-mono">;</code>).
              </div>
              <button
                type="button"
                onClick={() =>
                  downloadArquivoTexto(
                    gerarModeloCsvClientes(),
                    'modelo_clientes_contabilprazo.csv',
                    'text/csv;charset=utf-8;'
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Baixar modelo CSV
              </button>
            </div>

            <div>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleArquivoCsv}
                className="block w-full text-sm text-slate-700 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border file:border-slate-200 file:text-xs file:font-semibold file:bg-white file:text-slate-800 hover:file:bg-slate-50"
              />
            </div>

            {csvErros.length > 0 && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 space-y-1">
                {csvErros.map((err, i) => (
                  <div key={i}>{err}</div>
                ))}
              </div>
            )}

            {csvPreview.length > 0 && (
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700">
                  {csvPreview.length} linhas válidas prontas para importação
                </div>
                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 text-xs">
                  {csvPreview.map((r) => (
                    <div key={r.linha} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-medium text-slate-900">{r.razaoSocial}</span>{' '}
                        <span className="text-slate-500 font-mono-tabular">({r.cnpj})</span>
                      </div>
                      <span
                        className={
                          r.regime === 'indefinido'
                            ? 'text-amber-700 font-semibold'
                            : 'text-slate-600'
                        }
                      >
                        {formatarRegimeBR(r.regime, true)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setModalCsv(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={importandoCsv || csvPreview.length === 0}
                onClick={confirmarImportacaoCsv}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {importandoCsv
                  ? 'Importando...'
                  : `Importar ${csvPreview.length} clientes`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Ficha Integrada de Obrigações e Documentos do Cliente */}
      {fichaCliente && (
        <div className="fixed inset-0 z-40 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">{fichaCliente.razaoSocial}</h3>
                <p className="text-xs text-slate-600 font-mono-tabular">
                  {fichaCliente.cnpj} · {formatarRegimeBR(fichaCliente.regime)} · Responsável:{' '}
                  {fichaCliente.responsavelNome}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFichaClienteId(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
                aria-label="Fechar ficha de obrigações"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {fichaCliente.ativo && (
                  <>
                    <input
                      type="month"
                      value={compGerarCliente}
                      onChange={(e) => setCompGerarCliente(e.target.value)}
                      aria-label="Competência para gerar obrigações faltantes"
                      className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono-tabular"
                    />
                    <button
                      type="button"
                      disabled={gerandoFaltantes || faltantesParaFichaCliente.length === 0}
                      onClick={handleGerarFaltantesCliente}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                    >
                      <CalendarCheck2 className="w-3.5 h-3.5" />
                      {gerandoFaltantes
                        ? 'Gerando...'
                        : faltantesParaFichaCliente.length > 0
                          ? `Gerar ${faltantesParaFichaCliente.length} faltantes`
                          : 'Competência em dia'}
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setNovaTarefaAberta((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  Nova Obrigação / Avulsa
                </button>
              </div>

              <select
                value={fichaComp}
                onChange={(e) => setFichaComp(e.target.value)}
                aria-label="Filtrar competência do cliente"
                className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
              >
                <option value="todas">Todas as competências</option>
                {fichaCompetencias.map((comp) => (
                  <option key={comp} value={comp}>
                    {formatarCompetenciaBR(comp)}
                  </option>
                ))}
              </select>
            </div>

            {erroFicha && (
              <div className="mx-6 mt-3 p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                {erroFicha}
              </div>
            )}

            {fichaMsg && (
              <div className="mx-6 mt-3 p-3 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
                {fichaMsg}
              </div>
            )}

            {promptAnexoFichaOb && (
              <div className="mx-6 mt-3 p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-emerald-900">
                  <strong>{promptAnexoFichaOb.nome}</strong> marcada como{' '}
                  <strong>Concluída</strong>. Deseja anexar declarações, guias ou comprovantes?
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setModalDocsObId(promptAnexoFichaOb.id);
                      setPromptAnexoFichaObId(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
                  >
                    <Paperclip className="w-3.5 h-3.5" />
                    Anexar Documentos
                  </button>
                  <button
                    type="button"
                    onClick={() => setPromptAnexoFichaObId(null)}
                    className="p-1 text-emerald-800 hover:text-emerald-950 cursor-pointer"
                    aria-label="Dispensar aviso"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {novaTarefaAberta && (
              <form
                onSubmit={handleCriarTarefaCliente}
                className="mx-6 mt-3 p-4 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
              >
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Obrigação / Guia
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={novaTarefaNome}
                    onChange={(e) => setNovaTarefaNome(e.target.value)}
                    placeholder="Ex.: DMS, Guia ICMS, Folha Complementar"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Aba / Categoria
                  </label>
                  <select
                    value={novaTarefaCat}
                    onChange={(e) =>
                      setNovaTarefaCat(e.target.value as 'auto' | CategoriaAba)
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                  >
                    <option value="auto">Automática</option>
                    {CATEGORIAS_ABAS.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                    <option value="outras">Outras</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Vencimento
                  </label>
                  <input
                    type="date"
                    required
                    value={novaTarefaVenc}
                    onChange={(e) => {
                      setNovaTarefaVenc(e.target.value);
                      if (e.target.value.length >= 7) {
                        setNovaTarefaComp(e.target.value.slice(0, 7));
                      }
                    }}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono-tabular"
                  />
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="submit"
                    disabled={salvandoNovaTarefa}
                    className="flex-1 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    {salvandoNovaTarefa ? 'Salvando...' : 'Adicionar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setNovaTarefaAberta(false)}
                    className="px-2.5 py-1.5 text-xs text-slate-600 bg-white border border-slate-200 rounded-lg cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}

            <div className="flex-1 overflow-y-auto mt-2">
              {fichaObrigacoes.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  Nenhuma obrigação registrada para este cliente ainda. Use o botão acima para
                  gerar as obrigações da competência conforme o perfil cadastrado.
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-2.5 px-4">Competência</th>
                      <th className="py-2.5 px-4">Obrigação / Aba</th>
                      <th className="py-2.5 px-4">Prazo</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4">Conclusão</th>
                      <th className="py-2.5 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {fichaObrigacoes.map((ob) => {
                      const docs = docsPorObrigacao.get(ob.id) || [];
                      const cat = classificarCategoriaObrigacao(ob, fichaCliente.regime);
                      return (
                        <tr key={ob.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-mono-tabular text-slate-700 whitespace-nowrap">
                            {formatarCompetenciaBR(ob.competencia)}
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="font-medium text-slate-900">{ob.nome}</div>
                            {cat !== 'outras' && onAbrirAbaCategoria ? (
                              <button
                                type="button"
                                onClick={() => {
                                  const cid = fichaCliente.id;
                                  setFichaClienteId(null);
                                  onAbrirAbaCategoria(cat, cid);
                                }}
                                className="inline-flex items-center gap-1 text-[11px] text-blue-700 hover:underline cursor-pointer"
                              >
                                <span>{NOME_CATEGORIA_ABA[cat]}</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                {NOME_CATEGORIA_ABA[cat]}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 font-mono-tabular text-slate-700 whitespace-nowrap">
                            {formatarDataBR(ob.vencimentoAtual)}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <StatusObrigacaoControl
                              status={ob.status}
                              loading={atualizandoObId === ob.id}
                              onChange={(novoStatus) =>
                                handleStatusObrigacaoCliente(ob, novoStatus)
                              }
                            />
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap text-slate-600 font-mono-tabular">
                            {ob.status === 'enviado' && ob.dataConclusao
                              ? formatarDataHoraBR(ob.dataConclusao)
                              : ob.dataEnvio
                                ? formatarDataBR(ob.dataEnvio)
                                : '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setModalDocsObId(ob.id)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer ${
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
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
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
              )}
            </div>

            <div className="px-6 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setFichaClienteId(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Edição Unificado da Obrigação */}
      {editandoObrigacao && (
        <EditarObrigacaoModal
          obrigacao={editandoObrigacao}
          qtdDocumentos={(docsPorObrigacao.get(editandoObrigacao.id) || []).length}
          staff={staff}
          currentUser={currentUser}
          memberUids={memberUids}
          onClose={() => setEditandoObId(null)}
          onAbrirDocumentos={(id) => setModalDocsObId(id)}
        />
      )}

      {/* Modal de Documentos da Obrigação */}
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
