-- Migration 0004: Sincronização de login por e-mail/senha no Supabase Auth e backfill de membros

-- 1. Índices auxiliares para consultas de login por e-mail e verificação de convites
create index if not exists idx_members_email_lower
  on public.members (lower(email));

create index if not exists idx_office_invites_email_ativo
  on public.office_invites (lower(email), ativo);

-- 2. Helper SECURITY DEFINER para checar se a tabela members está vazia sem recursão RLS
create or replace function public.is_members_empty()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (select 1 from public.members);
$$;

-- 3. Atualiza trigger de provisionamento automático para suportar primeiro usuário por e-mail/senha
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
  v_email := lower(trim(coalesce(new.email, '')));
  if v_email = '' then
    return new;
  end if;

  v_nome := coalesce(
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', '')), ''),
    split_part(v_email, '@', 1)
  );

  if v_email = 'amalialuluiza@gmail.com' then
    v_papel := 'admin';
  else
    select * into v_invite
    from public.office_invites
    where lower(email) = v_email
      and ativo = true
    limit 1;

    if found then
      v_papel := v_invite.papel;
      if nullif(trim(v_invite.nome), '') is not null then
        v_nome := trim(v_invite.nome);
      end if;
    elsif not exists (select 1 from public.members) then
      -- Primeiro usuário cadastrado via Supabase Auth assume como administrador inicial
      v_papel := 'admin';
    else
      return new;
    end if;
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

-- 4. Atualiza política de inserção inicial em members para contemplar primeiro usuário Supabase Auth
drop policy if exists "members_insert_self_bootstrap_or_invited" on public.members;
create policy "members_insert_self_bootstrap_or_invited"
  on public.members for insert
  to authenticated
  with check (
    id = auth.uid()
    and email = public.current_user_email()
    and (
      (public.is_bootstrap_admin() and papel = 'admin' and ativo = true)
      or (public.is_members_empty() and papel = 'admin' and ativo = true)
      or exists (
        select 1 from public.office_invites oi
        where lower(oi.email) = public.current_user_email()
          and oi.ativo = true
          and oi.papel = members.papel
      )
    )
  );

-- 5. Backfill idempotente para usuários já registrados em auth.users antes das migrations
do $$
declare
  v_user record;
  v_nome text;
  v_invite record;
begin
  -- Bootstrap admin padrão, caso já exista em auth.users
  for v_user in
    select id, lower(trim(email)) as email_lower, raw_user_meta_data
    from auth.users
    where lower(trim(email)) = 'amalialuluiza@gmail.com'
  loop
    v_nome := coalesce(
      nullif(trim(coalesce(v_user.raw_user_meta_data ->> 'full_name', v_user.raw_user_meta_data ->> 'name', '')), ''),
      split_part(v_user.email_lower, '@', 1)
    );
    if char_length(v_nome) < 2 then
      v_nome := 'Administrador';
    end if;

    insert into public.members (id, email, nome, papel, ativo)
    values (v_user.id, v_user.email_lower, left(v_nome, 120), 'admin', true)
    on conflict (id) do nothing;
  end loop;

  -- Convites ativos cujos usuários já existam em auth.users
  for v_invite in
    select u.id, lower(trim(u.email)) as email_lower, u.raw_user_meta_data, oi.nome as invite_nome, oi.papel
    from auth.users u
    join public.office_invites oi on lower(oi.email) = lower(trim(u.email))
    where oi.ativo = true
  loop
    v_nome := coalesce(
      nullif(trim(v_invite.invite_nome), ''),
      nullif(trim(coalesce(v_invite.raw_user_meta_data ->> 'full_name', v_invite.raw_user_meta_data ->> 'name', '')), ''),
      split_part(v_invite.email_lower, '@', 1)
    );
    if char_length(v_nome) < 2 then
      v_nome := 'Colaborador';
    end if;

    insert into public.members (id, email, nome, papel, ativo)
    values (v_invite.id, v_invite.email_lower, left(v_nome, 120), v_invite.papel, true)
    on conflict (id) do nothing;
  end loop;

  -- Se ainda não houver nenhum membro, promove o usuário mais antigo já cadastrado no Supabase Auth
  if not exists (select 1 from public.members) then
    select id, lower(trim(email)) as email_lower, raw_user_meta_data
    into v_user
    from auth.users
    where email is not null and trim(email) <> ''
    order by created_at asc
    limit 1;

    if found then
      v_nome := coalesce(
        nullif(trim(coalesce(v_user.raw_user_meta_data ->> 'full_name', v_user.raw_user_meta_data ->> 'name', '')), ''),
        split_part(v_user.email_lower, '@', 1)
      );
      if char_length(v_nome) < 2 then
        v_nome := 'Administrador';
      end if;

      insert into public.members (id, email, nome, papel, ativo)
      values (v_user.id, v_user.email_lower, left(v_nome, 120), 'admin', true)
      on conflict (id) do nothing;
    end if;
  end if;
end $$;
