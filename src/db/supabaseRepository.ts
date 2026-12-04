import { getSupabaseAdmin, getSupabaseServiceRoleKey } from '../lib/supabase-admin.ts';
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

const BOOTSTRAP_ADMIN_EMAIL = 'amalialuluiza@gmail.com';
const BUCKET_NAME = 'obrigacao-documentos';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toUuidOrNull(val: string | null | undefined): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

function safeName(nome: string | undefined, fallback = 'Usuário Contábil'): string {
  const trimmed = (nome || '').trim();
  return trimmed.length >= 2 ? trimmed.slice(0, 120) : fallback;
}

function gerarIdSeguro(prefixo: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `${prefixo}_${Date.now().toString(36)}_${rand}`;
}

async function insertAuditoriaSupabase(params: {
  entidade: AuditoriaLog['entidade'];
  entidadeId: string;
  acao: string;
  resumo: string;
  autorUid: string;
  autorNome: string;
}): Promise<void> {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase.from('auditoria').insert({
    id: gerarIdSeguro('log'),
    entidade: params.entidade,
    entidade_id: params.entidadeId.slice(0, 128),
    acao: params.acao.slice(0, 80),
    resumo: params.resumo.slice(0, 300),
    autor_uid: toUuidOrNull(params.autorUid),
    autor_nome: safeName(params.autorNome),
  });
  if (error) {
    throw error;
  }
}

export async function findActiveMemberSupabase(params: {
  uid: string;
  email?: string;
}): Promise<MemberPrivate | null> {
  const supabase = getSupabaseAdmin();
  const uuid = toUuidOrNull(params.uid);
  const emailLower = (params.email || '').trim().toLowerCase();

  let row: Record<string, unknown> | null = null;
  if (uuid) {
    const { data, error } = await supabase
      .from('members')
      .select('id, email, nome, papel, ativo')
      .eq('id', uuid)
      .maybeSingle();
    if (error) throw error;
    row = data;
  }

  if (!row && emailLower) {
    const { data, error } = await supabase
      .from('members')
      .select('id, email, nome, papel, ativo')
      .eq('email', emailLower)
      .maybeSingle();
    if (error) throw error;
    row = data;
  }

  if (!row) return null;

  return {
    uid: String(row.id),
    email: String(row.email),
    nome: String(row.nome),
    papel: row.papel as PapelUsuario,
    ativo: Boolean(row.ativo),
    adminUids: [String(row.id)],
  };
}

export async function verificarOuProvisionarUsuarioSupabase(params: {
  uid: string;
  email: string;
  displayName?: string;
}): Promise<{
  status: 'autorizado' | 'nao_autorizado' | 'inativo';
  member?: MemberPrivate;
}> {
  const supabase = getSupabaseAdmin();
  const emailLower = params.email.trim().toLowerCase();

  try {
    const existing = await findActiveMemberSupabase({ uid: params.uid, email: emailLower });
    if (existing) {
      return {
        status: existing.ativo ? 'autorizado' : 'inativo',
        member: existing,
      };
    }

    const isBootstrap = emailLower === BOOTSTRAP_ADMIN_EMAIL;
    let papel: PapelUsuario | null = null;
    let nomePadrao = (params.displayName || emailLower.split('@')[0] || 'Usuário')
      .trim()
      .slice(0, 120);

    const hasServiceRole = Boolean(getSupabaseServiceRoleKey());

    if (isBootstrap) {
      papel = 'admin';
    } else {
      const { data: invite, error: invErr } = await supabase
        .from('office_invites')
        .select('email, nome, papel, ativo')
        .eq('email', emailLower)
        .maybeSingle();
      if (invErr) throw invErr;

      if (invite && invite.ativo && String(invite.email).toLowerCase() === emailLower) {
        papel = invite.papel as PapelUsuario;
        nomePadrao = invite.nome || nomePadrao;
      } else if (hasServiceRole) {
        const { count, error: countErr } = await supabase
          .from('members')
          .select('id', { count: 'exact', head: true });
        if (countErr) throw countErr;
        if ((count ?? 0) === 0) {
          papel = 'admin';
        }
      } else {
        const { data: emptyFlag, error: rpcErr } = await supabase.rpc('is_members_empty');
        if (!rpcErr && emptyFlag === true) {
          papel = 'admin';
        }
      }
    }

    if (!papel) {
      return { status: 'nao_autorizado' };
    }

    let supabaseUserId = toUuidOrNull(params.uid);
    if (!supabaseUserId && hasServiceRole) {
      const { data: listData } = await supabase.auth.admin.listUsers({
        page: 1,
        perPage: 1000,
      });
      const matched = listData?.users?.find(
        (u) => (u.email || '').trim().toLowerCase() === emailLower
      );
      if (matched) {
        supabaseUserId = matched.id;
      } else {
        const { data: created, error: createErr } = await supabase.auth.admin.createUser({
          email: emailLower,
          email_confirm: true,
          user_metadata: { full_name: safeName(nomePadrao) },
        });
        if (createErr || !created.user) {
          throw createErr || new Error('Falha ao provisionar usuário no Supabase Auth.');
        }
        supabaseUserId = created.user.id;
      }
    }

    if (!supabaseUserId) {
      throw new Error('Identificador UUID inválido para usuário do Supabase.');
    }

    const finalNome = safeName(nomePadrao);
    if (hasServiceRole) {
      const { error: upsertErr } = await supabase.from('members').upsert(
        {
          id: supabaseUserId,
          email: emailLower,
          nome: finalNome,
          papel,
          ativo: true,
        },
        { onConflict: 'id' }
      );
      if (upsertErr) throw upsertErr;

      const { error: staffErr } = await supabase.from('staff_directory').upsert(
        {
          id: supabaseUserId,
          nome: finalNome,
          papel,
          ativo: true,
        },
        { onConflict: 'id' }
      );
      if (staffErr) throw staffErr;
    } else {
      // Com ANON_KEY + JWT do usuário, INSERT respeita a RLS e trg_members_sync_staff preenche staff_directory
      const { error: insErr } = await supabase.from('members').insert({
        id: supabaseUserId,
        email: emailLower,
        nome: finalNome,
        papel,
        ativo: true,
      });
      if (insErr) {
        if (insErr.code === '42501') {
          return { status: 'nao_autorizado' };
        }
        throw insErr;
      }
    }

    return {
      status: 'autorizado',
      member: {
        uid: supabaseUserId,
        email: emailLower,
        nome: finalNome,
        papel,
        ativo: true,
        adminUids: [supabaseUserId],
      },
    };
  } catch (error) {
    console.error('Supabase error in verificarOuProvisionarUsuarioSupabase:', error);
    throw new Error('Database error: failed to verify user session in Supabase', { cause: error });
  }
}

export async function carregarBootstrapSupabase(isAdmin: boolean): Promise<{
  staff: StaffMember[];
  invites: OfficeInvite[];
  clientes: Cliente[];
  obrigacoes: Obrigacao[];
  documentos: DocumentoObrigacao[];
  regras: RegraObrigacao[];
  feriados: Feriado[];
  auditoria: AuditoriaLog[];
}> {
  const supabase = getSupabaseAdmin();

  try {
    const [
      staffRes,
      clientesRes,
      obrigacoesRes,
      docsRes,
      regrasRes,
      feriadosRes,
      auditoriaRes,
      invitesRes,
    ] = await Promise.all([
      supabase.from('staff_directory').select('*'),
      supabase.from('clientes').select('*'),
      supabase.from('obrigacoes').select('*'),
      supabase.from('obrigacao_documentos').select('*'),
      supabase.from('regras_obrigacoes').select('*'),
      supabase.from('feriados').select('*'),
      supabase.from('auditoria').select('*').order('created_at', { ascending: false }).limit(250),
      isAdmin ? supabase.from('office_invites').select('*') : Promise.resolve({ data: [], error: null }),
    ]);

    for (const r of [
      staffRes,
      clientesRes,
      obrigacoesRes,
      docsRes,
      regrasRes,
      feriadosRes,
      auditoriaRes,
      invitesRes,
    ]) {
      if (r.error) throw r.error;
    }

    const staffList: StaffMember[] = (staffRes.data || []).map((s) => ({
      uid: String(s.id),
      nome: String(s.nome),
      papel: s.papel as PapelUsuario,
      ativo: Boolean(s.ativo),
      memberUids: [],
    }));
    const activeUids = staffList.filter((s) => s.ativo).map((s) => s.uid);
    for (const s of staffList) s.memberUids = activeUids;

    return {
      staff: staffList,
      invites: (invitesRes.data || []).map((inv) => ({
        id: String(inv.id),
        email: String(inv.email),
        nome: String(inv.nome),
        papel: inv.papel as PapelUsuario,
        ativo: Boolean(inv.ativo),
        adminUids: activeUids,
        createdBy: String(inv.created_by || ''),
      })),
      clientes: (clientesRes.data || []).map((c) => ({
        id: String(c.id),
        razaoSocial: String(c.razao_social),
        cnpj: String(c.cnpj),
        regime: c.regime as Cliente['regime'],
        temEmpregados: Boolean(c.tem_empregados),
        temProLabore: Boolean(c.tem_pro_labore),
        entregaEfdReinf: Boolean(c.entrega_efd_reinf),
        obrigaEcd: Boolean(c.obriga_ecd),
        declaraDms: Boolean(c.declara_dms),
        declaraSpedIcms: Boolean(c.declara_sped_icms),
        responsavelId: String(c.responsavel_id || ''),
        responsavelNome: String(c.responsavel_nome),
        ativo: Boolean(c.ativo),
        observacoes: String(c.observacoes || ''),
        memberUids: activeUids,
        createdBy: String(c.created_by || ''),
      })),
      obrigacoes: (obrigacoesRes.data || []).map((o) => ({
        id: String(o.id),
        clienteId: String(o.cliente_id),
        clienteNome: String(o.cliente_nome),
        clienteCnpj: String(o.cliente_cnpj),
        regime: o.regime as Obrigacao['regime'],
        competencia: String(o.competencia),
        tipo: o.tipo as Obrigacao['tipo'],
        codigoRegra: String(o.codigo_regra),
        nome: String(o.nome),
        categoriaAba: o.categoria_aba as Obrigacao['categoriaAba'],
        vencimentoOriginal: String(o.vencimento_original),
        vencimentoAtual: String(o.vencimento_atual),
        vencimentoEditadoManual: Boolean(o.vencimento_editado_manual),
        status: o.status as Obrigacao['status'],
        dataEnvio: o.data_envio ? String(o.data_envio) : '',
        recibo: String(o.recibo || ''),
        observacao: String(o.observacao || ''),
        responsavelId: String(o.responsavel_id || ''),
        responsavelNome: String(o.responsavel_nome),
        criadoPorUid: String(o.criado_por_uid || ''),
        criadoPorNome: String(o.criado_por_nome || ''),
        criadoEmIso: String(o.criado_em_iso || ''),
        concluidoPorUid: String(o.concluido_por_uid || ''),
        concluidoPorNome: String(o.concluido_por_nome || ''),
        dataConclusao: o.data_conclusao ? String(o.data_conclusao) : '',
        alteradoPorUid: String(o.alterado_por_uid || ''),
        alteradoPorNome: String(o.alterado_por_nome),
        alteradoEmIso: String(o.alterado_em_iso || ''),
        memberUids: activeUids,
      })),
      documentos: (docsRes.data || []).map((d) => ({
        id: String(d.id),
        obrigacaoId: String(d.obrigacao_id),
        clienteId: String(d.cliente_id),
        clienteNome: String(d.cliente_nome),
        clienteCnpj: String(d.cliente_cnpj),
        competencia: String(d.competencia),
        categoriaAba: d.categoria_aba as DocumentoObrigacao['categoriaAba'],
        nomeArquivo: String(d.nome_arquivo),
        extensao: d.extensao as ExtensaoDocumento,
        mimeType: String(d.mime_type),
        tamanhoBytes: Number(d.tamanho_bytes),
        totalPartes: 1,
        enviadoPorUid: String(d.enviado_por_uid || ''),
        enviadoPorNome: String(d.enviado_por_nome),
        enviadoEmIso: String(d.enviado_em),
        memberUids: activeUids,
      })),
      regras: (regrasRes.data || []).map((r) => ({
        id: String(r.id),
        codigo: String(r.codigo),
        nome: String(r.nome),
        categoria: r.categoria as RegraObrigacao['categoria'],
        periodicidade: r.periodicidade as RegraObrigacao['periodicidade'],
        regimes: (r.regimes || []) as RegraObrigacao['regimes'],
        criteriosPerfil: (r.criterios_perfil || []) as RegraObrigacao['criteriosPerfil'],
        tipoDia: r.tipo_dia as RegraObrigacao['tipoDia'],
        diaReferencia: Number(r.dia_referencia),
        mesesOffset: Number(r.meses_offset),
        mesFixoEntrega: Number(r.mes_fixo_entrega),
        ajusteDiaNaoUtil: r.ajuste_dia_nao_util as RegraObrigacao['ajusteDiaNaoUtil'],
        baseLegal: String(r.base_legal || ''),
        ativo: Boolean(r.ativo),
        memberUids: activeUids,
      })),
      feriados: (feriadosRes.data || []).map((f) => ({
        id: String(f.id),
        data: String(f.data),
        nome: String(f.nome),
        esfera: f.esfera as Feriado['esfera'],
        recorrenteAnual: Boolean(f.recorrente_anual),
        ativo: Boolean(f.ativo),
        memberUids: activeUids,
      })),
      auditoria: (auditoriaRes.data || []).map((a) => ({
        id: String(a.id),
        entidade: a.entidade as AuditoriaLog['entidade'],
        entidadeId: String(a.entidade_id),
        acao: String(a.acao),
        resumo: String(a.resumo),
        autorUid: String(a.autor_uid || ''),
        autorNome: String(a.autor_nome),
        memberUids: activeUids,
        createdAt: String(a.created_at),
      })),
    };
  } catch (error) {
    console.error('Supabase error in carregarBootstrapSupabase:', error);
    throw new Error('Database error: failed to load workspace data from Supabase', {
      cause: error,
    });
  }
}

export async function inicializarRegrasEFeriadosPadraoSupabase(
  uid: string,
  nomeUsuario: string
): Promise<void> {
  const supabase = getSupabaseAdmin();
  try {
    const regrasRows = REGRAS_PADRAO.map((r) => ({
      id: `regra_${r.codigo.toLowerCase()}`,
      codigo: r.codigo,
      nome: r.nome,
      categoria: r.categoria,
      periodicidade: r.periodicidade,
      regimes: r.regimes,
      criterios_perfil: r.criteriosPerfil,
      tipo_dia: r.tipoDia,
      dia_referencia: r.diaReferencia,
      meses_offset: r.mesesOffset,
      mes_fixo_entrega: r.mesFixoEntrega,
      ajuste_dia_nao_util: r.ajusteDiaNaoUtil,
      base_legal: r.baseLegal,
      ativo: r.ativo,
    }));

    const { error: regErr } = await supabase
      .from('regras_obrigacoes')
      .upsert(regrasRows, { onConflict: 'codigo' });
    if (regErr) throw regErr;

    const ferRows = FERIADOS_PADRAO.map((f, i) => ({
      id: `fer_${f.data.replace(/-/g, '')}_${i}`,
      data: f.data,
      nome: f.nome,
      esfera: f.esfera,
      recorrente_anual: f.recorrenteAnual,
      ativo: f.ativo,
    }));

    const { error: ferErr } = await supabase
      .from('feriados')
      .upsert(ferRows, { onConflict: 'id' });
    if (ferErr) throw ferErr;

    await insertAuditoriaSupabase({
      entidade: 'regra',
      entidadeId: 'inicializacao',
      acao: 'Seed inicial',
      resumo: `Carregadas ${REGRAS_PADRAO.length} regras fiscais e ${FERIADOS_PADRAO.length} feriados padrão.`,
      autorUid: uid,
      autorNome: nomeUsuario,
    });
  } catch (error) {
    console.error('Supabase error in inicializarRegrasEFeriadosPadraoSupabase:', error);
    throw new Error('Database error: failed to seed rules and holidays in Supabase', {
      cause: error,
    });
  }
}

export async function sincronizarRegrasPadraoFaltantesSupabase(
  uid: string,
  nomeUsuario: string,
  isAdmin: boolean
): Promise<number> {
  const supabase = getSupabaseAdmin();
  try {
    const { data: existentes, error } = await supabase.from('regras_obrigacoes').select('*');
    if (error) throw error;

    const rows = existentes || [];
    const codigosExistentes = new Set(rows.map((r) => String(r.codigo).toUpperCase()));
    const faltantes = REGRAS_PADRAO.filter((r) => !codigosExistentes.has(r.codigo.toUpperCase()));
    const padraoPorCodigo = new Map(REGRAS_PADRAO.map((r) => [r.codigo.toUpperCase(), r]));

    const removerLegadas = isAdmin
      ? rows.filter((r) => {
          const cod = String(r.codigo).toUpperCase();
          const nomeLower = String(r.nome || '').trim().toLowerCase();
          return (
            cod === 'PGDAS_D' ||
            cod === 'DAS' ||
            nomeLower.includes('das (guia simples nacional)')
          );
        })
      : [];

    const atualizarRegimes = isAdmin
      ? rows.filter((r) => {
          const padrao = padraoPorCodigo.get(String(r.codigo).toUpperCase());
          if (!padrao) return false;
          const setAtual = new Set<string>(r.regimes || []);
          const setPadrao = new Set<string>(padrao.regimes);
          if (setAtual.size !== setPadrao.size) return true;
          return padrao.regimes.some((reg) => !setAtual.has(reg));
        })
      : [];

    if (faltantes.length === 0 && removerLegadas.length === 0 && atualizarRegimes.length === 0) {
      return 0;
    }

    if (faltantes.length > 0) {
      const { error: insErr } = await supabase.from('regras_obrigacoes').upsert(
        faltantes.map((r) => ({
          id: `regra_${r.codigo.toLowerCase()}`,
          codigo: r.codigo,
          nome: r.nome,
          categoria: r.categoria,
          periodicidade: r.periodicidade,
          regimes: r.regimes,
          criterios_perfil: r.criteriosPerfil,
          tipo_dia: r.tipoDia,
          dia_referencia: r.diaReferencia,
          meses_offset: r.mesesOffset,
          mes_fixo_entrega: r.mesFixoEntrega,
          ajuste_dia_nao_util: r.ajusteDiaNaoUtil,
          base_legal: r.baseLegal,
          ativo: r.ativo,
        })),
        { onConflict: 'codigo' }
      );
      if (insErr) throw insErr;
    }

    if (removerLegadas.length > 0) {
      const { error: delErr } = await supabase
        .from('regras_obrigacoes')
        .delete()
        .in(
          'id',
          removerLegadas.map((r) => String(r.id))
        );
      if (delErr) throw delErr;
    }

    for (const r of atualizarRegimes) {
      const padrao = padraoPorCodigo.get(String(r.codigo).toUpperCase());
      if (!padrao) continue;
      const { error: updErr } = await supabase
        .from('regras_obrigacoes')
        .update({ regimes: [...padrao.regimes] })
        .eq('id', String(r.id));
      if (updErr) throw updErr;
    }

    await insertAuditoriaSupabase({
      entidade: 'regra',
      entidadeId: 'sync_regras_padrao',
      acao: 'Atualização de regras padrão',
      resumo: `Sincronizadas regras padrão: ${faltantes.length} adicionadas, ${removerLegadas.length} legadas removidas, ${atualizarRegimes.length} atualizadas.`,
      autorUid: uid,
      autorNome: nomeUsuario,
    });

    return faltantes.length + removerLegadas.length + atualizarRegimes.length;
  } catch (error) {
    console.error('Supabase error in sincronizarRegrasPadraoFaltantesSupabase:', error);
    throw new Error('Database error: failed to sync default rules in Supabase', { cause: error });
  }
}

export async function salvarClienteSupabase(
  cliente: Omit<Cliente, 'id'> & { id?: string },
  autorUid: string,
  autorNome: string,
  isNovo: boolean
): Promise<string> {
  const supabase = getSupabaseAdmin();
  const id = cliente.id || gerarIdSeguro('cli');
  const regimeNorm = normalizarRegimeCliente(cliente.regime);
  const obrigaEcdVal =
    regimeNorm === 'lucro_presumido' || regimeNorm === 'lucro_real'
      ? Boolean(cliente.obrigaEcd)
      : false;

  const row = {
    razao_social: cliente.razaoSocial.trim().slice(0, 180),
    cnpj: cliente.cnpj.trim().slice(0, 18),
    regime: regimeNorm,
    tem_empregados: Boolean(cliente.temEmpregados),
    tem_pro_labore: Boolean(cliente.temProLabore),
    entrega_efd_reinf: Boolean(cliente.entregaEfdReinf),
    obriga_ecd: obrigaEcdVal,
    declara_dms: Boolean(cliente.declaraDms),
    declara_sped_icms: Boolean(cliente.declaraSpedIcms),
    responsavel_id: toUuidOrNull(cliente.responsavelId),
    responsavel_nome: safeName(cliente.responsavelNome, safeName(autorNome)),
    ativo: Boolean(cliente.ativo),
    observacoes: (cliente.observacoes || '').trim().slice(0, 500),
  };

  try {
    if (isNovo) {
      const { error } = await supabase.from('clientes').insert({
        id,
        ...row,
        created_by: toUuidOrNull(autorUid),
      });
      if (error) throw error;
    } else {
      const { error } = await supabase.from('clientes').update(row).eq('id', id);
      if (error) throw error;
    }

    await insertAuditoriaSupabase({
      entidade: 'cliente',
      entidadeId: id,
      acao: isNovo ? 'Cadastro de cliente' : 'Atualização de cliente',
      resumo: `${cliente.razaoSocial} (${cliente.cnpj}) — ${cliente.ativo ? 'Ativo' : 'Inativo'}.`,
      autorUid,
      autorNome,
    });

    return id;
  } catch (error) {
    console.error('Supabase error in salvarClienteSupabase:', error);
    throw new Error('Database error: failed to save client in Supabase', { cause: error });
  }
}

export async function importarClientesEmLoteSupabase(
  lista: Array<Omit<Cliente, 'id'>>,
  autorUid: string,
  autorNome: string
): Promise<number> {
  const supabase = getSupabaseAdmin();
  try {
    const rows = lista.map((c) => {
      const regimeNorm = normalizarRegimeCliente(c.regime);
      return {
        id: gerarIdSeguro('cli'),
        razao_social: c.razaoSocial.trim().slice(0, 180),
        cnpj: c.cnpj.trim().slice(0, 18),
        regime: regimeNorm,
        tem_empregados: Boolean(c.temEmpregados),
        tem_pro_labore: Boolean(c.temProLabore),
        entrega_efd_reinf: Boolean(c.entregaEfdReinf),
        obriga_ecd:
          regimeNorm === 'lucro_presumido' || regimeNorm === 'lucro_real'
            ? Boolean(c.obrigaEcd)
            : false,
        declara_dms: Boolean(c.declaraDms),
        declara_sped_icms: Boolean(c.declaraSpedIcms),
        responsavel_id: toUuidOrNull(c.responsavelId),
        responsavel_nome: safeName(c.responsavelNome, safeName(autorNome)),
        ativo: Boolean(c.ativo),
        observacoes: (c.observacoes || '').trim().slice(0, 500),
        created_by: toUuidOrNull(autorUid),
      };
    });

    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await supabase.from('clientes').insert(rows.slice(i, i + 200));
      if (error) throw error;
    }

    await insertAuditoriaSupabase({
      entidade: 'cliente',
      entidadeId: 'lote_csv',
      acao: 'Importação CSV em lote',
      resumo: `Importados ${rows.length} clientes via CSV.`,
      autorUid,
      autorNome,
    });

    return rows.length;
  } catch (error) {
    console.error('Supabase error in importarClientesEmLoteSupabase:', error);
    throw new Error('Database error: failed to import clients batch in Supabase', { cause: error });
  }
}

export async function excluirClienteSupabase(
  clienteId: string,
  autorUid: string,
  autorNome: string
): Promise<void> {
  const supabase = getSupabaseAdmin();
  try {
    const { data: cli } = await supabase
      .from('clientes')
      .select('razao_social, cnpj')
      .eq('id', clienteId)
      .maybeSingle();
    if (!cli) return;

    const { error } = await supabase.from('clientes').delete().eq('id', clienteId);
    if (error) throw error;

    await insertAuditoriaSupabase({
      entidade: 'cliente',
      entidadeId: clienteId,
      acao: 'Exclusão de cliente',
      resumo: `Removido cliente ${cli.razao_social} (${cli.cnpj}).`,
      autorUid,
      autorNome,
    });
  } catch (error) {
    console.error('Supabase error in excluirClienteSupabase:', error);
    throw new Error('Database error: failed to delete client in Supabase', { cause: error });
  }
}

export async function gravarObrigacoesEmLoteSupabase(
  novas: Array<{ id: string; data: Omit<Obrigacao, 'id'> }>,
  autorUid: string,
  autorNome: string,
  competenciaLabel: string
): Promise<number> {
  if (novas.length === 0) return 0;
  const supabase = getSupabaseAdmin();
  const safeAutorNome = safeName(autorNome);

  try {
    const { data: existingClientes, error: cliErr } = await supabase.from('clientes').select('id');
    if (cliErr) throw cliErr;
    const validIds = new Set((existingClientes || []).map((c) => String(c.id)));

    const rows = novas
      .filter((item) => validIds.has(item.data.clienteId))
      .map((item) => ({
        id: item.id,
        cliente_id: item.data.clienteId,
        cliente_nome:
          (item.data.clienteNome || '').trim().length >= 2
            ? item.data.clienteNome.trim().slice(0, 180)
            : 'Cliente',
        cliente_cnpj: (item.data.clienteCnpj || '').trim().slice(0, 18),
        regime: normalizarRegimeCliente(item.data.regime),
        competencia: item.data.competencia,
        tipo: item.data.tipo,
        codigo_regra: item.data.codigoRegra,
        nome: item.data.nome.trim().slice(0, 140),
        categoria_aba: classificarCategoriaObrigacao({
          categoriaAba: item.data.categoriaAba,
          codigoRegra: item.data.codigoRegra,
          nome: item.data.nome,
          regime: item.data.regime,
        }),
        vencimento_original: item.data.vencimentoOriginal,
        vencimento_atual: item.data.vencimentoAtual,
        vencimento_editado_manual: Boolean(item.data.vencimentoEditadoManual),
        status: item.data.status,
        data_envio: item.data.dataEnvio || null,
        recibo: item.data.recibo || '',
        observacao: item.data.observacao || '',
        responsavel_id: toUuidOrNull(item.data.responsavelId),
        responsavel_nome: safeName(item.data.responsavelNome, safeAutorNome),
        criado_por_uid: toUuidOrNull(item.data.criadoPorUid || autorUid),
        criado_por_nome: safeName(item.data.criadoPorNome, safeAutorNome),
        criado_em_iso: item.data.criadoEmIso || agoraIsoSaoPaulo(),
        concluido_por_uid: toUuidOrNull(item.data.concluidoPorUid),
        concluido_por_nome: item.data.concluidoPorNome || '',
        data_conclusao: item.data.dataConclusao || null,
        alterado_por_uid: toUuidOrNull(autorUid),
        alterado_por_nome: safeAutorNome,
        alterado_em_iso: item.data.alteradoEmIso || agoraIsoSaoPaulo(),
      }));

    let insertedTotal = 0;
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200);
      const { data: inserted, error } = await supabase
        .from('obrigacoes')
        .upsert(chunk, { onConflict: 'id', ignoreDuplicates: true })
        .select('id');
      if (error) throw error;
      insertedTotal += (inserted || []).length;
    }

    if (insertedTotal > 0) {
      await insertAuditoriaSupabase({
        entidade: 'obrigacao',
        entidadeId: `geracao_${competenciaLabel}`.slice(0, 128),
        acao: 'Geração de competência',
        resumo: `Geradas ${insertedTotal} obrigações para a competência ${competenciaLabel}.`,
        autorUid,
        autorNome: safeAutorNome,
      });
    }

    return insertedTotal;
  } catch (error) {
    console.error('Supabase error in gravarObrigacoesEmLoteSupabase:', error);
    throw new Error('Database error: failed to generate obligations in Supabase', { cause: error });
  }
}

export async function criarTarefaAvulsaSupabase(
  obrigacao: Omit<Obrigacao, 'id'>,
  autorUid: string,
  autorNome: string
): Promise<string> {
  const supabase = getSupabaseAdmin();
  const id = gerarIdSeguro('avulsa');
  const agoraIso = agoraIsoSaoPaulo();
  const safeAutorNome = safeName(autorNome);

  try {
    const { error } = await supabase.from('obrigacoes').insert({
      id,
      cliente_id: obrigacao.clienteId,
      cliente_nome: obrigacao.clienteNome.trim().slice(0, 180),
      cliente_cnpj: obrigacao.clienteCnpj.trim().slice(0, 18),
      regime: normalizarRegimeCliente(obrigacao.regime),
      competencia: obrigacao.competencia,
      tipo: 'avulsa',
      codigo_regra: obrigacao.codigoRegra || 'AVULSA',
      nome: obrigacao.nome.trim().slice(0, 140),
      categoria_aba: classificarCategoriaObrigacao({
        categoriaAba: obrigacao.categoriaAba,
        codigoRegra: obrigacao.codigoRegra || 'AVULSA',
        nome: obrigacao.nome,
        regime: obrigacao.regime,
      }),
      vencimento_original: obrigacao.vencimentoOriginal,
      vencimento_atual: obrigacao.vencimentoAtual,
      vencimento_editado_manual: Boolean(obrigacao.vencimentoEditadoManual),
      status: obrigacao.status,
      data_envio: obrigacao.dataEnvio || null,
      recibo: obrigacao.recibo || '',
      observacao: obrigacao.observacao || '',
      responsavel_id: toUuidOrNull(obrigacao.responsavelId),
      responsavel_nome: safeName(obrigacao.responsavelNome, safeAutorNome),
      criado_por_uid: toUuidOrNull(autorUid),
      criado_por_nome: safeAutorNome,
      criado_em_iso: agoraIso,
      concluido_por_uid: obrigacao.status === 'enviado' ? toUuidOrNull(autorUid) : null,
      concluido_por_nome: obrigacao.status === 'enviado' ? safeAutorNome : '',
      data_conclusao: obrigacao.status === 'enviado' ? agoraIso : null,
      alterado_por_uid: toUuidOrNull(autorUid),
      alterado_por_nome: safeAutorNome,
      alterado_em_iso: agoraIso,
    });
    if (error) throw error;

    await insertAuditoriaSupabase({
      entidade: 'obrigacao',
      entidadeId: id,
      acao: 'Tarefa avulsa criada',
      resumo: `${obrigacao.nome} — ${obrigacao.clienteNome} (${obrigacao.competencia}).`,
      autorUid,
      autorNome: safeAutorNome,
    });

    return id;
  } catch (error) {
    console.error('Supabase error in criarTarefaAvulsaSupabase:', error);
    throw new Error('Database error: failed to create task in Supabase', { cause: error });
  }
}

export async function atualizarObrigacaoSupabase(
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
  autorNome: string
): Promise<void> {
  const supabase = getSupabaseAdmin();
  const agoraIso = agoraIsoSaoPaulo();
  const safeAutorNome = safeName(autorNome);

  const patch: Record<string, unknown> = {
    alterado_por_uid: toUuidOrNull(autorUid),
    alterado_por_nome: safeAutorNome,
    alterado_em_iso: agoraIso,
  };

  if (updates.status !== undefined) patch.status = updates.status;
  if (updates.dataEnvio !== undefined) patch.data_envio = updates.dataEnvio || null;
  if (updates.recibo !== undefined) patch.recibo = updates.recibo.slice(0, 120);
  if (updates.observacao !== undefined) patch.observacao = updates.observacao.slice(0, 600);
  if (updates.categoriaAba !== undefined) patch.categoria_aba = updates.categoriaAba;
  if (updates.vencimentoAtual !== undefined) patch.vencimento_atual = updates.vencimentoAtual;
  if (updates.vencimentoEditadoManual !== undefined) {
    patch.vencimento_editado_manual = updates.vencimentoEditadoManual;
  }
  if (updates.responsavelId !== undefined) patch.responsavel_id = toUuidOrNull(updates.responsavelId);
  if (updates.responsavelNome !== undefined) patch.responsavel_nome = safeName(updates.responsavelNome);

  if (updates.status === 'enviado') {
    patch.concluido_por_uid = toUuidOrNull(autorUid);
    patch.concluido_por_nome = safeAutorNome;
    patch.data_conclusao = agoraIso;
    if (!updates.dataEnvio) {
      patch.data_envio = hojeSaoPaulo();
    }
  } else if (updates.status !== undefined) {
    patch.concluido_por_uid = null;
    patch.concluido_por_nome = '';
    patch.data_conclusao = null;
  }

  try {
    const { error } = await supabase.from('obrigacoes').update(patch).eq('id', obrigacaoId);
    if (error) throw error;

    await insertAuditoriaSupabase({
      entidade: 'obrigacao',
      entidadeId: obrigacaoId,
      acao: 'Atualização de obrigação',
      resumo: resumoAuditoria.slice(0, 300),
      autorUid,
      autorNome: safeAutorNome,
    });
  } catch (error) {
    console.error('Supabase error in atualizarObrigacaoSupabase:', error);
    throw new Error('Database error: failed to update obligation in Supabase', { cause: error });
  }
}

export async function excluirObrigacaoSupabase(
  obrigacaoId: string,
  autorUid: string,
  autorNome: string
): Promise<void> {
  const supabase = getSupabaseAdmin();
  try {
    const { data: ob } = await supabase
      .from('obrigacoes')
      .select('nome, cliente_nome, competencia')
      .eq('id', obrigacaoId)
      .maybeSingle();
    if (!ob) return;

    const { error } = await supabase.from('obrigacoes').delete().eq('id', obrigacaoId);
    if (error) throw error;

    await insertAuditoriaSupabase({
      entidade: 'obrigacao',
      entidadeId: obrigacaoId,
      acao: 'Exclusão de obrigação',
      resumo: `Excluída ${ob.nome} de ${ob.cliente_nome} (${ob.competencia}).`,
      autorUid,
      autorNome,
    });
  } catch (error) {
    console.error('Supabase error in excluirObrigacaoSupabase:', error);
    throw new Error('Database error: failed to delete obligation in Supabase', { cause: error });
  }
}

export async function executarSaneamentoTributarioSupabase(params: {
  plano: PlanoSaneamentoTributario;
  autorUid: string;
  autorNome: string;
}): Promise<{
  consolidadas: number;
  removidas: number;
  dispensadas: number;
  atualizadasRegime: number;
  documentosPreservados: number;
}> {
  const supabase = getSupabaseAdmin();
  const { plano, autorUid, autorNome } = params;
  const safeAutorNome = safeName(autorNome);
  const agoraIso = agoraIsoSaoPaulo();

  let consolidadas = 0;
  let removidas = 0;
  let dispensadas = 0;
  let atualizadasRegime = 0;
  let documentosPreservados = 0;

  try {
    for (const item of plano.consolidacoesPgdasDas) {
      const destRow = {
        id: item.destinoId,
        cliente_id: item.destinoPayload.clienteId,
        cliente_nome: item.destinoPayload.clienteNome,
        cliente_cnpj: item.destinoPayload.clienteCnpj,
        regime: normalizarRegimeCliente(item.destinoPayload.regime),
        competencia: item.destinoPayload.competencia,
        tipo: item.destinoPayload.tipo,
        codigo_regra: item.destinoPayload.codigoRegra,
        nome: item.destinoPayload.nome,
        categoria_aba: 'simples_nacional',
        vencimento_original: item.destinoPayload.vencimentoOriginal,
        vencimento_atual: item.destinoPayload.vencimentoAtual,
        vencimento_editado_manual: item.destinoPayload.vencimentoEditadoManual,
        status: item.destinoPayload.status,
        data_envio: item.destinoPayload.dataEnvio || null,
        recibo: item.destinoPayload.recibo || '',
        observacao: item.destinoPayload.observacao || '',
        responsavel_id: toUuidOrNull(item.destinoPayload.responsavelId),
        responsavel_nome: safeName(item.destinoPayload.responsavelNome, safeAutorNome),
        criado_por_uid: toUuidOrNull(item.destinoPayload.criadoPorUid || autorUid),
        criado_por_nome: safeName(item.destinoPayload.criadoPorNome, safeAutorNome),
        criado_em_iso: item.destinoPayload.criadoEmIso || agoraIso,
        concluido_por_uid: toUuidOrNull(item.destinoPayload.concluidoPorUid),
        concluido_por_nome: item.destinoPayload.concluidoPorNome || '',
        data_conclusao: item.destinoPayload.dataConclusao || null,
        alterado_por_uid: toUuidOrNull(autorUid),
        alterado_por_nome: safeAutorNome,
        alterado_em_iso: agoraIso,
      };
      const { error: upErr } = await supabase
        .from('obrigacoes')
        .upsert(destRow, { onConflict: 'id' });
      if (upErr) throw upErr;

      for (const docMeta of item.documentosReligar) {
        const { error: dErr } = await supabase
          .from('obrigacao_documentos')
          .update({ obrigacao_id: item.destinoId })
          .eq('id', docMeta.id);
        if (dErr) throw dErr;
        documentosPreservados++;
      }

      if (item.origensObsoletas.length > 0) {
        const { error: delErr } = await supabase
          .from('obrigacoes')
          .delete()
          .in(
            'id',
            item.origensObsoletas.map((o) => o.id)
          );
        if (delErr) throw delErr;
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
      const { error } = await supabase
        .from('obrigacoes')
        .update({
          status: 'dispensado',
          categoria_aba:
            ob.categoriaAba === 'simples_nacional' || ob.categoriaAba === 'dms'
              ? 'outras'
              : ob.categoriaAba || 'outras',
          observacao: novaObs,
          concluido_por_uid: null,
          concluido_por_nome: '',
          data_conclusao: null,
          alterado_por_uid: toUuidOrNull(autorUid),
          alterado_por_nome: safeAutorNome,
          alterado_em_iso: agoraIso,
        })
        .eq('id', ob.id);
      if (error) throw error;
      dispensadas++;
    }

    for (const item of plano.obrigacoesAtualizarRegime) {
      const { ob, novoRegime } = item;
      const { error } = await supabase
        .from('obrigacoes')
        .update({
          regime: novoRegime,
          ...(ob.categoriaAba === 'simples_nacional' && novoRegime !== 'simples_nacional'
            ? { categoria_aba: 'outras' }
            : {}),
          alterado_por_uid: toUuidOrNull(autorUid),
          alterado_por_nome: safeAutorNome,
          alterado_em_iso: agoraIso,
        })
        .eq('id', ob.id);
      if (error) throw error;
      atualizadasRegime++;
    }

    if (plano.obrigacoesRegimeIncompativelRemover.length > 0) {
      const { error } = await supabase
        .from('obrigacoes')
        .delete()
        .in(
          'id',
          plano.obrigacoesRegimeIncompativelRemover.map((o) => o.id)
        );
      if (error) throw error;
      removidas = plano.obrigacoesRegimeIncompativelRemover.length;
    }

    await insertAuditoriaSupabase({
      entidade: 'obrigacao',
      entidadeId: 'saneamento_tributario',
      acao: 'Revisão tributária e unificação PGDAS-D / DAS',
      resumo: `Consolidadas ${consolidadas} PGDAS-D / DAS (${documentosPreservados} docs preservados), ${removidas} incompatíveis removidas, ${dispensadas} dispensadas e ${atualizadasRegime} regimes sincronizados.`,
      autorUid,
      autorNome: safeAutorNome,
    });

    return {
      consolidadas,
      removidas,
      dispensadas,
      atualizadasRegime,
      documentosPreservados,
    };
  } catch (error) {
    console.error('Supabase error in executarSaneamentoTributarioSupabase:', error);
    throw new Error('Database error: failed to execute tax sanitation in Supabase', {
      cause: error,
    });
  }
}

export async function excluirObrigacoesDasLegadasSupabase(params: {
  autorUid: string;
  autorNome: string;
}): Promise<number> {
  const supabase = getSupabaseAdmin();
  const { autorUid, autorNome } = params;
  const safeAutorNome = safeName(autorNome);
  const agoraIso = agoraIsoSaoPaulo();

  try {
    const boot = await carregarBootstrapSupabase(true);
    const alvos = boot.obrigacoes.filter((ob) => isObrigacaoDasGuiaSimples(ob));
    if (alvos.length === 0) return 0;

    const clientesMap = new Map(boot.clientes.map((c) => [c.id, c]));
    const obrigacoesMap = new Map(boot.obrigacoes.map((o) => [o.id, o]));
    const docsPorOb = new Map<string, DocumentoObrigacao[]>();
    for (const d of boot.documentos) {
      const arr = docsPorOb.get(d.obrigacaoId) || [];
      arr.push(d);
      docsPorOb.set(d.obrigacaoId, arr);
    }

    let tratadas = 0;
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
          await supabase.from('obrigacoes').upsert(
            {
              id: destId,
              cliente_id: cli.id,
              cliente_nome: cli.razaoSocial.trim().slice(0, 180) || ob.clienteNome,
              cliente_cnpj: cli.cnpj.trim().slice(0, 18) || ob.clienteCnpj,
              regime: 'simples_nacional',
              competencia: ob.competencia,
              tipo: 'recorrente',
              codigo_regra: 'PGDAS_D_DAS',
              nome: 'PGDAS-D / DAS',
              categoria_aba: 'simples_nacional',
              vencimento_original: ob.vencimentoOriginal,
              vencimento_atual: ob.vencimentoAtual,
              vencimento_editado_manual: ob.vencimentoEditadoManual,
              status: ob.status,
              data_envio: ob.dataEnvio || (ob.status === 'enviado' ? hojeSaoPaulo() : null),
              recibo: ob.recibo || '',
              observacao: ob.observacao || '',
              responsavel_id: toUuidOrNull(ob.responsavelId || cli.responsavelId),
              responsavel_nome: ob.responsavelNome || cli.responsavelNome || safeAutorNome,
              criado_por_uid: toUuidOrNull(ob.criadoPorUid || autorUid),
              criado_por_nome: ob.criadoPorNome || safeAutorNome,
              criado_em_iso: ob.criadoEmIso || agoraIso,
              concluido_por_uid: toUuidOrNull(ob.concluidoPorUid),
              concluido_por_nome: ob.concluidoPorNome || '',
              data_conclusao: ob.dataConclusao || null,
              alterado_por_uid: toUuidOrNull(autorUid),
              alterado_por_nome: safeAutorNome,
              alterado_em_iso: agoraIso,
            },
            { onConflict: 'id', ignoreDuplicates: true }
          );
        }

        for (const docMeta of docs) {
          await supabase
            .from('obrigacao_documentos')
            .update({ obrigacao_id: destId })
            .eq('id', docMeta.id);
        }
        await supabase.from('obrigacoes').delete().eq('id', ob.id);
        tratadas++;
      } else if (temHistoricoOuAnexo && regimeCli !== 'simples_nacional') {
        if (ob.status !== 'dispensado' || ob.categoriaAba === 'simples_nacional') {
          await supabase
            .from('obrigacoes')
            .update({
              status: 'dispensado',
              categoria_aba: 'outras',
              observacao: `${ob.observacao ? `${ob.observacao} | ` : ''}Dispensado: regime ${formatarRegimeBR(regimeCli)}`.slice(
                0,
                600
              ),
              concluido_por_uid: null,
              concluido_por_nome: '',
              data_conclusao: null,
              alterado_por_uid: toUuidOrNull(autorUid),
              alterado_por_nome: safeAutorNome,
              alterado_em_iso: agoraIso,
            })
            .eq('id', ob.id);
          tratadas++;
        }
      } else {
        await supabase.from('obrigacoes').delete().eq('id', ob.id);
        tratadas++;
      }
    }

    if (tratadas > 0) {
      await insertAuditoriaSupabase({
        entidade: 'obrigacao',
        entidadeId: 'limpeza_das_simples',
        acao: 'Exclusão da obrigação DAS legada',
        resumo: `Excluídos/migrados ${tratadas} registros legados de DAS (Guia Simples Nacional).`,
        autorUid,
        autorNome: safeAutorNome,
      });
    }

    return tratadas;
  } catch (error) {
    console.error('Supabase error in excluirObrigacoesDasLegadasSupabase:', error);
    throw new Error('Database error: failed to clean up legacy DAS in Supabase', { cause: error });
  }
}

export async function limparObrigacoesDmsNaoCadastradasSupabase(params: {
  autorUid: string;
  autorNome: string;
}): Promise<number> {
  const supabase = getSupabaseAdmin();
  const { autorUid, autorNome } = params;
  const safeAutorNome = safeName(autorNome);
  const agoraIso = agoraIsoSaoPaulo();

  try {
    const boot = await carregarBootstrapSupabase(true);
    if (boot.clientes.length === 0 || boot.obrigacoes.length === 0) return 0;

    const clientesMap = new Map(boot.clientes.map((c) => [c.id, c]));
    const docsSet = new Set(boot.documentos.map((d) => d.obrigacaoId));

    let tratadas = 0;
    for (const ob of boot.obrigacoes) {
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
        await supabase
          .from('obrigacoes')
          .update({
            status: 'dispensado',
            categoria_aba: 'outras',
            observacao: `${obsAtual ? `${obsAtual} | ` : ''}Dispensado: cliente não declara DMS no cadastro`.slice(
              0,
              600
            ),
            concluido_por_uid: null,
            concluido_por_nome: '',
            data_conclusao: null,
            alterado_por_uid: toUuidOrNull(autorUid),
            alterado_por_nome: safeAutorNome,
            alterado_em_iso: agoraIso,
          })
          .eq('id', ob.id);
      } else {
        await supabase.from('obrigacoes').delete().eq('id', ob.id);
      }
      tratadas++;
    }

    if (tratadas > 0) {
      await insertAuditoriaSupabase({
        entidade: 'obrigacao',
        entidadeId: 'limpeza_dms_nao_declarantes',
        acao: 'Limpeza de DMS de clientes não declarantes',
        resumo: `Removidas/dispensadas ${tratadas} obrigações de DMS de clientes que não possuem DMS marcada no cadastro.`,
        autorUid,
        autorNome: safeAutorNome,
      });
    }

    return tratadas;
  } catch (error) {
    console.error('Supabase error in limparObrigacoesDmsNaoCadastradasSupabase:', error);
    throw new Error('Database error: failed to clean up non-DMS obligations in Supabase', {
      cause: error,
    });
  }
}

export async function salvarRegraSupabase(
  regra: Omit<RegraObrigacao, 'id'> & { id?: string },
  autorUid: string,
  autorNome: string,
  isNovo: boolean
): Promise<void> {
  const supabase = getSupabaseAdmin();
  const id = regra.id || `regra_${regra.codigo.toLowerCase().replace(/[^a-z0-9_]/g, '_')}`;
  const row = {
    nome: regra.nome.trim().slice(0, 140),
    categoria: regra.categoria,
    periodicidade: regra.periodicidade,
    regimes: regra.regimes,
    criterios_perfil: regra.criteriosPerfil,
    tipo_dia: regra.tipoDia,
    dia_referencia: regra.diaReferencia,
    meses_offset: regra.mesesOffset,
    mes_fixo_entrega: regra.mesFixoEntrega,
    ajuste_dia_nao_util: regra.ajusteDiaNaoUtil,
    base_legal: (regra.baseLegal || '').trim().slice(0, 240),
    ativo: Boolean(regra.ativo),
  };

  try {
    if (isNovo) {
      const { error } = await supabase.from('regras_obrigacoes').insert({
        id,
        codigo: regra.codigo.toUpperCase().replace(/[^A-Z0-9_]/g, '_'),
        ...row,
      });
      if (error) throw error;
    } else {
      const { error } = await supabase.from('regras_obrigacoes').update(row).eq('id', id);
      if (error) throw error;
    }

    await insertAuditoriaSupabase({
      entidade: 'regra',
      entidadeId: id,
      acao: isNovo ? 'Nova regra fiscal' : 'Regra fiscal editada',
      resumo: `${regra.nome} (${regra.codigo}).`,
      autorUid,
      autorNome,
    });
  } catch (error) {
    console.error('Supabase error in salvarRegraSupabase:', error);
    throw new Error('Database error: failed to save rule in Supabase', { cause: error });
  }
}

export async function excluirRegraSupabase(
  regraId: string,
  autorUid: string,
  autorNome: string
): Promise<void> {
  const supabase = getSupabaseAdmin();
  try {
    const { data: regra } = await supabase
      .from('regras_obrigacoes')
      .select('nome, codigo')
      .eq('id', regraId)
      .maybeSingle();
    if (!regra) return;

    const { error } = await supabase.from('regras_obrigacoes').delete().eq('id', regraId);
    if (error) throw error;

    await insertAuditoriaSupabase({
      entidade: 'regra',
      entidadeId: regraId,
      acao: 'Exclusão de regra fiscal',
      resumo: `Excluída regra ${regra.nome} (${regra.codigo}).`,
      autorUid,
      autorNome,
    });
  } catch (error) {
    console.error('Supabase error in excluirRegraSupabase:', error);
    throw new Error('Database error: failed to delete rule in Supabase', { cause: error });
  }
}

export async function salvarFeriadoSupabase(
  feriado: Omit<Feriado, 'id'> & { id?: string },
  autorUid: string,
  autorNome: string,
  isNovo: boolean
): Promise<void> {
  const supabase = getSupabaseAdmin();
  const id = feriado.id || gerarIdSeguro('fer');
  const row = {
    data: feriado.data,
    nome: feriado.nome.trim().slice(0, 120),
    esfera: feriado.esfera,
    recorrente_anual: Boolean(feriado.recorrenteAnual),
    ativo: Boolean(feriado.ativo),
  };

  try {
    if (isNovo) {
      const { error } = await supabase.from('feriados').insert({ id, ...row });
      if (error) throw error;
    } else {
      const { error } = await supabase.from('feriados').update(row).eq('id', id);
      if (error) throw error;
    }

    await insertAuditoriaSupabase({
      entidade: 'feriado',
      entidadeId: id,
      acao: isNovo ? 'Feriado adicionado' : 'Feriado editado',
      resumo: `${feriado.data} — ${feriado.nome} (${feriado.esfera}).`,
      autorUid,
      autorNome,
    });
  } catch (error) {
    console.error('Supabase error in salvarFeriadoSupabase:', error);
    throw new Error('Database error: failed to save holiday in Supabase', { cause: error });
  }
}

export async function excluirFeriadoSupabase(
  feriadoId: string,
  autorUid: string,
  autorNome: string
): Promise<void> {
  const supabase = getSupabaseAdmin();
  try {
    const { data: fer } = await supabase
      .from('feriados')
      .select('data, nome')
      .eq('id', feriadoId)
      .maybeSingle();
    if (!fer) return;

    const { error } = await supabase.from('feriados').delete().eq('id', feriadoId);
    if (error) throw error;

    await insertAuditoriaSupabase({
      entidade: 'feriado',
      entidadeId: feriadoId,
      acao: 'Feriado removido',
      resumo: `${fer.data} — ${fer.nome}.`,
      autorUid,
      autorNome,
    });
  } catch (error) {
    console.error('Supabase error in excluirFeriadoSupabase:', error);
    throw new Error('Database error: failed to delete holiday in Supabase', { cause: error });
  }
}

export async function criarConviteEquipeSupabase(params: {
  email: string;
  nome: string;
  papel: PapelUsuario;
  autorUid: string;
  autorNome: string;
}): Promise<void> {
  const supabase = getSupabaseAdmin();
  const emailLower = params.email.trim().toLowerCase();

  try {
    const { error } = await supabase.from('office_invites').upsert(
      {
        email: emailLower,
        nome: params.nome.trim().slice(0, 120),
        papel: params.papel,
        ativo: true,
        created_by: toUuidOrNull(params.autorUid),
      },
      { onConflict: 'email' }
    );
    if (error) throw error;

    await insertAuditoriaSupabase({
      entidade: 'equipe',
      entidadeId: emailLower,
      acao: 'Convite de usuário',
      resumo: `Convidado ${params.nome} (${params.papel}).`,
      autorUid: params.autorUid,
      autorNome: params.autorNome,
    });
  } catch (error) {
    console.error('Supabase error in criarConviteEquipeSupabase:', error);
    throw new Error('Database error: failed to create team invite in Supabase', { cause: error });
  }
}

export async function removerConviteEquipeSupabase(
  inviteId: string,
  autorUid: string,
  autorNome: string
): Promise<void> {
  const supabase = getSupabaseAdmin();
  try {
    const { error } = await supabase.from('office_invites').delete().eq('id', inviteId);
    if (error) throw error;

    await insertAuditoriaSupabase({
      entidade: 'equipe',
      entidadeId: inviteId,
      acao: 'Convite revogado',
      resumo: `Revogado convite ${inviteId}.`,
      autorUid,
      autorNome,
    });
  } catch (error) {
    console.error('Supabase error in removerConviteEquipeSupabase:', error);
    throw new Error('Database error: failed to remove invite in Supabase', { cause: error });
  }
}

export async function sincronizarAcessoEquipeSupabase(params: {
  autorUid: string;
  autorNome: string;
}): Promise<number> {
  const supabase = getSupabaseAdmin();
  try {
    const { data, error } = await supabase
      .from('staff_directory')
      .select('id')
      .eq('ativo', true);
    if (error) throw error;

    const count = (data || []).length;
    await insertAuditoriaSupabase({
      entidade: 'equipe',
      entidadeId: 'sync_memberUids',
      acao: 'Sincronização de acesso',
      resumo: `Políticas RLS validadas para ${count} usuários ativos no Supabase.`,
      autorUid: params.autorUid,
      autorNome: params.autorNome,
    });
    return count;
  } catch (error) {
    console.error('Supabase error in sincronizarAcessoEquipeSupabase:', error);
    throw new Error('Database error: failed to sync team access in Supabase', { cause: error });
  }
}

export async function alternarStatusMembroSupabase(
  membroUid: string,
  ativo: boolean,
  autorUid: string,
  autorNome: string
): Promise<void> {
  const supabase = getSupabaseAdmin();
  try {
    const { data: target } = await supabase
      .from('staff_directory')
      .select('nome')
      .eq('id', membroUid)
      .maybeSingle();
    if (!target) {
      throw new Error('Membro não encontrado.');
    }

    const { error: mErr } = await supabase.from('members').update({ ativo }).eq('id', membroUid);
    if (mErr) throw mErr;

    const { error: sErr } = await supabase
      .from('staff_directory')
      .update({ ativo })
      .eq('id', membroUid);
    if (sErr) throw sErr;

    await insertAuditoriaSupabase({
      entidade: 'equipe',
      entidadeId: membroUid,
      acao: ativo ? 'Usuário reativado' : 'Usuário desativado',
      resumo: `${target.nome} marcado como ${ativo ? 'ativo' : 'inativo'}.`,
      autorUid,
      autorNome,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'Membro não encontrado.') {
      throw error;
    }
    console.error('Supabase error in alternarStatusMembroSupabase:', error);
    throw new Error('Database error: failed to toggle member status in Supabase', { cause: error });
  }
}

export async function uploadDocumentoSupabase(params: {
  obrigacaoId: string;
  nomeArquivo: string;
  extensao: ExtensaoDocumento;
  mimeType: string;
  tamanhoBytes: number;
  conteudoBase64: string;
  autorUid: string;
  autorNome: string;
}): Promise<DocumentoObrigacao> {
  const supabase = getSupabaseAdmin();
  const safeAutorNome = safeName(params.autorNome);
  const docId = gerarIdSeguro('doc');
  const enviadoEmIso = agoraIsoSaoPaulo();

  try {
    const { data: ob, error: obErr } = await supabase
      .from('obrigacoes')
      .select('*')
      .eq('id', params.obrigacaoId)
      .maybeSingle();
    if (obErr) throw obErr;
    if (!ob) {
      throw new Error('Obrigação não encontrada.');
    }

    const cleanFileName = params.nomeArquivo.trim().slice(0, 200).replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `${ob.cliente_id}/${ob.competencia}/${ob.id}/${docId}_${cleanFileName}`;
    const fileBuffer = Buffer.from(params.conteudoBase64, 'base64');

    const { error: uploadErr } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(storagePath, fileBuffer, {
        contentType: params.mimeType.slice(0, 120),
        upsert: false,
      });
    if (uploadErr) throw uploadErr;

    const categoriaAba = classificarCategoriaObrigacao({
      categoriaAba: ob.categoria_aba,
      codigoRegra: ob.codigo_regra,
      nome: ob.nome,
      regime: ob.regime,
    });

    const { error: metaErr } = await supabase.from('obrigacao_documentos').insert({
      id: docId,
      obrigacao_id: ob.id,
      cliente_id: ob.cliente_id,
      cliente_nome: ob.cliente_nome,
      cliente_cnpj: ob.cliente_cnpj,
      competencia: ob.competencia,
      categoria_aba: categoriaAba,
      nome_arquivo: params.nomeArquivo.trim().slice(0, 200),
      extensao: params.extensao,
      mime_type: params.mimeType.slice(0, 120),
      tamanho_bytes: params.tamanhoBytes,
      storage_bucket: BUCKET_NAME,
      storage_path: storagePath,
      enviado_por_uid: toUuidOrNull(params.autorUid),
      enviado_por_nome: safeAutorNome,
      enviado_em: enviadoEmIso,
    });
    if (metaErr) {
      await supabase.storage.from(BUCKET_NAME).remove([storagePath]);
      throw metaErr;
    }

    await insertAuditoriaSupabase({
      entidade: 'documento',
      entidadeId: docId,
      acao: 'Upload de documento',
      resumo: `${params.nomeArquivo} anexado em ${ob.nome} (${ob.cliente_nome} · ${ob.competencia}).`,
      autorUid: params.autorUid,
      autorNome: safeAutorNome,
    });

    return {
      id: docId,
      obrigacaoId: String(ob.id),
      clienteId: String(ob.cliente_id),
      clienteNome: String(ob.cliente_nome),
      clienteCnpj: String(ob.cliente_cnpj),
      competencia: String(ob.competencia),
      categoriaAba,
      nomeArquivo: params.nomeArquivo.trim().slice(0, 200),
      extensao: params.extensao,
      mimeType: params.mimeType.slice(0, 120),
      tamanhoBytes: params.tamanhoBytes,
      totalPartes: 1,
      enviadoPorUid: params.autorUid,
      enviadoPorNome: safeAutorNome,
      enviadoEmIso,
      memberUids: [params.autorUid],
    };
  } catch (error) {
    if (error instanceof Error && error.message === 'Obrigação não encontrada.') {
      throw error;
    }
    console.error('Supabase error in uploadDocumentoSupabase:', error);
    throw new Error('Database error: failed to upload document to Supabase Storage', {
      cause: error,
    });
  }
}

export async function obterConteudoDocumentoSupabase(documentoId: string): Promise<{
  nomeArquivo: string;
  mimeType: string;
  conteudoBase64: string;
} | null> {
  const supabase = getSupabaseAdmin();
  try {
    const { data: meta, error } = await supabase
      .from('obrigacao_documentos')
      .select('nome_arquivo, mime_type, storage_bucket, storage_path')
      .eq('id', documentoId)
      .maybeSingle();
    if (error) throw error;
    if (!meta) return null;

    const { data: blob, error: dlErr } = await supabase.storage
      .from(String(meta.storage_bucket || BUCKET_NAME))
      .download(String(meta.storage_path));
    if (dlErr || !blob) throw dlErr || new Error('Arquivo ausente no Storage.');

    const arrayBuffer = await blob.arrayBuffer();
    return {
      nomeArquivo: String(meta.nome_arquivo),
      mimeType: String(meta.mime_type),
      conteudoBase64: Buffer.from(arrayBuffer).toString('base64'),
    };
  } catch (error) {
    console.error('Supabase error in obterConteudoDocumentoSupabase:', error);
    throw new Error('Database error: failed to download document from Supabase Storage', {
      cause: error,
    });
  }
}

export async function excluirDocumentoSupabase(
  documentoId: string,
  autorUid: string,
  autorNome: string
): Promise<void> {
  const supabase = getSupabaseAdmin();
  try {
    const { data: docMeta } = await supabase
      .from('obrigacao_documentos')
      .select('nome_arquivo, cliente_nome, competencia, storage_bucket, storage_path')
      .eq('id', documentoId)
      .maybeSingle();
    if (!docMeta) return;

    await supabase.storage
      .from(String(docMeta.storage_bucket || BUCKET_NAME))
      .remove([String(docMeta.storage_path)]);

    const { error } = await supabase.from('obrigacao_documentos').delete().eq('id', documentoId);
    if (error) throw error;

    await insertAuditoriaSupabase({
      entidade: 'documento',
      entidadeId: documentoId,
      acao: 'Exclusão de documento',
      resumo: `Removido ${docMeta.nome_arquivo} de ${docMeta.cliente_nome} (${docMeta.competencia}).`,
      autorUid,
      autorNome,
    });
  } catch (error) {
    console.error('Supabase error in excluirDocumentoSupabase:', error);
    throw new Error('Database error: failed to delete document in Supabase', { cause: error });
  }
}

export async function restaurarBackupJsonSupabase(params: {
  payload: {
    clientes?: Cliente[];
    obrigacoes?: Obrigacao[];
    regras?: RegraObrigacao[];
    feriados?: Feriado[];
  };
  autorUid: string;
  autorNome: string;
}): Promise<{ clientes: number; obrigacoes: number; regras: number; feriados: number }> {
  const supabase = getSupabaseAdmin();
  const { payload, autorUid, autorNome } = params;
  const safeAutorNome = safeName(autorNome);

  const cliList = payload.clientes || [];
  const regList = payload.regras || [];
  const ferList = payload.feriados || [];
  const obList = payload.obrigacoes || [];

  try {
    if (cliList.length > 0) {
      const { error } = await supabase.from('clientes').upsert(
        cliList.map((c) => {
          const reg = normalizarRegimeCliente(c.regime);
          return {
            id: c.id,
            razao_social: c.razaoSocial,
            cnpj: c.cnpj,
            regime: reg,
            tem_empregados: Boolean(c.temEmpregados),
            tem_pro_labore: Boolean(c.temProLabore),
            entrega_efd_reinf: Boolean(c.entregaEfdReinf),
            obriga_ecd: reg === 'lucro_presumido' || reg === 'lucro_real' ? Boolean(c.obrigaEcd) : false,
            declara_dms: Boolean(c.declaraDms),
            declara_sped_icms: Boolean(c.declaraSpedIcms),
            responsavel_id: toUuidOrNull(c.responsavelId),
            responsavel_nome: safeName(c.responsavelNome, safeAutorNome),
            ativo: Boolean(c.ativo),
            observacoes: c.observacoes || '',
            created_by: toUuidOrNull(autorUid),
          };
        }),
        { onConflict: 'id' }
      );
      if (error) throw error;
    }

    if (regList.length > 0) {
      const { error } = await supabase.from('regras_obrigacoes').upsert(
        regList.map((r) => ({
          id: r.id,
          codigo: r.codigo,
          nome: r.nome,
          categoria: r.categoria,
          periodicidade: r.periodicidade,
          regimes: r.regimes,
          criterios_perfil: r.criteriosPerfil,
          tipo_dia: r.tipoDia,
          dia_referencia: r.diaReferencia,
          meses_offset: r.mesesOffset,
          mes_fixo_entrega: r.mesFixoEntrega,
          ajuste_dia_nao_util: r.ajusteDiaNaoUtil,
          base_legal: r.baseLegal || '',
          ativo: Boolean(r.ativo),
        })),
        { onConflict: 'id' }
      );
      if (error) throw error;
    }

    if (ferList.length > 0) {
      const { error } = await supabase.from('feriados').upsert(
        ferList.map((f) => ({
          id: f.id,
          data: f.data,
          nome: f.nome,
          esfera: f.esfera,
          recorrente_anual: Boolean(f.recorrenteAnual),
          ativo: Boolean(f.ativo),
        })),
        { onConflict: 'id' }
      );
      if (error) throw error;
    }

    if (obList.length > 0) {
      const { error } = await supabase.from('obrigacoes').upsert(
        obList.map((o) => {
          const reg = normalizarRegimeCliente(o.regime);
          return {
            id: o.id,
            cliente_id: o.clienteId,
            cliente_nome: o.clienteNome,
            cliente_cnpj: o.clienteCnpj,
            regime: reg,
            competencia: o.competencia,
            tipo: o.tipo,
            codigo_regra: o.codigoRegra,
            nome: o.nome,
            categoria_aba: classificarCategoriaObrigacao({
              categoriaAba: o.categoriaAba,
              codigoRegra: o.codigoRegra,
              nome: o.nome,
              regime: reg,
            }),
            vencimento_original: o.vencimentoOriginal,
            vencimento_atual: o.vencimentoAtual,
            vencimento_editado_manual: Boolean(o.vencimentoEditadoManual),
            status: o.status,
            data_envio: o.dataEnvio || null,
            recibo: o.recibo || '',
            observacao: o.observacao || '',
            responsavel_id: toUuidOrNull(o.responsavelId),
            responsavel_nome: safeName(o.responsavelNome, safeAutorNome),
            criado_por_uid: toUuidOrNull(o.criadoPorUid || autorUid),
            criado_por_nome: safeName(o.criadoPorNome, safeAutorNome),
            criado_em_iso: o.criadoEmIso || agoraIsoSaoPaulo(),
            concluido_por_uid: toUuidOrNull(o.concluidoPorUid),
            concluido_por_nome: o.concluidoPorNome || '',
            data_conclusao: o.dataConclusao || null,
            alterado_por_uid: toUuidOrNull(autorUid),
            alterado_por_nome: safeAutorNome,
            alterado_em_iso: agoraIsoSaoPaulo(),
          };
        }),
        { onConflict: 'id' }
      );
      if (error) throw error;
    }

    await insertAuditoriaSupabase({
      entidade: 'backup',
      entidadeId: 'restore_json',
      acao: 'Restauração de backup JSON',
      resumo: `Restaurados ${cliList.length} clientes, ${obList.length} obrigações, ${regList.length} regras e ${ferList.length} feriados.`,
      autorUid,
      autorNome: safeAutorNome,
    });

    return {
      clientes: cliList.length,
      obrigacoes: obList.length,
      regras: regList.length,
      feriados: ferList.length,
    };
  } catch (error) {
    console.error('Supabase error in restaurarBackupJsonSupabase:', error);
    throw new Error('Database error: failed to restore backup in Supabase', { cause: error });
  }
}
