import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type {
  AjusteDiaNaoUtil,
  AuditoriaLog,
  CategoriaAba,
  CategoriaRegra,
  CriterioPerfil,
  EsferaFeriado,
  ExtensaoDocumento,
  PapelUsuario,
  PeriodicidadeRegra,
  RegimeTributario,
  StatusObrigacao,
  TipoDiaRegra,
} from '../types.ts';

export const members = pgTable('members', {
  uid: text('uid').primaryKey(),
  email: text('email').notNull().unique(),
  nome: text('nome').notNull(),
  papel: text('papel').$type<PapelUsuario>().notNull().default('colaborador'),
  ativo: boolean('ativo').notNull().default(true),
  passwordHash: text('password_hash'),
  adminUids: jsonb('admin_uids').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const staffDirectory = pgTable('staff_directory', {
  uid: text('uid').primaryKey(),
  nome: text('nome').notNull(),
  papel: text('papel').$type<PapelUsuario>().notNull().default('colaborador'),
  ativo: boolean('ativo').notNull().default(true),
  memberUids: jsonb('member_uids').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const officeInvites = pgTable('office_invites', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  nome: text('nome').notNull(),
  papel: text('papel').$type<PapelUsuario>().notNull().default('colaborador'),
  ativo: boolean('ativo').notNull().default(true),
  adminUids: jsonb('admin_uids').$type<string[]>().notNull().default([]),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const clientes = pgTable('clientes', {
  id: text('id').primaryKey(),
  razaoSocial: text('razao_social').notNull(),
  cnpj: text('cnpj').notNull(),
  regime: text('regime').$type<RegimeTributario>().notNull().default('indefinido'),
  temEmpregados: boolean('tem_empregados').notNull().default(false),
  temProLabore: boolean('tem_pro_labore').notNull().default(true),
  entregaEfdReinf: boolean('entrega_efd_reinf').notNull().default(false),
  obrigaEcd: boolean('obriga_ecd').notNull().default(false),
  declaraDms: boolean('declara_dms').notNull().default(false),
  declaraSpedIcms: boolean('declara_sped_icms').notNull().default(false),
  responsavelId: text('responsavel_id').notNull(),
  responsavelNome: text('responsavel_nome').notNull(),
  ativo: boolean('ativo').notNull().default(true),
  observacoes: text('observacoes').notNull().default(''),
  memberUids: jsonb('member_uids').$type<string[]>().notNull().default([]),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const regrasObrigacoes = pgTable('regras_obrigacoes', {
  id: text('id').primaryKey(),
  codigo: text('codigo').notNull().unique(),
  nome: text('nome').notNull(),
  categoria: text('categoria').$type<CategoriaRegra>().notNull(),
  periodicidade: text('periodicidade').$type<PeriodicidadeRegra>().notNull(),
  regimes: jsonb('regimes').$type<RegimeTributario[]>().notNull().default([]),
  criteriosPerfil: jsonb('criterios_perfil').$type<CriterioPerfil[]>().notNull().default([]),
  tipoDia: text('tipo_dia').$type<TipoDiaRegra>().notNull(),
  diaReferencia: integer('dia_referencia').notNull().default(0),
  mesesOffset: integer('meses_offset').notNull().default(1),
  mesFixoEntrega: integer('mes_fixo_entrega').notNull().default(0),
  ajusteDiaNaoUtil: text('ajuste_dia_nao_util').$type<AjusteDiaNaoUtil>().notNull().default('antecipa'),
  baseLegal: text('base_legal').notNull().default(''),
  ativo: boolean('ativo').notNull().default(true),
  memberUids: jsonb('member_uids').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const feriados = pgTable('feriados', {
  id: text('id').primaryKey(),
  data: text('data').notNull(),
  nome: text('nome').notNull(),
  esfera: text('esfera').$type<EsferaFeriado>().notNull().default('nacional'),
  recorrenteAnual: boolean('recorrente_anual').notNull().default(false),
  ativo: boolean('ativo').notNull().default(true),
  memberUids: jsonb('member_uids').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const obrigacoes = pgTable('obrigacoes', {
  id: text('id').primaryKey(),
  clienteId: text('cliente_id')
    .notNull()
    .references(() => clientes.id, { onDelete: 'cascade' }),
  clienteNome: text('cliente_nome').notNull(),
  clienteCnpj: text('cliente_cnpj').notNull(),
  regime: text('regime').$type<RegimeTributario>().notNull(),
  competencia: text('competencia').notNull(),
  tipo: text('tipo').$type<'recorrente' | 'avulsa'>().notNull().default('recorrente'),
  codigoRegra: text('codigo_regra').notNull(),
  nome: text('nome').notNull(),
  categoriaAba: text('categoria_aba').$type<CategoriaAba>().notNull().default('outras'),
  vencimentoOriginal: text('vencimento_original').notNull(),
  vencimentoAtual: text('vencimento_atual').notNull(),
  vencimentoEditadoManual: boolean('vencimento_editado_manual').notNull().default(false),
  status: text('status').$type<StatusObrigacao>().notNull().default('pendente'),
  dataEnvio: text('data_envio').notNull().default(''),
  recibo: text('recibo').notNull().default(''),
  observacao: text('observacao').notNull().default(''),
  responsavelId: text('responsavel_id').notNull(),
  responsavelNome: text('responsavel_nome').notNull(),
  criadoPorUid: text('criado_por_uid').notNull().default(''),
  criadoPorNome: text('criado_por_nome').notNull().default(''),
  criadoEmIso: text('criado_em_iso').notNull().default(''),
  concluidoPorUid: text('concluido_por_uid').notNull().default(''),
  concluidoPorNome: text('concluido_por_nome').notNull().default(''),
  dataConclusao: text('data_conclusao').notNull().default(''),
  alteradoPorUid: text('alterado_por_uid').notNull(),
  alteradoPorNome: text('alterado_por_nome').notNull(),
  alteradoEmIso: text('alterado_em_iso').notNull().default(''),
  memberUids: jsonb('member_uids').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const obrigacaoDocumentos = pgTable('obrigacao_documentos', {
  id: text('id').primaryKey(),
  obrigacaoId: text('obrigacao_id')
    .notNull()
    .references(() => obrigacoes.id, { onDelete: 'cascade' }),
  clienteId: text('cliente_id')
    .notNull()
    .references(() => clientes.id, { onDelete: 'cascade' }),
  clienteNome: text('cliente_nome').notNull(),
  clienteCnpj: text('cliente_cnpj').notNull(),
  competencia: text('competencia').notNull(),
  categoriaAba: text('categoria_aba').$type<CategoriaAba>().notNull().default('outras'),
  nomeArquivo: text('nome_arquivo').notNull(),
  extensao: text('extensao').$type<ExtensaoDocumento>().notNull(),
  mimeType: text('mime_type').notNull(),
  tamanhoBytes: integer('tamanho_bytes').notNull(),
  totalPartes: integer('total_partes').notNull().default(1),
  enviadoPorUid: text('enviado_por_uid').notNull(),
  enviadoPorNome: text('enviado_por_nome').notNull(),
  enviadoEmIso: text('enviado_em_iso').notNull(),
  memberUids: jsonb('member_uids').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const obrigacaoDocumentoArquivos = pgTable('obrigacao_documento_arquivos', {
  documentoId: text('documento_id')
    .primaryKey()
    .references(() => obrigacaoDocumentos.id, { onDelete: 'cascade' }),
  obrigacaoId: text('obrigacao_id')
    .notNull()
    .references(() => obrigacoes.id, { onDelete: 'cascade' }),
  conteudoBase64: text('conteudo_base64').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const auditoria = pgTable('auditoria', {
  id: text('id').primaryKey(),
  entidade: text('entidade').$type<AuditoriaLog['entidade']>().notNull(),
  entidadeId: text('entidade_id').notNull(),
  acao: text('acao').notNull(),
  resumo: text('resumo').notNull(),
  autorUid: text('autor_uid').notNull(),
  autorNome: text('autor_nome').notNull(),
  memberUids: jsonb('member_uids').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const clientesRelations = relations(clientes, ({ many }) => ({
  obrigacoes: many(obrigacoes),
  documentos: many(obrigacaoDocumentos),
}));

export const obrigacoesRelations = relations(obrigacoes, ({ one, many }) => ({
  cliente: one(clientes, {
    fields: [obrigacoes.clienteId],
    references: [clientes.id],
  }),
  documentos: many(obrigacaoDocumentos),
}));

export const obrigacaoDocumentosRelations = relations(obrigacaoDocumentos, ({ one }) => ({
  obrigacao: one(obrigacoes, {
    fields: [obrigacaoDocumentos.obrigacaoId],
    references: [obrigacoes.id],
  }),
  cliente: one(clientes, {
    fields: [obrigacaoDocumentos.clienteId],
    references: [clientes.id],
  }),
  arquivo: one(obrigacaoDocumentoArquivos, {
    fields: [obrigacaoDocumentos.id],
    references: [obrigacaoDocumentoArquivos.documentoId],
  }),
}));
