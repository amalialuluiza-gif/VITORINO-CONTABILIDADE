import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  Building2,
  Calculator,
  CalendarCheck2,
  CalendarCog,
  DatabaseBackup,
  FileSpreadsheet,
  FileText,
  Landmark,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Receipt,
  Shield,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginGate } from './components/LoginGate';
import { PainelObrigacoes } from './components/PainelObrigacoes';
import { GerarCompetencia } from './components/GerarCompetencia';
import { ClientesView } from './components/ClientesView';
import { RegrasFeriadosView } from './components/RegrasFeriadosView';
import { EquipeSegurancaView } from './components/EquipeSegurancaView';
import { BackupGuiaView } from './components/BackupGuiaView';
import { CategoriaObrigacoesView } from './components/CategoriaObrigacoesView';
import {
  CATEGORIAS_ABAS,
  classificarCategoriaObrigacao,
  clienteDeclaraDms,
  isObrigacaoDasGuiaSimples,
  isObrigacaoDms,
  normalizarRegimeCliente,
} from './lib/fiscalEngine';
import { REGRAS_PADRAO } from './lib/defaultRules';
import {
  SESSION_EXPIRED_EVENT_NAME,
  SYNC_EVENT_NAME,
  carregarBootstrapDados,
  encerrarSessao,
  excluirObrigacoesDasLegadas,
  inicializarRegrasEFeriadosPadrao,
  limparObrigacoesDmsNaoCadastradas,
  loginComEmailSenha,
  obterConfigAuth,
  registrarConvidadoLocal,
  reivindicarAdminLocal,
  sincronizarAcessoEquipe,
  sincronizarRegrasPadraoFaltantes,
  type AuthAttemptResult,
  type AuthMode,
} from './services/firestoreService';
import type {
  AuditoriaLog,
  CategoriaAba,
  Cliente,
  DocumentoObrigacao,
  Feriado,
  MemberPrivate,
  Obrigacao,
  OfficeInvite,
  RegraObrigacao,
  StaffMember,
} from './types';

type CategoriaTabId = Exclude<CategoriaAba, 'outras'>;
type AbaAtiva =
  | 'painel'
  | 'gerar'
  | 'clientes'
  | 'regras'
  | 'equipe'
  | 'backup'
  | CategoriaTabId;

const CATEGORIA_IDS: CategoriaTabId[] = [
  'simples_nacional',
  'dms',
  'folha_pagamento',
  'pis_cofins',
  'irpj_csll',
  'sped_icms',
  'efd_contribuicoes',
];

function isCategoriaTab(aba: AbaAtiva): aba is CategoriaTabId {
  return (CATEGORIA_IDS as string[]).includes(aba);
}

function AppContent() {
  const [authMode, setAuthMode] = useState<AuthMode>('supabase');
  const [needsFirstRunClaim, setNeedsFirstRunClaim] = useState(false);
  const [attemptEmail, setAttemptEmail] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [submittingAuth, setSubmittingAuth] = useState(false);
  const [gateMode, setGateMode] = useState<'unauthenticated' | 'checking' | 'unauthorized' | 'inactive' | 'ready'>('checking');
  const [authError, setAuthError] = useState<string | null>(null);
  const [currentMember, setCurrentMember] = useState<MemberPrivate | null>(null);

  const [aba, setAba] = useState<AbaAtiva>('painel');
  const [mobileMenu, setMobileMenu] = useState(false);

  // Contexto compartilhado entre Painel de Prazos, Abas de Categoria e Clientes
  const [filtroClienteGlobal, setFiltroClienteGlobal] = useState('todos');
  const [filtroCompetenciaGlobal, setFiltroCompetenciaGlobal] = useState('todas');
  const [clienteFocoId, setClienteFocoId] = useState<string | null>(null);

  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [invites, setInvites] = useState<OfficeInvite[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [obrigacoes, setObrigacoes] = useState<Obrigacao[]>([]);
  const [documentos, setDocumentos] = useState<DocumentoObrigacao[]>([]);
  const [regras, setRegras] = useState<RegraObrigacao[]>([]);
  const [feriados, setFeriados] = useState<Feriado[]>([]);
  const [auditoria, setAuditoria] = useState<AuditoriaLog[]>([]);
  const [regrasCarregadas, setRegrasCarregadas] = useState(false);

  const seededRef = useRef(false);
  const syncedMissingRulesRef = useRef(false);
  const cleanedDasObligRef = useRef(false);
  const cleaningDmsInFlightRef = useRef(false);
  const syncingAccessInFlightRef = useRef(false);
  const bootstrapSeqRef = useRef(0);

  const resetWorkspaceState = useCallback(() => {
    setCurrentMember(null);
    setStaff([]);
    setInvites([]);
    setClientes([]);
    setObrigacoes([]);
    setDocumentos([]);
    setRegras([]);
    setFeriados([]);
    setAuditoria([]);
    setRegrasCarregadas(false);
    seededRef.current = false;
    syncedMissingRulesRef.current = false;
    cleanedDasObligRef.current = false;
    bootstrapSeqRef.current += 1;
  }, []);

  const refreshAuthConfig = useCallback(async () => {
    try {
      const cfg = await obterConfigAuth();
      setAuthMode(cfg.authMode);
      setNeedsFirstRunClaim(cfg.needsFirstRunClaim);
    } catch (err) {
      console.error('Falha ao obter configuração de autenticação:', err);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      await refreshAuthConfig();
      if (!active) return;
      setGateMode('unauthenticated');
      setAuthReady(true);
    })();

    const handleSessionExpired = () => {
      encerrarSessao();
      resetWorkspaceState();
      setGateMode('unauthenticated');
      setAuthError('Sessão expirada. Entre novamente com seu e-mail e senha.');
      refreshAuthConfig();
    };

    window.addEventListener(SESSION_EXPIRED_EVENT_NAME, handleSessionExpired);
    return () => {
      active = false;
      window.removeEventListener(SESSION_EXPIRED_EVENT_NAME, handleSessionExpired);
    };
  }, [refreshAuthConfig, resetWorkspaceState]);

  const carregarWorkspace = useCallback(async () => {
    if (!authReady || gateMode !== 'ready' || !currentMember) return;
    const seq = ++bootstrapSeqRef.current;
    try {
      const data = await carregarBootstrapDados();
      if (seq !== bootstrapSeqRef.current) return;
      setStaff(data.staff);
      setInvites(data.invites);
      setClientes(data.clientes);
      setObrigacoes(data.obrigacoes);
      setDocumentos(data.documentos);
      setRegras(data.regras);
      setFeriados(data.feriados);
      setAuditoria(data.auditoria);
      setRegrasCarregadas(true);
    } catch (err) {
      console.error('Falha ao carregar dados do escritório:', err);
    }
  }, [authReady, gateMode, currentMember]);

  useEffect(() => {
    if (!authReady || gateMode !== 'ready' || !currentMember) return;

    carregarWorkspace();

    const handleSync = () => {
      carregarWorkspace();
    };
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        carregarWorkspace();
      }
    };

    window.addEventListener(SYNC_EVENT_NAME, handleSync);
    window.addEventListener('focus', handleVisibilityOrFocus);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        carregarWorkspace();
      }
    }, 30000);

    return () => {
      window.removeEventListener(SYNC_EVENT_NAME, handleSync);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.clearInterval(intervalId);
    };
  }, [authReady, gateMode, currentMember, carregarWorkspace]);

  const memberUids = useMemo(() => {
    const active = staff.filter((s) => s.ativo).map((s) => s.uid);
    if (currentMember) active.push(currentMember.uid);
    return Array.from(new Set(active)).slice(0, 10);
  }, [staff, currentMember]);

  // Seed inicial automático das regras da RFB e feriados nacionais na primeira abertura pelo Admin
  useEffect(() => {
    if (
      gateMode === 'ready' &&
      currentMember?.papel === 'admin' &&
      regrasCarregadas &&
      regras.length === 0 &&
      !seededRef.current
    ) {
      seededRef.current = true;
      inicializarRegrasEFeriadosPadrao(currentMember.uid, currentMember.nome, memberUids).catch(
        (err) => {
          seededRef.current = false;
          console.error('Falha ao inicializar regras e feriados padrão:', err);
        }
      );
    }
  }, [gateMode, currentMember, regrasCarregadas, regras.length, memberUids]);

  // Sincroniza regras padrão (unificação PGDAS-D/DAS, Lucro Real, DMS, SPED ICMS) em bases existentes
  useEffect(() => {
    if (
      gateMode === 'ready' &&
      currentMember &&
      regrasCarregadas &&
      regras.length > 0 &&
      !syncedMissingRulesRef.current
    ) {
      const isAdmin = currentMember.papel === 'admin';
      const codigosExistentes = new Set(regras.map((r) => r.codigo.toUpperCase()));
      const padraoPorCodigo = new Map(
        REGRAS_PADRAO.map((r) => [r.codigo.toUpperCase(), r])
      );
      const faltaRegra = REGRAS_PADRAO.some(
        (r) => !codigosExistentes.has(r.codigo.toUpperCase())
      );
      const temLegadaDasOuPgdas =
        isAdmin &&
        regras.some((r) => {
          const cod = r.codigo.toUpperCase();
          const nomeLower = (r.nome || '').trim().toLowerCase();
          return (
            cod === 'PGDAS_D' ||
            cod === 'DAS' ||
            nomeLower.includes('das (guia simples nacional)')
          );
        });
      const precisaAtualizarRegime =
        isAdmin &&
        regras.some((r) => {
          const padrao = padraoPorCodigo.get(r.codigo.toUpperCase());
          if (!padrao) return false;
          const setAtual = new Set(r.regimes);
          const setPadrao = new Set(padrao.regimes);
          if (setAtual.size !== setPadrao.size) return true;
          return padrao.regimes.some((reg) => !setAtual.has(reg));
        });

      if (!faltaRegra && !temLegadaDasOuPgdas && !precisaAtualizarRegime) {
        syncedMissingRulesRef.current = true;
        return;
      }
      syncedMissingRulesRef.current = true;
      sincronizarRegrasPadraoFaltantes(
        regras,
        currentMember.uid,
        currentMember.nome,
        memberUids,
        isAdmin
      ).catch((err) => {
        syncedMissingRulesRef.current = false;
        console.error('Falha ao sincronizar regras padrão:', err);
      });
    }
  }, [gateMode, currentMember, regrasCarregadas, regras, memberUids]);

  // Exclui automaticamente obrigações legadas "DAS (Guia Simples Nacional)" preservando anexos no PGDAS-D / DAS
  useEffect(() => {
    if (
      gateMode !== 'ready' ||
      currentMember?.papel !== 'admin' ||
      cleanedDasObligRef.current ||
      obrigacoes.length === 0
    ) {
      return;
    }
    const possuiDasLegada = obrigacoes.some((ob) => isObrigacaoDasGuiaSimples(ob));
    if (!possuiDasLegada) return;
    cleanedDasObligRef.current = true;
    excluirObrigacoesDasLegadas({
      clientes,
      obrigacoes,
      documentos,
      autorUid: currentMember.uid,
      autorNome: currentMember.nome,
      memberUids,
    }).catch((err) => {
      cleanedDasObligRef.current = false;
      console.error('Falha ao excluir obrigações DAS legadas:', err);
    });
  }, [gateMode, currentMember, clientes, obrigacoes, documentos, memberUids]);

  // Remove ou dispensa automaticamente obrigações DMS vinculadas a clientes que não declaram DMS
  useEffect(() => {
    if (
      gateMode !== 'ready' ||
      currentMember?.papel !== 'admin' ||
      cleaningDmsInFlightRef.current ||
      clientes.length === 0 ||
      obrigacoes.length === 0
    ) {
      return;
    }
    const clientesMap = new Map(clientes.map((c) => [c.id, c]));
    const docsPorOb = new Set(documentos.map((d) => d.obrigacaoId));
    const possuiDmsInvalida = obrigacoes.some((ob) => {
      if (!isObrigacaoDms(ob)) return false;
      const cli = clientesMap.get(ob.clienteId);
      if (!cli || clienteDeclaraDms(cli)) return false;
      const temHistorico =
        docsPorOb.has(ob.id) ||
        ob.status === 'enviado' ||
        ob.status === 'em_andamento' ||
        Boolean(ob.recibo?.trim()) ||
        Boolean(ob.observacao?.trim());
      if (temHistorico && ob.status === 'dispensado' && ob.categoriaAba === 'outras') {
        return false;
      }
      return true;
    });
    if (!possuiDmsInvalida) return;

    cleaningDmsInFlightRef.current = true;
    limparObrigacoesDmsNaoCadastradas({
      clientes,
      obrigacoes,
      documentos,
      autorUid: currentMember.uid,
      autorNome: currentMember.nome,
      memberUids,
    })
      .catch((err) => {
        console.error('Falha ao limpar obrigações DMS de clientes não declarantes:', err);
      })
      .finally(() => {
        cleaningDmsInFlightRef.current = false;
      });
  }, [gateMode, currentMember, clientes, obrigacoes, documentos, memberUids]);

  // Se Admin detectar colega recém-ativado fora dos memberUids, sincroniza automaticamente
  const precisaSincronizar = useMemo(() => {
    if (currentMember?.papel !== 'admin' || staff.length <= 1) return false;
    const ativos = staff.filter((s) => s.ativo).map((s) => s.uid);
    const faltaEmAlgum = (items: Array<{ memberUids: string[] }>) =>
      items.some((item) => {
        const set = new Set(item.memberUids);
        return ativos.some((id) => !set.has(id));
      });
    return (
      faltaEmAlgum(regras) ||
      faltaEmAlgum(clientes) ||
      faltaEmAlgum(obrigacoes) ||
      faltaEmAlgum(documentos)
    );
  }, [currentMember, staff, regras, clientes, obrigacoes, documentos]);

  useEffect(() => {
    if (precisaSincronizar && currentMember && !syncingAccessInFlightRef.current) {
      syncingAccessInFlightRef.current = true;
      sincronizarAcessoEquipe({
        staff,
        clientes,
        obrigacoes,
        documentos,
        regras,
        feriados,
        autorUid: currentMember.uid,
        autorNome: currentMember.nome,
      })
        .catch((err) => {
          console.error('Falha ao sincronizar acesso da equipe:', err);
        })
        .finally(() => {
          syncingAccessInFlightRef.current = false;
        });
    }
  }, [precisaSincronizar, currentMember, staff, clientes, obrigacoes, documentos, regras, feriados]);

  const resumoPorCategoria = useMemo(() => {
    const counts = new Map<CategoriaTabId, { pendentes: number; total: number }>();
    const clientesMap = new Map(clientes.map((c) => [c.id, c]));
    for (const id of CATEGORIA_IDS) counts.set(id, { pendentes: 0, total: 0 });
    for (const ob of obrigacoes) {
      const cli = clientesMap.get(ob.clienteId);
      const declaraDmsAtual = cli ? clienteDeclaraDms(cli) : false;
      const cat = classificarCategoriaObrigacao(ob, cli?.regime, declaraDmsAtual);
      if (cat === 'outras') continue;
      if (cat === 'dms' && !declaraDmsAtual) continue;
      const atual = counts.get(cat) || { pendentes: 0, total: 0 };
      atual.total += 1;
      if (ob.status === 'pendente' || ob.status === 'em_andamento') {
        atual.pendentes += 1;
      }
      counts.set(cat, atual);
    }
    return counts;
  }, [obrigacoes, clientes]);

  const aplicarResultadoAuth = (email: string, res: AuthAttemptResult) => {
    setAttemptEmail(email.trim().toLowerCase());
    if (res.status === 'autorizado' && res.member) {
      setCurrentMember(res.member);
      setNeedsFirstRunClaim(false);
      setGateMode('ready');
      setAuthError(null);
    } else if (res.status === 'nao_autorizado') {
      setCurrentMember(null);
      setGateMode('unauthorized');
      setAuthError(res.error || null);
    } else if (res.status === 'inativo') {
      setCurrentMember(null);
      setGateMode('inactive');
      setAuthError(res.error || null);
    } else {
      setCurrentMember(null);
      setGateMode('unauthenticated');
      setAuthError(res.error || 'Não foi possível validar e-mail e senha.');
    }
  };

  const handleLogin = async (email: string, password: string) => {
    setAuthError(null);
    setSubmittingAuth(true);
    try {
      const res = await loginComEmailSenha(email, password);
      aplicarResultadoAuth(email, res);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Falha na autenticação.');
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleClaimAdmin = async (email: string, nome: string, password: string) => {
    setAuthError(null);
    setSubmittingAuth(true);
    try {
      const res = await reivindicarAdminLocal(email, nome, password);
      aplicarResultadoAuth(email, res);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Falha ao configurar administrador.');
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleRegisterInvited = async (email: string, password: string) => {
    setAuthError(null);
    setSubmittingAuth(true);
    try {
      const res = await registrarConvidadoLocal(email, password);
      aplicarResultadoAuth(email, res);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Falha ao ativar convite.');
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleLogout = async () => {
    encerrarSessao();
    resetWorkspaceState();
    setAttemptEmail(null);
    setAuthError(null);
    setGateMode('unauthenticated');
    await refreshAuthConfig();
  };

  const abrirFichaCliente = (clienteId: string) => {
    setClienteFocoId(clienteId);
    setAba('clientes');
  };

  const abrirAbaCategoria = (cat: CategoriaTabId, clienteId?: string) => {
    if (clienteId) {
      setFiltroClienteGlobal(clienteId);
    } else if (filtroClienteGlobal !== 'todos') {
      const cliAtual = clientes.find((c) => c.id === filtroClienteGlobal);
      if (cat === 'dms' && !clienteDeclaraDms(cliAtual)) {
        setFiltroClienteGlobal('todos');
      } else if (
        cat === 'simples_nacional' &&
        normalizarRegimeCliente(cliAtual?.regime) !== 'simples_nacional'
      ) {
        setFiltroClienteGlobal('todos');
      }
    }
    setAba(cat);
  };

  const handleCompetenciaGerada = (competencia: string) => {
    setFiltroCompetenciaGlobal(competencia);
    setFiltroClienteGlobal('todos');
  };

  if (gateMode !== 'ready' || !currentMember) {
    return (
      <LoginGate
        mode={gateMode === 'ready' ? 'checking' : gateMode}
        authMode={authMode}
        needsFirstRunClaim={needsFirstRunClaim}
        attemptEmail={attemptEmail}
        errorMsg={authError}
        submitting={submittingAuth}
        onLogin={handleLogin}
        onClaimAdmin={handleClaimAdmin}
        onRegisterInvited={handleRegisterInvited}
        onLogout={handleLogout}
      />
    );
  }

  const navItems: Array<{ id: AbaAtiva; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'painel', label: 'Painel de Prazos', icon: LayoutDashboard },
    { id: 'gerar', label: 'Gerar Competência', icon: CalendarCheck2 },
    { id: 'clientes', label: 'Clientes', icon: Building2 },
    { id: 'regras', label: 'Regras e Feriados', icon: CalendarCog },
    { id: 'equipe', label: 'Equipe e Segurança', icon: Users },
    { id: 'backup', label: 'Backup e Guia', icon: DatabaseBackup },
  ];

  const categoriaIcons: Record<CategoriaTabId, typeof LayoutDashboard> = {
    simples_nacional: Calculator,
    dms: FileText,
    folha_pagamento: Briefcase,
    pis_cofins: Receipt,
    irpj_csll: Landmark,
    sped_icms: Layers,
    efd_contribuicoes: FileSpreadsheet,
  };

  const categoriaItems = CATEGORIAS_ABAS.map((cat) => {
    const resumo = resumoPorCategoria.get(cat.id) || { pendentes: 0, total: 0 };
    return {
      id: cat.id as AbaAtiva,
      label: cat.label,
      icon: categoriaIcons[cat.id],
      pendentes: resumo.pendentes,
      total: resumo.total,
    };
  });

  const abaAtualLabel =
    navItems.find((n) => n.id === aba)?.label ||
    categoriaItems.find((c) => c.id === aba)?.label ||
    '';

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:flex-col w-64 bg-white border-r border-slate-200 shrink-0">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-200">
          <ShieldCheck className="w-5 h-5 text-blue-700 shrink-0" />
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            ContábilPrazo
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-5 overflow-y-auto">
          <div className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = aba === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setAba(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="whitespace-nowrap truncate">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-slate-200 space-y-1">
            <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Obrigações por Tipo
            </div>
            {categoriaItems.map((item) => {
              const Icon = item.icon;
              const active = aba === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setAba(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="whitespace-nowrap truncate">{item.label}</span>
                  </span>
                  {item.total > 0 && (
                    <span
                      title={`${item.pendentes} pendentes de ${item.total} obrigações`}
                      className={`text-xs font-mono-tabular shrink-0 ${
                        active ? 'text-slate-300' : 'text-slate-400'
                      }`}
                    >
                      {item.pendentes}/{item.total}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2 text-xs text-slate-500">
          <div className="flex items-center gap-1.5 text-slate-700 font-medium">
            <Shield className="w-3.5 h-3.5 text-blue-700" />
            <span>LGPD · Sem senhas/certificados</span>
          </div>
          <div>Fuso: America/Sao_Paulo</div>
        </div>
      </aside>

      {/* Drawer Mobile */}
      {mobileMenu && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileMenu(false)} />
          <aside className="relative w-64 max-w-[80vw] bg-white h-full border-r border-slate-200 flex flex-col">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="text-base font-bold text-slate-900">ContábilPrazo</span>
              <button
                type="button"
                onClick={() => setMobileMenu(false)}
                className="p-1.5 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-4 overflow-y-auto">
              <div className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = aba === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setAba(item.id);
                        setMobileMenu(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-lg ${
                        active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="pt-3 border-t border-slate-200 space-y-1">
                <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Obrigações por Tipo
                </div>
                {categoriaItems.map((item) => {
                  const Icon = item.icon;
                  const active = aba === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setAba(item.id);
                        setMobileMenu(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm font-medium rounded-lg ${
                        active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.total > 0 && (
                        <span
                          title={`${item.pendentes} pendentes de ${item.total} obrigações`}
                          className={`text-xs font-mono-tabular ${
                            active ? 'text-slate-300' : 'text-slate-400'
                          }`}
                        >
                          {item.pendentes}/{item.total}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </nav>
          </aside>
        </div>
      )}

      {/* Área Principal */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenu(true)}
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 rounded-lg"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-semibold text-slate-900 truncate">
              Escritório / {abaAtualLabel}
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="hidden sm:block text-right">
              <div className="text-xs font-semibold text-slate-900">{currentMember.nome}</div>
              <div className="text-[11px] text-slate-500">
                {currentMember.papel === 'admin' ? 'Administrador' : 'Colaborador'}
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sair
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {aba === 'painel' && (
            <PainelObrigacoes
              obrigacoes={obrigacoes}
              documentos={documentos}
              clientes={clientes}
              regras={regras}
              feriados={feriados}
              staff={staff}
              currentUser={currentMember}
              memberUids={memberUids}
              filtroCliente={filtroClienteGlobal}
              onChangeFiltroCliente={setFiltroClienteGlobal}
              filtroCompetencia={filtroCompetenciaGlobal}
              onChangeFiltroCompetencia={setFiltroCompetenciaGlobal}
              onNavigateGerar={() => setAba('gerar')}
              onGerado={handleCompetenciaGerada}
              onAbrirAbaCategoria={abrirAbaCategoria}
              onAbrirFichaCliente={abrirFichaCliente}
            />
          )}

          {isCategoriaTab(aba) && (
            <CategoriaObrigacoesView
              key={aba}
              categoriaId={aba}
              obrigacoes={obrigacoes}
              documentos={documentos}
              clientes={clientes}
              regras={regras}
              feriados={feriados}
              staff={staff}
              currentUser={currentMember}
              memberUids={memberUids}
              filtroCliente={filtroClienteGlobal}
              onChangeFiltroCliente={setFiltroClienteGlobal}
              filtroCompetencia={filtroCompetenciaGlobal}
              onChangeFiltroCompetencia={setFiltroCompetenciaGlobal}
              onAbrirFichaCliente={abrirFichaCliente}
              onNavigateClientes={() => setAba('clientes')}
              onNavigateGerar={() => setAba('gerar')}
            />
          )}

          {aba === 'gerar' && (
            <GerarCompetencia
              clientes={clientes}
              regras={regras}
              feriados={feriados}
              obrigacoes={obrigacoes}
              currentUser={currentMember}
              memberUids={memberUids}
              onConcluido={() => setAba('painel')}
              onGerado={handleCompetenciaGerada}
              onAbrirAbaCategoria={(cat) => abrirAbaCategoria(cat)}
            />
          )}

          {aba === 'clientes' && (
            <ClientesView
              clientes={clientes}
              obrigacoes={obrigacoes}
              documentos={documentos}
              regras={regras}
              feriados={feriados}
              staff={staff}
              currentUser={currentMember}
              memberUids={memberUids}
              clienteFocoId={clienteFocoId}
              onClearClienteFoco={() => setClienteFocoId(null)}
              onAbrirAbaCategoria={abrirAbaCategoria}
            />
          )}

          {aba === 'regras' && (
            <RegrasFeriadosView
              regras={regras}
              feriados={feriados}
              currentUser={currentMember}
              memberUids={memberUids}
            />
          )}

          {aba === 'equipe' && (
            <EquipeSegurancaView
              currentUser={currentMember}
              staff={staff}
              invites={invites}
              auditoria={auditoria}
              clientes={clientes}
              obrigacoes={obrigacoes}
              documentos={documentos}
              regras={regras}
              feriados={feriados}
              memberUids={memberUids}
            />
          )}

          {aba === 'backup' && (
            <BackupGuiaView
              clientes={clientes}
              obrigacoes={obrigacoes}
              regras={regras}
              feriados={feriados}
              currentUser={currentMember}
              memberUids={memberUids}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
