import { desc, eq, inArray, isNotNull } from 'drizzle-orm';
import { db } from './index.ts';
import { hashPassword, verifyPassword } from '../lib/passwordAuth.ts';
import {
  auditoria,
  clientes,
  feriados,
  members,
  obrigacaoDocumentoArquivos,
  obrigacaoDocumentos,
  obrigacoes,
  officeInvites,
  regrasObrigacoes,
  staffDirectory,
} from './schema.ts';
import { FERIADOS_PADRAO, REGRAS_PADRAO } from '../lib/defaultRules.ts';
import {
  agoraIsoSaoPaulo,
  classificarCategoriaObrigacao,
  clienteDeclaraDms,
  formatarRegimeBR,
  gerarIdDeterministicoObrigacao,
  hojeSaoPaulo,
  isObrigacaoDasGuiaSimples,
  isObrigacaoDms,
  normalizarRegimeCliente,
  type PlanoSaneamentoTributario,
} from '../lib/fiscalEngine.ts';
import type {
  AuditoriaLog,
  Cliente,
  DocumentoObrigacao,
  ExtensaoDocumento,
  Feriado,
  MemberPrivate,
  Obrigacao,
  OfficeInvite,
  PapelUsuario,
  RegraObrigacao,
  StaffMember,
} from '../types.ts';

export const BOOTSTRAP_ADMIN_EMAIL = 'amalialuluiza@gmail.com';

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

function safeName(nome: string | undefined, fallback = 'Usuário Contábil'): string {
  const trimmed = (nome || '').trim();
  return trimmed.length >= 2 ? trimmed.slice(0, 120) : fallback;
}

type DbOrTx = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete'>;

async function insertAuditoria(
  executor: DbOrTx,
  params: {
    entidade: AuditoriaLog['entidade'];
    entidadeId: string;
    acao: string;
    resumo: string;
    autorUid: string;
    autorNome: string;
    memberUids: string[];
  }
): Promise<void> {
  const id = gerarIdSeguro('log');
  await executor.insert(auditoria).values({
    id,
    entidade: params.entidade,
    entidadeId: params.entidadeId.slice(0, 128),
    acao: params.acao.slice(0, 80),
    resumo: params.resumo.slice(0, 300),
    autorUid: params.autorUid,
    autorNome: safeName(params.autorNome),
    memberUids: Array.from(new Set([params.autorUid, ...(params.memberUids || [])])).slice(0, 10),
  });
}

export async function verificarOuProvisionarUsuarioRepo(params: {
  uid: string;
  email: string;
  displayName?: string;
}): Promise<{
  status: 'autorizado' | 'nao_autorizado' | 'inativo';
  member?: MemberPrivate;
}> {
  const emailLower = params.email.trim().toLowerCase();
  const { uid } = params;

  try {
    let [existing] = await db
      .select()
      .from(members)
      .where(eq(members.uid, uid))
      .limit(1);

    if (!existing) {
      [existing] = await db
        .select()
        .from(members)
        .where(eq(members.email, emailLower))
        .limit(1);
    }

    if (existing) {
      const member: MemberPrivate = {
        uid: existing.uid,
        email: existing.email,
        nome: existing.nome,
        papel: existing.papel,
        ativo: existing.ativo,
        adminUids: existing.adminUids,
      };
      return {
        status: existing.ativo ? 'autorizado' : 'inativo',
        member,
      };
    }

    const isBootstrap = emailLower === BOOTSTRAP_ADMIN_EMAIL;
    let papel: PapelUsuario | null = null;
    let adminUids: string[] = [uid];
    let nomePadrao = (params.displayName || emailLower.split('@')[0] || 'Usuário')
      .trim()
      .slice(0, 120);

    if (isBootstrap) {
      papel = 'admin';
      adminUids = [uid];
    } else {
      const [invite] = await db
        .select()
        .from(officeInvites)
        .where(eq(officeInvites.email, emailLower))
        .limit(1);

      if (invite && invite.ativo && invite.email.toLowerCase() === emailLower) {
        papel = invite.papel;
        adminUids = invite.adminUids.length > 0 ? invite.adminUids : [uid];
        nomePadrao = invite.nome || nomePadrao;
      } else {
        const existingMembers = await db.select({ uid: members.uid }).from(members).limit(1);
        if (existingMembers.length === 0) {
          papel = 'admin';
          adminUids = [uid];
        }
      }
    }

    if (!papel) {
      return { status: 'nao_autorizado' };
    }

    const newMember: MemberPrivate = {
      uid,
      email: emailLower,
      nome: safeName(nomePadrao),
      papel,
      ativo: true,
      adminUids,
    };

    const memberUidsForDirectory = Array.from(new Set([...adminUids, uid])).slice(0, 10);

    await db.transaction(async (tx) => {
      await tx
        .insert(members)
        .values({
          uid: newMember.uid,
          email: newMember.email,
          nome: newMember.nome,
          papel: newMember.papel,
          ativo: newMember.ativo,
          adminUids: newMember.adminUids,
        })
        .onConflictDoNothing({ target: members.uid });

      await tx
        .insert(staffDirectory)
        .values({
          uid: newMember.uid,
          nome: newMember.nome,
          papel: newMember.papel,
          ativo: true,
          memberUids: memberUidsForDirectory,
        })
        .onConflictDoNothing({ target: staffDirectory.uid });
    });

    return { status: 'autorizado', member: newMember };
  } catch (error) {
    console.error('Database error in verificarOuProvisionarUsuarioRepo:', error);
    throw new Error('Database error: failed to provision or verify user session', { cause: error });
  }
}

export async function needsLocalAdminClaimRepo(): Promise<boolean> {
  try {
    const existingWithPassword = await db
      .select({ uid: members.uid })
      .from(members)
      .where(isNotNull(members.passwordHash))
      .limit(1);
    return existingWithPassword.length === 0;
  } catch (error) {
    console.error('Database error in needsLocalAdminClaimRepo:', error);
    throw new Error('Database error: failed to check admin setup state', { cause: error });
  }
}

export async function claimLocalAdminRepo(params: {
  email: string;
  nome: string;
  password: string;
}): Promise<MemberPrivate> {
  const emailLower = params.email.trim().toLowerCase();
  const pwHash = await hashPassword(params.password);

  try {
    return await db.transaction(async (tx) => {
      const existingWithPassword = await tx
        .select({ uid: members.uid })
        .from(members)
        .where(isNotNull(members.passwordHash))
        .limit(1);

      if (existingWithPassword.length > 0) {
        throw new Error('A senha inicial do administrador já foi configurada.');
      }

      const [existingByEmail] = await tx
        .select()
        .from(members)
        .where(eq(members.email, emailLower))
        .limit(1);

      const uid = existingByEmail?.uid || gerarIdSeguro('usr');
      const finalNome = safeName(params.nome || existingByEmail?.nome, emailLower.split('@')[0]);

      if (existingByEmail) {
        await tx
          .update(members)
          .set({
            nome: finalNome,
            papel: 'admin',
            ativo: true,
            passwordHash: pwHash,
            updatedAt: new Date(),
          })
          .where(eq(members.uid, uid));

        await tx
          .insert(staffDirectory)
          .values({
            uid,
            nome: finalNome,
            papel: 'admin',
            ativo: true,
            memberUids: [uid],
          })
          .onConflictDoUpdate({
            target: staffDirectory.uid,
            set: { nome: finalNome, papel: 'admin', ativo: true, updatedAt: new Date() },
          });
      } else {
        await tx.insert(members).values({
          uid,
          email: emailLower,
          nome: finalNome,
          papel: 'admin',
          ativo: true,
          passwordHash: pwHash,
          adminUids: [uid],
        });

        await tx.insert(staffDirectory).values({
          uid,
          nome: finalNome,
          papel: 'admin',
          ativo: true,
          memberUids: [uid],
        });
      }

      return {
        uid,
        email: emailLower,
        nome: finalNome,
        papel: 'admin',
        ativo: true,
        adminUids: [uid],
      };
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('já foi configurada')) {
      throw error;
    }
    console.error('Database error in claimLocalAdminRepo:', error);
    throw new Error('Database error: failed to claim initial admin account', { cause: error });
  }
}

export async function loginLocalWithPasswordRepo(params: {
  email: string;
  password: string;
}): Promise<{
  status: 'autorizado' | 'inativo' | 'invalido' | 'convite_pendente';
  member?: MemberPrivate;
}> {
  const emailLower = params.email.trim().toLowerCase();

  try {
    const [existing] = await db
      .select()
      .from(members)
      .where(eq(members.email, emailLower))
      .limit(1);

    if (!existing) {
      const [invite] = await db
        .select()
        .from(officeInvites)
        .where(eq(officeInvites.email, emailLower))
        .limit(1);
      if (invite && invite.ativo) {
        return { status: 'convite_pendente' };
      }
      return { status: 'invalido' };
    }

    if (!existing.passwordHash) {
      return { status: 'invalido' };
    }

    const ok = await verifyPassword(params.password, existing.passwordHash);
    if (!ok) {
      return { status: 'invalido' };
    }

    const member: MemberPrivate = {
      uid: existing.uid,
      email: existing.email,
      nome: existing.nome,
      papel: existing.papel,
      ativo: existing.ativo,
      adminUids: existing.adminUids,
    };

    if (!existing.ativo) {
      return { status: 'inativo', member };
    }

    return { status: 'autorizado', member };
  } catch (error) {
    console.error('Database error in loginLocalWithPasswordRepo:', error);
    throw new Error('Database error: failed to verify credentials', { cause: error });
  }
}

export async function registerInvitedLocalRepo(params: {
  email: string;
  password: string;
}): Promise<MemberPrivate> {
  const emailLower = params.email.trim().toLowerCase();
  const pwHash = await hashPassword(params.password);

  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(members)
        .where(eq(members.email, emailLower))
        .limit(1);

      if (existing && existing.passwordHash) {
        throw new Error('Este e-mail já possui senha cadastrada.');
      }

      const [invite] = await tx
        .select()
        .from(officeInvites)
        .where(eq(officeInvites.email, emailLower))
        .limit(1);

      if (!invite || !invite.ativo) {
        throw new Error('E-mail não possui convite ativo.');
      }

      const uid = existing?.uid || gerarIdSeguro('usr');
      const finalNome = safeName(invite.nome, emailLower.split('@')[0]);
      const adminUids = invite.adminUids.length > 0 ? invite.adminUids : [uid];
      const memberUidsForDirectory = Array.from(new Set([...adminUids, uid])).slice(0, 10);

      if (existing) {
        await tx
          .update(members)
          .set({
            nome: finalNome,
            papel: invite.papel,
            ativo: true,
            passwordHash: pwHash,
            updatedAt: new Date(),
          })
          .where(eq(members.uid, uid));
      } else {
        await tx.insert(members).values({
          uid,
          email: emailLower,
          nome: finalNome,
          papel: invite.papel,
          ativo: true,
          passwordHash: pwHash,
          adminUids,
        });
      }

      await tx
        .insert(staffDirectory)
        .values({
          uid,
          nome: finalNome,
          papel: invite.papel,
          ativo: true,
          memberUids: memberUidsForDirectory,
        })
        .onConflictDoUpdate({
          target: staffDirectory.uid,
          set: {
            nome: finalNome,
            papel: invite.papel,
            ativo: true,
            memberUids: memberUidsForDirectory,
            updatedAt: new Date(),
          },
        });

      return {
        uid,
        email: emailLower,
        nome: finalNome,
        papel: invite.papel,
        ativo: true,
        adminUids,
      };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('convite') || error.message.includes('cadastrada'))
    ) {
      throw error;
    }
    console.error('Database error in registerInvitedLocalRepo:', error);
    throw new Error('Database error: failed to register invited user', { cause: error });
  }
}

export async function carregarBootstrapRepo(isAdmin: boolean): Promise<{
  staff: StaffMember[];
  invites: OfficeInvite[];
  clientes: Cliente[];
  obrigacoes: Obrigacao[];
  documentos: DocumentoObrigacao[];
  regras: RegraObrigacao[];
  feriados: Feriado[];
  auditoria: AuditoriaLog[];
}> {
  try {
    const [
      staffRows,
      clientesRows,
      obrigacoesRows,
      documentosRows,
      regrasRows,
      feriadosRows,
      auditoriaRows,
      invitesRows,
    ] = await Promise.all([
      db.select().from(staffDirectory),
      db.select().from(clientes),
      db.select().from(obrigacoes),
      db.select().from(obrigacaoDocumentos),
      db.select().from(regrasObrigacoes),
      db.select().from(feriados),
      db.select().from(auditoria).orderBy(desc(auditoria.createdAt)).limit(250),
      isAdmin ? db.select().from(officeInvites) : Promise.resolve([]),
    ]);

    return {
      staff: staffRows.map((s) => ({
        uid: s.uid,
        nome: s.nome,
        papel: s.papel,
        ativo: s.ativo,
        memberUids: s.memberUids,
      })),
      invites: invitesRows.map((inv) => ({
        id: inv.id,
        email: inv.email,
        nome: inv.nome,
        papel: inv.papel,
        ativo: inv.ativo,
        adminUids: inv.adminUids,
        createdBy: inv.createdBy,
      })),
      clientes: clientesRows.map((c) => ({
        id: c.id,
        razaoSocial: c.razaoSocial,
        cnpj: c.cnpj,
        regime: c.regime,
        temEmpregados: c.temEmpregados,
        temProLabore: c.temProLabore,
        entregaEfdReinf: c.entregaEfdReinf,
        obrigaEcd: c.obrigaEcd,
        declaraDms: c.declaraDms,
        declaraSpedIcms: c.declaraSpedIcms,
        responsavelId: c.responsavelId,
        responsavelNome: c.responsavelNome,
        ativo: c.ativo,
        observacoes: c.observacoes,
        memberUids: c.memberUids,
        createdBy: c.createdBy,
      })),
      obrigacoes: obrigacoesRows.map((o) => ({
        id: o.id,
        clienteId: o.clienteId,
        clienteNome: o.clienteNome,
        clienteCnpj: o.clienteCnpj,
        regime: o.regime,
        competencia: o.competencia,
        tipo: o.tipo,
        codigoRegra: o.codigoRegra,
        nome: o.nome,
        categoriaAba: o.categoriaAba,
        vencimentoOriginal: o.vencimentoOriginal,
        vencimentoAtual: o.vencimentoAtual,
        vencimentoEditadoManual: o.vencimentoEditadoManual,
        status: o.status,
        dataEnvio: o.dataEnvio,
        recibo: o.recibo,
        observacao: o.observacao,
        responsavelId: o.responsavelId,
        responsavelNome: o.responsavelNome,
        criadoPorUid: o.criadoPorUid,
        criadoPorNome: o.criadoPorNome,
        criadoEmIso: o.criadoEmIso,
        concluidoPorUid: o.concluidoPorUid,
        concluidoPorNome: o.concluidoPorNome,
        dataConclusao: o.dataConclusao,
        alteradoPorUid: o.alteradoPorUid,
        alteradoPorNome: o.alteradoPorNome,
        alteradoEmIso: o.alteradoEmIso,
        memberUids: o.memberUids,
      })),
      documentos: documentosRows.map((d) => ({
        id: d.id,
        obrigacaoId: d.obrigacaoId,
        clienteId: d.clienteId,
        clienteNome: d.clienteNome,
        clienteCnpj: d.clienteCnpj,
        competencia: d.competencia,
        categoriaAba: d.categoriaAba,
        nomeArquivo: d.nomeArquivo,
        extensao: d.extensao,
        mimeType: d.mimeType,
        tamanhoBytes: d.tamanhoBytes,
        totalPartes: d.totalPartes,
        enviadoPorUid: d.enviadoPorUid,
        enviadoPorNome: d.enviadoPorNome,
        enviadoEmIso: d.enviadoEmIso,
        memberUids: d.memberUids,
      })),
      regras: regrasRows.map((r) => ({
        id: r.id,
        codigo: r.codigo,
        nome: r.nome,
        categoria: r.categoria,
        periodicidade: r.periodicidade,
        regimes: r.regimes,
        criteriosPerfil: r.criteriosPerfil,
        tipoDia: r.tipoDia,
        diaReferencia: r.diaReferencia,
        mesesOffset: r.mesesOffset,
        mesFixoEntrega: r.mesFixoEntrega,
        ajusteDiaNaoUtil: r.ajusteDiaNaoUtil,
        baseLegal: r.baseLegal,
        ativo: r.ativo,
        memberUids: r.memberUids,
      })),
      feriados: feriadosRows.map((f) => ({
        id: f.id,
        data: f.data,
        nome: f.nome,
        esfera: f.esfera,
        recorrenteAnual: f.recorrenteAnual,
        ativo: f.ativo,
        memberUids: f.memberUids,
      })),
      auditoria: auditoriaRows.map((a) => ({
        id: a.id,
        entidade: a.entidade,
        entidadeId: a.entidadeId,
        acao: a.acao,
        resumo: a.resumo,
        autorUid: a.autorUid,
        autorNome: a.autorNome,
        memberUids: a.memberUids,
        createdAt: a.createdAt.toISOString(),
      })),
    };
  } catch (error) {
    console.error('Database error in carregarBootstrapRepo:', error);
    throw new Error('Database error: failed to load workspace data', { cause: error });
  }
}

export async function inicializarRegrasEFeriadosPadraoRepo(
  uid: string,
  nomeUsuario: string,
  memberUids: string[]
): Promise<void> {
  const safeUids = Array.from(new Set([...memberUids, uid])).slice(0, 10);
  try {
    await db.transaction(async (tx) => {
      for (const r of REGRAS_PADRAO) {
        const id = `regra_${r.codigo.toLowerCase()}`;
        await tx
          .insert(regrasObrigacoes)
          .values({
            id,
            ...r,
            memberUids: safeUids,
          })
          .onConflictDoUpdate({
            target: regrasObrigacoes.id,
            set: {
              nome: r.nome,
              categoria: r.categoria,
              periodicidade: r.periodicidade,
              regimes: r.regimes,
              criteriosPerfil: r.criteriosPerfil,
              tipoDia: r.tipoDia,
              diaReferencia: r.diaReferencia,
              mesesOffset: r.mesesOffset,
              mesFixoEntrega: r.mesFixoEntrega,
              ajusteDiaNaoUtil: r.ajusteDiaNaoUtil,
              baseLegal: r.baseLegal,
              ativo: r.ativo,
              memberUids: safeUids,
              updatedAt: new Date(),
            },
          });
      }

      for (let i = 0; i < FERIADOS_PADRAO.length; i++) {
        const f = FERIADOS_PADRAO[i];
        const id = `fer_${f.data.replace(/-/g, '')}_${i}`;
        await tx
          .insert(feriados)
          .values({
            id,
            ...f,
            memberUids: safeUids,
          })
          .onConflictDoUpdate({
            target: feriados.id,
            set: {
              data: f.data,
              nome: f.nome,
              esfera: f.esfera,
              recorrenteAnual: f.recorrenteAnual,
              ativo: f.ativo,
              memberUids: safeUids,
              updatedAt: new Date(),
            },
          });
      }

      await insertAuditoria(tx, {
        entidade: 'regra',
        entidadeId: 'inicializacao',
        acao: 'Seed inicial',
        resumo: `Carregadas ${REGRAS_PADRAO.length} regras fiscais e ${FERIADOS_PADRAO.length} feriados padrão.`,
        autorUid: uid,
        autorNome: nomeUsuario,
        memberUids: safeUids,
      });
    });
  } catch (error) {
    console.error('Database error in inicializarRegrasEFeriadosPadraoRepo:', error);
    throw new Error('Database error: failed to initialize default rules and holidays', { cause: error });
  }
}

export async function sincronizarRegrasPadraoFaltantesRepo(
  uid: string,
  nomeUsuario: string,
  memberUids: string[],
  isAdmin: boolean
): Promise<number> {
  const safeUids = Array.from(new Set([...memberUids, uid])).slice(0, 10);
  try {
    const regrasExistentes = await db.select().from(regrasObrigacoes);
    const codigosExistentes = new Set(regrasExistentes.map((r) => r.codigo.toUpperCase()));
    const faltantes = REGRAS_PADRAO.filter((r) => !codigosExistentes.has(r.codigo.toUpperCase()));
    const padraoPorCodigo = new Map(REGRAS_PADRAO.map((r) => [r.codigo.toUpperCase(), r]));

    const removerLegadas = isAdmin
      ? regrasExistentes.filter((r) => {
          const cod = r.codigo.toUpperCase();
          const nomeLower = (r.nome || '').trim().toLowerCase();
          return (
            cod === 'PGDAS_D' ||
            cod === 'DAS' ||
            nomeLower.includes('das (guia simples nacional)')
          );
        })
      : [];

    const atualizarRegimes = isAdmin
      ? regrasExistentes.filter((r) => {
          const padrao = padraoPorCodigo.get(r.codigo.toUpperCase());
          if (!padrao) return false;
          const setAtual = new Set(r.regimes);
          const setPadrao = new Set(padrao.regimes);
          if (setAtual.size !== setPadrao.size) return true;
          return padrao.regimes.some((reg) => !setAtual.has(reg));
        })
      : [];

    if (faltantes.length === 0 && removerLegadas.length === 0 && atualizarRegimes.length === 0) {
      return 0;
    }

    await db.transaction(async (tx) => {
      for (const r of faltantes) {
        const id = `regra_${r.codigo.toLowerCase()}`;
        await tx
          .insert(regrasObrigacoes)
          .values({
            id,
            ...r,
            memberUids: safeUids,
          })
          .onConflictDoNothing({ target: regrasObrigacoes.codigo });
      }

      if (removerLegadas.length > 0) {
        await tx.delete(regrasObrigacoes).where(
          inArray(
            regrasObrigacoes.id,
            removerLegadas.map((r) => r.id)
          )
        );
      }

      for (const r of atualizarRegimes) {
        const padrao = padraoPorCodigo.get(r.codigo.toUpperCase());
        if (!padrao) continue;
        await tx
          .update(regrasObrigacoes)
          .set({
            regimes: [...padrao.regimes],
            updatedAt: new Date(),
          })
          .where(eq(regrasObrigacoes.id, r.id));
      }

      await insertAuditoria(tx, {
        entidade: 'regra',
        entidadeId: 'sync_regras_padrao',
        acao: 'Atualização de regras padrão',
        resumo: `Sincronizadas regras padrão: ${faltantes.length} adicionadas, ${removerLegadas.length} legadas removidas, ${atualizarRegimes.length} atualizadas.`,
        autorUid: uid,
        autorNome: nomeUsuario,
        memberUids: safeUids,
      });
    });

    return faltantes.length + removerLegadas.length + atualizarRegimes.length;
  } catch (error) {
    console.error('Database error in sincronizarRegrasPadraoFaltantesRepo:', error);
    throw new Error('Database error: failed to sync default rules', { cause: error });
  }
}

export async function salvarClienteRepo(
  cliente: Omit<Cliente, 'id'> & { id?: string },
  autorUid: string,
  autorNome: string,
  isNovo: boolean
): Promise<string> {
  const id = cliente.id || gerarIdSeguro('cli');
  const regimeNorm = normalizarRegimeCliente(cliente.regime);
  const obrigaEcdVal =
    regimeNorm === 'lucro_presumido' || regimeNorm === 'lucro_real'
      ? Boolean(cliente.obrigaEcd)
      : false;
  const safeMemberUids = Array.from(new Set([autorUid, ...(cliente.memberUids || [])])).slice(0, 10);

  try {
    await db.transaction(async (tx) => {
      if (isNovo) {
        await tx.insert(clientes).values({
          id,
          razaoSocial: cliente.razaoSocial.trim().slice(0, 180),
          cnpj: cliente.cnpj.trim().slice(0, 18),
          regime: regimeNorm,
          temEmpregados: Boolean(cliente.temEmpregados),
          temProLabore: Boolean(cliente.temProLabore),
          entregaEfdReinf: Boolean(cliente.entregaEfdReinf),
          obrigaEcd: obrigaEcdVal,
          declaraDms: Boolean(cliente.declaraDms),
          declaraSpedIcms: Boolean(cliente.declaraSpedIcms),
          responsavelId: (cliente.responsavelId || autorUid).trim().slice(0, 128),
          responsavelNome: safeName(cliente.responsavelNome, safeName(autorNome)),
          ativo: Boolean(cliente.ativo),
          observacoes: (cliente.observacoes || '').trim().slice(0, 500),
          memberUids: safeMemberUids,
          createdBy: autorUid,
        });
      } else {
        await tx
          .update(clientes)
          .set({
            razaoSocial: cliente.razaoSocial.trim().slice(0, 180),
            cnpj: cliente.cnpj.trim().slice(0, 18),
            regime: regimeNorm,
            temEmpregados: Boolean(cliente.temEmpregados),
            temProLabore: Boolean(cliente.temProLabore),
            entregaEfdReinf: Boolean(cliente.entregaEfdReinf),
            obrigaEcd: obrigaEcdVal,
            declaraDms: Boolean(cliente.declaraDms),
            declaraSpedIcms: Boolean(cliente.declaraSpedIcms),
            responsavelId: (cliente.responsavelId || autorUid).trim().slice(0, 128),
            responsavelNome: safeName(cliente.responsavelNome, safeName(autorNome)),
            ativo: Boolean(cliente.ativo),
            observacoes: (cliente.observacoes || '').trim().slice(0, 500),
            updatedAt: new Date(),
          })
          .where(eq(clientes.id, id));
      }

      await insertAuditoria(tx, {
        entidade: 'cliente',
        entidadeId: id,
        acao: isNovo ? 'Cadastro de cliente' : 'Atualização de cliente',
        resumo: `${cliente.razaoSocial} (${cliente.cnpj}) — ${cliente.ativo ? 'Ativo' : 'Inativo'}.`,
        autorUid,
        autorNome,
        memberUids: safeMemberUids,
      });
    });

    return id;
  } catch (error) {
    console.error('Database error in salvarClienteRepo:', error);
    throw new Error('Database error: failed to save client', { cause: error });
  }
}

export async function importarClientesEmLoteRepo(
  lista: Array<Omit<Cliente, 'id'>>,
  autorUid: string,
  autorNome: string,
  memberUids: string[]
): Promise<number> {
  const safeUids = Array.from(new Set([autorUid, ...memberUids])).slice(0, 10);

  try {
    let total = 0;
    await db.transaction(async (tx) => {
      const rows = lista.map((c) => {
        const regimeNorm = normalizarRegimeCliente(c.regime);
        total++;
        return {
          id: gerarIdSeguro('cli'),
          razaoSocial: c.razaoSocial.trim().slice(0, 180),
          cnpj: c.cnpj.trim().slice(0, 18),
          regime: regimeNorm,
          temEmpregados: Boolean(c.temEmpregados),
          temProLabore: Boolean(c.temProLabore),
          entregaEfdReinf: Boolean(c.entregaEfdReinf),
          obrigaEcd:
            regimeNorm === 'lucro_presumido' || regimeNorm === 'lucro_real'
              ? Boolean(c.obrigaEcd)
              : false,
          declaraDms: Boolean(c.declaraDms),
          declaraSpedIcms: Boolean(c.declaraSpedIcms),
          responsavelId: (c.responsavelId || autorUid).trim().slice(0, 128),
          responsavelNome: safeName(c.responsavelNome, safeName(autorNome)),
          ativo: Boolean(c.ativo),
          observacoes: (c.observacoes || '').trim().slice(0, 500),
          memberUids: safeUids,
          createdBy: autorUid,
        };
      });

      for (let i = 0; i < rows.length; i += 200) {
        await tx.insert(clientes).values(rows.slice(i, i + 200));
      }

      await insertAuditoria(tx, {
        entidade: 'cliente',
        entidadeId: 'lote_csv',
        acao: 'Importação CSV em lote',
        resumo: `Importados ${total} clientes via CSV.`,
        autorUid,
        autorNome,
        memberUids: safeUids,
      });
    });

    return total;
  } catch (error) {
    console.error('Database error in importarClientesEmLoteRepo:', error);
    throw new Error('Database error: failed to import clients batch', { cause: error });
  }
}

export async function excluirClienteRepo(
  clienteId: string,
  autorUid: string,
  autorNome: string,
  memberUids: string[]
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const [cli] = await tx
        .select()
        .from(clientes)
        .where(eq(clientes.id, clienteId))
        .limit(1);
      if (!cli) return;

      await tx.delete(clientes).where(eq(clientes.id, clienteId));
      await insertAuditoria(tx, {
        entidade: 'cliente',
        entidadeId: clienteId,
        acao: 'Exclusão de cliente',
        resumo: `Removido cliente ${cli.razaoSocial} (${cli.cnpj}).`,
        autorUid,
        autorNome,
        memberUids,
      });
    });
  } catch (error) {
    console.error('Database error in excluirClienteRepo:', error);
    throw new Error('Database error: failed to delete client', { cause: error });
  }
}

export async function gravarObrigacoesEmLoteRepo(
  novas: Array<{ id: string; data: Omit<Obrigacao, 'id'> }>,
  autorUid: string,
  autorNome: string,
  memberUids: string[],
  competenciaLabel: string
): Promise<number> {
  if (novas.length === 0) return 0;

  const safeUids = Array.from(new Set([autorUid, ...memberUids])).slice(0, 10);
  const safeAutorNome = safeName(autorNome);

  try {
    let insertedTotal = 0;

    await db.transaction(async (tx) => {
      const existingClientes = await tx.select({ id: clientes.id }).from(clientes);
      const validClienteIds = new Set(existingClientes.map((c) => c.id));

      const valuesToInsert = novas
        .filter((item) => validClienteIds.has(item.data.clienteId))
        .map((item) => ({
          id: item.id,
          clienteId: item.data.clienteId,
          clienteNome:
            (item.data.clienteNome || '').trim().length >= 2
              ? item.data.clienteNome.trim().slice(0, 180)
              : 'Cliente',
          clienteCnpj: (item.data.clienteCnpj || '').trim().slice(0, 18),
          regime: normalizarRegimeCliente(item.data.regime),
          competencia: item.data.competencia,
          tipo: item.data.tipo,
          codigoRegra: item.data.codigoRegra,
          nome: item.data.nome.trim().slice(0, 140),
          categoriaAba: classificarCategoriaObrigacao({
            categoriaAba: item.data.categoriaAba,
            codigoRegra: item.data.codigoRegra,
            nome: item.data.nome,
            regime: item.data.regime,
          }),
          vencimentoOriginal: item.data.vencimentoOriginal,
          vencimentoAtual: item.data.vencimentoAtual,
          vencimentoEditadoManual: Boolean(item.data.vencimentoEditadoManual),
          status: item.data.status,
          dataEnvio: item.data.dataEnvio || '',
          recibo: item.data.recibo || '',
          observacao: item.data.observacao || '',
          responsavelId: (item.data.responsavelId || autorUid).trim().slice(0, 128),
          responsavelNome: safeName(item.data.responsavelNome, safeAutorNome),
          criadoPorUid: item.data.criadoPorUid || autorUid,
          criadoPorNome: safeName(item.data.criadoPorNome, safeAutorNome),
          criadoEmIso: item.data.criadoEmIso || agoraIsoSaoPaulo(),
          concluidoPorUid: item.data.concluidoPorUid || '',
          concluidoPorNome: item.data.concluidoPorNome || '',
          dataConclusao: item.data.dataConclusao || '',
          alteradoPorUid: autorUid,
          alteradoPorNome: safeAutorNome,
          alteradoEmIso: item.data.alteradoEmIso || agoraIsoSaoPaulo(),
          memberUids: Array.from(
            new Set([autorUid, ...(item.data.memberUids || []), ...safeUids])
          ).slice(0, 10),
        }));

      for (let i = 0; i < valuesToInsert.length; i += 200) {
        const chunk = valuesToInsert.slice(i, i + 200);
        const inserted = await tx
          .insert(obrigacoes)
          .values(chunk)
          .onConflictDoNothing({ target: obrigacoes.id })
          .returning({ id: obrigacoes.id });
        insertedTotal += inserted.length;
      }

      if (insertedTotal > 0) {
        await insertAuditoria(tx, {
          entidade: 'obrigacao',
          entidadeId: `geracao_${competenciaLabel}`.slice(0, 128),
          acao: 'Geração de competência',
          resumo: `Geradas ${insertedTotal} obrigações para a competência ${competenciaLabel}.`,
          autorUid,
          autorNome: safeAutorNome,
          memberUids: safeUids,
        });
      }
    });

    return insertedTotal;
  } catch (error) {
    console.error('Database error in gravarObrigacoesEmLoteRepo:', error);
    throw new Error('Database error: failed to generate obligations batch', { cause: error });
  }
}

export async function criarTarefaAvulsaRepo(
  obrigacao: Omit<Obrigacao, 'id'>,
  autorUid: string,
  autorNome: string
): Promise<string> {
  const id = gerarIdSeguro('avulsa');
  const agoraIso = agoraIsoSaoPaulo();
  const safeAutorNome = safeName(autorNome);
  const categoriaAba = classificarCategoriaObrigacao({
    categoriaAba: obrigacao.categoriaAba,
    codigoRegra: obrigacao.codigoRegra || 'AVULSA',
    nome: obrigacao.nome,
    regime: obrigacao.regime,
  });
  const safeUids = Array.from(new Set([autorUid, ...(obrigacao.memberUids || [])])).slice(0, 10);

  try {
    await db.transaction(async (tx) => {
      await tx.insert(obrigacoes).values({
        id,
        clienteId: obrigacao.clienteId,
        clienteNome: obrigacao.clienteNome.trim().slice(0, 180),
        clienteCnpj: obrigacao.clienteCnpj.trim().slice(0, 18),
        regime: normalizarRegimeCliente(obrigacao.regime),
        competencia: obrigacao.competencia,
        tipo: 'avulsa',
        codigoRegra: obrigacao.codigoRegra || 'AVULSA',
        nome: obrigacao.nome.trim().slice(0, 140),
        categoriaAba,
        vencimentoOriginal: obrigacao.vencimentoOriginal,
        vencimentoAtual: obrigacao.vencimentoAtual,
        vencimentoEditadoManual: Boolean(obrigacao.vencimentoEditadoManual),
        status: obrigacao.status,
        dataEnvio: obrigacao.dataEnvio || '',
        recibo: obrigacao.recibo || '',
        observacao: obrigacao.observacao || '',
        responsavelId: (obrigacao.responsavelId || autorUid).trim().slice(0, 128),
        responsavelNome: safeName(obrigacao.responsavelNome, safeAutorNome),
        criadoPorUid: autorUid,
        criadoPorNome: safeAutorNome,
        criadoEmIso: agoraIso,
        concluidoPorUid: obrigacao.status === 'enviado' ? autorUid : '',
        concluidoPorNome: obrigacao.status === 'enviado' ? safeAutorNome : '',
        dataConclusao: obrigacao.status === 'enviado' ? agoraIso : '',
        alteradoPorUid: autorUid,
        alteradoPorNome: safeAutorNome,
        alteradoEmIso: agoraIso,
        memberUids: safeUids,
      });

      await insertAuditoria(tx, {
        entidade: 'obrigacao',
        entidadeId: id,
        acao: 'Tarefa avulsa criada',
        resumo: `${obrigacao.nome} — ${obrigacao.clienteNome} (${obrigacao.competencia}).`,
        autorUid,
        autorNome: safeAutorNome,
        memberUids: safeUids,
      });
    });

    return id;
  } catch (error) {
    console.error('Database error in criarTarefaAvulsaRepo:', error);
    throw new Error('Database error: failed to create one-off task', { cause: error });
  }
}

export async function atualizarObrigacaoRepo(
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
): Promise<void> {
  const agoraIso = agoraIsoSaoPaulo();
  const safeAutorNome = safeName(autorNome);

  const patch: Partial<typeof obrigacoes.$inferInsert> = {
    alteradoPorUid: autorUid,
    alteradoPorNome: safeAutorNome,
    alteradoEmIso: agoraIso,
    updatedAt: new Date(),
  };

  if (updates.status !== undefined) patch.status = updates.status;
  if (updates.dataEnvio !== undefined) patch.dataEnvio = updates.dataEnvio;
  if (updates.recibo !== undefined) patch.recibo = updates.recibo.slice(0, 120);
  if (updates.observacao !== undefined) patch.observacao = updates.observacao.slice(0, 600);
  if (updates.categoriaAba !== undefined) patch.categoriaAba = updates.categoriaAba;
  if (updates.vencimentoAtual !== undefined) patch.vencimentoAtual = updates.vencimentoAtual;
  if (updates.vencimentoEditadoManual !== undefined) {
    patch.vencimentoEditadoManual = updates.vencimentoEditadoManual;
  }
  if (updates.responsavelId !== undefined) patch.responsavelId = updates.responsavelId;
  if (updates.responsavelNome !== undefined) patch.responsavelNome = safeName(updates.responsavelNome);

  if (updates.status === 'enviado') {
    patch.concluidoPorUid = autorUid;
    patch.concluidoPorNome = safeAutorNome;
    patch.dataConclusao = agoraIso;
    if (!updates.dataEnvio) {
      patch.dataEnvio = hojeSaoPaulo();
    }
  } else if (updates.status !== undefined) {
    patch.concluidoPorUid = '';
    patch.concluidoPorNome = '';
    patch.dataConclusao = '';
  }

  try {
    await db.transaction(async (tx) => {
      await tx.update(obrigacoes).set(patch).where(eq(obrigacoes.id, obrigacaoId));
      await insertAuditoria(tx, {
        entidade: 'obrigacao',
        entidadeId: obrigacaoId,
        acao: 'Atualização de obrigação',
        resumo: resumoAuditoria.slice(0, 300),
        autorUid,
        autorNome: safeAutorNome,
        memberUids,
      });
    });
  } catch (error) {
    console.error('Database error in atualizarObrigacaoRepo:', error);
    throw new Error('Database error: failed to update obligation', { cause: error });
  }
}

export async function excluirObrigacaoRepo(
  obrigacaoId: string,
  autorUid: string,
  autorNome: string,
  memberUids: string[]
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const [ob] = await tx
        .select()
        .from(obrigacoes)
        .where(eq(obrigacoes.id, obrigacaoId))
        .limit(1);
      if (!ob) return;

      await tx.delete(obrigacoes).where(eq(obrigacoes.id, obrigacaoId));
      await insertAuditoria(tx, {
        entidade: 'obrigacao',
        entidadeId: obrigacaoId,
        acao: 'Exclusão de obrigação',
        resumo: `Excluída ${ob.nome} de ${ob.clienteNome} (${ob.competencia}).`,
        autorUid,
        autorNome,
        memberUids,
      });
    });
  } catch (error) {
    console.error('Database error in excluirObrigacaoRepo:', error);
    throw new Error('Database error: failed to delete obligation', { cause: error });
  }
}

export async function executarSaneamentoTributarioRepo(params: {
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
  const { plano, autorUid, autorNome, memberUids } = params;
  const safeUids = Array.from(new Set([autorUid, ...memberUids])).slice(0, 10);
  const safeAutorNome = safeName(autorNome);
  const agoraIso = agoraIsoSaoPaulo();

  let consolidadas = 0;
  let removidas = 0;
  let dispensadas = 0;
  let atualizadasRegime = 0;
  let documentosPreservados = 0;

  try {
    await db.transaction(async (tx) => {
      for (const item of plano.consolidacoesPgdasDas) {
        const [destExisting] = await tx
          .select({ id: obrigacoes.id })
          .from(obrigacoes)
          .where(eq(obrigacoes.id, item.destinoId))
          .limit(1);

        if (!destExisting) {
          await tx.insert(obrigacoes).values({
            id: item.destinoId,
            ...item.destinoPayload,
            categoriaAba: 'simples_nacional',
            criadoPorUid: item.destinoPayload.criadoPorUid || autorUid,
            criadoPorNome: safeName(item.destinoPayload.criadoPorNome, safeAutorNome),
            criadoEmIso: item.destinoPayload.criadoEmIso || agoraIso,
            concluidoPorUid: item.destinoPayload.concluidoPorUid || '',
            concluidoPorNome: item.destinoPayload.concluidoPorNome || '',
            dataConclusao: item.destinoPayload.dataConclusao || '',
            alteradoPorUid: autorUid,
            alteradoPorNome: safeAutorNome,
            alteradoEmIso: agoraIso,
            memberUids: Array.from(
              new Set([autorUid, ...safeUids, ...(item.destinoPayload.memberUids || [])])
            ).slice(0, 10),
          });
        } else {
          await tx
            .update(obrigacoes)
            .set({
              nome: item.destinoPayload.nome,
              categoriaAba: 'simples_nacional',
              status: item.destinoPayload.status,
              dataEnvio: item.destinoPayload.dataEnvio,
              recibo: item.destinoPayload.recibo,
              observacao: item.destinoPayload.observacao,
              vencimentoAtual: item.destinoPayload.vencimentoAtual,
              vencimentoEditadoManual: item.destinoPayload.vencimentoEditadoManual,
              concluidoPorUid: item.destinoPayload.concluidoPorUid || '',
              concluidoPorNome: item.destinoPayload.concluidoPorNome || '',
              dataConclusao: item.destinoPayload.dataConclusao || '',
              alteradoPorUid: autorUid,
              alteradoPorNome: safeAutorNome,
              alteradoEmIso: agoraIso,
              updatedAt: new Date(),
            })
            .where(eq(obrigacoes.id, item.destinoId));
        }

        for (const docMeta of item.documentosReligar) {
          await tx
            .update(obrigacaoDocumentos)
            .set({
              obrigacaoId: item.destinoId,
              updatedAt: new Date(),
            })
            .where(eq(obrigacaoDocumentos.id, docMeta.id));
          await tx
            .update(obrigacaoDocumentoArquivos)
            .set({ obrigacaoId: item.destinoId })
            .where(eq(obrigacaoDocumentoArquivos.documentoId, docMeta.id));
          documentosPreservados++;
        }

        if (item.origensObsoletas.length > 0) {
          await tx.delete(obrigacoes).where(
            inArray(
              obrigacoes.id,
              item.origensObsoletas.map((o) => o.id)
            )
          );
        }

        consolidadas++;
      }

      for (const item of plano.obrigacoesRegimeIncompativelDispensar) {
        const { ob, motivo } = item;
        const obsAtual = (ob.observacao || '').trim();
        const novaObs = `${obsAtual ? `${obsAtual} | ` : ''}Dispensado na revisão de regime: ${motivo}`.slice(
          0,
          600
        );
        await tx
          .update(obrigacoes)
          .set({
            status: 'dispensado',
            categoriaAba:
              ob.categoriaAba === 'simples_nacional' || ob.categoriaAba === 'dms'
                ? 'outras'
                : ob.categoriaAba || 'outras',
            observacao: novaObs,
            concluidoPorUid: '',
            concluidoPorNome: '',
            dataConclusao: '',
            alteradoPorUid: autorUid,
            alteradoPorNome: safeAutorNome,
            alteradoEmIso: agoraIso,
            updatedAt: new Date(),
          })
          .where(eq(obrigacoes.id, ob.id));
        dispensadas++;
      }

      for (const item of plano.obrigacoesAtualizarRegime) {
        const { ob, novoRegime } = item;
        await tx
          .update(obrigacoes)
          .set({
            regime: novoRegime,
            ...(ob.categoriaAba === 'simples_nacional' && novoRegime !== 'simples_nacional'
              ? { categoriaAba: 'outras' as const }
              : {}),
            alteradoPorUid: autorUid,
            alteradoPorNome: safeAutorNome,
            alteradoEmIso: agoraIso,
            updatedAt: new Date(),
          })
          .where(eq(obrigacoes.id, ob.id));
        atualizadasRegime++;
      }

      if (plano.obrigacoesRegimeIncompativelRemover.length > 0) {
        await tx.delete(obrigacoes).where(
          inArray(
            obrigacoes.id,
            plano.obrigacoesRegimeIncompativelRemover.map((o) => o.id)
          )
        );
        removidas = plano.obrigacoesRegimeIncompativelRemover.length;
      }

      await insertAuditoria(tx, {
        entidade: 'obrigacao',
        entidadeId: 'saneamento_tributario',
        acao: 'Revisão tributária e unificação PGDAS-D / DAS',
        resumo: `Consolidadas ${consolidadas} PGDAS-D / DAS (${documentosPreservados} docs preservados), ${removidas} incompatíveis removidas, ${dispensadas} dispensadas e ${atualizadasRegime} regimes sincronizados.`,
        autorUid,
        autorNome: safeAutorNome,
        memberUids: safeUids,
      });
    });

    return {
      consolidadas,
      removidas,
      dispensadas,
      atualizadasRegime,
      documentosPreservados,
    };
  } catch (error) {
    console.error('Database error in executarSaneamentoTributarioRepo:', error);
    throw new Error('Database error: failed to run tax sanitation', { cause: error });
  }
}

export async function excluirObrigacoesDasLegadasRepo(params: {
  autorUid: string;
  autorNome: string;
  memberUids: string[];
}): Promise<number> {
  const { autorUid, autorNome, memberUids } = params;
  const safeUids = Array.from(new Set([autorUid, ...memberUids])).slice(0, 10);
  const safeAutorNome = safeName(autorNome);
  const agoraIso = agoraIsoSaoPaulo();

  try {
    let tratadas = 0;
    await db.transaction(async (tx) => {
      const [allClientes, allObrigacoes, allDocs] = await Promise.all([
        tx.select().from(clientes),
        tx.select().from(obrigacoes),
        tx.select().from(obrigacaoDocumentos),
      ]);

      const alvos = allObrigacoes.filter((ob) => isObrigacaoDasGuiaSimples(ob));
      if (alvos.length === 0) return;

      const clientesMap = new Map(allClientes.map((c) => [c.id, c]));
      const obrigacoesMap = new Map(allObrigacoes.map((o) => [o.id, o]));
      const docsPorOb = new Map<string, typeof allDocs>();
      for (const d of allDocs) {
        const arr = docsPorOb.get(d.obrigacaoId) || [];
        arr.push(d);
        docsPorOb.set(d.obrigacaoId, arr);
      }

      for (const ob of alvos) {
        const cli = clientesMap.get(ob.clienteId);
        const regimeCli = normalizarRegimeCliente(cli?.regime ?? ob.regime);
        const docs = docsPorOb.get(ob.id) || [];
        const temHistoricoOuAnexo =
          docs.length > 0 ||
          ob.status === 'enviado' ||
          ob.status === 'em_andamento' ||
          Boolean(ob.recibo?.trim()) ||
          Boolean(ob.observacao?.trim());

        if (temHistoricoOuAnexo && regimeCli === 'simples_nacional' && cli) {
          const destId = gerarIdDeterministicoObrigacao(cli.id, ob.competencia, 'PGDAS_D_DAS');
          if (!obrigacoesMap.has(destId)) {
            await tx
              .insert(obrigacoes)
              .values({
                id: destId,
                clienteId: cli.id,
                clienteNome: cli.razaoSocial.trim().slice(0, 180) || ob.clienteNome,
                clienteCnpj: cli.cnpj.trim().slice(0, 18) || ob.clienteCnpj,
                regime: 'simples_nacional',
                competencia: ob.competencia,
                tipo: 'recorrente',
                codigoRegra: 'PGDAS_D_DAS',
                nome: 'PGDAS-D / DAS',
                categoriaAba: 'simples_nacional',
                vencimentoOriginal: ob.vencimentoOriginal,
                vencimentoAtual: ob.vencimentoAtual,
                vencimentoEditadoManual: ob.vencimentoEditadoManual,
                status: ob.status,
                dataEnvio: ob.dataEnvio || (ob.status === 'enviado' ? hojeSaoPaulo() : ''),
                recibo: ob.recibo || '',
                observacao: ob.observacao || '',
                responsavelId: ob.responsavelId || cli.responsavelId || autorUid,
                responsavelNome: ob.responsavelNome || cli.responsavelNome || safeAutorNome,
                criadoPorUid: ob.criadoPorUid || autorUid,
                criadoPorNome: ob.criadoPorNome || safeAutorNome,
                criadoEmIso: ob.criadoEmIso || agoraIso,
                concluidoPorUid: ob.concluidoPorUid || '',
                concluidoPorNome: ob.concluidoPorNome || '',
                dataConclusao: ob.dataConclusao || '',
                alteradoPorUid: autorUid,
                alteradoPorNome: safeAutorNome,
                alteradoEmIso: agoraIso,
                memberUids: safeUids,
              })
              .onConflictDoNothing({ target: obrigacoes.id });
          }

          for (const docMeta of docs) {
            await tx
              .update(obrigacaoDocumentos)
              .set({ obrigacaoId: destId, updatedAt: new Date() })
              .where(eq(obrigacaoDocumentos.id, docMeta.id));
            await tx
              .update(obrigacaoDocumentoArquivos)
              .set({ obrigacaoId: destId })
              .where(eq(obrigacaoDocumentoArquivos.documentoId, docMeta.id));
          }
          await tx.delete(obrigacoes).where(eq(obrigacoes.id, ob.id));
          tratadas++;
        } else if (temHistoricoOuAnexo && regimeCli !== 'simples_nacional') {
          if (ob.status !== 'dispensado' || ob.categoriaAba === 'simples_nacional') {
            await tx
              .update(obrigacoes)
              .set({
                status: 'dispensado',
                categoriaAba: 'outras',
                observacao: `${ob.observacao ? `${ob.observacao} | ` : ''}Dispensado: regime ${formatarRegimeBR(regimeCli)}`.slice(0, 600),
                concluidoPorUid: '',
                concluidoPorNome: '',
                dataConclusao: '',
                alteradoPorUid: autorUid,
                alteradoPorNome: safeAutorNome,
                alteradoEmIso: agoraIso,
                updatedAt: new Date(),
              })
              .where(eq(obrigacoes.id, ob.id));
            tratadas++;
          }
        } else {
          await tx.delete(obrigacoes).where(eq(obrigacoes.id, ob.id));
          tratadas++;
        }
      }

      if (tratadas > 0) {
        await insertAuditoria(tx, {
          entidade: 'obrigacao',
          entidadeId: 'limpeza_das_simples',
          acao: 'Exclusão da obrigação DAS legada',
          resumo: `Excluídos/migrados ${tratadas} registros legados de DAS (Guia Simples Nacional).`,
          autorUid,
          autorNome: safeAutorNome,
          memberUids: safeUids,
        });
      }
    });

    return tratadas;
  } catch (error) {
    console.error('Database error in excluirObrigacoesDasLegadasRepo:', error);
    throw new Error('Database error: failed to clean up legacy DAS obligations', { cause: error });
  }
}

export async function limparObrigacoesDmsNaoCadastradasRepo(params: {
  autorUid: string;
  autorNome: string;
  memberUids: string[];
}): Promise<number> {
  const { autorUid, autorNome, memberUids } = params;
  const safeUids = Array.from(new Set([autorUid, ...memberUids])).slice(0, 10);
  const safeAutorNome = safeName(autorNome);
  const agoraIso = agoraIsoSaoPaulo();

  try {
    let tratadas = 0;
    await db.transaction(async (tx) => {
      const [allClientes, allObrigacoes, allDocs] = await Promise.all([
        tx.select().from(clientes),
        tx.select().from(obrigacoes),
        tx.select({ obrigacaoId: obrigacaoDocumentos.obrigacaoId }).from(obrigacaoDocumentos),
      ]);

      if (allClientes.length === 0 || allObrigacoes.length === 0) return;

      const clientesMap = new Map(allClientes.map((c) => [c.id, c]));
      const docsSet = new Set(allDocs.map((d) => d.obrigacaoId));

      for (const ob of allObrigacoes) {
        if (!isObrigacaoDms(ob)) continue;
        const cli = clientesMap.get(ob.clienteId);
        if (!cli || clienteDeclaraDms(cli)) continue;

        const temHistoricoOuAnexo =
          docsSet.has(ob.id) ||
          ob.status === 'enviado' ||
          ob.status === 'em_andamento' ||
          Boolean(ob.recibo?.trim()) ||
          Boolean(ob.observacao?.trim());

        if (temHistoricoOuAnexo && ob.status === 'dispensado' && ob.categoriaAba === 'outras') {
          continue;
        }

        if (temHistoricoOuAnexo) {
          const obsAtual = (ob.observacao || '').trim();
          await tx
            .update(obrigacoes)
            .set({
              status: 'dispensado',
              categoriaAba: 'outras',
              observacao: `${obsAtual ? `${obsAtual} | ` : ''}Dispensado: cliente não declara DMS no cadastro`.slice(0, 600),
              concluidoPorUid: '',
              concluidoPorNome: '',
              dataConclusao: '',
              alteradoPorUid: autorUid,
              alteradoPorNome: safeAutorNome,
              alteradoEmIso: agoraIso,
              updatedAt: new Date(),
            })
            .where(eq(obrigacoes.id, ob.id));
        } else {
          await tx.delete(obrigacoes).where(eq(obrigacoes.id, ob.id));
        }
        tratadas++;
      }

      if (tratadas > 0) {
        await insertAuditoria(tx, {
          entidade: 'obrigacao',
          entidadeId: 'limpeza_dms_nao_declarantes',
          acao: 'Limpeza de DMS de clientes não declarantes',
          resumo: `Removidas/dispensadas ${tratadas} obrigações de DMS de clientes que não possuem DMS marcada no cadastro.`,
          autorUid,
          autorNome: safeAutorNome,
          memberUids: safeUids,
        });
      }
    });

    return tratadas;
  } catch (error) {
    console.error('Database error in limparObrigacoesDmsNaoCadastradasRepo:', error);
    throw new Error('Database error: failed to clean up non-DMS obligations', { cause: error });
  }
}

export async function salvarRegraRepo(
  regra: Omit<RegraObrigacao, 'id'> & { id?: string },
  autorUid: string,
  autorNome: string,
  isNovo: boolean
): Promise<void> {
  const id = regra.id || `regra_${regra.codigo.toLowerCase().replace(/[^a-z0-9_]/g, '_')}`;
  const safeUids = Array.from(new Set([autorUid, ...(regra.memberUids || [])])).slice(0, 10);

  try {
    await db.transaction(async (tx) => {
      if (isNovo) {
        await tx.insert(regrasObrigacoes).values({
          id,
          codigo: regra.codigo.toUpperCase().replace(/[^A-Z0-9_]/g, '_'),
          nome: regra.nome.trim().slice(0, 140),
          categoria: regra.categoria,
          periodicidade: regra.periodicidade,
          regimes: regra.regimes,
          criteriosPerfil: regra.criteriosPerfil,
          tipoDia: regra.tipoDia,
          diaReferencia: regra.diaReferencia,
          mesesOffset: regra.mesesOffset,
          mesFixoEntrega: regra.mesFixoEntrega,
          ajusteDiaNaoUtil: regra.ajusteDiaNaoUtil,
          baseLegal: (regra.baseLegal || '').trim().slice(0, 240),
          ativo: Boolean(regra.ativo),
          memberUids: safeUids,
        });
      } else {
        await tx
          .update(regrasObrigacoes)
          .set({
            nome: regra.nome.trim().slice(0, 140),
            categoria: regra.categoria,
            periodicidade: regra.periodicidade,
            regimes: regra.regimes,
            criteriosPerfil: regra.criteriosPerfil,
            tipoDia: regra.tipoDia,
            diaReferencia: regra.diaReferencia,
            mesesOffset: regra.mesesOffset,
            mesFixoEntrega: regra.mesFixoEntrega,
            ajusteDiaNaoUtil: regra.ajusteDiaNaoUtil,
            baseLegal: (regra.baseLegal || '').trim().slice(0, 240),
            ativo: Boolean(regra.ativo),
            updatedAt: new Date(),
          })
          .where(eq(regrasObrigacoes.id, id));
      }

      await insertAuditoria(tx, {
        entidade: 'regra',
        entidadeId: id,
        acao: isNovo ? 'Nova regra fiscal' : 'Regra fiscal editada',
        resumo: `${regra.nome} (${regra.codigo}).`,
        autorUid,
        autorNome,
        memberUids: safeUids,
      });
    });
  } catch (error) {
    console.error('Database error in salvarRegraRepo:', error);
    throw new Error('Database error: failed to save tax rule', { cause: error });
  }
}

export async function excluirRegraRepo(
  regraId: string,
  autorUid: string,
  autorNome: string,
  memberUids: string[]
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const [regra] = await tx
        .select()
        .from(regrasObrigacoes)
        .where(eq(regrasObrigacoes.id, regraId))
        .limit(1);
      if (!regra) return;

      await tx.delete(regrasObrigacoes).where(eq(regrasObrigacoes.id, regraId));
      await insertAuditoria(tx, {
        entidade: 'regra',
        entidadeId: regraId,
        acao: 'Exclusão de regra fiscal',
        resumo: `Excluída regra ${regra.nome} (${regra.codigo}).`,
        autorUid,
        autorNome,
        memberUids,
      });
    });
  } catch (error) {
    console.error('Database error in excluirRegraRepo:', error);
    throw new Error('Database error: failed to delete tax rule', { cause: error });
  }
}

export async function salvarFeriadoRepo(
  feriado: Omit<Feriado, 'id'> & { id?: string },
  autorUid: string,
  autorNome: string,
  isNovo: boolean
): Promise<void> {
  const id = feriado.id || gerarIdSeguro('fer');
  const safeUids = Array.from(new Set([autorUid, ...(feriado.memberUids || [])])).slice(0, 10);

  try {
    await db.transaction(async (tx) => {
      if (isNovo) {
        await tx.insert(feriados).values({
          id,
          data: feriado.data,
          nome: feriado.nome.trim().slice(0, 120),
          esfera: feriado.esfera,
          recorrenteAnual: Boolean(feriado.recorrenteAnual),
          ativo: Boolean(feriado.ativo),
          memberUids: safeUids,
        });
      } else {
        await tx
          .update(feriados)
          .set({
            data: feriado.data,
            nome: feriado.nome.trim().slice(0, 120),
            esfera: feriado.esfera,
            recorrenteAnual: Boolean(feriado.recorrenteAnual),
            ativo: Boolean(feriado.ativo),
            updatedAt: new Date(),
          })
          .where(eq(feriados.id, id));
      }

      await insertAuditoria(tx, {
        entidade: 'feriado',
        entidadeId: id,
        acao: isNovo ? 'Feriado adicionado' : 'Feriado editado',
        resumo: `${feriado.data} — ${feriado.nome} (${feriado.esfera}).`,
        autorUid,
        autorNome,
        memberUids: safeUids,
      });
    });
  } catch (error) {
    console.error('Database error in salvarFeriadoRepo:', error);
    throw new Error('Database error: failed to save holiday', { cause: error });
  }
}

export async function excluirFeriadoRepo(
  feriadoId: string,
  autorUid: string,
  autorNome: string,
  memberUids: string[]
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const [feriado] = await tx
        .select()
        .from(feriados)
        .where(eq(feriados.id, feriadoId))
        .limit(1);
      if (!feriado) return;

      await tx.delete(feriados).where(eq(feriados.id, feriadoId));
      await insertAuditoria(tx, {
        entidade: 'feriado',
        entidadeId: feriadoId,
        acao: 'Feriado removido',
        resumo: `${feriado.data} — ${feriado.nome}.`,
        autorUid,
        autorNome,
        memberUids,
      });
    });
  } catch (error) {
    console.error('Database error in excluirFeriadoRepo:', error);
    throw new Error('Database error: failed to delete holiday', { cause: error });
  }
}

export async function criarConviteEquipeRepo(params: {
  email: string;
  nome: string;
  papel: PapelUsuario;
  adminUids: string[];
  autorUid: string;
  autorNome: string;
  memberUids: string[];
}): Promise<void> {
  const emailLower = params.email.trim().toLowerCase();
  const key = gerarEmailKey(emailLower);
  const adminUids = Array.from(new Set([...params.adminUids, params.autorUid])).slice(0, 10);

  try {
    await db.transaction(async (tx) => {
      await tx
        .insert(officeInvites)
        .values({
          id: key,
          email: emailLower,
          nome: params.nome.trim().slice(0, 120),
          papel: params.papel,
          ativo: true,
          adminUids,
          createdBy: params.autorUid,
        })
        .onConflictDoUpdate({
          target: officeInvites.email,
          set: {
            nome: params.nome.trim().slice(0, 120),
            papel: params.papel,
            ativo: true,
            adminUids,
            updatedAt: new Date(),
          },
        });

      await insertAuditoria(tx, {
        entidade: 'equipe',
        entidadeId: key,
        acao: 'Convite de usuário',
        resumo: `Convidado ${params.nome} (${params.papel}).`,
        autorUid: params.autorUid,
        autorNome: params.autorNome,
        memberUids: params.memberUids,
      });
    });
  } catch (error) {
    console.error('Database error in criarConviteEquipeRepo:', error);
    throw new Error('Database error: failed to create team invite', { cause: error });
  }
}

export async function removerConviteEquipeRepo(
  inviteId: string,
  autorUid: string,
  autorNome: string,
  memberUids: string[]
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await tx.delete(officeInvites).where(eq(officeInvites.id, inviteId));
      await insertAuditoria(tx, {
        entidade: 'equipe',
        entidadeId: inviteId,
        acao: 'Convite revogado',
        resumo: `Revogado convite ${inviteId}.`,
        autorUid,
        autorNome,
        memberUids,
      });
    });
  } catch (error) {
    console.error('Database error in removerConviteEquipeRepo:', error);
    throw new Error('Database error: failed to remove team invite', { cause: error });
  }
}

export async function sincronizarAcessoEquipeRepo(params: {
  autorUid: string;
  autorNome: string;
}): Promise<number> {
  try {
    const activeStaff = await db.select().from(staffDirectory);
    const activeUids = Array.from(
      new Set([...activeStaff.filter((s) => s.ativo).map((s) => s.uid), params.autorUid])
    ).slice(0, 10);

    await db.transaction(async (tx) => {
      await tx.update(staffDirectory).set({ memberUids: activeUids, updatedAt: new Date() });
      await tx.update(clientes).set({ memberUids: activeUids, updatedAt: new Date() });
      await tx.update(obrigacoes).set({ memberUids: activeUids, updatedAt: new Date() });
      await tx.update(obrigacaoDocumentos).set({ memberUids: activeUids, updatedAt: new Date() });
      await tx.update(regrasObrigacoes).set({ memberUids: activeUids, updatedAt: new Date() });
      await tx.update(feriados).set({ memberUids: activeUids, updatedAt: new Date() });

      await insertAuditoria(tx, {
        entidade: 'equipe',
        entidadeId: 'sync_memberUids',
        acao: 'Sincronização de acesso',
        resumo: `Acesso compartilhado sincronizado para ${activeUids.length} usuários ativos.`,
        autorUid: params.autorUid,
        autorNome: params.autorNome,
        memberUids: activeUids,
      });
    });

    return activeUids.length;
  } catch (error) {
    console.error('Database error in sincronizarAcessoEquipeRepo:', error);
    throw new Error('Database error: failed to sync team access', { cause: error });
  }
}

export async function alternarStatusMembroRepo(
  membroUid: string,
  ativo: boolean,
  autorUid: string,
  autorNome: string,
  memberUids: string[]
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const [target] = await tx
        .select()
        .from(staffDirectory)
        .where(eq(staffDirectory.uid, membroUid))
        .limit(1);
      if (!target) {
        throw new Error('Membro não encontrado.');
      }

      await tx
        .update(members)
        .set({ ativo, updatedAt: new Date() })
        .where(eq(members.uid, membroUid));
      await tx
        .update(staffDirectory)
        .set({ ativo, updatedAt: new Date() })
        .where(eq(staffDirectory.uid, membroUid));

      await insertAuditoria(tx, {
        entidade: 'equipe',
        entidadeId: membroUid,
        acao: ativo ? 'Usuário reativado' : 'Usuário desativado',
        resumo: `${target.nome} marcado como ${ativo ? 'ativo' : 'inativo'}.`,
        autorUid,
        autorNome,
        memberUids,
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'Membro não encontrado.') {
      throw error;
    }
    console.error('Database error in alternarStatusMembroRepo:', error);
    throw new Error('Database error: failed to toggle member status', { cause: error });
  }
}

export async function uploadDocumentoRepo(params: {
  obrigacaoId: string;
  nomeArquivo: string;
  extensao: ExtensaoDocumento;
  mimeType: string;
  tamanhoBytes: number;
  conteudoBase64: string;
  autorUid: string;
  autorNome: string;
  memberUids: string[];
}): Promise<DocumentoObrigacao> {
  const safeUids = Array.from(new Set([params.autorUid, ...params.memberUids])).slice(0, 10);
  const safeAutorNome = safeName(params.autorNome);
  const docId = gerarIdSeguro('doc');
  const enviadoEmIso = agoraIsoSaoPaulo();

  try {
    const meta = await db.transaction(async (tx) => {
      const [ob] = await tx
        .select()
        .from(obrigacoes)
        .where(eq(obrigacoes.id, params.obrigacaoId))
        .limit(1);

      if (!ob) {
        throw new Error('Obrigação não encontrada.');
      }

      const categoriaAba = classificarCategoriaObrigacao(ob);

      const newMeta: DocumentoObrigacao = {
        id: docId,
        obrigacaoId: ob.id,
        clienteId: ob.clienteId,
        clienteNome: ob.clienteNome,
        clienteCnpj: ob.clienteCnpj,
        competencia: ob.competencia,
        categoriaAba,
        nomeArquivo: params.nomeArquivo.trim().slice(0, 200),
        extensao: params.extensao,
        mimeType: params.mimeType.slice(0, 120),
        tamanhoBytes: params.tamanhoBytes,
        totalPartes: 1,
        enviadoPorUid: params.autorUid,
        enviadoPorNome: safeAutorNome,
        enviadoEmIso,
        memberUids: safeUids,
      };

      await tx.insert(obrigacaoDocumentos).values(newMeta);

      await tx.insert(obrigacaoDocumentoArquivos).values({
        documentoId: docId,
        obrigacaoId: ob.id,
        conteudoBase64: params.conteudoBase64,
      });

      await insertAuditoria(tx, {
        entidade: 'documento',
        entidadeId: docId,
        acao: 'Upload de documento',
        resumo: `${newMeta.nomeArquivo} anexado em ${ob.nome} (${ob.clienteNome} · ${ob.competencia}).`,
        autorUid: params.autorUid,
        autorNome: safeAutorNome,
        memberUids: safeUids,
      });

      return newMeta;
    });

    return meta;
  } catch (error) {
    if (error instanceof Error && error.message === 'Obrigação não encontrada.') {
      throw error;
    }
    console.error('Database error in uploadDocumentoRepo:', error);
    throw new Error('Database error: failed to store document', { cause: error });
  }
}

export async function obterConteudoDocumentoRepo(documentoId: string): Promise<{
  nomeArquivo: string;
  mimeType: string;
  conteudoBase64: string;
} | null> {
  try {
    const [row] = await db
      .select({
        nomeArquivo: obrigacaoDocumentos.nomeArquivo,
        mimeType: obrigacaoDocumentos.mimeType,
        conteudoBase64: obrigacaoDocumentoArquivos.conteudoBase64,
      })
      .from(obrigacaoDocumentos)
      .innerJoin(
        obrigacaoDocumentoArquivos,
        eq(obrigacaoDocumentoArquivos.documentoId, obrigacaoDocumentos.id)
      )
      .where(eq(obrigacaoDocumentos.id, documentoId))
      .limit(1);

    return row || null;
  } catch (error) {
    console.error('Database error in obterConteudoDocumentoRepo:', error);
    throw new Error('Database error: failed to retrieve document content', { cause: error });
  }
}

export async function excluirDocumentoRepo(
  documentoId: string,
  autorUid: string,
  autorNome: string,
  memberUids: string[]
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const [docMeta] = await tx
        .select()
        .from(obrigacaoDocumentos)
        .where(eq(obrigacaoDocumentos.id, documentoId))
        .limit(1);

      if (!docMeta) return;

      await tx.delete(obrigacaoDocumentos).where(eq(obrigacaoDocumentos.id, documentoId));

      await insertAuditoria(tx, {
        entidade: 'documento',
        entidadeId: documentoId,
        acao: 'Exclusão de documento',
        resumo: `Removido ${docMeta.nomeArquivo} de ${docMeta.clienteNome} (${docMeta.competencia}).`,
        autorUid,
        autorNome,
        memberUids,
      });
    });
  } catch (error) {
    console.error('Database error in excluirDocumentoRepo:', error);
    throw new Error('Database error: failed to delete document', { cause: error });
  }
}

export async function restaurarBackupJsonRepo(params: {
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
  const { payload, autorUid, autorNome, memberUids } = params;
  const safeUids = Array.from(new Set([...memberUids, autorUid])).slice(0, 10);
  const safeAutorNome = safeName(autorNome);

  try {
    const cliList = payload.clientes || [];
    const regList = payload.regras || [];
    const ferList = payload.feriados || [];
    const obList = payload.obrigacoes || [];

    await db.transaction(async (tx) => {
      for (const c of cliList) {
        const reg = normalizarRegimeCliente(c.regime);
        await tx
          .insert(clientes)
          .values({
            id: c.id,
            razaoSocial: c.razaoSocial,
            cnpj: c.cnpj,
            regime: reg,
            temEmpregados: Boolean(c.temEmpregados),
            temProLabore: Boolean(c.temProLabore),
            entregaEfdReinf: Boolean(c.entregaEfdReinf),
            obrigaEcd: reg === 'lucro_presumido' || reg === 'lucro_real' ? Boolean(c.obrigaEcd) : false,
            declaraDms: Boolean(c.declaraDms),
            declaraSpedIcms: Boolean(c.declaraSpedIcms),
            responsavelId: c.responsavelId || autorUid,
            responsavelNome: safeName(c.responsavelNome, safeAutorNome),
            ativo: Boolean(c.ativo),
            observacoes: c.observacoes || '',
            memberUids: safeUids,
            createdBy: autorUid,
          })
          .onConflictDoUpdate({
            target: clientes.id,
            set: {
              razaoSocial: c.razaoSocial,
              cnpj: c.cnpj,
              regime: reg,
              temEmpregados: Boolean(c.temEmpregados),
              temProLabore: Boolean(c.temProLabore),
              entregaEfdReinf: Boolean(c.entregaEfdReinf),
              obrigaEcd:
                reg === 'lucro_presumido' || reg === 'lucro_real' ? Boolean(c.obrigaEcd) : false,
              declaraDms: Boolean(c.declaraDms),
              declaraSpedIcms: Boolean(c.declaraSpedIcms),
              responsavelId: c.responsavelId || autorUid,
              responsavelNome: safeName(c.responsavelNome, safeAutorNome),
              ativo: Boolean(c.ativo),
              observacoes: c.observacoes || '',
              memberUids: safeUids,
              updatedAt: new Date(),
            },
          });
      }

      for (const r of regList) {
        await tx
          .insert(regrasObrigacoes)
          .values({
            id: r.id,
            codigo: r.codigo,
            nome: r.nome,
            categoria: r.categoria,
            periodicidade: r.periodicidade,
            regimes: r.regimes,
            criteriosPerfil: r.criteriosPerfil,
            tipoDia: r.tipoDia,
            diaReferencia: r.diaReferencia,
            mesesOffset: r.mesesOffset,
            mesFixoEntrega: r.mesFixoEntrega,
            ajusteDiaNaoUtil: r.ajusteDiaNaoUtil,
            baseLegal: r.baseLegal || '',
            ativo: Boolean(r.ativo),
            memberUids: safeUids,
          })
          .onConflictDoUpdate({
            target: regrasObrigacoes.id,
            set: {
              nome: r.nome,
              categoria: r.categoria,
              periodicidade: r.periodicidade,
              regimes: r.regimes,
              criteriosPerfil: r.criteriosPerfil,
              tipoDia: r.tipoDia,
              diaReferencia: r.diaReferencia,
              mesesOffset: r.mesesOffset,
              mesFixoEntrega: r.mesFixoEntrega,
              ajusteDiaNaoUtil: r.ajusteDiaNaoUtil,
              baseLegal: r.baseLegal || '',
              ativo: Boolean(r.ativo),
              memberUids: safeUids,
              updatedAt: new Date(),
            },
          });
      }

      for (const f of ferList) {
        await tx
          .insert(feriados)
          .values({
            id: f.id,
            data: f.data,
            nome: f.nome,
            esfera: f.esfera,
            recorrenteAnual: Boolean(f.recorrenteAnual),
            ativo: Boolean(f.ativo),
            memberUids: safeUids,
          })
          .onConflictDoUpdate({
            target: feriados.id,
            set: {
              data: f.data,
              nome: f.nome,
              esfera: f.esfera,
              recorrenteAnual: Boolean(f.recorrenteAnual),
              ativo: Boolean(f.ativo),
              memberUids: safeUids,
              updatedAt: new Date(),
            },
          });
      }

      for (const o of obList) {
        const reg = normalizarRegimeCliente(o.regime);
        const cat = classificarCategoriaObrigacao({
          categoriaAba: o.categoriaAba,
          codigoRegra: o.codigoRegra,
          nome: o.nome,
          regime: reg,
        });
        await tx
          .insert(obrigacoes)
          .values({
            id: o.id,
            clienteId: o.clienteId,
            clienteNome: o.clienteNome,
            clienteCnpj: o.clienteCnpj,
            regime: reg,
            competencia: o.competencia,
            tipo: o.tipo,
            codigoRegra: o.codigoRegra,
            nome: o.nome,
            categoriaAba: cat,
            vencimentoOriginal: o.vencimentoOriginal,
            vencimentoAtual: o.vencimentoAtual,
            vencimentoEditadoManual: Boolean(o.vencimentoEditadoManual),
            status: o.status,
            dataEnvio: o.dataEnvio || '',
            recibo: o.recibo || '',
            observacao: o.observacao || '',
            responsavelId: o.responsavelId || autorUid,
            responsavelNome: safeName(o.responsavelNome, safeAutorNome),
            criadoPorUid: o.criadoPorUid || autorUid,
            criadoPorNome: safeName(o.criadoPorNome, safeAutorNome),
            criadoEmIso: o.criadoEmIso || agoraIsoSaoPaulo(),
            concluidoPorUid: o.concluidoPorUid || '',
            concluidoPorNome: o.concluidoPorNome || '',
            dataConclusao: o.dataConclusao || '',
            alteradoPorUid: autorUid,
            alteradoPorNome: safeAutorNome,
            alteradoEmIso: agoraIsoSaoPaulo(),
            memberUids: safeUids,
          })
          .onConflictDoUpdate({
            target: obrigacoes.id,
            set: {
              clienteNome: o.clienteNome,
              clienteCnpj: o.clienteCnpj,
              regime: reg,
              competencia: o.competencia,
              nome: o.nome,
              categoriaAba: cat,
              vencimentoAtual: o.vencimentoAtual,
              vencimentoEditadoManual: Boolean(o.vencimentoEditadoManual),
              status: o.status,
              dataEnvio: o.dataEnvio || '',
              recibo: o.recibo || '',
              observacao: o.observacao || '',
              responsavelId: o.responsavelId || autorUid,
              responsavelNome: safeName(o.responsavelNome, safeAutorNome),
              alteradoPorUid: autorUid,
              alteradoPorNome: safeAutorNome,
              alteradoEmIso: agoraIsoSaoPaulo(),
              memberUids: safeUids,
              updatedAt: new Date(),
            },
          });
      }

      await insertAuditoria(tx, {
        entidade: 'backup',
        entidadeId: 'restore_json',
        acao: 'Restauração de backup JSON',
        resumo: `Restaurados ${cliList.length} clientes, ${obList.length} obrigações, ${regList.length} regras e ${ferList.length} feriados.`,
        autorUid,
        autorNome: safeAutorNome,
        memberUids: safeUids,
      });
    });

    return {
      clientes: cliList.length,
      obrigacoes: obList.length,
      regras: regList.length,
      feriados: ferList.length,
    };
  } catch (error) {
    console.error('Database error in restaurarBackupJsonRepo:', error);
    throw new Error('Database error: failed to restore JSON backup', { cause: error });
  }
}
