import {
  clearSessionTokens,
  getAccessToken,
  getRefreshToken,
  setSessionTokens,
} from '../lib/authSession';
import type { PlanoSaneamentoTributario } from '../lib/fiscalEngine';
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

export const BOOTSTRAP_ADMIN_EMAIL = 'amalialuluiza@gmail.com';
export const SYNC_EVENT_NAME = 'contabilprazo:sync';
export const SESSION_EXPIRED_EVENT_NAME = 'contabilprazo:session-expired';

export type AuthMode = 'supabase' | 'local';

export interface AuthConfig {
  authMode: AuthMode;
  needsFirstRunClaim: boolean;
}

export interface AuthAttemptResult {
  status: 'autorizado' | 'nao_autorizado' | 'inativo' | 'convite_pendente' | 'erro';
  member?: MemberPrivate;
  error?: string;
}

export function gerarEmailKey(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}

export function gerarIdSeguro(prefixo: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `${prefixo}_${Date.now().toString(36)}_${rand}`;
}

export function notifyWorkspaceSync(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SYNC_EVENT_NAME));
  }
}

function notifySessionExpired(): void {
  clearSessionTokens();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT_NAME));
  }
}

let refreshInFlight: Promise<string | null> | null = null;

async function tryRefreshAccessToken(): Promise<string | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;

  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const res = await fetch('/api/auth/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { accessToken?: string; refreshToken?: string | null };
        if (!data?.accessToken) return null;
        setSessionTokens(data.accessToken, data.refreshToken ?? refreshToken);
        return data.accessToken;
      } catch {
        return null;
      } finally {
        refreshInFlight = null;
      }
    })();
  }

  return refreshInFlight;
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {},
  _retried = false
): Promise<T> {
  const token = getAccessToken();
  if (!token) {
    notifySessionExpired();
    throw new Error('Sessão não autenticada. Entre com e-mail e senha.');
  }

  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (response.status === 401 && !_retried) {
    const newToken = await tryRefreshAccessToken();
    if (newToken) {
      return apiFetch<T>(url, options, true);
    }
    notifySessionExpired();
    throw new Error('Sessão expirada. Entre novamente.');
  }

  if (!response.ok) {
    let errorMessage = `Erro na requisição (${response.status}).`;
    try {
      const payload = (await response.json()) as { error?: string };
      if (payload?.error) errorMessage = payload.error;
    } catch {
      // ignore non-JSON error bodies
    }
    throw new Error(errorMessage);
  }

  return (await response.json()) as T;
}

export interface BootstrapWorkspaceData {
  staff: StaffMember[];
  invites: OfficeInvite[];
  clientes: Cliente[];
  obrigacoes: Obrigacao[];
  documentos: DocumentoObrigacao[];
  regras: RegraObrigacao[];
  feriados: Feriado[];
  auditoria: AuditoriaLog[];
}

export async function obterConfigAuth(): Promise<AuthConfig> {
  const response = await fetch('/api/auth/config');
  if (!response.ok) {
    throw new Error('Falha ao consultar configuração de autenticação.');
  }
  return (await response.json()) as AuthConfig;
}

async function postAuthEndpoint(
  endpoint: string,
  body: Record<string, unknown>
): Promise<AuthAttemptResult> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  let data: {
    status?: 'autorizado' | 'nao_autorizado' | 'inativo' | 'convite_pendente';
    accessToken?: string;
    refreshToken?: string | null;
    member?: MemberPrivate;
    error?: string;
  } = {};

  try {
    data = await response.json();
  } catch {
    // ignore non-JSON payload
  }

  if (response.ok && data.status === 'autorizado' && data.accessToken && data.member) {
    setSessionTokens(data.accessToken, data.refreshToken || null);
    return {
      status: 'autorizado',
      member: data.member,
    };
  }

  if (data.status === 'nao_autorizado' || data.status === 'inativo' || data.status === 'convite_pendente') {
    return {
      status: data.status,
      error: data.error,
    };
  }

  return {
    status: 'erro',
    error: data.error || 'Não foi possível concluir a autenticação.',
  };
}

export async function loginComEmailSenha(
  email: string,
  password: string
): Promise<AuthAttemptResult> {
  return postAuthEndpoint('/api/auth/login', { email, password });
}

export async function reivindicarAdminLocal(
  email: string,
  nome: string,
  password: string
): Promise<AuthAttemptResult> {
  return postAuthEndpoint('/api/auth/claim-admin', { email, nome, password });
}

export async function registrarConvidadoLocal(
  email: string,
  password: string
): Promise<AuthAttemptResult> {
  return postAuthEndpoint('/api/auth/register-invited', { email, password });
}

export function encerrarSessao(): void {
  clearSessionTokens();
}

export async function carregarBootstrapDados(): Promise<BootstrapWorkspaceData> {
  return apiFetch<BootstrapWorkspaceData>('/api/bootstrap');
}

export async function inicializarRegrasEFeriadosPadrao(
  _uid: string,
  _nomeUsuario: string,
  memberUids: string[]
): Promise<void> {
  await apiFetch('/api/regras/seed', {
    method: 'POST',
    body: JSON.stringify({ memberUids }),
  });
  notifyWorkspaceSync();
}

export async function sincronizarRegrasPadraoFaltantes(
  _regrasExistentes: RegraObrigacao[],
  _uid: string,
  _nomeUsuario: string,
  memberUids: string[],
  _isAdmin = false
): Promise<number> {
  const res = await apiFetch<{ count: number }>('/api/regras/sync-default', {
    method: 'POST',
    body: JSON.stringify({ memberUids }),
  });
  if (res.count > 0) {
    notifyWorkspaceSync();
  }
  return res.count;
}

export async function salvarCliente(
  cliente: Omit<Cliente, 'id'> & { id?: string },
  _autorUid: string,
  _autorNome: string,
  isNovo: boolean
): Promise<string> {
  const res = await apiFetch<{ id: string }>('/api/clientes', {
    method: 'POST',
    body: JSON.stringify({ cliente, isNovo }),
  });
  notifyWorkspaceSync();
  return res.id;
}

export async function importarClientesEmLote(
  clientes: Array<Omit<Cliente, 'id'>>,
  _autorUid: string,
  _autorNome: string,
  memberUids: string[]
): Promise<number> {
  const res = await apiFetch<{ total: number }>('/api/clientes/batch', {
    method: 'POST',
    body: JSON.stringify({ clientes, memberUids }),
  });
  notifyWorkspaceSync();
  return res.total;
}

export async function excluirCliente(
  cliente: Cliente,
  _autorUid: string,
  _autorNome: string,
  _memberUids: string[]
): Promise<void> {
  await apiFetch(`/api/clientes/${encodeURIComponent(cliente.id)}`, {
    method: 'DELETE',
  });
  notifyWorkspaceSync();
}

export async function gravarObrigacoesEmLote(
  novas: Array<{ id: string; data: Omit<Obrigacao, 'id'> }>,
  _autorUid: string,
  _autorNome: string,
  memberUids: string[],
  competenciaLabel: string
): Promise<number> {
  const res = await apiFetch<{ total: number }>('/api/obrigacoes/batch', {
    method: 'POST',
    body: JSON.stringify({ novas, memberUids, competenciaLabel }),
  });
  if (res.total > 0) {
    notifyWorkspaceSync();
  }
  return res.total;
}

export async function criarTarefaAvulsa(
  obrigacao: Omit<Obrigacao, 'id'>,
  _autorUid: string,
  _autorNome: string
): Promise<string> {
  const res = await apiFetch<{ id: string }>('/api/obrigacoes/avulsa', {
    method: 'POST',
    body: JSON.stringify({ obrigacao }),
  });
  notifyWorkspaceSync();
  return res.id;
}

export async function atualizarObrigacao(
  obrigacaoId: string,
  updates: Partial<
    Pick<
      Obrigacao,
      | 'status'
      | 'dataEnvio'
      | 'recibo'
      | 'observacao'
      | 'categoriaAba'
      | 'vencimentoAtual'
      | 'vencimentoEditadoManual'
      | 'responsavelId'
      | 'responsavelNome'
    >
  >,
  resumoAuditoria: string,
  _autorUid: string,
  _autorNome: string,
  memberUids: string[]
): Promise<void> {
  await apiFetch(`/api/obrigacoes/${encodeURIComponent(obrigacaoId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ updates, resumoAuditoria, memberUids }),
  });
  notifyWorkspaceSync();
}

export async function excluirObrigacao(
  ob: Obrigacao,
  _autorUid: string,
  _autorNome: string,
  _memberUids: string[]
): Promise<void> {
  await apiFetch(`/api/obrigacoes/${encodeURIComponent(ob.id)}`, {
    method: 'DELETE',
  });
  notifyWorkspaceSync();
}

export async function executarSaneamentoTributario(params: {
  plano: PlanoSaneamentoTributario;
  autorUid: string;
  autorNome: string;
  memberUids: string[];
}): Promise<{
  consolidadas: number;
  removidas: number;
  dispensadas: number;
  atualizadasRegime: number;
  documentosPreservados: number;
}> {
  const res = await apiFetch<{
    consolidadas: number;
    removidas: number;
    dispensadas: number;
    atualizadasRegime: number;
    documentosPreservados: number;
  }>('/api/obrigacoes/saneamento', {
    method: 'POST',
    body: JSON.stringify({
      plano: params.plano,
      memberUids: params.memberUids,
    }),
  });
  notifyWorkspaceSync();
  return res;
}

export async function excluirObrigacoesDasLegadas(params: {
  clientes: Cliente[];
  obrigacoes: Obrigacao[];
  documentos: DocumentoObrigacao[];
  autorUid: string;
  autorNome: string;
  memberUids: string[];
}): Promise<number> {
  const res = await apiFetch<{ tratadas: number }>('/api/obrigacoes/cleanup-das', {
    method: 'POST',
    body: JSON.stringify({ memberUids: params.memberUids }),
  });
  if (res.tratadas > 0) {
    notifyWorkspaceSync();
  }
  return res.tratadas;
}

export async function limparObrigacoesDmsNaoCadastradas(params: {
  clientes: Cliente[];
  obrigacoes: Obrigacao[];
  documentos: DocumentoObrigacao[];
  autorUid: string;
  autorNome: string;
  memberUids: string[];
}): Promise<number> {
  const res = await apiFetch<{ tratadas: number }>('/api/obrigacoes/cleanup-dms', {
    method: 'POST',
    body: JSON.stringify({ memberUids: params.memberUids }),
  });
  if (res.tratadas > 0) {
    notifyWorkspaceSync();
  }
  return res.tratadas;
}

export async function salvarRegra(
  regra: Omit<RegraObrigacao, 'id'> & { id?: string },
  _autorUid: string,
  _autorNome: string,
  isNovo: boolean
): Promise<void> {
  await apiFetch('/api/regras', {
    method: 'POST',
    body: JSON.stringify({ regra, isNovo }),
  });
  notifyWorkspaceSync();
}

export async function excluirRegra(
  regra: RegraObrigacao,
  _autorUid: string,
  _autorNome: string,
  _memberUids: string[]
): Promise<void> {
  await apiFetch(`/api/regras/${encodeURIComponent(regra.id)}`, {
    method: 'DELETE',
  });
  notifyWorkspaceSync();
}

export async function salvarFeriado(
  feriado: Omit<Feriado, 'id'> & { id?: string },
  _autorUid: string,
  _autorNome: string,
  isNovo: boolean
): Promise<void> {
  await apiFetch('/api/feriados', {
    method: 'POST',
    body: JSON.stringify({ feriado, isNovo }),
  });
  notifyWorkspaceSync();
}

export async function excluirFeriado(
  feriado: Feriado,
  _autorUid: string,
  _autorNome: string,
  _memberUids: string[]
): Promise<void> {
  await apiFetch(`/api/feriados/${encodeURIComponent(feriado.id)}`, {
    method: 'DELETE',
  });
  notifyWorkspaceSync();
}

export async function criarConviteEquipe(params: {
  email: string;
  nome: string;
  papel: PapelUsuario;
  adminUids: string[];
  autorUid: string;
  autorNome: string;
  memberUids: string[];
}): Promise<void> {
  await apiFetch('/api/invites', {
    method: 'POST',
    body: JSON.stringify({
      email: params.email,
      nome: params.nome,
      papel: params.papel,
      adminUids: params.adminUids,
      memberUids: params.memberUids,
    }),
  });
  notifyWorkspaceSync();
}

export async function removerConviteEquipe(
  inviteId: string,
  _autorUid: string,
  _autorNome: string,
  _memberUids: string[]
): Promise<void> {
  await apiFetch(`/api/invites/${encodeURIComponent(inviteId)}`, {
    method: 'DELETE',
  });
  notifyWorkspaceSync();
}

export async function sincronizarAcessoEquipe(_params: {
  staff: StaffMember[];
  clientes: Cliente[];
  obrigacoes: Obrigacao[];
  documentos?: DocumentoObrigacao[];
  regras: RegraObrigacao[];
  feriados: Feriado[];
  autorUid: string;
  autorNome: string;
}): Promise<number> {
  const res = await apiFetch<{ count: number }>('/api/equipe/sync', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  notifyWorkspaceSync();
  return res.count;
}

export async function alternarStatusMembro(
  membro: StaffMember,
  ativo: boolean,
  _autorUid: string,
  _autorNome: string,
  memberUids: string[]
): Promise<void> {
  await apiFetch(`/api/staff/${encodeURIComponent(membro.uid)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ ativo, memberUids }),
  });
  notifyWorkspaceSync();
}

export async function restaurarBackupJson(params: {
  payload: {
    clientes?: Cliente[];
    obrigacoes?: Obrigacao[];
    regras?: RegraObrigacao[];
    feriados?: Feriado[];
  };
  autorUid: string;
  autorNome: string;
  memberUids: string[];
}): Promise<{ clientes: number; obrigacoes: number; regras: number; feriados: number }> {
  const res = await apiFetch<{
    clientes: number;
    obrigacoes: number;
    regras: number;
    feriados: number;
  }>('/api/backup/restore', {
    method: 'POST',
    body: JSON.stringify({
      payload: params.payload,
      memberUids: params.memberUids,
    }),
  });
  notifyWorkspaceSync();
  return res;
}
