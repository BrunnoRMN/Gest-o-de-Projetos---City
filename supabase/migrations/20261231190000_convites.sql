-- Convite por link: a pessoa cria a própria senha no primeiro acesso.
-- Só a função "usuarios" (service_role) lê e grava; no banco fica apenas o resumo (SHA-256) do código.
create table public.convites (
  user_id uuid primary key references auth.users(id) on delete cascade,
  codigo_sha256 text not null unique,
  expira_em timestamptz not null default now() + interval '7 days'
);
alter table public.convites enable row level security;
revoke all on public.convites from anon, authenticated;
grant all on public.convites to service_role;

-- A liberação do acesso passa a ser feita só pelo convite
revoke all on function public.senha_trocada() from public, anon, authenticated;
