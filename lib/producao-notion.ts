/**
 * Ponte da página "Produção de pauta" (artefato do Claude) → Notion.
 *
 * A página grava a pauta e a copy de cada post na tabela `producao_posts` (Supabase).
 * Aqui a gente escreve no post do Notion só os campos que mudaram desde a última vez
 * (hash por campo em `notion_hash`), nas seções do template:
 *   aba Lud: Ideia do Post, Por que acreditamos, Briefing do Post, Roteiro do Reel / Copy para carrossel
 *   aba Informações e Materiais: caixas de "Informações que precisamos" e "Materiais que precisamos"
 *   aba Post: Legenda
 * Pauta só vai quando está aprovada; copy e legenda só quando a copy está aprovada.
 */
import { createHash } from 'crypto';
import { supabaseAdmin } from './supabase';
import { notionCliente } from './notion';
import { notionDesligado } from './espelho';

// Passa pela cópia: com o Notion desligado, lê e grava nas páginas do portal (notion_blocos).
const notion = notionCliente;

type Linha = {
  post_id: string;
  titulo: string | null;
  formato: string | null;
  ideia: string | null;
  porque: string | null;
  info: string | null;
  mat: string | null;
  briefing: string | null;
  copy: string | null;
  legenda: string | null;
  status_pauta: string | null;
  status_copy: string | null;
  notion_hash: Record<string, string> | null;
};

type Bloco = { id: string; type: string; texto: string; pai: string; filhos: boolean; raw: any };

const PAUTA = ['ideia', 'porque', 'info', 'mat'] as const;
const COPY = ['briefing', 'copy', 'legenda'] as const;
type Campo = (typeof PAUTA)[number] | (typeof COPY)[number] | 'titulo';

const hash = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 16);
const limpaId = (id: string) => id.replace(/^n/, '').replace(/-/g, '');

function textoDoBloco(b: any): string {
  const rt = b?.[b.type]?.rich_text;
  return Array.isArray(rt) ? rt.map((r: any) => r.plain_text).join('').trim() : '';
}

/** Árvore da página achatada, na ordem de leitura (sem cache: aqui a gente vai escrever). */
async function blocosDaPagina(id: string, nivel = 0): Promise<Bloco[]> {
  if (nivel > 5) return [];
  const out: Bloco[] = [];
  let cursor: string | undefined;
  do {
    const r: any = await notion.blocks.children.list({ block_id: id, page_size: 100, start_cursor: cursor });
    for (const b of r.results as any[]) {
      const p = b.parent ?? {};
      out.push({
        id: b.id,
        type: b.type,
        texto: textoDoBloco(b),
        pai: String(p.block_id ?? p.page_id ?? '').replace(/-/g, ''),
        filhos: !!b.has_children,
        raw: b,
      });
      // Não desce em banco de dados embutido (tarefas do cliente).
      if (b.has_children && b.type !== 'child_database' && b.type !== 'child_page') {
        out.push(...(await blocosDaPagina(b.id, nivel + 1)));
      }
    }
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
  return out;
}

const ehTitulo = (b: Bloco) => /^heading_[123]$/.test(b.type);
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

function acharTitulo(blocos: Bloco[], re: RegExp): number {
  return blocos.findIndex((b) => ehTitulo(b) && re.test(norm(b.texto)));
}

/** Blocos de texto logo abaixo do título, no mesmo pai, até o próximo título/divisor/caixa. */
function corpoDaSecao(blocos: Bloco[], i: number): Bloco[] {
  const t = blocos[i];
  const out: Bloco[] = [];
  for (let k = i + 1; k < blocos.length; k++) {
    const b = blocos[k];
    if (b.pai !== t.pai) {
      // filho de um bloco do corpo (ex.: lista aninhada) vai junto com o pai, que já está na lista
      if (out.some((o) => o.id.replace(/-/g, '') === b.pai)) continue;
      break;
    }
    if (ehTitulo(b) || b.type === 'divider' || b.type === 'callout' || b.type === 'child_database') break;
    if (!['paragraph', 'bulleted_list_item', 'numbered_list_item', 'quote', 'to_do'].includes(b.type)) break;
    out.push(b);
  }
  return out;
}

/** Texto → blocos do Notion. Parágrafo com todas as linhas começando em "- " vira lista. */
function paraBlocos(texto: string): any[] {
  const rt = (s: string) => {
    const partes: any[] = [];
    for (let i = 0; i < s.length; i += 1900) partes.push({ type: 'text', text: { content: s.slice(i, i + 1900) } });
    return partes.length ? partes : [{ type: 'text', text: { content: '' } }];
  };
  const out: any[] = [];
  for (const chunk of texto.replace(/\r/g, '').split(/\n{2,}/)) {
    const linhas = chunk.split('\n').filter((l) => l.trim() !== '');
    // Linhas de texto seguidas viram um parágrafo; linhas com "- " viram itens de lista.
    let texto: string[] = [];
    const fecha = () => {
      if (texto.length) out.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: rt(texto.join('\n')) } });
      texto = [];
    };
    for (const l of linhas) {
      if (/^\s*[-•]\s+/.test(l)) {
        fecha();
        out.push({ object: 'block', type: 'bulleted_list_item', bulleted_list_item: { rich_text: rt(l.replace(/^\s*[-•]\s+/, '')) } });
      } else texto.push(l);
    }
    fecha();
  }
  return out;
}

async function apagar(bs: Bloco[]) {
  for (const b of bs) {
    try {
      await notion.blocks.delete({ block_id: b.id });
    } catch (e: any) {
      console.warn('[producao-notion] apagar', b.id, e?.message);
    }
  }
}

/** Insere os blocos logo depois de `depoisDe`, dentro de `pai` (em lotes de 90, mantendo a ordem). */
async function inserirDepois(pai: string, depoisDe: string, blocos: any[]) {
  let ancora = depoisDe;
  for (let i = 0; i < blocos.length; i += 90) {
    const r: any = await notion.blocks.children.append({ block_id: pai, after: ancora, children: blocos.slice(i, i + 90) } as any);
    const novos = r.results as any[];
    if (novos.length) ancora = novos[novos.length - 1].id;
  }
}

async function trocarSecao(paginaId: string, blocos: Bloco[], re: RegExp, texto: string): Promise<boolean> {
  const i = acharTitulo(blocos, re);
  if (i < 0) return false;
  const t = blocos[i];
  await apagar(corpoDaSecao(blocos, i));
  await inserirDepois(t.pai || paginaId, t.id, paraBlocos(texto));
  return true;
}

/** Caixa (callout) logo abaixo do título: o texto passa a morar no próprio callout, filhos saem. */
async function trocarCaixa(blocos: Bloco[], re: RegExp, texto: string): Promise<boolean> {
  const i = acharTitulo(blocos, re);
  if (i < 0) return false;
  const t = blocos[i];
  const caixa = blocos.slice(i + 1).find((b) => b.pai === t.pai);
  if (!caixa || caixa.type !== 'callout') return false;
  const filhos = blocos.filter((b) => b.pai === caixa.id.replace(/-/g, ''));
  await apagar(filhos);
  if (paraBlocos(texto).some((b) => b.type === 'bulleted_list_item')) {
    await notion.blocks.update({ block_id: caixa.id, callout: { rich_text: [] } } as any);
    await notion.blocks.children.append({ block_id: caixa.id, children: paraBlocos(texto) } as any);
  } else {
    await notion.blocks.update({
      block_id: caixa.id,
      callout: { rich_text: [{ type: 'text', text: { content: texto.slice(0, 1900) } }] },
    } as any);
  }
  return true;
}

/** Seção que não existe no template: cria título + texto no fim da aba onde mora o Briefing/Ideia. */
async function criarSecao(paginaId: string, blocos: Bloco[], titulo: string, texto: string): Promise<boolean> {
  const ref = acharTitulo(blocos, /briefing do post|ideia do post/);
  const pai = ref >= 0 ? blocos[ref].pai : '';
  const alvo = pai && pai !== paginaId.replace(/-/g, '') ? pai : paginaId;
  await notion.blocks.children.append({
    block_id: alvo,
    children: [
      { object: 'block', type: 'heading_3', heading_3: { rich_text: [{ type: 'text', text: { content: titulo } }] } },
      ...paraBlocos(texto),
    ],
  } as any);
  return true;
}

const RE: Record<Exclude<Campo, 'titulo'>, RegExp> = {
  ideia: /^ideia do post/,
  porque: /^por que acreditamos/,
  briefing: /^briefing do post/,
  copy: /^(roteiro do reel|roteiro|copy para (o )?carrossel|copy do carrossel|copy)$/,
  legenda: /^legenda$/,
  info: /^informacoes que precisamos/,
  mat: /^materiais que precisamos/,
};

/** Escreve no Notion os campos que mudaram. Devolve os campos escritos e os que não acharam lugar. */
export async function sincronizarPostNoNotion(l: Linha): Promise<{ escritos: Campo[]; sem_lugar: Campo[]; hash: Record<string, string> }> {
  const paginaId = limpaId(l.post_id);
  const antigo = l.notion_hash ?? {};
  const novo: Record<string, string> = { ...antigo };
  const pautaOk = l.status_pauta === 'aprovada';
  const copyOk = l.status_copy === 'aprovada';
  const campos: Campo[] = [];
  const valor = (c: Campo) => String((l as any)[c] ?? '').trim();
  for (const c of [...(pautaOk ? PAUTA : []), ...(copyOk ? COPY : []), 'titulo' as const]) {
    const v = valor(c);
    if (!v) continue;
    if (antigo[c] === hash(v)) continue;
    campos.push(c);
  }
  const escritos: Campo[] = [];
  const semLugar: Campo[] = [];
  if (!campos.length) return { escritos, sem_lugar: semLugar, hash: novo };

  if (campos.includes('titulo')) {
    await notion.pages.update({
      page_id: paginaId,
      properties: { Título: { title: [{ type: 'text', text: { content: valor('titulo') } }] } },
    } as any);
    escritos.push('titulo');
    novo.titulo = hash(valor('titulo'));
  }

  for (const c of campos) {
    if (c === 'titulo') continue;
    // Relê a árvore a cada seção: apagar/inserir muda os vizinhos.
    const blocos = await blocosDaPagina(paginaId);
    const v = valor(c);
    let ok = false;
    if (c === 'info' || c === 'mat') ok = await trocarCaixa(blocos, RE[c], v);
    else ok = await trocarSecao(paginaId, blocos, RE[c], v);
    if (!ok && (c === 'copy' || c === 'ideia' || c === 'porque' || c === 'briefing')) {
      const titulo =
        c === 'copy'
          ? /reel/i.test(l.formato ?? '') ? 'Roteiro do Reel' : 'Copy para carrossel'
          : c === 'ideia' ? 'Ideia do Post' : c === 'porque' ? 'Por que acreditamos nesse post' : 'Briefing do Post';
      ok = await criarSecao(paginaId, blocos, titulo, v);
    }
    if (ok) {
      escritos.push(c);
      novo[c] = hash(v);
    } else semLugar.push(c);
  }
  return { escritos, sem_lugar: semLugar, hash: novo };
}

/** Roda a fila: posts com mudança ainda não escrita no Notion. */
export async function rodarFilaProducao(limite = 15): Promise<{ feitos: number; erros: number; detalhes: any[] }> {
  const sb = await supabaseAdmin();
  const { data, error } = await sb
    .from('producao_posts')
    .select('*')
    .is('notion_em', null)
    .order('atualizado_em', { ascending: true })
    .limit(limite);
  if (error) throw error;
  const detalhes: any[] = [];
  let feitos = 0;
  let erros = 0;
  for (const l of (data ?? []) as Linha[]) {
    try {
      const r = await sincronizarPostNoNotion(l);
      await sb
        .from('producao_posts')
        .update({ notion_em: new Date().toISOString(), notion_hash: r.hash, notion_erro: r.sem_lugar.length ? 'sem lugar: ' + r.sem_lugar.join(', ') : null })
        .eq('post_id', l.post_id);
      detalhes.push({ post: l.post_id, ...r, hash: undefined });
      feitos++;
    } catch (e: any) {
      erros++;
      await sb.from('producao_posts').update({ notion_em: new Date().toISOString(), notion_erro: String(e?.message ?? e).slice(0, 500) }).eq('post_id', l.post_id);
      detalhes.push({ post: l.post_id, erro: e?.message });
    }
  }
  return { feitos, erros, detalhes };
}

/** Pra conferir antes de escrever: as seções que o template do post tem. */
export async function mapaDoPost(postId: string) {
  const blocos = await blocosDaPagina(limpaId(postId));
  return blocos.map((b) => ({ id: b.id.slice(0, 8), tipo: b.type, pai: b.pai.slice(0, 8), filhos: b.filhos, texto: b.texto.slice(0, 60) }));
}

/**
 * Notion desligado: a página "Produção de pauta" grava pauta e copy em `conteudo_posts`
 * (botão Enviar pro portal), mas o portal mostra o texto das seções da página do post.
 * Aqui a gente leva o que mudou em `conteudo_posts` pras seções da página (na cópia),
 * campo a campo (hash em `blocos_hash`), como a ponte antiga fazia com o Notion.
 */
export async function rodarFilaPortalParaPagina(limite = 15): Promise<{ feitos: number; erros: number; detalhes: any[] }> {
  const detalhes: any[] = [];
  if (!(await notionDesligado())) return { feitos: 0, erros: 0, detalhes };
  const sb = await supabaseAdmin();
  const desde = new Date(Date.now() - 14 * 86400_000).toISOString();
  const { data, error } = await sb
    .from('conteudo_posts')
    .select('id,titulo,formato,ideia,informacoes_necessarias,materiais_necessarios,briefing,roteiro,legenda,blocos_hash')
    .like('id', 'lud\\_%')
    .eq('atualizado_por', 'Produção de pauta')
    .gte('atualizado_em', desde)
    .order('atualizado_em', { ascending: false })
    .limit(200);
  if (error) throw error;
  let feitos = 0;
  let erros = 0;
  for (const r of (data ?? []) as any[]) {
    if (feitos + erros >= limite) break;
    const m = String(r.id).match(/^lud_([0-9a-f]{32})$/);
    if (!m) continue;
    const l: Linha = {
      post_id: m[1],
      titulo: null,
      formato: r.formato,
      ideia: r.ideia,
      porque: null,
      info: r.informacoes_necessarias,
      mat: r.materiais_necessarios,
      briefing: r.briefing,
      copy: r.roteiro,
      legenda: r.legenda,
      status_pauta: 'aprovada',
      status_copy: 'aprovada',
      notion_hash: r.blocos_hash ?? {},
    };
    // Nada mudou desde a última vez: pula sem abrir a página.
    const antigo = l.notion_hash ?? {};
    const muda = (['ideia', 'info', 'mat', 'briefing', 'copy', 'legenda'] as const).some((c) => {
      const v = String((l as any)[c] ?? '').trim();
      return v && antigo[c] !== hash(v);
    });
    if (!muda) continue;
    try {
      const res = await sincronizarPostNoNotion(l);
      await sb.from('conteudo_posts').update({ blocos_hash: res.hash }).eq('id', r.id);
      detalhes.push({ post: r.id, titulo: r.titulo, escritos: res.escritos, sem_lugar: res.sem_lugar });
      feitos++;
    } catch (e: any) {
      erros++;
      detalhes.push({ post: r.id, erro: e?.message });
    }
  }
  return { feitos, erros, detalhes };
}

// ---------------------------------------------------------------------------
// Comando `texto` (notion_comandos): o artefato escreve direto nas seções da página.
// ---------------------------------------------------------------------------

export const CAMPOS_DE_TEXTO = ['ideia', 'porque', 'info', 'mat', 'refs', 'briefing', 'copy', 'voice', 'legenda'] as const;
export type CampoDeTexto = (typeof CAMPOS_DE_TEXTO)[number];

const RE_REFS = /^referencias/;
const ehCalloutDoVoice = (b: Bloco) => b.type === 'callout' && /^texto (para|pra) gravacao/.test(norm(b.texto));
const ehCalloutDoGravar = (b: Bloco) => b.type === 'callout' && /gravacao de voice ?over/.test(norm(b.texto)) && !ehCalloutDoVoice(b);

/** Callout "Texto para gravação de Voice Over": troca todos os filhos pelo texto (cria a callout se faltar). */
async function trocarVoice(paginaId: string, blocos: Bloco[], texto: string): Promise<boolean> {
  let caixa = blocos.find(ehCalloutDoVoice);
  if (!caixa) {
    if (!texto) return true; // nada pra apagar
    // Cria logo depois da callout "→ Gravação de Voice Over…" (ou da caixa de Materiais).
    let ancora = blocos.find(ehCalloutDoGravar);
    if (!ancora) {
      const i = acharTitulo(blocos, RE.mat);
      if (i >= 0) ancora = blocos.slice(i + 1).find((b) => b.pai === blocos[i].pai && b.type === 'callout') ?? blocos[i];
    }
    if (!ancora) return false;
    const r: any = await notion.blocks.children.append({
      block_id: ancora.pai || limpaId(paginaId),
      after: ancora.id,
      children: [
        {
          object: 'block',
          type: 'callout',
          callout: {
            rich_text: [{ type: 'text', text: { content: 'Texto para gravação de Voice Over' } }],
            icon: { type: 'icon', icon: { name: 'hand', color: 'gray' } },
            color: 'default',
          },
        },
      ],
    } as any);
    const id = r?.results?.[0]?.id;
    if (!id) return false;
    caixa = { id, type: 'callout', texto: 'Texto para gravação de Voice Over', pai: ancora.pai, filhos: false, raw: null };
  }
  // Primeiro coloca o novo, depois apaga o antigo: se falhar no meio, nada some.
  const antigos = blocos.filter((b) => b.pai === caixa!.id.replace(/-/g, ''));
  const novos = paraBlocos(texto);
  if (novos.length) await notion.blocks.children.append({ block_id: caixa.id, children: novos } as any);
  await apagar(antigos);
  return true;
}

/**
 * Aplica na página do post (na cópia) as seções que vieram no comando. Campo ausente
 * não mexe; texto vazio apaga o conteúdo da seção. Sem limite de dias.
 */
export async function aplicarTextoNaPagina(
  paginaId: string,
  campos: Partial<Record<CampoDeTexto, string | null>>,
  formato: string | null,
): Promise<{ escritos: CampoDeTexto[]; sem_lugar: CampoDeTexto[] }> {
  const escritos: CampoDeTexto[] = [];
  const semLugar: CampoDeTexto[] = [];
  const id = limpaId(paginaId);
  // Copy que chega com o voice colado no fim ("Texto para gravação de Voice Over: …"):
  // o voice vai pra caixa dele e o roteiro fica só com os takes.
  if (typeof campos.copy === 'string') {
    const m = campos.copy.match(/\n\s*\**\s*texto (para|pra) grava[çc][ãa]o( de voice ?over)?\s*\**\s*:?\s*\**\s*\n?/i);
    if (m && m.index !== undefined) {
      const voiceColado = campos.copy.slice(m.index + m[0].length).trim();
      campos = { ...campos, copy: campos.copy.slice(0, m.index).trim() };
      if (voiceColado && !(typeof campos.voice === 'string' && campos.voice.trim())) campos = { ...campos, voice: voiceColado };
    }
  }
  for (const c of CAMPOS_DE_TEXTO) {
    if (!(c in campos) || campos[c] === undefined) continue;
    const v = String(campos[c] ?? '').replace(/\r/g, '').trim();
    // Relê a árvore a cada seção: apagar/inserir muda os vizinhos.
    const blocos = await blocosDaPagina(id);
    let ok = false;
    if (c === 'voice') ok = await trocarVoice(id, blocos, v);
    else if (c === 'info' || c === 'mat') ok = await trocarCaixa(blocos, RE[c], v);
    else ok = await trocarSecao(id, blocos, c === 'refs' ? RE_REFS : RE[c], v);
    if (!ok && v && c !== 'info' && c !== 'mat' && c !== 'voice') {
      const titulo =
        c === 'copy'
          ? /reel/i.test(formato ?? '') ? 'Roteiro do Reel' : 'Copy para carrossel'
          : c === 'ideia' ? 'Ideia do Post'
          : c === 'porque' ? 'Por que acreditamos nesse post'
          : c === 'refs' ? 'Referências para o post'
          : c === 'legenda' ? 'Legenda'
          : 'Briefing do Post';
      ok = await criarSecao(id, blocos, titulo, v);
    }
    if (ok || !v) escritos.push(c);
    else semLugar.push(c);
  }
  return { escritos, sem_lugar: semLugar };
}

/**
 * Edita qualquer seção da página do post pelo título dela (as que não têm campo fixo:
 * Material, Fotos e vídeos cliente, Briefing…). Seção com caixa (callout) troca o texto
 * da caixa; as outras trocam os blocos abaixo do título.
 */
export async function aplicarTextoNaSecao(paginaId: string, titulo: string, texto: string): Promise<boolean> {
  const id = limpaId(paginaId);
  const blocos = await blocosDaPagina(id);
  const alvo = norm(titulo).replace(/[:.]+$/, '');
  const re = new RegExp('^' + alvo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ':?$');
  const i = acharTitulo(blocos, re);
  if (i < 0) return false;
  const v = texto.replace(/\r/g, '').trim();
  const corpo = corpoDaSecao(blocos, i);
  const prox = blocos.slice(i + 1).find((b) => b.pai === blocos[i].pai);
  if (!corpo.length && prox?.type === 'callout') return trocarCaixa(blocos, re, v);
  return trocarSecao(id, blocos, re, v);
}
