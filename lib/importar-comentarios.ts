/**
 * Traz pro portal (conteudo_comentarios) os comentários que estavam nos posts do Notion.
 * Roda uma vez, em lotes; pode repetir sem duplicar (notion_id é único).
 */
import { Client } from '@notionhq/client';
import { env } from './env';
import { fetchDoNotion } from './notionFetch';
import { supabaseSemCache as supabaseAdmin } from './supabase';

const notion = new Client({ auth: env.notion.token, fetch: fetchDoNotion as any });

export async function importarComentariosDoNotion(de: number, quantos: number): Promise<{ posts: number; comentarios: number; erros: string[]; total: number }> {
  const sb = await supabaseAdmin();
  const { count } = await sb.from('notion_espelho').select('id', { count: 'exact', head: true }).eq('base', 'posts');
  const { data: posts } = await sb.from('notion_espelho').select('id').eq('base', 'posts').order('id').range(de, de + quantos - 1);
  let comentarios = 0;
  const erros: string[] = [];
  for (let i = 0; i < (posts ?? []).length; i += 5) {
    await Promise.all(
      (posts ?? []).slice(i, i + 5).map(async ({ id }: any) => {
        try {
          const linhas: any[] = [];
          let cursor: string | undefined;
          do {
            const r: any = await notion.comments.list({ block_id: id, start_cursor: cursor });
            for (const c of r.results) {
              const texto = (c.rich_text ?? []).map((x: any) => x.plain_text).join('').trim();
              if (texto) linhas.push({ post_id: id, texto, criado_em: c.created_time, notion_id: c.id, autor_email: null });
            }
            cursor = r.has_more ? r.next_cursor : undefined;
          } while (cursor);
          if (linhas.length) {
            const { error } = await sb.from('conteudo_comentarios').upsert(linhas, { onConflict: 'notion_id', ignoreDuplicates: true });
            if (error) throw new Error(error.message);
            comentarios += linhas.length;
          }
        } catch (e: any) {
          if (e?.status !== 404) erros.push(`${id}: ${e?.message ?? e}`);
        }
      }),
    );
  }
  return { posts: (posts ?? []).length, comentarios, erros: erros.slice(0, 10), total: count ?? 0 };
}
