import type { User } from 'firebase/auth';
import { getAuthToken } from '../firebase';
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

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = await getAuthToken();
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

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

export async function carregarBootstrapDados(): Promise<BootstrapWorkspaceData> {
  return apiFetch<BootstrapWorkspaceData>('/api/bootstrap');
}

export async function verificarOuProvisionarUsuario(_user: User): Promise<{
  status: 'autorizado' | 'nao_autorizado' | 'inativo';
  member?: MemberPrivate;
}> {
  return apiFetch<{
    status: 'autorizado' | 'nao_autorizado' | 'inativo';
    member?: MemberPrivate;
  }>('/api/auth/session', {
    method: 'POST',
    body: JSON.stringify({}),
  });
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
