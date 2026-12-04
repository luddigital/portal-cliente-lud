-- Ponte da página "Produção de pauta" (artefato do Claude) com o Notion.
-- A página grava aqui a pauta e a copy de cada post (id do post no Notion, sem traço).
-- O cron /api/cron/sync-producao escreve no Notion o que mudou e marca notion_em.
create table if not exists public.producao_posts (
  post_id text primary key,
  handle text,
  titulo text,
  data_postagem date,
  formato text,
  editoria text,
  funil text,
  objetivo text,
  ideia text,
  porque text,
  info text,
  mat text,
  briefing text,
  copy text,
  voice text,
  legenda text,
  status_pauta text,
  status_copy text,
  atualizado_em timestamptz not null default now(),
  notion_em timestamptz,
  notion_erro text
);
create index if not exists producao_posts_pendentes on public.producao_posts (atualizado_em) where notion_em is null;
alter table public.producao_posts enable row level security;
alter table public.producao_posts add column if not exists notion_hash jsonb not null default '{}'::jsonb;
