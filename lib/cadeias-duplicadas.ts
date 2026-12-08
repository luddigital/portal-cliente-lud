/**
 * Cadeia de tarefas duplicada num post.
 *
 * Às vezes um post ganha uma segunda leva de tarefas de produção (Briefing & Copy, Arte,
 * Aprovação | Arte… Conferir Postagem) criada de uma vez, depois da primeira. Aí aparecem
 * duas "Arte", a etapa do post fica errada e o designer vê a mesma arte travada e atrasada.
 *
 * Regra: em posts que ainda vão ao ar, se houver mais de um "Conferir Postagem" aberto,
 * vale a leva mais nova (é a que está sendo usada). Das levas mais antigas, as tarefas
 * que ainda não foram feitas são a "cópia antiga". O admin avisa; só vão pra lixeira do
 * Notion (dá pra restaurar por 30 dias) quando a Luiza clica. Nada é apagado sozinho.
 * O que já foi concluído fica, como histórico.
 */
import { supabaseSemCache as supabaseAdmin } from './supabase';
import { notionCliente } from './notion';
import { hojeEmSaoPaulo } from './lembrete-aprovacao';

const FEITO = new Set(['Concluído', 'Excluída']);
const MINUTOS_DA_LEVA = 5; // tarefas criadas juntas (mesmo clique) caem nesse intervalo

export type ArquivadaDuplicada = { postId: string; post: string; tarefaId: string; tarefa: string };

export async function limparCadeiasDuplicadas(aplicar: boolean, soPost: string | null = null): Promise<ArquivadaDuplicada[]> {
  const sb = await supabaseAdmin();
  const hoje = hojeEmSaoPaulo();
  const { data: conferir } = await sb
    .from('notion_espelho')
    .select('rel_post,pagina')
    .eq('base', 'tarefas')
    .eq('titulo', 'Conferir Postagem')
    .eq('arquivado', false)
    .not('rel_post', 'is', null);
  const porPost = new Map<string, number[]>();
  for (const c of conferir ?? []) {
    if (FEITO.has(c.pagina?.properties?.Status?.status?.name)) continue;
    const t = Date.parse(c.pagina?.created_time ?? '');
    if (Number.isFinite(t)) porPost.set(c.rel_post, [...(porPost.get(c.rel_post) ?? []), t]);
  }
  const out: ArquivadaDuplicada[] = [];
  const alvo = soPost ? soPost.replace(/-/g, '').toLowerCase() : null;
  for (const [postId, criados] of porPost) {
    if (criados.length < 2) continue;
    if (alvo && postId.replace(/-/g, '').toLowerCase() !== alvo) continue;
    const { data: post } = await sb.from('notion_espelho').select('titulo,data_principal').eq('id', postId).maybeSingle();
    if (!post || String(post.data_principal ?? '').slice(0, 10) < hoje) continue; // post que já foi ao ar: deixa como está
    const maisNova = Math.max(...criados);
    const antigas = criados.filter((t) => maisNova - t > MINUTOS_DA_LEVA * 60_000);
    if (!antigas.length) continue;
    const { data: tarefas } = await sb.from('notion_espelho').select('id,titulo,status,pagina').eq('base', 'tarefas').eq('rel_post', postId).eq('arquivado', false);
    for (const t of tarefas ?? []) {
      if (FEITO.has(t.status)) continue;
      const criado = Date.parse(t.pagina?.created_time ?? '');
      const daAntiga = antigas.some((a) => Math.abs(criado - a) <= MINUTOS_DA_LEVA * 60_000);
      if (!daAntiga) continue;
      out.push({ postId, post: post.titulo, tarefaId: t.id, tarefa: t.titulo });
      if (aplicar) await notionCliente.pages.update({ page_id: t.id, in_trash: true } as any);
    }
  }
  return out;
}
