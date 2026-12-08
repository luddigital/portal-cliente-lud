/**
 * Briefing e identidade visual de cada cliente (projeto), guardados no portal.
 *
 * Até dez/2026 isso morava no Notion, nas páginas de "Recursos" de cada projeto
 * (uma "Briefing" e uma "Identidade Visual XX"). `importarDoNotion` traz o conteúdo
 * uma vez, em seções (título + texto); depois disso o portal é o original e a Luiza
 * edita aqui (/equipe/clientes/[projetoId]/editar).
 */
import { Client } from '@notionhq/client';
import { env } from './env';
import { fetchDoNotion } from './notionFetch';
import { supabaseAdmin } from './supabase';

export type Secao = { titulo: string; texto: string };
export type LinkCliente = { nome: string; url: string };
export type BriefingCliente = {
  projetoId: string;
  briefing: Secao[];
  identidade: Secao[];
  links: LinkCliente[];
  pastaIdentidadeUrl: string | null;
  atualizadoEm: string | null;
  atualizadoPor: string | null;
};

const comTraco = (s: string) => {
  const x = s.replace(/-/g, '').toLowerCase();
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
};

export async function lerBriefing(projetoId: string): Promise<BriefingCliente | null> {
  const sb = await supabaseAdmin();
  const { data } = await sb.from('clientes_briefing').select('*').eq('projeto_id', comTraco(projetoId)).maybeSingle();
  if (!data) return null;
  return {
    projetoId: data.projeto_id,
    briefing: data.briefing ?? [],
    identidade: data.identidade ?? [],
    links: data.links ?? [],
    pastaIdentidadeUrl: data.pasta_identidade_url ?? null,
    atualizadoEm: data.atualizado_em ?? null,
    atualizadoPor: data.atualizado_por ?? null,
  };
}

export async function gravarBriefing(
  projetoId: string,
  campos: { briefing: Secao[]; identidade: Secao[]; links: LinkCliente[]; pastaIdentidadeUrl: string | null },
  email: string | null,
): Promise<void> {
  const limpa = (l: Secao[]) => (l ?? []).map((s) => ({ titulo: String(s.titulo ?? '').trim(), texto: String(s.texto ?? '').trim() })).filter((s) => s.titulo || s.texto);
  const sb = await supabaseAdmin();
  const { error } = await sb.from('clientes_briefing').upsert(
    {
      projeto_id: comTraco(projetoId),
      briefing: limpa(campos.briefing),
      identidade: limpa(campos.identidade),
      links: (campos.links ?? []).map((l) => ({ nome: String(l.nome ?? '').trim(), url: String(l.url ?? '').trim() })).filter((l) => l.url),
      pasta_identidade_url: campos.pastaIdentidadeUrl?.trim() || null,
      atualizado_em: new Date().toISOString(),
      atualizado_por: email,
    },
    { onConflict: 'projeto_id' },
  );
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------------------
// Importação do Notion (uma vez)
// ---------------------------------------------------------------------------

const notion = new Client({ auth: env.notion.token, fetch: fetchDoNotion as any });

const textoRico = (rt: any[] | undefined) => (rt ?? []).map((r: any) => r.plain_text ?? '').join('');
const ehInstagram = (u: string) => /instagram\.com/i.test(u);
/** Nome legível pra um link sem nome. */
export function nomeDoLink(url: string): string {
  if (/color\.adobe\.com/i.test(url)) return 'Paleta de cores (Adobe Color)';
  if (/assets\.adobe\.com|shared-assets\.adobe/i.test(url)) return 'Assets Adobe';
  if (/fonts\.adobe\.com/i.test(url)) return 'Fonte (Adobe Fonts)';
  if (/drive\.google\.com\/drive\/folders/i.test(url)) return 'Pasta no Drive';
  if (/drive\.google\.com/i.test(url)) return 'Arquivo no Drive';
  if (/canva\.com/i.test(url)) return 'Canva';
  if (/figma\.com/i.test(url)) return 'Figma';
  return url.replace(/^https?:\/\/(www\.)?/, '').split('/')[0];
}
const nomeOk = (nome: string, url: string) => (!nome || /^https?:/.test(nome) ? nomeDoLink(url) : nome);

async function filhos(blockId: string): Promise<any[]> {
  const todos: any[] = [];
  let cursor: string | undefined;
  do {
    const r: any = await notion.blocks.children.list({ block_id: blockId, start_cursor: cursor, page_size: 100 });
    todos.push(...r.results);
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
  return todos;
}

/** Texto corrido de um bloco e dos filhos (sem imagens, vídeos e posts do Instagram). */
async function textoDoBloco(b: any, links: LinkCliente[], nivel = 0): Promise<string> {
  const t = b.type;
  const v = b[t] ?? {};
  const linksDoTexto = (rt: any[] | undefined) => {
    for (const r of rt ?? []) {
      const url = r.href ?? r.text?.link?.url;
      if (url && !ehInstagram(url) && /^https?:/.test(url)) links.push({ nome: nomeOk((r.plain_text ?? '').trim(), url), url });
    }
  };
  let linha = '';
  if (['paragraph', 'quote', 'callout', 'toggle', 'heading_1', 'heading_2', 'heading_3'].includes(t)) {
    linksDoTexto(v.rich_text);
    linha = textoRico(v.rich_text);
    if (t.startsWith('heading')) linha = linha ? `\n${linha.toUpperCase()}` : '';
  } else if (t === 'bulleted_list_item' || t === 'numbered_list_item' || t === 'to_do') {
    linksDoTexto(v.rich_text);
    const x = textoRico(v.rich_text);
    linha = x ? `${'  '.repeat(nivel)}- ${x}` : '';
  } else if (t === 'bookmark' || t === 'embed' || t === 'link_preview') {
    const url = v.url ?? '';
    if (url && !ehInstagram(url)) {
      links.push({ nome: nomeOk(textoRico(v.caption), url), url });
      linha = url;
    }
  } else if (t === 'table_row') {
    linha = (v.cells ?? []).map((c: any[]) => textoRico(c)).filter(Boolean).join(' · ');
  } else if (t === 'divider') {
    linha = '';
  }
  // imagem, vídeo, arquivo, banco de dados etc.: ficam de fora
  const partes = [linha];
  if (b.has_children && !['child_page', 'child_database', 'image', 'video', 'file', 'pdf'].includes(t)) {
    const nivelFilho = t.endsWith('list_item') ? nivel + 1 : nivel;
    for (const f of await filhos(b.id)) partes.push(await textoDoBloco(f, links, nivelFilho));
  }
  return partes.filter((p) => p && p.trim() && p.trim() !== 'Untitled').join('\n');
}

const tituloDoBloco = (b: any): string | null => {
  const t = b.type;
  if (['heading_1', 'heading_2'].includes(t)) return textoRico(b[t].rich_text).trim() || null;
  return null;
};

/** Página do Notion → seções: cada título grande (h1/h2, aberto ou de abrir) vira uma seção. */
export async function paginaEmSecoes(pageId: string): Promise<{ secoes: Secao[]; links: LinkCliente[] }> {
  const links: LinkCliente[] = [];
  const secoes: Secao[] = [];
  let atual: Secao = { titulo: 'Geral', texto: '' };
  for (const b of await filhos(pageId)) {
    const tit = tituloDoBloco(b);
    if (tit) {
      if (atual.texto.trim()) secoes.push(atual);
      atual = { titulo: tit, texto: '' };
      // título de abrir: o conteúdo está dentro dele
      if (b.has_children) {
        const partes: string[] = [];
        for (const f of await filhos(b.id)) partes.push(await textoDoBloco(f, links));
        atual.texto = partes.filter(Boolean).join('\n');
      }
      continue;
    }
    const x = await textoDoBloco(b, links);
    if (x) atual.texto += (atual.texto ? '\n' : '') + x;
  }
  if (atual.texto.trim()) secoes.push(atual);
  const limpo = secoes.map((s) => ({ titulo: s.titulo, texto: s.texto.replace(/\n{3,}/g, '\n\n').trim() }));
  const vistos = new Set<string>();
  const unicos = links.filter((l) => (vistos.has(l.url) ? false : (vistos.add(l.url), true)));
  return { secoes: limpo, links: unicos };
}

/** Traz briefing e identidade de um projeto. Não apaga o que já foi editado no portal sem `forcar`. */
export async function importarDoNotion(
  projetoId: string,
  fontes: { briefing?: string | null; identidade?: string | null },
  forcar = false,
): Promise<{ projetoId: string; briefing: number; identidade: number; links: number; pulou?: string }> {
  const ja = await lerBriefing(projetoId);
  if (ja && !forcar && ja.atualizadoPor && ja.atualizadoPor !== 'importação do Notion') {
    return { projetoId, briefing: 0, identidade: 0, links: 0, pulou: 'já editado no portal' };
  }
  const b = fontes.briefing ? await paginaEmSecoes(fontes.briefing) : { secoes: [], links: [] };
  const i = fontes.identidade ? await paginaEmSecoes(fontes.identidade) : { secoes: [], links: [] };
  const links = [...i.links, ...b.links.filter((l) => /drive\.google|adobe|canva|figma/i.test(l.url))];
  const vistos = new Set<string>();
  const unicos = links.filter((l) => (vistos.has(l.url) ? false : (vistos.add(l.url), true)));
  const sb = await supabaseAdmin();
  const { error } = await sb.from('clientes_briefing').upsert(
    {
      projeto_id: comTraco(projetoId),
      briefing: b.secoes,
      identidade: i.secoes,
      links: unicos.slice(0, 40),
      pasta_identidade_url: ja?.pastaIdentidadeUrl ?? null, // a pasta certa a Luiza escolhe; os links do Notion ficam em Atalhos
      fonte_briefing: fontes.briefing ?? null,
      fonte_identidade: fontes.identidade ?? null,
      atualizado_em: new Date().toISOString(),
      atualizado_por: 'importação do Notion',
    },
    { onConflict: 'projeto_id' },
  );
  if (error) throw new Error(error.message);
  return { projetoId, briefing: b.secoes.length, identidade: i.secoes.length, links: unicos.length };
}
