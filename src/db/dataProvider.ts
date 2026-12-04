import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import { members } from './schema.ts';
import { isSupabaseConfigured } from '../lib/supabase-admin.ts';
import type { PlanoSaneamentoTributario } from '../lib/fiscalEngine.ts';
import type {
  Cliente,
  ExtensaoDocumento,
  Feriado,
  MemberPrivate,
  Obrigacao,
  PapelUsuario,
  RegraObrigacao,
} from '../types.ts';
import * as cloudSqlRepo from './repository.ts';
import * as supabaseRepo from './supabaseRepository.ts';

export async function findActiveMember(params: {
  uid: string;
  email?: string;
}): Promise<MemberPrivate | null> {
  if (isSupabaseConfigured()) {
    return supabaseRepo.findActiveMemberSupabase(params);
  }
  let [m] = await db
    .select()
    .from(members)
    .where(eq(members.uid, params.uid))
    .limit(1);

  if (!m && params.email) {
    const emailLower = params.email.trim().toLowerCase();
    [m] = await db
      .select()
      .from(members)
      .where(eq(members.email, emailLower))
      .limit(1);
  }

  if (!m) return null;
  return {
    uid: m.uid,
    email: m.email,
    nome: m.nome,
    papel: m.papel,
    ativo: m.ativo,
    adminUids: m.adminUids,
  };
}

export function verificarOuProvisionarUsuario(params: {
  uid: string;
  email: string;
  displayName?: string;
}) {
  return isSupabaseConfigured()
    ? supabaseRepo.verificarOuProvisionarUsuarioSupabase(params)
    : cloudSqlRepo.verificarOuProvisionarUsuarioRepo(params);
}

export function carregarBootstrap(isAdmin: boolean) {
  return isSupabaseConfigured()
    ? supabaseRepo.carregarBootstrapSupabase(isAdmin)
    : cloudSqlRepo.carregarBootstrapRepo(isAdmin);
}

export function inicializarRegrasEFeriadosPadrao(
  uid: string,
  nomeUsuario: string,
  memberUids: string[]
) {
  return isSupabaseConfigured()
    ? supabaseRepo.inicializarRegrasEFeriadosPadraoSupabase(uid, nomeUsuario)
    : cloudSqlRepo.inicializarRegrasEFeriadosPadraoRepo(uid, nomeUsuario, memberUids);
}

export function sincronizarRegrasPadraoFaltantes(
  uid: string,
  nomeUsuario: string,
  memberUids: string[],
  isAdmin: boolean
) {
  return isSupabaseConfigured()
    ? supabaseRepo.sincronizarRegrasPadraoFaltantesSupabase(uid, nomeUsuario, isAdmin)
    : cloudSqlRepo.sincronizarRegrasPadraoFaltantesRepo(uid, nomeUsuario, memberUids, isAdmin);
}

export function salvarCliente(
  cliente: Omit<Cliente, 'id'> & { id?: string },
  autorUid: string,
  autorNome: string,
  isNovo: boolean
) {
  return isSupabaseConfigured()
    ? supabaseRepo.salvarClienteSupabase(cliente, autorUid, autorNome, isNovo)
    : cloudSqlRepo.salvarClienteRepo(cliente, autorUid, autorNome, isNovo);
}

export function importarClientesEmLote(
  lista: Array<Omit<Cliente, 'id'>>,
  autorUid: string,
  autorNome: string,
  memberUids: string[]
) {
  return isSupabaseConfigured()
    ? supabaseRepo.importarClientesEmLoteSupabase(lista, autorUid, autorNome)
    : cloudSqlRepo.importarClientesEmLoteRepo(lista, autorUid, autorNome, memberUids);
}

export function excluirCliente(
  clienteId: string,
  autorUid: string,
  autorNome: string,
  memberUids: string[]
) {
  return isSupabaseConfigured()
    ? supabaseRepo.excluirClienteSupabase(clienteId, autorUid, autorNome)
    : cloudSqlRepo.excluirClienteRepo(clienteId, autorUid, autorNome, memberUids);
}

export function gravarObrigacoesEmLote(
  novas: Array<{ id: string; data: Omit<Obrigacao, 'id'> }>,
  autorUid: string,
  autorNome: string,
  memberUids: string[],
  competenciaLabel: string
) {
  return isSupabaseConfigured()
    ? supabaseRepo.gravarObrigacoesEmLoteSupabase(novas, autorUid, autorNome, competenciaLabel)
    : cloudSqlRepo.gravarObrigacoesEmLoteRepo(
        novas,
        autorUid,
        autorNome,
        memberUids,
        competenciaLabel
      );
}

export function criarTarefaAvulsa(
  obrigacao: Omit<Obrigacao, 'id'>,
  autorUid: string,
  autorNome: string
) {
  return isSupabaseConfigured()
    ? supabaseRepo.criarTarefaAvulsaSupabase(obrigacao, autorUid, autorNome)
    : cloudSqlRepo.criarTarefaAvulsaRepo(obrigacao, autorUid, autorNome);
}

export function atualizarObrigacao(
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
  autorUid: string,
  autorNome: string,
  memberUids: string[]
) {
  return isSupabaseConfigured()
    ? supabaseRepo.atualizarObrigacaoSupabase(
        obrigacaoId,
        updates,
        resumoAuditoria,
        autorUid,
        autorNome
      )
    : cloudSqlRepo.atualizarObrigacaoRepo(
        obrigacaoId,
        updates,
        resumoAuditoria,
        autorUid,
        autorNome,
        memberUids
      );
}

export function excluirObrigacao(
  obrigacaoId: string,
  autorUid: string,
  autorNome: string,
  memberUids: string[]
) {
  return isSupabaseConfigured()
    ? supabaseRepo.excluirObrigacaoSupabase(obrigacaoId, autorUid, autorNome)
    : cloudSqlRepo.excluirObrigacaoRepo(obrigacaoId, autorUid, autorNome, memberUids);
}

export function executarSaneamentoTributario(params: {
  plano: PlanoSaneamentoTributario;
  autorUid: string;
  autorNome: string;
  memberUids: string[];
}) {
  return isSupabaseConfigured()
    ? supabaseRepo.executarSaneamentoTributarioSupabase(params)
    : cloudSqlRepo.executarSaneamentoTributarioRepo(params);
}

export function excluirObrigacoesDasLegadas(params: {
  autorUid: string;
  autorNome: string;
  memberUids: string[];
}) {
  return isSupabaseConfigured()
    ? supabaseRepo.excluirObrigacoesDasLegadasSupabase(params)
    : cloudSqlRepo.excluirObrigacoesDasLegadasRepo(params);
}

export function limparObrigacoesDmsNaoCadastradas(params: {
  autorUid: string;
  autorNome: string;
  memberUids: string[];
}) {
  return isSupabaseConfigured()
    ? supabaseRepo.limparObrigacoesDmsNaoCadastradasSupabase(params)
    : cloudSqlRepo.limparObrigacoesDmsNaoCadastradasRepo(params);
}

export function salvarRegra(
  regra: Omit<RegraObrigacao, 'id'> & { id?: string },
  autorUid: string,
  autorNome: string,
  isNovo: boolean
) {
  return isSupabaseConfigured()
    ? supabaseRepo.salvarRegraSupabase(regra, autorUid, autorNome, isNovo)
    : cloudSqlRepo.salvarRegraRepo(regra, autorUid, autorNome, isNovo);
}

export function excluirRegra(
  regraId: string,
  autorUid: string,
  autorNome: string,
  memberUids: string[]
) {
  return isSupabaseConfigured()
    ? supabaseRepo.excluirRegraSupabase(regraId, autorUid, autorNome)
    : cloudSqlRepo.excluirRegraRepo(regraId, autorUid, autorNome, memberUids);
}

export function salvarFeriado(
  feriado: Omit<Feriado, 'id'> & { id?: string },
  autorUid: string,
  autorNome: string,
  isNovo: boolean
) {
  return isSupabaseConfigured()
    ? supabaseRepo.salvarFeriadoSupabase(feriado, autorUid, autorNome, isNovo)
    : cloudSqlRepo.salvarFeriadoRepo(feriado, autorUid, autorNome, isNovo);
}

export function excluirFeriado(
  feriadoId: string,
  autorUid: string,
  autorNome: string,
  memberUids: string[]
) {
  return isSupabaseConfigured()
    ? supabaseRepo.excluirFeriadoSupabase(feriadoId, autorUid, autorNome)
    : cloudSqlRepo.excluirFeriadoRepo(feriadoId, autorUid, autorNome, memberUids);
}

export function criarConviteEquipe(params: {
  email: string;
  nome: string;
  papel: PapelUsuario;
  adminUids: string[];
  autorUid: string;
  autorNome: string;
  memberUids: string[];
}) {
  return isSupabaseConfigured()
    ? supabaseRepo.criarConviteEquipeSupabase(params)
    : cloudSqlRepo.criarConviteEquipeRepo(params);
}

export function removerConviteEquipe(
  inviteId: string,
  autorUid: string,
  autorNome: string,
  memberUids: string[]
) {
  return isSupabaseConfigured()
    ? supabaseRepo.removerConviteEquipeSupabase(inviteId, autorUid, autorNome)
    : cloudSqlRepo.removerConviteEquipeRepo(inviteId, autorUid, autorNome, memberUids);
}

export function sincronizarAcessoEquipe(params: { autorUid: string; autorNome: string }) {
  return isSupabaseConfigured()
    ? supabaseRepo.sincronizarAcessoEquipeSupabase(params)
    : cloudSqlRepo.sincronizarAcessoEquipeRepo(params);
}

export function alternarStatusMembro(
  membroUid: string,
  ativo: boolean,
  autorUid: string,
  autorNome: string,
  memberUids: string[]
) {
  return isSupabaseConfigured()
    ? supabaseRepo.alternarStatusMembroSupabase(membroUid, ativo, autorUid, autorNome)
    : cloudSqlRepo.alternarStatusMembroRepo(membroUid, ativo, autorUid, autorNome, memberUids);
}

export function uploadDocumento(params: {
  obrigacaoId: string;
  nomeArquivo: string;
  extensao: ExtensaoDocumento;
  mimeType: string;
  tamanhoBytes: number;
  conteudoBase64: string;
  autorUid: string;
  autorNome: string;
  memberUids: string[];
}) {
  return isSupabaseConfigured()
    ? supabaseRepo.uploadDocumentoSupabase(params)
    : cloudSqlRepo.uploadDocumentoRepo(params);
}

export function obterConteudoDocumento(documentoId: string) {
  return isSupabaseConfigured()
    ? supabaseRepo.obterConteudoDocumentoSupabase(documentoId)
    : cloudSqlRepo.obterConteudoDocumentoRepo(documentoId);
}

export function excluirDocumento(
  documentoId: string,
  autorUid: string,
  autorNome: string,
  memberUids: string[]
) {
  return isSupabaseConfigured()
    ? supabaseRepo.excluirDocumentoSupabase(documentoId, autorUid, autorNome)
    : cloudSqlRepo.excluirDocumentoRepo(documentoId, autorUid, autorNome, memberUids);
}

export function restaurarBackupJson(params: {
  payload: {
    clientes?: Cliente[];
    obrigacoes?: Obrigacao[];
    regras?: RegraObrigacao[];
    feriados?: Feriado[];
  };
  autorUid: string;
  autorNome: string;
  memberUids: string[];
}) {
  return isSupabaseConfigured()
    ? supabaseRepo.restaurarBackupJsonSupabase(params)
    : cloudSqlRepo.restaurarBackupJsonRepo(params);
}
