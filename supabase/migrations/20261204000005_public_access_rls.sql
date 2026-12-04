-- Migration 0005: Políticas públicas (anon + authenticated) para operação sem login obrigatório
-- Mantém as tabelas e regras operacionais funcionando quando o aplicativo opera com acesso público.

-- Libera SELECT/INSERT/UPDATE/DELETE para uso operacional público quando configurado sem autenticação
drop policy if exists "staff_directory_public_access" on public.staff_directory;
create policy "staff_directory_public_access"
  on public.staff_directory for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "office_invites_public_access" on public.office_invites;
create policy "office_invites_public_access"
  on public.office_invites for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "clientes_public_access" on public.clientes;
create policy "clientes_public_access"
  on public.clientes for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "regras_public_access" on public.regras_obrigacoes;
create policy "regras_public_access"
  on public.regras_obrigacoes for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "feriados_public_access" on public.feriados;
create policy "feriados_public_access"
  on public.feriados for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "obrigacoes_public_access" on public.obrigacoes;
create policy "obrigacoes_public_access"
  on public.obrigacoes for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "docs_public_access" on public.obrigacao_documentos;
create policy "docs_public_access"
  on public.obrigacao_documentos for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "auditoria_select_public_access" on public.auditoria;
create policy "auditoria_select_public_access"
  on public.auditoria for select
  to anon, authenticated
  using (true);

drop policy if exists "auditoria_insert_public_access" on public.auditoria;
create policy "auditoria_insert_public_access"
  on public.auditoria for insert
  to anon, authenticated
  with check (true);

drop policy if exists "storage_docs_public_access" on storage.objects;
create policy "storage_docs_public_access"
  on storage.objects for all
  to anon, authenticated
  using (bucket_id = 'obrigacao-documentos')
  with check (bucket_id = 'obrigacao-documentos');
