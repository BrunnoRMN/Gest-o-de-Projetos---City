-- Gerente: lê tudo (todas as obras, cronogramas e lista da Visão externa), sem editar nem administrar.
alter table public.perfis drop constraint perfis_papel_check;
alter table public.perfis add constraint perfis_papel_check check (papel in ('admin','gerente','editor','leitor'));

-- As regras de leitura usam esta lista; as de gravação continuam exigindo admin ou editor
create or replace function interno.minhas_obras() returns setof text
language sql stable security definer set search_path = '' as $$
  select o.emp_id from public.perfis p join public.equipe_obras o on o.equipe_id = p.equipe_id
  where p.user_id = (select auth.uid()) and p.ativo and not p.trocar_senha
  union
  select substr(d.caminho, 6) from public.documentos d
  where d.caminho like 'obra/%' and (select interno.papel()) = 'gerente'
$$;

create or replace function interno.ve_cronogramas() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select papel in ('admin','gerente') or coordenador from public.perfis
    where user_id = (select auth.uid()) and ativo and not trocar_senha), false)
$$;
