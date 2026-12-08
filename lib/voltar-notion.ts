/**
 * Desligar e religar o Notion.
 *
 * Desligado: o portal é o original. O que ele mexe fica só na cópia (notion_espelho),
 * marcado com dono_portal = true. Religar sem cuidar disso perderia essas mudanças,
 * então `voltarProNotion` primeiro devolve pro Notion tudo o que é do portal:
 *  1. páginas criadas no portal (tarefas de alteração, cadeia de produção, posts novos) → cria no Notion;
 *  2. propriedades das páginas mexidas (status, datas, pessoa, relações…) → atualiza no Notion;
 *  3. páginas jogadas na lixeira → lixeira no Notion;
 *  4. blocos que o portal acrescentou numa página (links, anotações) → acrescenta no Notion.
 * Depois liga o Notion de novo e tira a marca dono_portal. A próxima sincronização
 * traz tudo de volta pra cópia, já com os ids do Notion.
 */
import { Client } from '@notionhq/client';
import { env } from './env';
import { fetchDoNotion } from './notionFetch';
import { supabaseSemCache as supabaseAdmin } from './supabase';
import { idsDasBases } from './espelho';

// Cliente direto do Notion (sem passar pela cópia).
const notion = new Client({ auth: env.notion.token, fetch: fetchDoNotion as any });

const ESCREVE = new Set(['title', 'rich_text', 'number', 'select', 'multi_select', 'status', 'date', 'people', 'checkbox', 'url', 'email', 'phone_number', 'relation', 'files']);
const BLOCO_OK = new Set(['paragraph', 'heading_1', 'heading_2', 'heading_3', 'bulleted_list_item', 'numbered_list_item', 'to_do', 'toggle', 'quote', 'callout', 'divider', 'bookmark', 'embed', 'link_preview', 'image', 'video', 'file', 'pdf', 'code']);

const rt = (l: any[] | undefined) =>
  (l ?? []).map((r: any) => ({ type: 'text', text: { content: r?.plain_text ?? r?.text?.content ?? '', link: r?.href ? { url: r.href } : r?.text?.link ?? null }, annotations: r?.annotations }));

/** Propriedades da cópia → o que dá pra gravar no Notion (sem fórmulas, rollups, botões…). */
function paraEscrita(props: Record<string, any>, mapa: Map<string, string>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(props ?? {})) {
    const t = v?.type;
    if (!ESCREVE.has(t)) continue;
    if (t === 'title' || t === 'rich_text') out[k] = { [t]: rt(v[t]) };
    else if (t === 'select' || t === 'status') out[k] = { [t]: v[t]?.name ? { name: v[t].name } : null };
    else if (t === 'multi_select') out[k] = { multi_select: (v.multi_select ?? []).map((o: any) => ({ name: o.name })) };
    else if (t === 'people') out[k] = { people: (v.people ?? []).map((u: any) => ({ id: u.id })) };
    else if (t === 'relation') out[k] = { relation: (v.relation ?? []).map((r: any) => ({ id: mapa.get(r.id) ?? r.id })) };
    else if (t === 'date') out[k] = { date: v.date?.start ? { start: v.date.start, end: v.date.end ?? null } : null };
    else if (t === 'files') {
      const ext = (v.files ?? []).filter((f: any) => f.type === 'external');
      if (ext.length === (v.files ?? []).length) out[k] = { files: ext.map((f: any) => ({ name: f.name, type: 'external', external: { url: f.external.url } })) };
    } else out[k] = { [t]: v[t] ?? null };
  }
  return out;
}

/** Bloco da cópia → bloco novo pro Notion (só o conteúdo). */
function blocoNovo(b: any): any | null {
  const t = b?.type;
  if (!BLOCO_OK.has(t)) return null;
  const c = { ...(b[t] ?? {}) };
  if (Array.isArray(c.rich_text)) c.rich_text = rt(c.rich_text);
  if (Array.isArray(c.caption)) c.caption = rt(c.caption);
  if (['image', 'video', 'file', 'pdf'].includes(t)) {
    if (c.type !== 'external') return null; // arquivo enviado só existe na cópia
    return { type: t, [t]: { type: 'external', external: { url: c.external.url }, ...(c.caption ? { caption: c.caption } : {}) } };
  }
  delete c.children;
  return { type: t, [t]: c };
}

async function existeNoNotion(id: string): Promise<boolean> {
  try {
    await notion.pages.retrieve({ page_id: id });
    return true;
  } catch (e: any) {
    if (e?.status === 404 || e?.code === 'object_not_found') return false;
    throw e;
  }
}

export type ResumoVolta = { criadas: number; atualizadas: number; lixeira: number; blocos: number; erros: string[] };

export async function voltarProNotion(): Promise<ResumoVolta> {
  const sb = await supabaseAdmin();
  const ids = idsDasBases();
  const { data: linhas } = await sb.from('notion_espelho').select('id,base,pagina').eq('dono_portal', true);
  const r: ResumoVolta = { criadas: 0, atualizadas: 0, lixeira: 0, blocos: 0, erros: [] };
  const mapa = new Map<string, string>();
  const novas: any[] = [];
  const velhas: any[] = [];
  for (const l of linhas ?? []) ((await existeNoNotion(l.id)) ? velhas : novas).push(l);

  // 1. Criadas no portal: cria no Notion (primeiro sem relações, pra ter todos os ids novos).
  for (const l of novas) {
    if (l.pagina?.archived || l.pagina?.in_trash) continue;
    try {
      const props = paraEscrita(l.pagina?.properties, mapa);
      const semRel = Object.fromEntries(Object.entries(props).filter(([, v]: any) => !('relation' in v)));
      const pg: any = await notion.pages.create({ parent: { database_id: (ids as any)[l.base] }, properties: semRel } as any);
      mapa.set(l.id, pg.id);
      r.criadas++;
    } catch (e: any) {
      r.erros.push(`criar ${l.id}: ${e?.message ?? e}`);
    }
  }
  // Relações das criadas, já com os ids novos.
  for (const l of novas) {
    const novo = mapa.get(l.id);
    if (!novo) continue;
    try {
      const rel = Object.fromEntries(Object.entries(paraEscrita(l.pagina?.properties, mapa)).filter(([, v]: any) => 'relation' in v));
      if (Object.keys(rel).length) await notion.pages.update({ page_id: novo, properties: rel } as any);
    } catch (e: any) {
      r.erros.push(`relações ${l.id}: ${e?.message ?? e}`);
    }
  }

  // 2 e 3. Mexidas no portal: propriedades e lixeira.
  for (const l of velhas) {
    try {
      if (l.pagina?.archived || l.pagina?.in_trash) {
        await notion.pages.update({ page_id: l.id, in_trash: true } as any);
        r.lixeira++;
        continue;
      }
      await notion.pages.update({ page_id: l.id, properties: paraEscrita(l.pagina?.properties, mapa) } as any);
      r.atualizadas++;
    } catch (e: any) {
      r.erros.push(`atualizar ${l.id}: ${e?.message ?? e}`);
    }
  }

  // 4. Blocos que o portal acrescentou (os que o Notion ainda não tem).
  for (const l of velhas) {
    const { data: grupos } = await sb.from('notion_blocos').select('pai_id,filhos').eq('pagina_id', l.id);
    for (const g of grupos ?? []) {
      try {
        const noNotion = new Set<string>();
        let cursor: string | undefined;
        do {
          const res: any = await notion.blocks.children.list({ block_id: g.pai_id, start_cursor: cursor, page_size: 100 });
          for (const b of res.results) noNotion.add(b.id);
          cursor = res.has_more ? res.next_cursor : undefined;
        } while (cursor);
        const faltam: any[] = [];
        for (const b of (g.filhos ?? []).filter((x: any) => !noNotion.has(x.id))) {
          const novo = blocoNovo(b);
          if (!novo) continue;
          // Filhos do bloco novo (um nível, como o Notion aceita num append só).
          if (b.has_children) {
            const { data: sub } = await sb.from('notion_blocos').select('filhos').eq('pai_id', b.id).maybeSingle();
            const filhos = (sub?.filhos ?? []).map(blocoNovo).filter(Boolean);
            if (filhos.length) novo[novo.type].children = filhos;
          }
          faltam.push(novo);
        }
        if (faltam.length) {
          await notion.blocks.children.append({ block_id: g.pai_id, children: faltam } as any);
          r.blocos += faltam.length;
        }
      } catch (e: any) {
        // Bloco pai que só existe na cópia: já veio junto com o conteúdo do pai, ou não dá pra devolver.
        if (e?.status !== 404) r.erros.push(`blocos ${g.pai_id}: ${e?.message ?? e}`);
      }
    }
  }

  // Liga o Notion de novo. Criadas: sai a versão da cópia (volta com o id do Notion na sincronização).
  if (mapa.size) await sb.from('notion_espelho').delete().in('id', [...mapa.keys()]);
  await sb.from('notion_espelho').update({ dono_portal: false }).eq('dono_portal', true);
  await sb.from('notion_espelho_estado').update({ notion_desligado: false }).neq('base', '');
  return r;
}

export async function desligarNotion(): Promise<void> {
  const sb = await supabaseAdmin();
  await sb.from('notion_espelho_estado').update({ notion_desligado: true }).neq('base', '');
}
