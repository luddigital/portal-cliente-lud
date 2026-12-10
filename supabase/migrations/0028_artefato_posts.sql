-- Leitura do artefato "Produção de pauta" (só leitura): uma linha por post da cópia,
-- de novembro/2026 em diante. O artefato lê a cada 5 min com
--   select * from artefato_posts where post_id in (...)
--
-- tarefa_atual: primeira tarefa aberta com Ordem > 0 (ordem Ordem → Ordem (1)),
--   ou "Postado" quando "Conferir Postagem" está concluída.
-- alteracoes_abertas: "Alteração | Pauta" e "Alteração | …Copy" abertas, com o texto
--   do último comentário ligado a cada uma (conteudo_comentarios.tarefa_id).
-- materiais: links que o cliente mandou. Moram nos comentários do post que começam com
--   "✅ Tarefa … recebida do cliente" (📎 pasta do Drive / 🔗 link externo); o mesmo link
--   também é anotado na seção "Materiais" da aba Lud. da página.

create or replace view public.artefato_posts with (security_invoker = true) as
with posts as (
  select p.id, p.rel_projeto, p.titulo, p.data_principal, p.status
  from notion_espelho p
  where p.base = 'posts' and p.arquivado = false and p.data_principal >= '2026-11-01'
),
tarefas as (
  select t.id, t.rel_post, t.titulo, t.status,
         case when (t.pagina->'properties'->'Ordem'->'select'->>'name') ~ '^\d+$'
              then (t.pagina->'properties'->'Ordem'->'select'->>'name')::int else 0 end as ordem,
         case when (t.pagina->'properties'->'Ordem (1)'->'select'->>'name') ~ '^\d+$'
              then (t.pagina->'properties'->'Ordem (1)'->'select'->>'name')::int else 0 end as ordem1,
         t.status not in ('Concluído', 'Cancelado', 'Reprovado', 'Excluída') as aberta
  from notion_espelho t
  where t.base = 'tarefas' and t.arquivado = false and t.rel_post in (select id from posts)
),
comentarios as (
  select c.post_id, c.tarefa_id, c.texto, c.criado_em
  from conteudo_comentarios c
  where c.post_id in (select id::text from posts)
)
select
  p.id as post_id,
  p.rel_projeto as projeto_id,
  p.titulo,
  left(p.data_principal, 10) as data_postagem,
  p.status,
  case
    when exists (select 1 from tarefas t where t.rel_post = p.id and trim(t.titulo) = 'Conferir Postagem' and t.status = 'Concluído') then 'Postado'
    else (select trim(t.titulo) from tarefas t where t.rel_post = p.id and t.aberta and t.ordem > 0 order by t.ordem, t.ordem1 limit 1)
  end as tarefa_atual,
  (select t.ordem from tarefas t where t.rel_post = p.id and t.aberta and t.ordem > 0 order by t.ordem, t.ordem1 limit 1) as ordem_atual,
  coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', t.id,
      'titulo', trim(t.titulo),
      'texto', (select c.texto from comentarios c where c.tarefa_id = t.id::text order by c.criado_em desc limit 1)
    ) order by t.ordem, t.ordem1)
    from tarefas t
    where t.rel_post = p.id and t.aberta
      and (trim(t.titulo) = 'Alteração | Pauta' or (trim(t.titulo) like 'Alteração |%' and t.titulo ilike '%copy%'))
  ), '[]'::jsonb) as alteracoes_abertas,
  (select count(*) from comentarios c where c.post_id = p.id::text) as comentarios,
  (select max(c.criado_em) from comentarios c where c.post_id = p.id::text) as ultimo_comentario_em,
  coalesce((
    select jsonb_agg(distinct m[1])
    from comentarios c, regexp_matches(c.texto, '(https?://[^\s)>\]]+)', 'g') as m
    where c.post_id = p.id::text and c.texto like '✅ Tarefa%recebida do cliente%'
  ), '[]'::jsonb) as materiais
from posts p;

comment on view public.artefato_posts is
  'Leitura do artefato Produção de pauta (só leitura). Materiais: links dos comentários "✅ Tarefa … recebida do cliente" (também na seção Materiais da página).';

-- Mesma proteção das tabelas (RLS sem política): fora do servidor ninguém lê.
revoke all on public.artefato_posts from anon, authenticated;
