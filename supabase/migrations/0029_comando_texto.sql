-- Comando 'texto' do artefato Produção de pauta (seções da página do post).
alter table public.notion_comandos drop constraint if exists notion_comandos_tipo_check;
alter table public.notion_comandos add constraint notion_comandos_tipo_check
  check (tipo = any (array['atualizar', 'criar', 'alteracao', 'nota', 'texto']));
