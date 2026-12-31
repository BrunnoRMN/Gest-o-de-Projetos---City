-- Coordenador: além do papel (leitor/editor) e da equipe, lê os cronogramas de todas as obras.
-- No Controle de Entregas nada muda: continua recebendo só as obras da equipe.
alter table public.perfis add column coordenador boolean not null default false;

create function interno.ve_cronogramas() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select papel = 'admin' or coordenador from public.perfis
    where user_id = (select auth.uid()) and ativo and not trocar_senha), false)
$$;
revoke all on function interno.ve_cronogramas() from public, anon;
grant execute on function interno.ve_cronogramas() to authenticated;

drop policy pag_ver on public.paginas;
create policy pag_ver on public.paginas for select to authenticated using (
  (select interno.papel()) = 'admin'
  or ((select interno.papel()) is not null and not somente_admin)
  or (grupo = 'Cronogramas' and (select interno.ve_cronogramas())));

-- Lista para o painel Cronogramas: só nome da obra e ficha do cronograma, nunca os dados de entrega
create function public.cronogramas() returns json
language sql stable security definer set search_path = '' as $$
  select case when interno.ve_cronogramas() then coalesce((
    select json_agg(json_build_object('id', substr(o.caminho, 6), 'nome', o.dados->'obra'->>'nome',
      'dados', c.dados, 'versao', c.versao) order by o.ordem, o.caminho)
    from public.documentos o left join public.documentos c on c.caminho = 'crono/' || substr(o.caminho, 6)
    where o.caminho like 'obra/%'), '[]'::json) end
$$;
revoke all on function public.cronogramas() from public, anon;
grant execute on function public.cronogramas() to authenticated;
