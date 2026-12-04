-- Migration 0001: Schema inicial completo do ContábilPrazo para Supabase (PostgreSQL)
-- Espelha integralmente as entidades, enums, validações e índices do sistema.

create extension if not exists "pgcrypto";

-- 1. Tipos ENUM do domínio fiscal/contábil
do $$ begin
  if not exists (select 1 from pg_type where typname = 'papel_usuario') then
    create type public.papel_usuario as enum ('admin', 'colaborador');
  end if;
  if not exists (select 1 from pg_type where typname = 'regime_tributario') then
    create type public.regime_tributario as enum (
      'simples_nacional',
      'lucro_presumido',
      'lucro_real',
      'indefinido'
    );
  end if;
  if not exists (select 1 from pg_type where typname = 'status_obrigacao') then
    create type public.status_obrigacao as enum (
      'pendente',
      'em_andamento',
      'enviado',
      'dispensado'
    );
  end if;
  if not exists (select 1 from pg_type where typname = 'tipo_obrigacao') then
    create type public.tipo_obrigacao as enum ('recorrente', 'avulsa');
  end if;
  if not exists (select 1 from pg_type where typname = 'categoria_regra') then
    create type public.categoria_regra as enum ('trabalhista', 'federal', 'simples', 'anual');
  end if;
  if not exists (select 1 from pg_type where typname = 'categoria_aba') then
    create type public.categoria_aba as enum (
      'simples_nacional',
      'dms',
      'folha_pagamento',
      'pis_cofins',
      'irpj_csll',
      'sped_icms',
      'efd_contribuicoes',
      'outras'
    );
  end if;
  if not exists (select 1 from pg_type where typname = 'extensao_documento') then
    create type public.extensao_documento as enum (
      'pdf',
      'jpg',
      'jpeg',
      'png',
      'xml',
      'xls',
      'xlsx',
      'doc',
      'docx'
    );
  end if;
  if not exists (select 1 from pg_type where typname = 'periodicidade_regra') then
    create type public.periodicidade_regra as enum (
      'mensal',
      'trimestral',
      'anual',
      'decimo_terceiro_1',
      'decimo_terceiro_2'
    );
  end if;
  if not exists (select 1 from pg_type where typname = 'tipo_dia_regra') then
    create type public.tipo_dia_regra as enum (
      'dia_fixo',
      'dia_util_fiscal',
      'dia_util_salario_com_sabado',
      'ultimo_dia_util'
    );
  end if;
  if not exists (select 1 from pg_type where typname = 'ajuste_dia_nao_util') then
    create type public.ajuste_dia_nao_util as enum ('antecipa', 'posterga', 'mantem');
  end if;
  if not exists (select 1 from pg_type where typname = 'esfera_feriado') then
    create type public.esfera_feriado as enum ('nacional', 'estadual', 'municipal');
  end if;
  if not exists (select 1 from pg_type where typname = 'entidade_auditoria') then
    create type public.entidade_auditoria as enum (
      'obrigacao',
      'cliente',
      'regra',
      'feriado',
      'equipe',
      'backup',
      'documento'
    );
  end if;
end $$;

-- 2. Função utilitária para updated_at automático
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 3. Perfis privados de membros (PII isolada: e-mail)
create table if not exists public.members (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique check (char_length(email) between 3 and 180 and email = lower(email)),
  nome text not null check (char_length(nome) between 2 and 120),
  papel public.papel_usuario not null default 'colaborador',
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_members_updated_at on public.members;
create trigger trg_members_updated_at
  before update on public.members
  for each row execute function public.set_updated_at();

-- 4. Diretório operacional da equipe (sem PII de e-mail)
create table if not exists public.staff_directory (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null check (char_length(nome) between 2 and 120),
  papel public.papel_usuario not null default 'colaborador',
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_staff_directory_updated_at on public.staff_directory;
create trigger trg_staff_directory_updated_at
  before update on public.staff_directory
  for each row execute function public.set_updated_at();

-- 5. Convites autorizados pelo administrador
create table if not exists public.office_invites (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (char_length(email) between 3 and 180 and email = lower(email)),
  nome text not null check (char_length(nome) between 2 and 120),
  papel public.papel_usuario not null default 'colaborador',
  ativo boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_office_invites_updated_at on public.office_invites;
create trigger trg_office_invites_updated_at
  before update on public.office_invites
  for each row execute function public.set_updated_at();

-- 6. Cadastro de clientes (CNPJ ou CPF, regime e perfil fiscal/trabalhista)
create table if not exists public.clientes (
  id text primary key default ('cli_' || replace(gen_random_uuid()::text, '-', '')),
  razao_social text not null check (char_length(razao_social) between 2 and 180),
  cnpj text not null check (
    cnpj ~ '^(\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2}|\d{3}\.\d{3}\.\d{3}-\d{2}|\d{14}|\d{11})$'
  ),
  regime public.regime_tributario not null default 'indefinido',
  tem_empregados boolean not null default false,
  tem_pro_labore boolean not null default true,
  entrega_efd_reinf boolean not null default false,
  obriga_ecd boolean not null default false,
  declara_dms boolean not null default false,
  declara_sped_icms boolean not null default false,
  responsavel_id uuid references public.staff_directory(id) on delete set null,
  responsavel_nome text not null check (char_length(responsavel_nome) between 2 and 120),
  ativo boolean not null default true,
  observacoes text not null default '' check (char_length(observacoes) <= 500),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_clientes_ativo_regime on public.clientes (ativo, regime);
create index if not exists idx_clientes_declara_dms on public.clientes (ativo, declara_dms);
create index if not exists idx_clientes_declara_sped_icms on public.clientes (ativo, declara_sped_icms);
create index if not exists idx_clientes_cnpj_digits on public.clientes ((regexp_replace(cnpj, '\D', '', 'g')));

drop trigger if exists trg_clientes_updated_at on public.clientes;
create trigger trg_clientes_updated_at
  before update on public.clientes
  for each row execute function public.set_updated_at();

-- 7. Regras fiscais editáveis de geração e cálculo de vencimento
create table if not exists public.regras_obrigacoes (
  id text primary key default ('regra_' || replace(gen_random_uuid()::text, '-', '')),
  codigo text not null unique check (codigo ~ '^[A-Z0-9_]{2,64}$'),
  nome text not null check (char_length(nome) between 2 and 140),
  categoria public.categoria_regra not null,
  periodicidade public.periodicidade_regra not null,
  regimes public.regime_tributario[] not null default '{}',
  criterios_perfil text[] not null default '{}',
  tipo_dia public.tipo_dia_regra not null,
  dia_referencia integer not null default 0 check (dia_referencia between 0 and 31),
  meses_offset integer not null default 1 check (meses_offset between 0 and 12),
  mes_fixo_entrega integer not null default 0 check (mes_fixo_entrega between 0 and 12),
  ajuste_dia_nao_util public.ajuste_dia_nao_util not null default 'antecipa',
  base_legal text not null default '' check (char_length(base_legal) <= 240),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_regras_obrigacoes_updated_at on public.regras_obrigacoes;
create trigger trg_regras_obrigacoes_updated_at
  before update on public.regras_obrigacoes
  for each row execute function public.set_updated_at();

-- 8. Feriados editáveis (nacionais, estaduais e municipais)
create table if not exists public.feriados (
  id text primary key default ('fer_' || replace(gen_random_uuid()::text, '-', '')),
  data date not null,
  nome text not null check (char_length(nome) between 2 and 120),
  esfera public.esfera_feriado not null default 'nacional',
  recorrente_anual boolean not null default false,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_feriados_data_ativo on public.feriados (data, ativo);

drop trigger if exists trg_feriados_updated_at on public.feriados;
create trigger trg_feriados_updated_at
  before update on public.feriados
  for each row execute function public.set_updated_at();

-- 9. Obrigações contábeis, fiscais, trabalhistas e tarefas avulsas (base única integrada)
create table if not exists public.obrigacoes (
  id text primary key default ('ob_' || replace(gen_random_uuid()::text, '-', '')),
  cliente_id text not null references public.clientes(id) on delete cascade,
  cliente_nome text not null check (char_length(cliente_nome) between 2 and 180),
  cliente_cnpj text not null check (char_length(cliente_cnpj) between 11 and 18),
  regime public.regime_tributario not null,
  competencia text not null check (competencia ~ '^(\d{4}-\d{2}|\d{4}|\d{4}-Q[1-4])$'),
  tipo public.tipo_obrigacao not null default 'recorrente',
  codigo_regra text not null check (char_length(codigo_regra) between 1 and 64),
  nome text not null check (char_length(nome) between 2 and 140),
  categoria_aba public.categoria_aba not null default 'outras',
  vencimento_original date not null,
  vencimento_atual date not null,
  vencimento_editado_manual boolean not null default false,
  status public.status_obrigacao not null default 'pendente',
  data_envio date,
  recibo text not null default '' check (char_length(recibo) <= 120),
  observacao text not null default '' check (char_length(observacao) <= 600),
  responsavel_id uuid references public.staff_directory(id) on delete set null,
  responsavel_nome text not null check (char_length(responsavel_nome) between 2 and 120),
  criado_por_uid uuid references auth.users(id) on delete set null,
  criado_por_nome text not null default '' check (char_length(criado_por_nome) <= 120),
  criado_em_iso timestamptz not null default now(),
  concluido_por_uid uuid references auth.users(id) on delete set null,
  concluido_por_nome text not null default '' check (char_length(concluido_por_nome) <= 120),
  data_conclusao timestamptz,
  alterado_por_uid uuid references auth.users(id) on delete set null,
  alterado_por_nome text not null check (char_length(alterado_por_nome) between 2 and 120),
  alterado_em_iso timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_obrigacoes_recorrente_unica
  on public.obrigacoes (cliente_id, competencia, codigo_regra)
  where tipo = 'recorrente';

create index if not exists idx_obrigacoes_categoria_status
  on public.obrigacoes (categoria_aba, status, competencia);

create index if not exists idx_obrigacoes_cliente_comp
  on public.obrigacoes (cliente_id, competencia);

create index if not exists idx_obrigacoes_vencimento_atual
  on public.obrigacoes (vencimento_atual);

drop trigger if exists trg_obrigacoes_updated_at on public.obrigacoes;
create trigger trg_obrigacoes_updated_at
  before update on public.obrigacoes
  for each row execute function public.set_updated_at();

-- 10. Metadados de documentos, guias, boletos ISS e recibos (arquivo binário no Supabase Storage)
create table if not exists public.obrigacao_documentos (
  id text primary key default ('doc_' || replace(gen_random_uuid()::text, '-', '')),
  obrigacao_id text not null references public.obrigacoes(id) on delete cascade,
  cliente_id text not null references public.clientes(id) on delete cascade,
  cliente_nome text not null check (char_length(cliente_nome) between 2 and 180),
  cliente_cnpj text not null check (char_length(cliente_cnpj) between 11 and 18),
  competencia text not null check (competencia ~ '^(\d{4}-\d{2}|\d{4}|\d{4}-Q[1-4])$'),
  categoria_aba public.categoria_aba not null default 'outras',
  nome_arquivo text not null check (char_length(nome_arquivo) between 1 and 200),
  extensao public.extensao_documento not null,
  mime_type text not null check (char_length(mime_type) between 1 and 120),
  tamanho_bytes bigint not null check (tamanho_bytes between 1 and 5242880),
  storage_bucket text not null default 'obrigacao-documentos',
  storage_path text not null,
  enviado_por_uid uuid references auth.users(id) on delete set null,
  enviado_por_nome text not null check (char_length(enviado_por_nome) between 2 and 120),
  enviado_em timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_obrigacao_documentos_obrigacao_id
  on public.obrigacao_documentos (obrigacao_id, enviado_em desc);

create index if not exists idx_obrigacao_documentos_cliente_comp
  on public.obrigacao_documentos (cliente_id, competencia);

drop trigger if exists trg_obrigacao_documentos_updated_at on public.obrigacao_documentos;
create trigger trg_obrigacao_documentos_updated_at
  before update on public.obrigacao_documentos
  for each row execute function public.set_updated_at();

-- 11. Log de auditoria imutável (LGPD)
create table if not exists public.auditoria (
  id text primary key default ('log_' || replace(gen_random_uuid()::text, '-', '')),
  entidade public.entidade_auditoria not null,
  entidade_id text not null check (char_length(entidade_id) between 1 and 128),
  acao text not null check (char_length(acao) between 2 and 80),
  resumo text not null check (char_length(resumo) between 2 and 300),
  autor_uid uuid references auth.users(id) on delete set null,
  autor_nome text not null check (char_length(autor_nome) between 2 and 120),
  created_at timestamptz not null default now()
);

create index if not exists idx_auditoria_created_at on public.auditoria (created_at desc);
create index if not exists idx_auditoria_entidade on public.auditoria (entidade, entidade_id);
