-- City | Gestão de Projetos: tabelas, permissões, histórico e backup
create schema if not exists interno;
create extension if not exists pgcrypto with schema extensions;

create table public.perfis (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  nome text not null default '',
  papel text not null default 'leitor' check (papel in ('admin','editor','leitor')),
  ativo boolean not null default true,
  trocar_senha boolean not null default true,
  criado_em timestamptz not null default now()
);

-- Cada linha equivale a um documento do painel original (ex.: v2/state, contratados/t3)
create table public.documentos (
  caminho text primary key,
  dados json not null, -- json (e não jsonb) para manter a ordem das obras e disciplinas
  versao integer not null default 1,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid
);

-- HTML dos dashboards. Fica no banco (e não no site) porque contém dados das obras.
create table public.paginas (
  slug text primary key check (slug ~ '^[a-z0-9-]+$'),
  titulo text not null,
  grupo text not null default 'Cronogramas',
  ordem integer not null default 100,
  html text not null,
  origem_url text,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid
);

create table public.historico (
  id bigint generated always as identity primary key,
  tabela text not null,
  chave text not null,
  acao text not null,
  conteudo json not null,
  em timestamptz not null default now(),
  por uuid
);
create index on public.historico (tabela, chave, id desc);

create table interno.config (chave text primary key, valor text not null);

-- Papel de quem está logado. Nulo = sem acesso (inativo ou ainda com senha provisória).
create function interno.papel() returns text
language sql stable security definer set search_path = '' as $$
  select papel from public.perfis
  where user_id = (select auth.uid()) and ativo and not trocar_senha
$$;

-- Guarda a versão anterior antes de qualquer alteração ou exclusão
create function interno.registrar_historico() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text; manter int;
begin
  if tg_table_name = 'documentos' then k := old.caminho; manter := 300;
  else k := old.slug; manter := 30; end if;
  insert into public.historico (tabela, chave, acao, conteudo, por)
  values (tg_table_name, k, tg_op, row_to_json(old), (select auth.uid()));
  delete from public.historico h where h.tabela = tg_table_name and h.chave = k and h.id <= (
    select x.id from public.historico x where x.tabela = tg_table_name and x.chave = k
    order by x.id desc offset manter limit 1);
  if tg_op = 'DELETE' then return old; end if;
  new.atualizado_em := now();
  new.atualizado_por := (select auth.uid());
  if tg_table_name = 'documentos' then new.versao := old.versao + 1; end if;
  return new;
end $$;
create trigger historico_documentos before update or delete on public.documentos
  for each row execute function interno.registrar_historico();
create trigger historico_paginas before update or delete on public.paginas
  for each row execute function interno.registrar_historico();

-- Impede ficar sem nenhum administrador ativo
create function interno.proteger_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.papel = 'admin' and old.ativo
     and (tg_op = 'DELETE' or new.papel <> 'admin' or not new.ativo) then
    -- serializa: dois rebaixamentos simultâneos não podem passar juntos
    perform pg_advisory_xact_lock(740001);
    if not exists (select 1 from public.perfis where papel = 'admin' and ativo and user_id <> old.user_id) then
      raise exception 'É preciso manter ao menos um administrador ativo';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger proteger_admin before update or delete on public.perfis
  for each row execute function interno.proteger_admin();

-- Gravação com controle de versão: se outra pessoa salvou antes, devolve o conteúdo atual
create function public.salvar_documento(p_caminho text, p_dados json, p_versao integer)
returns table (ok boolean, versao integer, dados json)
language plpgsql security invoker set search_path = '' as $$
declare v integer;
begin
  if coalesce((select interno.papel()), '') not in ('admin','editor') then
    raise exception 'Sem permissão para editar' using errcode = '42501';
  end if;
  if coalesce(p_versao, 0) = 0 then
    insert into public.documentos as d (caminho, dados, atualizado_por)
    values (p_caminho, p_dados, (select auth.uid()))
    on conflict (caminho) do nothing returning d.versao into v;
  else
    update public.documentos d set dados = p_dados
    where d.caminho = p_caminho and d.versao = p_versao returning d.versao into v;
  end if;
  if v is not null then
    return query select true, v, null::json;
  else
    return query select false, d.versao, d.dados from public.documentos d where d.caminho = p_caminho;
    if not found then return query select false, 0, null::json; end if;
  end if;
end $$;

-- Chamada pela própria pessoa logo após trocar a senha provisória
create function public.senha_trocada() returns void
language sql security definer set search_path = '' as $$
  update public.perfis set trocar_senha = false where user_id = (select auth.uid())
$$;

-- ---------- Backup ----------
create function interno.montar_backup() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'formato', 'city-gestao-1',
    'gerado_em', now(),
    'documentos', coalesce((select json_agg(json_build_object('caminho', caminho, 'dados', dados) order by caminho) from public.documentos), '[]'),
    'paginas', coalesce((select json_agg(json_build_object('slug', slug, 'titulo', titulo, 'grupo', grupo, 'ordem', ordem, 'html', html, 'origem_url', origem_url) order by ordem, slug) from public.paginas), '[]'),
    'pessoas', coalesce((select json_agg(json_build_object('email', email, 'nome', nome, 'papel', papel, 'ativo', ativo) order by email) from public.perfis), '[]'))
$$;

-- Usada pelo script semanal do Google (só leitura, exige a chave de backup)
create function public.backup_com_chave(p_chave text) returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_chave is null or not exists (
    select 1 from interno.config where chave = 'backup_sha256'
      and valor = encode(extensions.digest(p_chave, 'sha256'), 'hex')) then
    raise exception 'Chave de backup inválida' using errcode = '42501';
  end if;
  return interno.montar_backup();
end $$;

-- Gera uma nova chave de backup (a anterior deixa de valer). Mostrada uma única vez.
create function public.gerar_chave_backup() returns text
language plpgsql security definer set search_path = '' as $$
declare k text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  if coalesce(interno.papel(), '') <> 'admin' then
    raise exception 'Somente administrador' using errcode = '42501';
  end if;
  insert into interno.config values ('backup_sha256', encode(extensions.digest(k, 'sha256'), 'hex'))
  on conflict (chave) do update set valor = excluded.valor;
  return k;
end $$;

create function public.backup_admin() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(interno.papel(), '') <> 'admin' then
    raise exception 'Somente administrador' using errcode = '42501';
  end if;
  return interno.montar_backup();
end $$;

-- Restaura um arquivo de backup. Não apaga nada que não esteja no arquivo; o conteúdo
-- substituído vai para o histórico. Pessoas não são restauradas (logins ficam no Auth).
create function public.restaurar_backup(p json) returns json
language plpgsql security definer set search_path = '' as $$
declare nd int; np int;
begin
  if coalesce(interno.papel(), '') <> 'admin' then
    raise exception 'Somente administrador' using errcode = '42501';
  end if;
  if p->>'formato' is distinct from 'city-gestao-1' then raise exception 'Arquivo não é um backup deste sistema'; end if;
  insert into public.documentos as d (caminho, dados, atualizado_por)
    select x->>'caminho', x->'dados', (select auth.uid()) from json_array_elements(p->'documentos') x
    on conflict (caminho) do update set dados = excluded.dados where d.dados::jsonb is distinct from excluded.dados::jsonb;
  get diagnostics nd = row_count;
  insert into public.paginas as g (slug, titulo, grupo, ordem, html, origem_url, atualizado_por)
    select x->>'slug', x->>'titulo', x->>'grupo', (x->>'ordem')::int, x->>'html', x->>'origem_url', (select auth.uid())
    from json_array_elements(p->'paginas') x
    on conflict (slug) do update set titulo = excluded.titulo, grupo = excluded.grupo, ordem = excluded.ordem,
      html = excluded.html, origem_url = excluded.origem_url
      where (g.titulo, g.grupo, g.ordem, g.html, g.origem_url) is distinct from
            (excluded.titulo, excluded.grupo, excluded.ordem, excluded.html, excluded.origem_url);
  get diagnostics np = row_count;
  return json_build_object('documentos', nd, 'paginas', np);
end $$;

-- ---------- Permissões ----------
alter table public.perfis enable row level security;
alter table public.documentos enable row level security;
alter table public.paginas enable row level security;
alter table public.historico enable row level security;
alter table interno.config enable row level security;

revoke all on all tables in schema public from anon, authenticated;
grant select, update on public.perfis to authenticated;
grant select, insert, update, delete on public.documentos, public.paginas to authenticated;
grant select on public.historico to authenticated;
grant all on public.perfis, public.documentos, public.paginas, public.historico to service_role;

create policy perfis_ver on public.perfis for select to authenticated
  using (user_id = (select auth.uid()) or (select interno.papel()) = 'admin');
create policy perfis_editar on public.perfis for update to authenticated
  using ((select interno.papel()) = 'admin') with check ((select interno.papel()) = 'admin');

create policy doc_ver on public.documentos for select to authenticated
  using ((select interno.papel()) is not null);
create policy doc_inserir on public.documentos for insert to authenticated
  with check ((select interno.papel()) in ('admin','editor'));
create policy doc_editar on public.documentos for update to authenticated
  using ((select interno.papel()) in ('admin','editor')) with check ((select interno.papel()) in ('admin','editor'));
create policy doc_apagar on public.documentos for delete to authenticated
  using ((select interno.papel()) in ('admin','editor'));

create policy pag_ver on public.paginas for select to authenticated
  using ((select interno.papel()) is not null);
create policy pag_inserir on public.paginas for insert to authenticated
  with check ((select interno.papel()) = 'admin');
create policy pag_editar on public.paginas for update to authenticated
  using ((select interno.papel()) = 'admin') with check ((select interno.papel()) = 'admin');
create policy pag_apagar on public.paginas for delete to authenticated
  using ((select interno.papel()) = 'admin');

create policy hist_ver on public.historico for select to authenticated
  using ((select interno.papel()) = 'admin');

revoke all on schema interno from public;
grant usage on schema interno to authenticated;
revoke all on all functions in schema interno from public, anon, authenticated;
grant execute on function interno.papel() to authenticated;

revoke all on function public.salvar_documento(text, json, integer), public.senha_trocada(),
  public.backup_com_chave(text), public.gerar_chave_backup(), public.backup_admin(),
  public.restaurar_backup(json) from public, anon, authenticated;
grant execute on function public.salvar_documento(text, json, integer), public.senha_trocada(),
  public.gerar_chave_backup(), public.backup_admin(), public.restaurar_backup(json) to authenticated;
grant execute on function public.backup_com_chave(text) to anon;

alter publication supabase_realtime add table public.documentos;
