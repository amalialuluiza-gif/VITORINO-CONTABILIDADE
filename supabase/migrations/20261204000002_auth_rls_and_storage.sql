-- Migration 0002: Triggers de provisionamento/rastreabilidade, Row Level Security (RLS) e Storage Bucket

-- 1. Funções de segurança (SECURITY DEFINER para evitar recursão em políticas RLS)
create or replace function public.current_user_email()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

create or replace function public.is_bootstrap_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and public.current_user_email() = 'amalialuluiza@gmail.com';
$$;

create or replace function public.is_active_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.members m
      where m.id = auth.uid()
        and m.ativo = true
    );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_bootstrap_admin()
    or (
      auth.uid() is not null
      and exists (
        select 1
        from public.members m
        where m.id = auth.uid()
          and m.ativo = true
          and m.papel = 'admin'
      )
    );
$$;

-- 2. Sincronização automática members -> staff_directory (isolamento de PII)
create or replace function public.sync_member_to_staff_directory()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.staff_directory (id, nome, papel, ativo, created_at, updated_at)
  values (new.id, new.nome, new.papel, new.ativo, coalesce(new.created_at, now()), now())
  on conflict (id) do update
    set nome = excluded.nome,
        papel = excluded.papel,
        ativo = excluded.ativo,
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_members_sync_staff on public.members;
create trigger trg_members_sync_staff
  after insert or update on public.members
  for each row execute function public.sync_member_to_staff_directory();

-- 3. Auto-provisionamento de usuário autorizado no login Supabase Auth
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_nome text;
  v_papel public.papel_usuario;
  v_invite record;
begin
  v_email := lower(coalesce(new.email, ''));
  if v_email = '' then
    return new;
  end if;

  if v_email = 'amalialuluiza@gmail.com' then
    v_papel := 'admin';
    v_nome := coalesce(
      nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', '')), ''),
      split_part(v_email, '@', 1)
    );
  else
    select * into v_invite
    from public.office_invites
    where email = v_email
      and ativo = true
    limit 1;

    if not found then
      return new;
    end if;

    v_papel := v_invite.papel;
    v_nome := coalesce(
      nullif(trim(v_invite.nome), ''),
      nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', '')), ''),
      split_part(v_email, '@', 1)
    );
  end if;

  if char_length(v_nome) < 2 then
    v_nome := 'Usuário Contábil';
  end if;

  insert into public.members (id, email, nome, papel, ativo)
  values (new.id, v_email, left(v_nome, 120), v_papel, true)
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- 4. Rastreabilidade automática de conclusão em obrigações
create or replace function public.sync_obrigacao_conclusao_metadata()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'enviado' and (tg_op = 'INSERT' or old.status is distinct from 'enviado') then
    new.concluido_por_uid := coalesce(new.concluido_por_uid, new.alterado_por_uid, auth.uid());
    new.concluido_por_nome := coalesce(nullif(new.concluido_por_nome, ''), new.alterado_por_nome);
    new.data_conclusao := coalesce(new.data_conclusao, now());
    new.data_envio := coalesce(new.data_envio, (now() at time zone 'America/Sao_Paulo')::date);
  elsif new.status <> 'enviado' and tg_op = 'UPDATE' and old.status = 'enviado' then
    new.concluido_por_uid := null;
    new.concluido_por_nome := '';
    new.data_conclusao := null;
  end if;
  new.alterado_em_iso := now();
  return new;
end;
$$;

drop trigger if exists trg_obrigacoes_conclusao_metadata on public.obrigacoes;
create trigger trg_obrigacoes_conclusao_metadata
  before insert or update on public.obrigacoes
  for each row execute function public.sync_obrigacao_conclusao_metadata();

-- 5. Habilitar Row Level Security (RLS) em todas as tabelas
alter table public.members enable row level security;
alter table public.staff_directory enable row level security;
alter table public.office_invites enable row level security;
alter table public.clientes enable row level security;
alter table public.regras_obrigacoes enable row level security;
alter table public.feriados enable row level security;
alter table public.obrigacoes enable row level security;
alter table public.obrigacao_documentos enable row level security;
alter table public.auditoria enable row level security;

-- Políticas: members (PII isolada)
create or replace function public.guard_members_immutable_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.id is distinct from old.id
       or new.email is distinct from old.email
       or new.papel is distinct from old.papel
       or new.ativo is distinct from old.ativo then
      raise exception 'Apenas administradores podem alterar e-mail, papel ou situação do membro.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_members_guard_immutable on public.members;
create trigger trg_members_guard_immutable
  before update on public.members
  for each row execute function public.guard_members_immutable_fields();

drop policy if exists "members_select_self_or_admin" on public.members;
create policy "members_select_self_or_admin"
  on public.members for select
  to authenticated
  using (id = auth.uid() or public.is_admin());

drop policy if exists "members_insert_self_bootstrap_or_invited" on public.members;
create policy "members_insert_self_bootstrap_or_invited"
  on public.members for insert
  to authenticated
  with check (
    id = auth.uid()
    and email = public.current_user_email()
    and (
      (public.is_bootstrap_admin() and papel = 'admin' and ativo = true)
      or exists (
        select 1 from public.office_invites oi
        where oi.email = public.current_user_email()
          and oi.ativo = true
          and oi.papel = members.papel
      )
    )
  );

drop policy if exists "members_update_admin_or_self_name" on public.members;
create policy "members_update_admin_or_self_name"
  on public.members for update
  to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (
    public.is_admin()
    or (
      id = auth.uid()
      and email = public.current_user_email()
    )
  );

-- Políticas: staff_directory (visível aos membros ativos do escritório)
drop policy if exists "staff_directory_select_members" on public.staff_directory;
create policy "staff_directory_select_members"
  on public.staff_directory for select
  to authenticated
  using (id = auth.uid() or public.is_active_member() or public.is_bootstrap_admin());

drop policy if exists "staff_directory_manage_admin" on public.staff_directory;
create policy "staff_directory_manage_admin"
  on public.staff_directory for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Políticas: office_invites
drop policy if exists "office_invites_select_admin_or_invited" on public.office_invites;
create policy "office_invites_select_admin_or_invited"
  on public.office_invites for select
  to authenticated
  using (public.is_admin() or email = public.current_user_email());

drop policy if exists "office_invites_manage_admin" on public.office_invites;
create policy "office_invites_manage_admin"
  on public.office_invites for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Políticas: clientes
drop policy if exists "clientes_select_active_members" on public.clientes;
create policy "clientes_select_active_members"
  on public.clientes for select
  to authenticated
  using (public.is_active_member() or public.is_bootstrap_admin());

drop policy if exists "clientes_insert_active_members" on public.clientes;
create policy "clientes_insert_active_members"
  on public.clientes for insert
  to authenticated
  with check (public.is_active_member() or public.is_bootstrap_admin());

drop policy if exists "clientes_update_active_members" on public.clientes;
create policy "clientes_update_active_members"
  on public.clientes for update
  to authenticated
  using (public.is_active_member() or public.is_bootstrap_admin())
  with check (public.is_active_member() or public.is_bootstrap_admin());

drop policy if exists "clientes_delete_admin_only" on public.clientes;
create policy "clientes_delete_admin_only"
  on public.clientes for delete
  to authenticated
  using (public.is_admin());

-- Políticas: regras_obrigacoes
drop policy if exists "regras_select_active_members" on public.regras_obrigacoes;
create policy "regras_select_active_members"
  on public.regras_obrigacoes for select
  to authenticated
  using (public.is_active_member() or public.is_bootstrap_admin());

drop policy if exists "regras_insert_active_members" on public.regras_obrigacoes;
create policy "regras_insert_active_members"
  on public.regras_obrigacoes for insert
  to authenticated
  with check (public.is_active_member() or public.is_bootstrap_admin());

drop policy if exists "regras_update_active_members" on public.regras_obrigacoes;
create policy "regras_update_active_members"
  on public.regras_obrigacoes for update
  to authenticated
  using (public.is_active_member() or public.is_bootstrap_admin())
  with check (public.is_active_member() or public.is_bootstrap_admin());

drop policy if exists "regras_delete_admin_only" on public.regras_obrigacoes;
create policy "regras_delete_admin_only"
  on public.regras_obrigacoes for delete
  to authenticated
  using (public.is_admin());

-- Políticas: feriados
drop policy if exists "feriados_select_active_members" on public.feriados;
create policy "feriados_select_active_members"
  on public.feriados for select
  to authenticated
  using (public.is_active_member() or public.is_bootstrap_admin());

drop policy if exists "feriados_insert_active_members" on public.feriados;
create policy "feriados_insert_active_members"
  on public.feriados for insert
  to authenticated
  with check (public.is_active_member() or public.is_bootstrap_admin());

drop policy if exists "feriados_update_active_members" on public.feriados;
create policy "feriados_update_active_members"
  on public.feriados for update
  to authenticated
  using (public.is_active_member() or public.is_bootstrap_admin())
  with check (public.is_active_member() or public.is_bootstrap_admin());

drop policy if exists "feriados_delete_admin_only" on public.feriados;
create policy "feriados_delete_admin_only"
  on public.feriados for delete
  to authenticated
  using (public.is_admin());

-- Políticas: obrigacoes
drop policy if exists "obrigacoes_select_active_members" on public.obrigacoes;
create policy "obrigacoes_select_active_members"
  on public.obrigacoes for select
  to authenticated
  using (public.is_active_member() or public.is_bootstrap_admin());

drop policy if exists "obrigacoes_insert_active_members" on public.obrigacoes;
create policy "obrigacoes_insert_active_members"
  on public.obrigacoes for insert
  to authenticated
  with check (public.is_active_member() or public.is_bootstrap_admin());

drop policy if exists "obrigacoes_update_active_members" on public.obrigacoes;
create policy "obrigacoes_update_active_members"
  on public.obrigacoes for update
  to authenticated
  using (public.is_active_member() or public.is_bootstrap_admin())
  with check (public.is_active_member() or public.is_bootstrap_admin());

drop policy if exists "obrigacoes_delete_admin_only" on public.obrigacoes;
create policy "obrigacoes_delete_admin_only"
  on public.obrigacoes for delete
  to authenticated
  using (public.is_admin());

-- Políticas: obrigacao_documentos (acesso compartilhado por todos os usuários autorizados)
drop policy if exists "docs_select_active_members" on public.obrigacao_documentos;
create policy "docs_select_active_members"
  on public.obrigacao_documentos for select
  to authenticated
  using (public.is_active_member() or public.is_bootstrap_admin());

drop policy if exists "docs_insert_active_members" on public.obrigacao_documentos;
create policy "docs_insert_active_members"
  on public.obrigacao_documentos for insert
  to authenticated
  with check (
    (public.is_active_member() or public.is_bootstrap_admin())
    and (enviado_por_uid is null or enviado_por_uid = auth.uid())
  );

drop policy if exists "docs_update_admin_only" on public.obrigacao_documentos;
create policy "docs_update_admin_only"
  on public.obrigacao_documentos for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "docs_delete_active_members" on public.obrigacao_documentos;
create policy "docs_delete_active_members"
  on public.obrigacao_documentos for delete
  to authenticated
  using (public.is_active_member() or public.is_bootstrap_admin());

-- Políticas: auditoria (imutável)
drop policy if exists "auditoria_select_active_members" on public.auditoria;
create policy "auditoria_select_active_members"
  on public.auditoria for select
  to authenticated
  using (public.is_active_member() or public.is_bootstrap_admin());

drop policy if exists "auditoria_insert_active_members" on public.auditoria;
create policy "auditoria_insert_active_members"
  on public.auditoria for insert
  to authenticated
  with check (
    (public.is_active_member() or public.is_bootstrap_admin())
    and autor_uid = auth.uid()
  );

-- 6. Bucket privado no Supabase Storage para anexos (PDF, JPG, JPEG, PNG, XML, XLS, XLSX, DOC, DOCX, máx 5 MB)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'obrigacao-documentos',
  'obrigacao-documentos',
  false,
  5242880,
  array[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'application/xml',
    'text/xml',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "storage_docs_select_members" on storage.objects;
create policy "storage_docs_select_members"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'obrigacao-documentos'
    and (public.is_active_member() or public.is_bootstrap_admin())
  );

drop policy if exists "storage_docs_insert_members" on storage.objects;
create policy "storage_docs_insert_members"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'obrigacao-documentos'
    and (public.is_active_member() or public.is_bootstrap_admin())
  );

drop policy if exists "storage_docs_delete_members" on storage.objects;
create policy "storage_docs_delete_members"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'obrigacao-documentos'
    and (public.is_active_member() or public.is_bootstrap_admin())
  );
