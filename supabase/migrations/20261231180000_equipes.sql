-- Equipes: cada uma só recebe do banco as obras marcadas para ela.
-- Para isso, o estado do painel (v2/state, com todas as obras) vira um documento por obra: obra/<id>.

create table public.equipes (
  id bigint generated always as identity primary key,
  nome text not null unique check (btrim(nome) <> '')
);
create table public.equipe_obras (
  equipe_id bigint not null references public.equipes(id) on delete cascade,
  emp_id text not null,
  primary key (equipe_id, emp_id)
);
create index on public.equipe_obras (emp_id);
alter table public.perfis add column equipe_id bigint references public.equipes(id) on delete set null;
create index on public.perfis (equipe_id);
alter table public.documentos add column ordem integer; -- ordem das obras na barra do painel

create function interno.minhas_obras() returns setof text
language sql stable security definer set search_path = '' as $$
  select o.emp_id from public.perfis p join public.equipe_obras o on o.equipe_id = p.equipe_id
  where p.user_id = (select auth.uid()) and p.ativo and not p.trocar_senha
$$;
create function interno.pode_obra(p_emp text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(interno.papel() = 'admin', false) or p_emp in (select interno.minhas_obras())
$$;
revoke all on function interno.minhas_obras(), interno.pode_obra(text) from public, anon, authenticated;
grant execute on function interno.minhas_obras() to authenticated;

-- ---------- Leitura e gravação por obra ----------
drop policy doc_ver on public.documentos;
drop policy doc_inserir on public.documentos;
drop policy doc_editar on public.documentos;
drop policy doc_apagar on public.documentos;
create policy doc_ver on public.documentos for select to authenticated using (
  (select interno.papel()) = 'admin' or split_part(caminho, '/', 2) in (select interno.minhas_obras()));
-- Excluir uma obra é só do administrador; editor apaga apenas anexos (imagem, pedido de cronograma)
create policy doc_apagar on public.documentos for delete to authenticated using (
  (select interno.papel()) = 'admin' or ((select interno.papel()) = 'editor'
    and split_part(caminho, '/', 1) in ('emp-img', 'crono') and split_part(caminho, '/', 2) in (select interno.minhas_obras())));
revoke insert, update on public.documentos from authenticated; -- gravação só por salvar_documento

create or replace function public.salvar_documento(p_caminho text, p_dados json, p_versao integer)
returns table (ok boolean, versao integer, dados json)
language plpgsql security definer set search_path = '' as $$
declare v integer; emp text := split_part(p_caminho, '/', 2); eq bigint;
begin
  if coalesce(interno.papel(), '') not in ('admin','editor') then
    raise exception 'Sem permissão para editar' using errcode = '42501';
  end if;
  if p_dados is null or p_caminho !~ '^(obra|emp-info|emp-img|contratados|crono)/[A-Za-z0-9_-]+$' then
    raise exception 'Documento inválido' using errcode = '22023';
  end if;
  if not interno.pode_obra(emp) then
    -- Obra nova criada por um editor entra na equipe dele. Obra que já existe, nunca.
    perform pg_advisory_xact_lock(740002);
    select p.equipe_id into eq from public.perfis p where p.user_id = (select auth.uid());
    if eq is null or p_caminho not like 'obra/%' or coalesce(p_versao, 0) <> 0
       or exists (select 1 from public.documentos d where split_part(d.caminho, '/', 2) = emp)
       or exists (select 1 from public.equipe_obras o where o.emp_id = emp)
       or exists (select 1 from public.historico h where h.tabela = 'documentos' and split_part(h.chave, '/', 2) = emp) then
      raise exception 'Sem permissão para esta obra' using errcode = '42501';
    end if;
    insert into public.equipe_obras values (eq, emp);
  end if;
  if coalesce(p_versao, 0) = 0 then
    insert into public.documentos as d (caminho, dados, atualizado_por, ordem)
    values (p_caminho, p_dados, (select auth.uid()),
      case when p_caminho like 'obra/%' then (select coalesce(max(x.ordem), 0) + 1 from public.documentos x) end)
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

-- Obra excluída: a página externa sai do ar e a obra sai das equipes
create function interno.obra_excluida() returns trigger
language plpgsql security definer set search_path = '' as $$
declare emp text := split_part(old.caminho, '/', 2);
begin
  update public.externas set ativa = false where emp_id = emp;
  delete from public.equipe_obras where emp_id = emp;
  return null;
end $$;
create trigger obra_excluida after delete on public.documentos
  for each row when (old.caminho like 'obra/%') execute function interno.obra_excluida();

-- ---------- Visão externa por obra ----------
drop policy ext_ver on public.externas;
create policy ext_ver on public.externas for select to authenticated using (
  (select interno.papel()) = 'admin' or emp_id in (select interno.minhas_obras()));

create or replace function public.publicar_externa(p_emp text, p_titulo text, p_html text, p_impressao text, p_dados_de timestamptz)
returns text language plpgsql security definer set search_path = '' as $$
declare s text; base text;
begin
  if coalesce(interno.papel(), '') not in ('admin','editor') or not interno.pode_obra(p_emp)
     or not exists (select 1 from public.documentos d where d.caminho = 'obra/' || p_emp) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  base := trim(both '-' from regexp_replace(lower(translate(p_titulo,
    'ÁÀÂÃÉÊÍÓÔÕÚÜÇáàâãéêíóôõúüç', 'AAAAEEIOOOUUCaaaaeeiooouuc')), '[^a-z0-9]+', '-', 'g'));
  insert into public.externas as e (emp_id, slug, titulo, html, impressao, dados_de)
  values (p_emp, base || '-' || encode(extensions.gen_random_bytes(5), 'hex'), p_titulo, p_html, p_impressao, p_dados_de)
  on conflict (emp_id) do update set titulo = excluded.titulo, html = excluded.html, impressao = excluded.impressao,
    dados_de = excluded.dados_de, ativa = true, atualizado_em = now()
    where e.dados_de <= excluded.dados_de;
  select e.slug into s from public.externas e where e.emp_id = p_emp;
  return s;
end $$;

-- ---------- Equipes: só o administrador ----------
alter table public.equipes enable row level security;
alter table public.equipe_obras enable row level security;
revoke all on public.equipes, public.equipe_obras from anon, authenticated;
grant select, insert, update, delete on public.equipes, public.equipe_obras to authenticated;
grant all on public.equipes, public.equipe_obras to service_role;
create policy equipes_admin on public.equipes for all to authenticated
  using ((select interno.papel()) = 'admin') with check ((select interno.papel()) = 'admin');
create policy equipe_obras_admin on public.equipe_obras for all to authenticated
  using ((select interno.papel()) = 'admin') with check ((select interno.papel()) = 'admin');

-- ---------- HTML do painel sem dados de obra embutidos ----------
-- O painel original trazia cópias da Torre 3 e do City 39 dentro do próprio código.
create function interno.limpar_painel(h text) returns text
language plpgsql immutable set search_path = '' as $$
declare j text; modelo text;
begin
  j := (regexp_match(h, 'const BASE_C39 = (\{[^\n]*\});?\n'))[1];
  if j is not null then
    -- mantém só a lista de disciplinas, usada ao criar uma obra nova
    select json_object_agg(e.key, (select coalesce(json_agg(json_build_object(
        'nr', r->'nr', 'codigo', r->'codigo', 'disc', r->'disc', 'grupo', r->'grupo', 'resp', '', 'status', 'Não iniciado',
        'pct', 0, 'dt_prev', '', 'dt_real', '', 'dias_atraso', 0)), '[]') from json_array_elements(e.value) r))::text
      into modelo from json_each(j::json) e;
    h := replace(h, j, modelo);
  end if;
  h := regexp_replace(h, 'const BASE_T3 = \{[^\n]*', 'const BASE_T3 = {"PB":[],"PPE":[],"PEA":[],"PLO":[]};');
  h := regexp_replace(h, 'const BASE_OBS = \{[^\n]*', 'const BASE_OBS = {PB:"",PPE:"",PEA:"",PLO:""};');
  h := regexp_replace(h, 'const EXT_LINKS = \{[^}]*\}', 'const EXT_LINKS = {}');
  h := regexp_replace(h, 'const CRONO_FALLBACK = \{[^}]*\}', 'const CRONO_FALLBACK = {}');
  h := replace(h, 'ensureT3(); ensureC39();', '');
  if position('/*obra visível*/' in h) = 0 then
    h := replace(h, 'function renderEmpBar() {', 'function renderEmpBar() {
  /*obra visível*/ if(!EMPS[activeEmp]) activeEmp = Object.keys(EMPS)[0] || null;
  if(!EMPS[chartGEmp]) chartGEmp = activeEmp;');
  end if;
  return h;
end $$;
create function interno.limpar_pagina() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.html := interno.limpar_painel(new.html); return new;
end $$;
create trigger limpar_painel before insert or update on public.paginas
  for each row when (new.slug = 'controle-de-entregas') execute function interno.limpar_pagina();

-- ---------- Conversão v2/state -> obra/<id> ----------
create function interno.docs_por_obra(p json) returns table (caminho text, dados json, ordem int)
language sql immutable set search_path = '' as $$
  select x->>'caminho', x->'dados', (x->>'ordem')::int from json_array_elements(p) x where x->>'caminho' <> 'v2/state'
  union all
  select 'obra/' || e.key, json_build_object('obra', e.value, 'updatedAt', x->'dados'->'updatedAt', 'savedTs', x->'dados'->'savedTs'), e.n::int
  from json_array_elements(p) x, json_each(x->'dados'->'emps') with ordinality e(key, value, n) where x->>'caminho' = 'v2/state'
$$;

insert into public.documentos (caminho, dados, ordem)
  select c.caminho, c.dados, c.ordem from interno.docs_por_obra(
    (select json_agg(json_build_object('caminho', caminho, 'dados', dados)) from public.documentos where caminho = 'v2/state')) c;
delete from public.documentos where caminho = 'v2/state';
update public.paginas set html = html where slug = 'controle-de-entregas';

-- ---------- Backup e restauração ----------
create or replace function interno.montar_backup() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'formato', 'city-gestao-1',
    'gerado_em', now(),
    'documentos', coalesce((select json_agg(json_build_object('caminho', caminho, 'dados', dados, 'ordem', ordem) order by caminho) from public.documentos), '[]'),
    'paginas', coalesce((select json_agg(json_build_object('slug', slug, 'titulo', titulo, 'grupo', grupo, 'ordem', ordem, 'html', html, 'origem_url', origem_url, 'somente_admin', somente_admin) order by ordem, slug) from public.paginas), '[]'),
    'externas', coalesce((select json_agg(json_build_object('emp_id', emp_id, 'slug', slug, 'titulo', titulo) order by emp_id) from public.externas), '[]'),
    'equipes', coalesce((select json_agg(json_build_object('nome', q.nome, 'obras', (select coalesce(json_agg(o.emp_id order by o.emp_id), '[]') from public.equipe_obras o where o.equipe_id = q.id)) order by q.nome) from public.equipes q), '[]'),
    'pessoas', coalesce((select json_agg(json_build_object('email', p.email, 'nome', p.nome, 'papel', p.papel, 'ativo', p.ativo, 'equipe', q.nome) order by p.email) from public.perfis p left join public.equipes q on q.id = p.equipe_id), '[]'))
$$;

create or replace function public.restaurar_backup(p json) returns json
language plpgsql security definer set search_path = '' as $$
declare nd int; np int;
begin
  if coalesce(interno.papel(), '') <> 'admin' then
    raise exception 'Somente administrador' using errcode = '42501';
  end if;
  if p->>'formato' is distinct from 'city-gestao-1' then raise exception 'Arquivo não é um backup deste sistema'; end if;
  insert into public.documentos as d (caminho, dados, ordem, atualizado_por)
    select c.caminho, c.dados, c.ordem, (select auth.uid()) from interno.docs_por_obra(p->'documentos') c
    on conflict (caminho) do update set dados = excluded.dados, ordem = coalesce(excluded.ordem, d.ordem)
      where d.dados::jsonb is distinct from excluded.dados::jsonb;
  get diagnostics nd = row_count;
  insert into public.paginas as g (slug, titulo, grupo, ordem, html, origem_url, somente_admin, atualizado_por)
    select x->>'slug', x->>'titulo', x->>'grupo', (x->>'ordem')::int,
      case when x->>'slug' = 'controle-de-entregas' then interno.limpar_painel(x->>'html') else x->>'html' end, x->>'origem_url',
      coalesce((x->>'somente_admin')::boolean, x->>'slug' <> 'controle-de-entregas'), (select auth.uid())
    from json_array_elements(p->'paginas') x
    on conflict (slug) do update set titulo = excluded.titulo, grupo = excluded.grupo, ordem = excluded.ordem,
      html = excluded.html, origem_url = excluded.origem_url, somente_admin = excluded.somente_admin
      where (g.titulo, g.grupo, g.ordem, g.html, g.origem_url, g.somente_admin) is distinct from
            (excluded.titulo, excluded.grupo, excluded.ordem, excluded.html, excluded.origem_url, excluded.somente_admin);
  get diagnostics np = row_count;
  insert into public.externas (emp_id, slug, titulo)
    select x->>'emp_id', x->>'slug', x->>'titulo' from json_array_elements(p->'externas') x on conflict do nothing;
  insert into public.equipes (nome) select x->>'nome' from json_array_elements(p->'equipes') x on conflict do nothing;
  insert into public.equipe_obras select q.id, o.value from json_array_elements(p->'equipes') x
    join public.equipes q on q.nome = x->>'nome', json_array_elements_text(x->'obras') o on conflict do nothing;
  return json_build_object('documentos', nd, 'paginas', np);
end $$;

revoke all on all functions in schema interno from public, anon;
revoke all on function interno.limpar_painel(text), interno.limpar_pagina(), interno.docs_por_obra(json),
  interno.obra_excluida(), interno.montar_backup() from authenticated;
