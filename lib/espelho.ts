/**
 * Espelho do Notion no Supabase (Postagens e Tarefas).
 *
 * - O Notion continua sendo o ORIGINAL. Aqui é só uma cópia pra leitura rápida.
 * - Cópia: carga inicial em partes + sincronização incremental a cada minuto
 *   (páginas editadas desde a última vez) + atualização na hora quando o portal grava.
 * - Leitura: `consultarNoEspelho` responde uma consulta no formato do Notion
 *   (mesmo filtro, mesma ordem, mesmo formato de página). Se o filtro tiver algo
 *   que não sei avaliar, ou o espelho estiver desatualizado/desligado, devolve
 *   null e quem chamou consulta o Notion como antes. Nunca piora: no pior caso
 *   é o portal de hoje.
 */
import { waitUntil } from '@vercel/functions';
import { Client } from '@notionhq/client';
import { fetchDoNotion } from './notionFetch';
import { env } from './env';
import { supabaseSemCache as supabaseAdmin } from './supabase';

type Base = 'posts' | 'tarefas' | 'projetos' | 'clientes' | 'entregas' | 'acessos' | 'prestadores';

/** Bancos pequenos: copiados inteiros, com todas as propriedades. */
const ENTREGAS_DB_ID = '2b5d04d2-3b4a-8032-998f-e9756de76cfe';
export const BASES: Base[] = ['posts', 'tarefas', 'projetos', 'clientes', 'entregas', 'acessos', 'prestadores'];
export function idsDasBases(): Record<Base, string> {
  return {
    posts: env.notion.postagensDbId,
    tarefas: env.notion.tarefasDbId,
    projetos: env.notion.projetosDbId,
    clientes: env.notion.clientesDbId,
    entregas: ENTREGAS_DB_ID,
    acessos: env.notion.acessosDbId,
    prestadores: env.notion.prestadoresDbId,
  };
}

const notionBruto = new Client({ auth: env.notion.token, fetch: fetchDoNotion as any });

const semTraco = (s: string | null | undefined) => (s ?? '').replace(/-/g, '').toLowerCase();
const comTraco = (s: string) => {
  const h = semTraco(s);
  return h.length === 32 ? `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` : s;
};

export function baseDoBanco(databaseId: string | undefined): Base | null {
  const d = semTraco(databaseId);
  if (!d) return null;
  const ids = idsDasBases();
  return (BASES.find((b) => semTraco(ids[b]) === d) as Base | undefined) ?? null;
}

function idDoBanco(base: Base): string {
  return idsDasBases()[base];
}

// ---------------------------------------------------------------------------
// Gravar páginas no espelho
// ---------------------------------------------------------------------------

function textoDe(rt: any[] | undefined): string {
  return Array.isArray(rt) ? rt.map((r) => r?.plain_text ?? '').join('') : '';
}

/**
 * Fórmulas e rollups que o portal lê. As outras (dezenas, por página) só ocupavam
 * espaço e deixavam a leitura lenta; continuam no Notion.
 */
const FORMULAS_USADAS = new Set([env.notion.taskProps.pronto, 'Status Geral', 'tipo', 'Status', 'Próxima Entrega', 'Próxima data']);

function enxugar(props: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(props)) {
    if ((v?.type === 'rollup' || v?.type === 'formula') && !FORMULAS_USADAS.has(k)) continue;
    out[k] = v;
  }
  return out;
}

function linhaDaPagina(base: Base, pg: any) {
  const props = base === 'posts' || base === 'tarefas' ? enxugar(pg.properties ?? {}) : pg.properties ?? {};
  const titulo = textoDe((Object.values(props).find((p: any) => p?.type === 'title') as any)?.title);
  const status =
    base === 'posts'
      ? props[env.notion.postProps.status]?.status?.name ?? null
      : base === 'tarefas'
        ? props[env.notion.taskProps.status]?.status?.name ?? null
        : null;
  const data =
    base === 'posts' ? props[env.notion.postProps.data]?.date?.start ?? null : base === 'tarefas' ? props['Data Entrega']?.date?.start ?? null : null;
  const relPost = base === 'tarefas' ? props[env.notion.taskProps.post]?.relation?.[0]?.id ?? null : null;
  const relProjeto =
    base === 'posts' || base === 'tarefas'
      ? (base === 'posts' ? props[env.notion.postProps.projeto] : props['Projeto'])?.relation?.[0]?.id ?? null
      : null;
  const pessoas = base === 'tarefas' ? (props['Pessoa']?.people ?? []).map((u: any) => u.id) : [];
  return {
    id: pg.id,
    base,
    editado: pg.last_edited_time ?? null,
    arquivado: !!(pg.archived || pg.in_trash),
    titulo,
    status,
    data_principal: data,
    rel_post: relPost,
    rel_projeto: relProjeto,
    pessoa_ids: pessoas,
    // Só o que as leituras usam (sem o "parent" e afins).
    pagina: {
      object: 'page',
      id: pg.id,
      created_time: pg.created_time,
      last_edited_time: pg.last_edited_time,
      archived: !!pg.archived,
      in_trash: !!pg.in_trash,
      icon: pg.icon ?? null,
      cover: pg.cover ?? null,
      url: pg.url,
      parent: pg.parent,
      properties: props,
    },
    atualizado_em: new Date().toISOString(),
  };
}

export async function gravarPaginas(base: Base, paginas: any[]): Promise<void> {
  const linhas = paginas.filter((p) => p?.object === 'page' && p.properties).map((p) => linhaDaPagina(base, p));
  if (!linhas.length) return;
  const sb = await supabaseAdmin();
  // Lotes pequenos: lote grande de páginas estourava o tempo limite do banco.
  for (let i = 0; i < linhas.length; i += 25) {
    const lote = linhas.slice(i, i + 25);
    let { error } = await sb.from('notion_espelho').upsert(lote, { onConflict: 'id' });
    if (error && /timeout/i.test(error.message)) ({ error } = await sb.from('notion_espelho').upsert(lote, { onConflict: 'id' }));
    if (error) throw new Error(`espelho upsert: ${error.message}`);
  }
}

/** Depois que o portal grava no Notion: copia a página que voltou (sem esperar o minuto). */
export async function espelharDepoisDeGravar(pagina: any): Promise<void> {
  try {
    // Cópia desligada: não mexe no banco (nem atrasa quem gravou).
    const est = await estadoRapido();
    if (!est || !Object.values(est).some((e: any) => e?.ligado)) return;
    const dbId = pagina?.parent?.database_id;
    const base = baseDoBanco(dbId);
    if (!base) return;
    await gravarPaginas(base, [pagina]);
    // Fórmulas que dependem de outras páginas (Status Geral do post, "Pronto" das
    // tarefas irmãs) mudam sem mexer no last_edited: renova o post e as irmãs.
    if (base === 'tarefas') {
      const postId = pagina.properties?.[env.notion.taskProps.post]?.relation?.[0]?.id;
      if (postId) {
        const p = renovarPostETarefas(postId).catch(() => null);
        try {
          waitUntil(p);
        } catch {
          await p;
        }
      }
    }
  } catch (e: any) {
    console.warn('[espelho] depois de gravar:', e?.message);
  }
}

export async function renovarPostETarefas(postId: string): Promise<void> {
  const [post, tarefas] = await Promise.all([
    notionBruto.pages.retrieve({ page_id: postId }).catch(() => null),
    lerTudo('tarefas', { property: env.notion.taskProps.post, relation: { contains: postId } }),
  ]);
  if (post) await gravarPaginas('posts', [post]);
  if (tarefas.length) await gravarPaginas('tarefas', tarefas);
}

async function lerTudo(base: Base, filter?: any): Promise<any[]> {
  const out: any[] = [];
  let cursor: string | undefined;
  do {
    const r: any = await notionBruto.databases.query({
      database_id: idDoBanco(base),
      page_size: 100,
      start_cursor: cursor,
      ...(filter ? { filter } : {}),
    });
    out.push(...r.results);
    cursor = r.has_more ? r.next_cursor ?? undefined : undefined;
  } while (cursor);
  return out;
}

// ---------------------------------------------------------------------------
// Carga inicial e sincronização incremental
// ---------------------------------------------------------------------------

type Estado = {
  base: Base;
  carga_cursor: string | null;
  carga_completa: boolean;
  ultima_sync: string | null;
  marca_editado: string | null;
  ligado: boolean;
};

export async function lerEstados(): Promise<Record<Base, Estado>> {
  const sb = await supabaseAdmin();
  const { data } = await sb.from('notion_espelho_estado').select('*');
  const out: any = {};
  for (const e of data ?? []) out[e.base] = e;
  return out;
}

async function salvarEstado(base: Base, mudancas: Partial<Estado>) {
  const sb = await supabaseAdmin();
  await sb.from('notion_espelho_estado').update(mudancas).eq('base', base);
}

/** Fatias da carga inicial (por data de criação), lidas em paralelo pra ir mais rápido. */
const FATIAS: [string | null, string | null][] = [
  [null, '2025-01-01'],
  ['2025-01-01', '2025-07-01'],
  ['2025-07-01', '2026-01-01'],
  ['2026-01-01', '2026-07-01'],
  ['2026-07-01', null],
];

function filtroDaFatia([de, ate]: [string | null, string | null]) {
  const f: any[] = [];
  if (de) f.push({ timestamp: 'created_time', created_time: { on_or_after: `${de}T00:00:00Z` } });
  if (ate) f.push({ timestamp: 'created_time', created_time: { before: `${ate}T00:00:00Z` } });
  return f.length === 1 ? f[0] : { and: f };
}

/** Carga inicial em partes: roda até `ateMs` e guarda onde parou (cursor de cada fatia). */
export async function carregarEmPartes(base: Base, ateMs: number): Promise<{ lidos: number; terminou: boolean }> {
  const est = (await lerEstados())[base];
  if (est?.carga_completa) return { lidos: 0, terminou: true };
  // Marca do início da carga: o incremental começa daqui (pega o que mudou durante a carga).
  if (!est?.marca_editado) {
    await salvarEstado(base, { marca_editado: new Date(Date.now() - 5 * 60_000).toISOString() });
  }
  // Estado das fatias: {"0": cursor | "fim" | null}. Cursor antigo (texto solto) recomeça do zero, o upsert não duplica.
  let fat: Record<string, string | null> = {};
  try {
    const j = JSON.parse(est?.carga_cursor ?? '{}');
    if (j && typeof j === 'object') fat = j;
  } catch {}
  let lidos = 0;
  let erro: string | null = null;
  await Promise.all(
    FATIAS.map(async (fatia, i) => {
     try {
      let cursor = fat[i] ?? undefined;
      if (cursor === 'fim') return;
      while (Date.now() < ateMs) {
        const r: any = await notionBruto.databases.query({
          database_id: idDoBanco(base),
          page_size: 100,
          start_cursor: cursor || undefined,
          filter: filtroDaFatia(fatia),
          sorts: [{ timestamp: 'created_time', direction: 'ascending' }],
        });
        await gravarPaginas(base, r.results);
        lidos += r.results.length;
        cursor = r.has_more ? r.next_cursor ?? undefined : 'fim';
        fat[i] = cursor ?? 'fim';
        if (cursor === 'fim') return;
      }
     } catch (e: any) {
      erro = e?.message ?? 'erro';
     }
    }),
  );
  if (erro) console.warn('[espelho] carga:', erro);
  // Outra rodada pode ter terminado fatias enquanto esta rodava: nunca volta atrás.
  try {
    const agora = JSON.parse((await lerEstados())[base]?.carga_cursor ?? '{}');
    for (const [k, v] of Object.entries(agora ?? {})) if (v === 'fim') fat[k] = 'fim';
  } catch {}
  const terminou = FATIAS.every((_, i) => fat[i] === 'fim');
  await salvarEstado(base, { carga_cursor: JSON.stringify(fat), carga_completa: terminou });
  return { lidos, terminou };
}

/** Copia o que foi editado no Notion desde a última vez (com 2 min de folga). */
export async function sincronizarIncremental(base: Base): Promise<number> {
  const est = (await lerEstados())[base];
  const desde = new Date(Date.parse(est?.marca_editado ?? new Date(Date.now() - 3600_000).toISOString()) - 2 * 60_000);
  const inicio = new Date().toISOString();
  const paginas = await lerTudo(base, {
    timestamp: 'last_edited_time',
    last_edited_time: { on_or_after: desde.toISOString() },
  });
  await gravarPaginas(base, paginas);
  const maior = paginas.reduce((m, p) => (p.last_edited_time > m ? p.last_edited_time : m), est?.marca_editado ?? '');
  await salvarEstado(base, { marca_editado: maior || est?.marca_editado || inicio, ultima_sync: inicio });
  // Tarefa mexida no Notion: o post dela (Status Geral) e as irmãs (Pronto) também. No máximo 25 s.
  if (base === 'tarefas') {
    const ate = Date.now() + 25_000;
    const posts = [...new Set(paginas.map((t) => t.properties?.[env.notion.taskProps.post]?.relation?.[0]?.id).filter(Boolean))] as string[];
    for (let i = 0; i < posts.length && Date.now() < ate; i += 5) {
      await Promise.all(posts.slice(i, i + 5).map((p) => renovarPostETarefas(p).catch(() => null)));
    }
  }
  return paginas.length;
}

// ---------------------------------------------------------------------------
// Responder consultas no formato do Notion
// ---------------------------------------------------------------------------

class NaoSei extends Error {}

let estadoMem: { ts: number; v: Record<Base, Estado> | null } = { ts: 0, v: null };
async function estadoRapido(): Promise<Record<Base, Estado> | null> {
  if (Date.now() - estadoMem.ts < 20_000) return estadoMem.v;
  try {
    estadoMem = { ts: Date.now(), v: await lerEstados() };
  } catch {
    estadoMem = { ts: Date.now(), v: null };
  }
  return estadoMem.v;
}

/** Espelho pronto pra responder: ligado, carga completa e sincronizado há menos de 10 min. */
export async function espelhoPronto(base: Base, forcar = false): Promise<boolean> {
  const est = (await estadoRapido())?.[base];
  if (!est || !est.carga_completa) return false;
  if (!est.ligado && !forcar) return false;
  return !!est.ultima_sync && Date.now() - Date.parse(est.ultima_sync) < 10 * 60_000;
}

/** Data → milissegundos. Data sem hora vale meia-noite UTC (como o Notion compara). */
const ms = (s: string) => Date.parse(s.length <= 10 ? `${s}T00:00:00Z` : s);

function compararData(valor: string | null, cond: any): boolean {
  const ks = Object.keys(cond);
  if (ks.length !== 1) throw new NaoSei('data');
  const k = ks[0];
  const alvo = cond[k];
  if (k === 'is_empty') return !valor;
  if (k === 'is_not_empty') return !!valor;
  if (!valor) return false;
  if (typeof alvo !== 'string') throw new NaoSei(`data ${k}`);
  // Filtro só com dia: compara o dia (como está escrito na data do Notion).
  const soDia = alvo.length <= 10;
  // O Notion compara o dia em UTC (21:22 de 22/11 em São Paulo conta como 23/11).
  const v = soDia ? (valor.length <= 10 ? valor : new Date(ms(valor)).toISOString().slice(0, 10)) : null;
  const a = soDia ? alvo : null;
  const vm = ms(valor);
  const am = ms(alvo);
  switch (k) {
    case 'equals':
      return soDia ? v === a : vm === am;
    case 'before':
      return soDia ? v! < a! : vm < am;
    case 'after':
      return soDia ? v! > a! : vm > am;
    case 'on_or_before':
      return soDia ? v! <= a! : vm <= am;
    case 'on_or_after':
      return soDia ? v! >= a! : vm >= am;
    default:
      throw new NaoSei(`data ${k}`);
  }
}

function compararTexto(valor: string, cond: any): boolean {
  const [k, alvo] = Object.entries(cond)[0] ?? [];
  const v = valor.toLowerCase();
  const a = String(alvo ?? '').toLowerCase();
  switch (k) {
    case 'equals':
      return v === a;
    case 'does_not_equal':
      return v !== a;
    case 'contains':
      return v.includes(a);
    case 'does_not_contain':
      return !v.includes(a);
    case 'starts_with':
      return v.startsWith(a);
    case 'ends_with':
      return v.endsWith(a);
    case 'is_empty':
      return !valor;
    case 'is_not_empty':
      return !!valor;
    default:
      throw new NaoSei(`texto ${k}`);
  }
}

function compararOpcao(nome: string | null, cond: any): boolean {
  const [k, alvo] = Object.entries(cond)[0] ?? [];
  switch (k) {
    case 'equals':
      return nome === alvo;
    case 'does_not_equal':
      return nome !== alvo;
    case 'is_empty':
      return !nome;
    case 'is_not_empty':
      return !!nome;
    default:
      throw new NaoSei(`opção ${k}`);
  }
}

function compararLista(ids: string[], cond: any): boolean {
  const [k, alvo] = Object.entries(cond)[0] ?? [];
  const tem = ids.map(semTraco).includes(semTraco(String(alvo ?? '')));
  switch (k) {
    case 'contains':
      return tem;
    case 'does_not_contain':
      return !tem;
    case 'is_empty':
      return ids.length === 0;
    case 'is_not_empty':
      return ids.length > 0;
    default:
      throw new NaoSei(`lista ${k}`);
  }
}

function compararNumero(n: number | null, cond: any): boolean {
  const [k, alvo] = Object.entries(cond)[0] ?? [];
  if (k === 'is_empty') return n === null;
  if (k === 'is_not_empty') return n !== null;
  if (n === null) return false;
  const a = Number(alvo);
  switch (k) {
    case 'equals':
      return n === a;
    case 'does_not_equal':
      return n !== a;
    case 'greater_than':
      return n > a;
    case 'less_than':
      return n < a;
    case 'greater_than_or_equal_to':
      return n >= a;
    case 'less_than_or_equal_to':
      return n <= a;
    default:
      throw new NaoSei(`número ${k}`);
  }
}

function avaliarFormula(f: any, cond: any): boolean {
  if (!f) throw new NaoSei('fórmula vazia');
  if (cond.checkbox) return (f.type === 'boolean' ? !!f.boolean : false) === !!cond.checkbox.equals;
  if (cond.string) return compararTexto(f.type === 'string' ? f.string ?? '' : '', cond.string);
  if (cond.number) return compararNumero(f.type === 'number' ? f.number : null, cond.number);
  if (cond.date) return compararData(f.type === 'date' ? f.date?.start ?? null : null, cond.date);
  throw new NaoSei('fórmula');
}

function avaliar(pg: any, f: any): boolean {
  if (!f) return true;
  if (Array.isArray(f.and)) return f.and.every((x: any) => avaliar(pg, x));
  if (Array.isArray(f.or)) return f.or.some((x: any) => avaliar(pg, x));
  if (f.timestamp) {
    const v = f.timestamp === 'last_edited_time' ? pg.last_edited_time : pg.created_time;
    return compararData(v, f[f.timestamp]);
  }
  const nome = f.property;
  if (typeof nome !== 'string') throw new NaoSei('filtro sem propriedade');
  const p = pg.properties?.[nome];
  if (!p) throw new NaoSei(`propriedade ${nome}`);
  if (f.title || f.rich_text) {
    const rt = p.title ?? p.rich_text;
    return compararTexto(textoDe(rt), f.title ?? f.rich_text);
  }
  if (f.status) return compararOpcao(p.status?.name ?? null, f.status);
  if (f.select) return compararOpcao(p.select?.name ?? null, f.select);
  if (f.multi_select) return compararLista((p.multi_select ?? []).map((o: any) => o.name), f.multi_select);
  if (f.relation) {
    if (p.has_more) throw new NaoSei('relação cortada');
    return compararLista((p.relation ?? []).map((r: any) => r.id), f.relation);
  }
  if (f.people) return compararLista((p.people ?? []).map((u: any) => u.id), f.people);
  if (f.date) return compararData(p.date?.start ?? null, f.date);
  if (f.checkbox) return !!p.checkbox === !!f.checkbox.equals;
  if (f.number) return compararNumero(p.number ?? null, f.number);
  if (f.formula) return avaliarFormula(p.formula, f.formula);
  if (f.email || f.phone_number || f.url) {
    const v = p.email ?? p.phone_number ?? p.url ?? '';
    return compararTexto(v, f.email ?? f.phone_number ?? f.url);
  }
  throw new NaoSei('tipo de filtro');
}

function valorDeOrdem(pg: any, s: any): string | number | null {
  if (s.timestamp) return pg[s.timestamp] ?? null;
  const p = pg.properties?.[s.property];
  if (!p) throw new NaoSei(`ordem ${s.property}`);
  if (p.type === 'date') return p.date?.start ? ms(p.date.start) : null;
  if (p.type === 'title') return textoDe(p.title).toLowerCase();
  if (p.type === 'rich_text') return textoDe(p.rich_text).toLowerCase();
  if (p.type === 'number') return p.number ?? null;
  if (p.type === 'select') return p.select?.name ?? null;
  if (p.type === 'status') return p.status?.name ?? null;
  throw new NaoSei(`ordem tipo ${p.type}`);
}

function ordenar(lista: any[], sorts: any[] | undefined) {
  const ss = sorts?.length ? sorts : [{ timestamp: 'created_time', direction: 'descending' }];
  const chaves = lista.map((pg) => ss.map((s) => valorDeOrdem(pg, s)));
  const idx = lista.map((_, i) => i);
  idx.sort((a, b) => {
    for (let k = 0; k < ss.length; k++) {
      const va = chaves[a][k];
      const vb = chaves[b][k];
      if (va === vb) continue;
      // Vazio sempre no fim (igual ao Notion).
      if (va === null) return 1;
      if (vb === null) return -1;
      const c = va < vb ? -1 : 1;
      return ss[k].direction === 'descending' ? -c : c;
    }
    return 0;
  });
  return idx.map((i) => lista[i]);
}

/**
 * Do filtro, tira condições que dá pra pedir direto no banco (pra não ler tudo).
 * Só precisam ser "mais largas" que o filtro: o filtro inteiro é reavaliado depois.
 */
function estreitar(base: Base, f: any, q: any): { usou: boolean } {
  let usou = false;
  // Bancos pequenos: lê tudo e filtra aqui (as colunas de atalho só valem pra posts e tarefas).
  if (base !== 'posts' && base !== 'tarefas') return { usou: false, q } as any;
  const conj: any[] = !f ? [] : Array.isArray(f.and) ? f.and : [f];
  const propData = base === 'posts' ? env.notion.postProps.data : 'Data Entrega';
  const propProjeto = base === 'posts' ? env.notion.postProps.projeto : 'Projeto';
  const dia = (s: string, d: number) => new Date(ms(s) + d * 86_400_000).toISOString().slice(0, 10);
  for (const c of conj) {
    if (!c || typeof c !== 'object') continue;
    if (c.property === propData && c.date) {
      const [k, v] = Object.entries(c.date)[0] ?? [];
      if (typeof v === 'string' && (k === 'on_or_after' || k === 'after')) {
        q = q.gte('data_principal', dia(v, -1));
        usou = true;
      } else if (typeof v === 'string' && (k === 'on_or_before' || k === 'before')) {
        q = q.lte('data_principal', dia(v, 2));
        usou = true;
      } else if (typeof v === 'string' && k === 'equals') {
        q = q.gte('data_principal', dia(v, -1)).lte('data_principal', dia(v, 2));
        usou = true;
      } else if (k === 'is_not_empty') {
        q = q.not('data_principal', 'is', null);
      }
    } else if (base === 'tarefas' && c.property === env.notion.taskProps.post && c.relation?.contains) {
      q = q.eq('rel_post', comTraco(c.relation.contains));
      usou = true;
    } else if (c.property === propProjeto && c.relation?.contains) {
      q = q.eq('rel_projeto', comTraco(c.relation.contains));
      usou = true;
    } else if (base === 'tarefas' && c.property === 'Pessoa' && c.people?.contains) {
      q = q.contains('pessoa_ids', [comTraco(c.people.contains)]);
      usou = true;
    } else if (c.timestamp === 'last_edited_time' && c.last_edited_time?.on_or_after) {
      q = q.gte('editado', c.last_edited_time.on_or_after);
      usou = true;
    } else if (Array.isArray(c.or) && c.or.length && c.or.every((x: any) => x?.relation?.contains && (x.property === propProjeto || x.property === env.notion.taskProps.post))) {
      const col = c.or[0].property === propProjeto ? 'rel_projeto' : 'rel_post';
      if (c.or.every((x: any) => x.property === c.or[0].property)) {
        q = q.in(col, c.or.map((x: any) => comTraco(x.relation.contains)));
        usou = true;
      }
    } else if (c.status?.does_not_equal && (c.property === env.notion.taskProps.status || c.property === env.notion.postProps.status)) {
      q = q.or(`status.is.null,status.neq.${JSON.stringify(c.status.does_not_equal)}`);
    } else if (c.status?.equals && (c.property === env.notion.taskProps.status || c.property === env.notion.postProps.status)) {
      q = q.eq('status', c.status.equals);
      usou = true;
    } else if (c.title?.contains || (c.property === 'Tarefa' && c.title?.contains)) {
      q = q.ilike('titulo', `%${String(c.title.contains).replace(/[%_]/g, '')}%`);
      usou = true;
    }
  }
  return { usou, q } as any;
}

const LIMITE_LINHAS = 6000;

/** Listas montadas há pouco (pra paginar sem refazer a leitura). */
const listasRecentes = new Map<string, { ts: number; ordenadas: any[] }>();

function pedacoDaLista(ordenadas: any[], args: any) {
  const inicio = args.start_cursor ? Number(String(args.start_cursor).slice(4)) || 0 : 0;
  const tam = Math.min(Number(args.page_size) || 100, 100);
  const temMais = inicio + tam < ordenadas.length;
  return {
    object: 'list',
    results: ordenadas.slice(inicio, inicio + tam),
    next_cursor: temMais ? `esp:${inicio + tam}` : null,
    has_more: temMais,
    type: 'page_or_database',
    page_or_database: {},
  };
}

/**
 * Responde `databases.query` pelo espelho. null = não deu (aí consulta o Notion).
 * Cursor do espelho: "esp:<posição>".
 */
export async function consultarNoEspelho(args: any, forcar = false): Promise<any | null> {
  const base = baseDoBanco(args?.database_id);
  if (!base) return null;
  if (args.start_cursor && !String(args.start_cursor).startsWith('esp:')) return null;
  // Continuação de uma consulta que começou na cópia: termina na cópia (o Notion não entende o cursor dela).
  if (!String(args.start_cursor ?? '').startsWith('esp:') && !(await espelhoPronto(base, forcar))) return null;
  try {
    // Próximas páginas da mesma consulta: servidas da lista já montada (não refaz a leitura).
    const chave = JSON.stringify({ d: args.database_id, f: args.filter ?? null, s: args.sorts ?? null });
    if (args.start_cursor) {
      const lista = listasRecentes.get(chave);
      if (lista && Date.now() - lista.ts < 120_000) return pedacoDaLista(lista.ordenadas, args);
      // Outro servidor começou a consulta: monta a lista de novo aqui (abaixo).
    }
    const sb = await supabaseAdmin();
    // O construtor de consulta do Supabase muda a si mesmo a cada chamada: monta um novo a cada bloco.
    const montar = () =>
      estreitar(base, args.filter, sb.from('notion_espelho').select('id,pagina').eq('base', base).eq('arquivado', false)) as any;
    if (!montar().usou && base === 'tarefas') return null; // ler as 54 mil tarefas não compensa
    // Lê em blocos de 500 pela ordem do id (sem OFFSET, que ficava lento e estourava o tempo do banco).
    const paginas: any[] = [];
    let ultimo: string | null = null;
    for (;;) {
      let qq = montar().q.order('id').limit(500);
      if (ultimo) qq = qq.gt('id', ultimo);
      const { data, error } = await qq;
      if (error) throw new Error(error.message);
      paginas.push(...(data ?? []).map((x: any) => x.pagina));
      if (!data || data.length < 500) break;
      ultimo = data[data.length - 1].id;
      if (paginas.length > LIMITE_LINHAS) return null;
    }
    const filtradas = paginas.filter((pg) => avaliar(pg, args.filter));
    const ordenadas = ordenar(filtradas, args.sorts);
    if (ordenadas.length > (Number(args.page_size) || 100)) {
      listasRecentes.set(chave, { ts: Date.now(), ordenadas });
      if (listasRecentes.size > 30) listasRecentes.delete(listasRecentes.keys().next().value as string);
    }
    return pedacoDaLista(ordenadas, args);
  } catch (e: any) {
    if (!(e instanceof NaoSei)) console.warn('[espelho] consulta caiu pro Notion:', e?.message);
    return null;
  }
}

/** Página pelo espelho (pages.retrieve), se for de Postagens/Tarefas e o espelho estiver pronto. */
export async function paginaNoEspelho(pageId: string): Promise<any | null> {
  try {
    const est = await estadoRapido();
    if (!est?.posts?.ligado && !est?.tarefas?.ligado) return null;
    const sb = await supabaseAdmin();
    const { data } = await sb.from('notion_espelho').select('base,pagina,arquivado').eq('id', comTraco(pageId)).maybeSingle();
    if (!data || data.arquivado) return null;
    if (!(await espelhoPronto(data.base))) return null;
    return data.pagina;
  } catch {
    return null;
  }
}

/** Um ciclo do cron: carga inicial (50 s por vez) ou incremental. */
export async function rodarEspelho(segundos = 50, mesmoDesligada = false) {
  const fim = Date.now() + segundos * 1000;
  const est = await lerEstados();
  // Pausada enquanto a cópia estiver desligada (o banco precisa de folga).
  if (!mesmoDesligada && !Object.values(est).some((e: any) => e?.ligado)) return { pausada: true };
  const out: Record<string, unknown> = {};
  await Promise.all(
    BASES.map(async (base) => {
      try {
        out[base] = !est[base]?.carga_completa
          ? { carga: await carregarEmPartes(base, fim) }
          : { incremental: await sincronizarIncremental(base) };
      } catch (e: any) {
        out[base] = { erro: e?.message };
      }
    }),
  );
  return out;
}
