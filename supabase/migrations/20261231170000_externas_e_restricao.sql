-- 1) Cronogramas só para administrador: páginas novas nascem restritas
alter table public.paginas add column somente_admin boolean not null default true;
update public.paginas set somente_admin = false where slug = 'controle-de-entregas';

drop policy pag_ver on public.paginas;
create policy pag_ver on public.paginas for select to authenticated
  using ((select interno.papel()) = 'admin' or ((select interno.papel()) is not null and not somente_admin));

-- 2) Visão externa: uma página por obra, aberta sem login, só por link
create table public.externas (
  emp_id text primary key,
  slug text not null unique,
  titulo text not null,
  html text not null default '',
  impressao text not null default '',        -- identifica os dados usados; evita regerar à toa
  dados_de timestamptz not null default '-infinity',
  ativa boolean not null default true,
  atualizado_em timestamptz not null default now()
);
alter table public.externas enable row level security;
revoke all on public.externas from anon, authenticated;
grant select on public.externas to authenticated;
grant all on public.externas to service_role;
create policy ext_ver on public.externas for select to authenticated
  using ((select interno.papel()) is not null);

-- Quem tem o link lê só aquela página; não dá para listar as outras.
-- O Gantt vem do cronograma vinculado à obra, sempre na versão atual.
create function public.externa(p_slug text) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('titulo', e.titulo, 'html', e.html, 'gantt', (
    select g.html from public.documentos d join public.paginas g
      on d.dados->>'url' in (g.origem_url, '#' || g.slug)
    where d.caminho = 'crono/' || e.emp_id and d.dados->>'status' = 'publicado' limit 1))
  from public.externas e where e.slug = p_slug and e.ativa and e.html <> ''
$$;

-- Gravada pelo navegador de quem edita o painel, logo após salvar
create function public.publicar_externa(p_emp text, p_titulo text, p_html text, p_impressao text, p_dados_de timestamptz)
returns text language plpgsql security definer set search_path = '' as $$
declare s text; base text;
begin
  if coalesce(interno.papel(), '') not in ('admin','editor') then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  base := trim(both '-' from regexp_replace(lower(translate(p_titulo,
    'ÁÀÂÃÉÊÍÓÔÕÚÜÇáàâãéêíóôõúüç', 'AAAAEEIOOOUUCaaaaeeiooouuc')), '[^a-z0-9]+', '-', 'g'));
  insert into public.externas as e (emp_id, slug, titulo, html, impressao, dados_de)
  values (p_emp, base || '-' || encode(extensions.gen_random_bytes(5), 'hex'), p_titulo, p_html, p_impressao, p_dados_de)
  on conflict (emp_id) do update set titulo = excluded.titulo, html = excluded.html, impressao = excluded.impressao,
    dados_de = excluded.dados_de, ativa = true, atualizado_em = now()
    where e.dados_de <= excluded.dados_de;   -- dados mais antigos não sobrescrevem os mais novos
  select e.slug into s from public.externas e where e.emp_id = p_emp;
  return s;
end $$;

revoke all on function public.externa(text),
  public.publicar_externa(text, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.externa(text) to anon, authenticated;
grant execute on function public.publicar_externa(text, text, text, text, timestamptz) to authenticated;
