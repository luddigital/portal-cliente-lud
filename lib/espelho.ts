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

/**
 * Recorte da cópia: posts de agosto/2026 pra frente e as tarefas deles (mais as tarefas
 * com entrega ou criação desde agosto). O que é de antes fica só no Notion, como arquivo.
 */
export const CORTE = '2026-08-01';

function dataDe(base: Base, pg: any): string | null {
  const props = pg.properties ?? {};
  if (base === 'posts') return props[env.notion.postProps.data]?.date?.start ?? null;
  if (base === 'tarefas') return props['Data Entrega']?.date?.start ?? null;
  return null;
}

/** Posts (dentre estes ids) que estão na cópia. */
async function postsNaCopia(ids: string[]): Promise<Set<string>> {
  const unicos = [...new Set(ids.filter(Boolean).map(comTraco))];
  if (!unicos.length) return new Set();
  const sb = await supabaseAdmin();
  const out = new Set<string>();
  for (let i = 0; i < unicos.length; i += 200) {
    const { data } = await sb.from('notion_espelho').select('id').eq('base', 'posts').in('id', unicos.slice(i, i + 200));
    for (const r of data ?? []) out.add(semTraco(r.id));
  }
  return out;
}

/** Separa o que entra na cópia (recorte) do que fica só no Notion. */
async function dentroDoRecorte(base: Base, paginas: any[]): Promise<{ dentro: any[]; fora: any[] }> {
  if (base !== 'posts' && base !== 'tarefas') return { dentro: paginas, fora: [] };
  const dentro: any[] = [];
  const fora: any[] = [];
  const duvida: any[] = [];
  for (const pg of paginas) {
    const d = dataDe(base, pg);
    if ((d && d.slice(0, 10) >= CORTE) || (base === 'tarefas' && (pg.created_time ?? '').slice(0, 10) >= CORTE)) dentro.push(pg);
    else if (base === 'tarefas') duvida.push(pg);
    else fora.push(pg);
  }
  // Tarefa antiga de um post que está na cópia: entra também (o post precisa de todas as dele).
  if (duvida.length) {
    const postDe = (t: any) => t.properties?.[env.notion.taskProps.post]?.relation?.[0]?.id ?? '';
    const naCopia = await postsNaCopia(duvida.map(postDe));
    for (const t of duvida) (naCopia.has(semTraco(postDe(t))) ? dentro : fora).push(t);
  }
  return { dentro, fora };
}

export async function gravarPaginas(base: Base, paginas: any[], semRecorte = false, doPortal = false): Promise<void> {
  let validas = paginas.filter((p) => p?.object === 'page' && p.properties);
  const sb = await supabaseAdmin();
  // Notion desligado: o que o portal já mexeu é dele; o que vem do Notion não passa por cima.
  if (!doPortal && validas.length && (await notionDesligado())) {
    const ids = validas.map((p) => p.id);
    const { data } = await sb.from('notion_espelho').select('id').in('id', ids).eq('dono_portal', true);
    const doPortalJa = new Set((data ?? []).map((r: any) => r.id));
    validas = validas.filter((p) => !doPortalJa.has(p.id));
  }
  const { dentro, fora } = semRecorte ? { dentro: validas, fora: [] as any[] } : await dentroDoRecorte(base, validas);
  // Saiu do recorte (ex.: data mudou pra antes de agosto): tira da cópia.
  if (fora.length) {
    await sb.from('notion_espelho').delete().in('id', fora.map((p) => p.id));
  }
  const linhas = dentro.map((p) => ({ ...linhaDaPagina(base, p), ...(doPortal ? { dono_portal: true } : {}) }));
  if (!linhas.length) return;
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
      if (postId) await recalcularPost(postId).catch(() => null);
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
  const postDentro = post && (dataDe('posts', post) ?? '').slice(0, 10) >= CORTE;
  if (tarefas.length) await gravarPaginas('tarefas', tarefas, !!postDentro);
  await recalcularPost(postId).catch(() => null);
}

async function lerTudo(base: Base, filter?: any): Promise<any[]> {
  const out: any[] = [];
  let cursor: string | undefined;
  do {
    const r: any = await notionBruto.databases.query({
      database_id: idDoBanco(base),
      page_size: base === 'projetos' ? 10 : 100,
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
  regras?: boolean;
  notion_desligado?: boolean;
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

/** Fatias da carga inicial, lidas em paralelo. Posts e tarefas: só o recorte (agosto pra frente). */
function fatiasDaBase(base: Base): any[] {
  if (base === 'posts') return [{ property: env.notion.postProps.data, date: { on_or_after: CORTE } }];
  if (base === 'tarefas')
    return [
      { timestamp: 'created_time', created_time: { on_or_after: `${CORTE}T00:00:00Z` } },
      { and: [{ timestamp: 'created_time', created_time: { before: `${CORTE}T00:00:00Z` } }, { property: 'Data Entrega', date: { on_or_after: CORTE } }] },
    ];
  return [undefined];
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
  const FATIAS = fatiasDaBase(base);
  await Promise.all(
    FATIAS.map(async (fatia, i) => {
     try {
      let cursor = fat[i] ?? undefined;
      if (cursor === 'fim') return;
      while (Date.now() < ateMs) {
        const r: any = await notionBruto.databases.query({
          database_id: idDoBanco(base),
          // Projetos tem muitos rollups: de 100 em 100 o Notion passa do tempo.
          page_size: base === 'projetos' ? 10 : 100,
          start_cursor: cursor || undefined,
          ...(fatia ? { filter: fatia } : {}),
          sorts: [{ timestamp: 'created_time', direction: 'ascending' }],
        });
        await gravarPaginas(base, r.results, true);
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
  let terminou = FATIAS.every((_, i) => fat[i] === 'fim');
  // Tarefas: depois das fatias, completa com as tarefas antigas dos posts que estão na cópia.
  if (terminou && base === 'tarefas' && fat.x !== 'fim' && Date.now() < ateMs && (await lerEstados()).posts?.carga_completa) {
    try {
      const prox = await completarTarefasDosPosts(ateMs, Number(fat.xi ?? 0) || 0);
      if (prox < 0) fat.x = 'fim';
      else fat.xi = String(prox);
    } catch (e: any) {
      console.warn('[espelho] tarefas dos posts:', e?.message);
    }
  }
  if (base === 'tarefas') terminou = terminou && fat.x === 'fim';
  await salvarEstado(base, { carga_cursor: JSON.stringify(fat), carga_completa: terminou });
  return { lidos, terminou };
}

/** Tarefas que os posts da cópia apontam (campo Tarefas) e ainda não estão nela. true = terminou. */
async function completarTarefasDosPosts(ateMs: number, deOnde = 0): Promise<number> {
  const sb = await supabaseAdmin();
  const posts: any[] = [];
  let ultimo: string | null = null;
  for (;;) {
    let q = sb.from('notion_espelho').select('id,pagina').eq('base', 'posts').order('id').limit(500);
    if (ultimo) q = q.gt('id', ultimo);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    posts.push(...(data ?? []));
    if (!data || data.length < 500) break;
    ultimo = data[data.length - 1].id;
  }
  const faltam = new Set<string>();
  const comMais: string[] = [];
  const todos: string[] = [];
  for (const p of posts) {
    const rel = p.pagina?.properties?.[env.notion.postProps.tarefas];
    if (rel?.has_more) comMais.push(p.id);
    for (const r of rel?.relation ?? []) todos.push(comTraco(r.id));
  }
  for (let i = 0; i < todos.length; i += 300) {
    const parte = todos.slice(i, i + 300);
    const { data } = await sb.from('notion_espelho').select('id').in('id', parte);
    const tem = new Set((data ?? []).map((r: any) => r.id));
    for (const id of parte) if (!tem.has(id)) faltam.add(id);
  }
  // Primeiro as que faltam (são o buraco de verdade), 8 por vez.
  const lista = [...faltam];
  for (let i = 0; i < lista.length && Date.now() < ateMs; i += 8) {
    const pgs = await Promise.all(lista.slice(i, i + 8).map((id) => notionBruto.pages.retrieve({ page_id: id }).catch(() => null)));
    await gravarPaginas('tarefas', pgs.filter((x: any) => x && !x.archived && !x.in_trash), true);
  }
  if (Date.now() >= ateMs) return deOnde;
  // Posts com mais de 25 tarefas: busca todas as dele (as que não aparecem no campo). Continua de onde parou.
  comMais.sort();
  let i = deOnde;
  for (; i < comMais.length && Date.now() < ateMs; i += 4) {
    await Promise.all(
      comMais.slice(i, i + 4).map(async (pid) => {
        const ts = await lerTudo('tarefas', { property: env.notion.taskProps.post, relation: { contains: pid } });
        await gravarPaginas('tarefas', ts, true);
      }),
    );
  }
  return i >= comMais.length ? -1 : i;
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
  if (base === 'posts' && paginas.length) await conteudoMudou(paginas.map((p) => p.id));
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

/** Notion desligado: a cópia é o original (grava e lê só aqui). */
export async function notionDesligado(): Promise<boolean> {
  return !!(await estadoRapido())?.posts?.notion_desligado;
}

/** Grava uma página que o portal mudou (com o Notion desligado) e refaz as regras do post. */
export async function gravarDireto(base: Base, pg: any): Promise<void> {
  await gravarPaginas(base, [pg], true, true);
  // "Botão Produzir Post" concluído: cria a cadeia de produção (era automação do Notion).
  if (
    base === 'tarefas' &&
    textoDe(pg.properties?.['Tarefa']?.title).trim() === 'Botão Produzir Post' &&
    pg.properties?.[env.notion.taskProps.status]?.status?.name === 'Concluído'
  ) {
    const pid = pg.properties?.[env.notion.taskProps.post]?.relation?.[0]?.id;
    if (pid) {
      const { criarCadeiaDeProducao } = await import('./espelho-escrita');
      await criarCadeiaDeProducao(comTraco(pid), env.notion.taskProps.post, (b: any, p: any) => gravarPaginas(b, [p], true, true));
    }
  }
  // Pauta aprovada pelo cliente: a produção nasce sozinha (sem o "Botão Produzir Post",
  // decisão de 10/12/2026, pra todos os posts). Se ainda existir um botão aberto, conclui ele.
  if (
    base === 'tarefas' &&
    textoDe(pg.properties?.['Tarefa']?.title).trim() === 'Aprovação | Pauta' &&
    pg.properties?.[env.notion.taskProps.status]?.status?.name === 'Concluído'
  ) {
    const pid = pg.properties?.[env.notion.taskProps.post]?.relation?.[0]?.id;
    if (pid) await produzirAoAprovarPauta(comTraco(pid)).catch((e) => console.warn('[produção automática]', pid, e?.message));
  }
  const postId = base === 'posts' ? pg.id : base === 'tarefas' ? pg.properties?.[env.notion.taskProps.post]?.relation?.[0]?.id : null;
  if (postId) await recalcularPost(postId, true);
}

async function produzirAoAprovarPauta(postId: string): Promise<void> {
  const { criarCadeiaDeProducao } = await import('./espelho-escrita');
  const sb = await supabaseAdmin();
  const { data: post } = await sb.from('notion_espelho').select('data_principal').eq('id', postId).maybeSingle();
  if (!post?.data_principal) return;
  const { data: ts } = await sb.from('notion_espelho').select('pagina').eq('base', 'tarefas').eq('rel_post', postId).eq('arquivado', false);
  const tarefas = (ts ?? []).map((r: any) => r.pagina);
  const status = (t: any) => t.properties?.[env.notion.taskProps.status]?.status?.name ?? '';
  const botao = tarefas.find((t: any) => textoDe(t.properties?.['Tarefa']?.title).trim() === 'Botão Produzir Post' && !['Concluído', 'Cancelado', 'Excluída'].includes(status(t)));
  if (botao) {
    const agora = new Date().toISOString();
    const novo = JSON.parse(JSON.stringify(botao));
    novo.properties[env.notion.taskProps.status] = { ...(novo.properties[env.notion.taskProps.status] ?? { type: 'status' }), status: { name: 'Concluído' } };
    const fin = env.notion.taskProps.finalizada;
    if (fin) novo.properties[fin] = { ...(novo.properties[fin] ?? { type: 'date' }), date: { start: agora, end: null, time_zone: null } };
    novo.last_edited_time = agora;
    await gravarDireto('tarefas', novo); // o gatilho do botão cria a cadeia
    return;
  }
  await criarCadeiaDeProducao(postId, env.notion.taskProps.post, (b: any, p: any) => gravarPaginas(b, [p], true, true));
}

/** Espelho pronto pra responder: ligado, carga completa e sincronizado há menos de 10 min. */
export async function espelhoPronto(base: Base, forcar = false): Promise<boolean> {
  const est = (await estadoRapido())?.[base];
  if (!est || !est.carga_completa) return false;
  // Notion desligado: a cópia é o original, não depende de sincronizar.
  if ((await estadoRapido())?.posts?.notion_desligado) return true;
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
  // Página criada pelo portal/artefato só com algumas propriedades: a que falta conta como vazia
  // (como o Notion faz). Fórmula que falta não dá pra calcular: aí vai pro caminho antigo.
  const p = pg.properties?.[nome] ?? (f.formula ? null : {});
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

/** Limite inferior de data (on_or_after/after/equals) que o filtro exige pra uma propriedade. */
function pisoDeData(f: any, prop: string): string | null {
  const conj: any[] = !f ? [] : Array.isArray(f.and) ? f.and : [f];
  let piso: string | null = null;
  for (const c of conj) {
    if (c?.property === prop && c.date) {
      const [k, v] = Object.entries(c.date)[0] ?? [];
      if (typeof v === 'string' && (k === 'on_or_after' || k === 'after' || k === 'equals')) {
        const d = v.length <= 10 ? v : new Date(ms(v)).toISOString().slice(0, 10);
        if (!piso || d > piso) piso = d;
      }
    }
  }
  return piso;
}

/**
 * A consulta cabe no recorte da cópia? Se puder trazer algo de antes de agosto,
 * vai pro Notion (que tem o histórico inteiro).
 */
async function consultaNoRecorte(base: Base, f: any): Promise<boolean> {
  if (base !== 'posts' && base !== 'tarefas') return true;
  if (base === 'posts') return (pisoDeData(f, env.notion.postProps.data) ?? '') >= CORTE;
  if ((pisoDeData(f, 'Data Entrega') ?? '') >= CORTE) return true;
  // Tarefas de posts específicos: cabe se todos esses posts estão na cópia.
  const conj: any[] = !f ? [] : Array.isArray(f.and) ? f.and : [f];
  for (const c of conj) {
    const rels: any[] = c?.property === env.notion.taskProps.post && c.relation?.contains
      ? [c]
      : Array.isArray(c?.or) && c.or.length && c.or.every((x: any) => x?.property === env.notion.taskProps.post && x.relation?.contains)
        ? c.or
        : [];
    if (rels.length) {
      const ids = rels.map((x) => x.relation.contains);
      const tem = await postsNaCopia(ids);
      if (ids.every((id) => tem.has(semTraco(id)))) return true;
    }
  }
  return false;
}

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
    // Notion desligado: a cópia é o original, nada volta a consultar o Notion (ele está parado no tempo).
    // O que está fora do recorte (antes de agosto) só não aparece.
    if (!(await notionDesligado()) && !(await consultaNoRecorte(base, args.filter))) return null;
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
  void mesmoDesligada;
  const out: Record<string, unknown> = {};
  const conteudo = (async () => {
    // Conteúdo (blocos) dos posts ainda não copiado, em paralelo com o resto.
    try {
      if (est.posts?.carga_completa) out.conteudo = await copiarConteudosPendentes(fim);
    } catch (e: any) {
      out.conteudo = { erro: e?.message };
    }
  })();
  // Conferência de apagados a cada 30 min (o estado guarda quando foi a última).
  const conferencia = (async () => {
    try {
      const { data } = await (await supabaseAdmin()).from('mensagens_padrao').select('texto').eq('chave', 'espelho_conferido_em').maybeSingle();
      if (Date.now() - Number(data?.texto ?? 0) < 30 * 60_000) return;
      if (!est.posts?.carga_completa || !est.tarefas?.carga_completa) return;
      await (await supabaseAdmin()).from('mensagens_padrao').upsert({ chave: 'espelho_conferido_em', texto: String(Date.now()) });
      out.conferencia = await conferirApagados();
    } catch (e: any) {
      out.conferencia = { erro: e?.message };
    }
  })();
  await Promise.all([
    conferencia,
    conteudo,
    ...BASES.map(async (base) => {
      try {
        out[base] = !est[base]?.carga_completa
          ? { carga: await carregarEmPartes(base, fim) }
          : { incremental: await sincronizarIncremental(base) };
      } catch (e: any) {
        out[base] = { erro: e?.message };
      }
    }),
  ]);
  return out;
}

// ---------------------------------------------------------------------------
// Conteúdo das páginas (blocos): pauta, copy, briefing, materiais…
// Guardado como o Notion devolve em blocks.children.list (uma linha por pai).
// ---------------------------------------------------------------------------

const NAO_DESCER = new Set(['child_page', 'child_database', 'link_to_page']);

async function listarFilhosNotion(blocoId: string): Promise<any[]> {
  const out: any[] = [];
  let cursor: string | undefined;
  do {
    const r: any = await notionBruto.blocks.children.list({ block_id: blocoId, page_size: 100, start_cursor: cursor });
    out.push(...r.results);
    cursor = r.has_more ? r.next_cursor ?? undefined : undefined;
  } while (cursor);
  return out;
}

/** Copia a árvore inteira de blocos de uma página pro espelho. */
export async function copiarConteudo(paginaId: string): Promise<void> {
  const pid = comTraco(paginaId);
  const linhas: { pai_id: string; pagina_id: string; filhos: any[] }[] = [];
  let fila = [pid];
  while (fila.length) {
    const lote = fila.splice(0, 4);
    const resultados = await Promise.all(lote.map(async (b) => ({ b, filhos: await listarFilhosNotion(b) })));
    for (const { b, filhos } of resultados) {
      linhas.push({ pai_id: b, pagina_id: pid, filhos });
      for (const f of filhos) if (f.has_children && !NAO_DESCER.has(f.type)) fila.push(f.id);
    }
  }
  const sb = await supabaseAdmin();
  // Enquanto troca, quem ler vai no Notion (nunca vê a página vazia).
  await sb.from('notion_espelho').update({ conteudo_em: null }).eq('id', pid);
  await sb.from('notion_blocos').delete().eq('pagina_id', pid);
  for (let i = 0; i < linhas.length; i += 50) {
    const { error } = await sb.from('notion_blocos').upsert(linhas.slice(i, i + 50), { onConflict: 'pai_id' });
    if (error) throw new Error(`blocos: ${error.message}`);
  }
  await sb.from('notion_espelho').update({ conteudo_em: new Date().toISOString() }).eq('id', pid);
}

/** Conteúdo mudou (no Notion ou pelo portal): apaga a cópia dele; volta na próxima rodada. */
export async function conteudoMudou(paginaIds: string[]): Promise<void> {
  let ids = [...new Set(paginaIds.filter(Boolean).map(comTraco))];
  if (!ids.length) return;
  const sb = await supabaseAdmin();
  if (await notionDesligado()) {
    const { data } = await sb.from('notion_espelho').select('id').in('id', ids).eq('dono_portal', true);
    const dele = new Set((data ?? []).map((r: any) => r.id));
    ids = ids.filter((i) => !dele.has(i));
    if (!ids.length) return;
  }
  await sb.from('notion_blocos').delete().in('pagina_id', ids);
  await sb.from('notion_espelho').update({ conteudo_em: null }).in('id', ids);
}

/** Página dona de um bloco (pela cópia). */
async function paginaDoBloco(blocoId: string): Promise<string | null> {
  const sb = await supabaseAdmin();
  const id = comTraco(blocoId);
  const { data: pg } = await sb.from('notion_espelho').select('id').eq('id', id).maybeSingle();
  if (pg) return pg.id;
  const { data: pai } = await sb.from('notion_blocos').select('pagina_id').eq('pai_id', id).maybeSingle();
  if (pai) return pai.pagina_id;
  const { data } = await sb.from('notion_blocos').select('pagina_id').filter('filhos', 'cs', JSON.stringify([{ id }])).limit(1);
  return data?.[0]?.pagina_id ?? null;
}

/** Depois de mexer em blocos pelo portal: refaz a cópia do conteúdo da página. */
export async function conteudoMudouPorBloco(blocoId: string): Promise<void> {
  try {
    const est = await estadoRapido();
    if (!est || !Object.values(est).some((e: any) => e?.ligado)) return;
    const pid = await paginaDoBloco(blocoId);
    if (!pid) return;
    await conteudoMudou([pid]);
    const p = copiarConteudo(pid).catch(() => null);
    try {
      waitUntil(p);
    } catch {
      await p;
    }
  } catch (e: any) {
    console.warn('[espelho] blocos depois de gravar:', e?.message);
  }
}

/** Copia o conteúdo das páginas da cópia que ainda não têm (posts primeiro). true = acabou. */
export async function copiarConteudosPendentes(ateMs: number): Promise<{ feitos: number; acabou: boolean }> {
  const sb = await supabaseAdmin();
  let feitos = 0;
  while (Date.now() < ateMs) {
    const { data } = await sb
      .from('notion_espelho')
      .select('id')
      .eq('base', 'posts')
      .is('conteudo_em', null)
      .eq('arquivado', false)
      .limit(8);
    if (!data?.length) return { feitos, acabou: true };
    await Promise.all(data.map((r: any) => copiarConteudo(r.id).then(() => feitos++).catch((e) => console.warn('[espelho] conteúdo', r.id, e?.message))));
  }
  return { feitos, acabou: false };
}

let blocosLigados: { ts: number; v: boolean } = { ts: 0, v: false };
async function conteudoLigado(): Promise<boolean> {
  if (Date.now() - blocosLigados.ts < 20_000) return blocosLigados.v;
  try {
    const sb = await supabaseAdmin();
    const { data } = await sb.from('notion_espelho_estado').select('blocos_ok').eq('base', 'posts').maybeSingle();
    blocosLigados = { ts: Date.now(), v: !!data?.blocos_ok };
  } catch {
    blocosLigados = { ts: Date.now(), v: false };
  }
  return blocosLigados.v;
}

/** blocks.children.list pela cópia. null = não tem (vai pro Notion). */
export async function filhosNoEspelho(args: any, forcar = false): Promise<any | null> {
  try {
    if (!args?.block_id || args.start_cursor) return null;
    const desligado = await notionDesligado();
    if (!forcar && !desligado && !(await conteudoLigado())) return null;
    const sb = await supabaseAdmin();
    const id = comTraco(args.block_id);
    if (desligado) {
      const { data: linha } = await sb.from('notion_blocos').select('filhos').eq('pai_id', id).maybeSingle();
      if (linha) return { object: 'list', results: linha.filhos, next_cursor: null, has_more: false, type: 'block', block: {} };
      // Página (ou bloco) da cópia sem filhos guardados: vazio. Fora da cópia: Notion (arquivo).
      const { data: pg } = await sb.from('notion_espelho').select('id').eq('id', id).maybeSingle();
      const { data: dentro } = pg ? { data: [1] } : await sb.from('notion_blocos').select('pai_id').filter('filhos', 'cs', JSON.stringify([{ id }])).limit(1);
      if (pg || dentro?.length) return { object: 'list', results: [], next_cursor: null, has_more: false, type: 'block', block: {} };
      return null;
    }
    const { data } = await sb.from('notion_blocos').select('filhos').eq('pai_id', id).maybeSingle();
    if (data) return { object: 'list', results: data.filhos, next_cursor: null, has_more: false, type: 'block', block: {} };
    // Página copiada sem nenhum bloco: lista vazia.
    const { data: pg } = await sb.from('notion_espelho').select('conteudo_em').eq('id', id).maybeSingle();
    if (pg?.conteudo_em) return { object: 'list', results: [], next_cursor: null, has_more: false, type: 'block', block: {} };
    return null;
  } catch {
    return null;
  }
}

/**
 * Conferência (a cada 30 min): o que foi apagado no Notion não aparece em "editados desde",
 * então compara a lista do Notion com a cópia e tira da cópia o que sumiu de lá.
 */
export async function conferirApagados(): Promise<{ posts: number; tarefas: number }> {
  const sb = await supabaseAdmin();
  const out = { posts: 0, tarefas: 0 };
  const idsCopia = async (base: Base, extra: (q: any) => any) => {
    const ids: string[] = [];
    let ultimo: string | null = null;
    for (;;) {
      // O que é do portal (mexido/criado com o Notion desligado) não existe ou está velho no Notion:
      // nunca sai da cópia por essa conferência.
      let q = extra(sb.from('notion_espelho').select('id').eq('base', base).eq('arquivado', false).or('dono_portal.is.null,dono_portal.eq.false')).order('id').limit(1000);
      if (ultimo) q = q.gt('id', ultimo);
      const { data } = await q;
      ids.push(...(data ?? []).map((r: any) => r.id));
      if (!data || data.length < 1000) break;
      ultimo = data[data.length - 1].id;
    }
    return ids;
  };
  // Posts do recorte.
  const pN = new Set((await lerTudo('posts', { property: env.notion.postProps.data, date: { on_or_after: CORTE } })).map((p) => p.id));
  const pC = await idsCopia('posts', (q) => q.gte('data_principal', CORTE));
  const sumiramP = pC.filter((id) => !pN.has(id));
  // Tarefas abertas do recorte.
  const fechados = ['Concluído', 'Cancelado', 'Reprovado', 'Excluída'];
  const tN = new Set(
    (
      await lerTudo('tarefas', {
        and: [{ property: 'Data Entrega', date: { on_or_after: CORTE } }, ...fechados.map((s) => ({ property: env.notion.taskProps.status, status: { does_not_equal: s } }))],
      })
    ).map((p) => p.id),
  );
  const tC = await idsCopia('tarefas', (q) => q.gte('data_principal', CORTE).not('status', 'in', `(${fechados.map((s) => `"${s}"`).join(',')})`));
  const suspeitas = tC.filter((id) => !tN.has(id));
  // Confirma uma a uma (pode ter só mudado): apagada some da cópia; mudada é atualizada.
  const conferir = async (base: Base, ids: string[]) => {
    for (let i = 0; i < ids.length; i += 5) {
      await Promise.all(
        ids.slice(i, i + 5).map(async (id) => {
          const pg: any = await notionBruto.pages.retrieve({ page_id: id }).catch(() => null);
          // Some das consultas do Notion (apagada, na lixeira, ou presa a um post apagado):
          // se ainda bate com o filtro e mesmo assim o Notion não lista, sai da cópia também.
          const aindaBate =
            pg &&
            (dataDe(base, pg) ?? '').slice(0, 10) >= CORTE &&
            (base === 'posts' || !fechados.includes(pg.properties?.[env.notion.taskProps.status]?.status?.name ?? ''));
          if (!pg || pg.archived || pg.in_trash || aindaBate) {
            await sb.from('notion_espelho').update({ arquivado: true }).eq('id', id);
            out[base === 'posts' ? 'posts' : 'tarefas']++;
          } else await gravarPaginas(base, [pg]);
        }),
      );
    }
  };
  await conferir('posts', sumiramP);
  await conferir('tarefas', suspeitas);
  return out;
}

// ---------------------------------------------------------------------------
// Regras que hoje o Notion calcula (fórmulas), refeitas aqui na cópia:
// - tarefa liberada (" Pronto"): a tarefa aberta mais cedo do post na ordem Ordem → Ordem (1)
// - etapa do post ("Status Geral"): o título dessa tarefa
// Assim o portal não depende do Notion pra saber em que etapa cada post está.
// ---------------------------------------------------------------------------

const FECHADOS = new Set(['Concluído', 'Cancelado', 'Reprovado', 'Excluída']);

function ordemDa(t: any): string | null {
  const o = t.properties?.['Ordem']?.select?.name ?? null;
  if (!o) return null;
  return `${o}.${t.properties?.['Ordem (1)']?.select?.name ?? '00'}`;
}

/** Calcula, pras tarefas de um post, qual está liberada e qual é a etapa. */
export function calcularEtapa(tarefas: any[]): { liberada: any | null } {
  const ordenadas = tarefas
    .filter((t) => ordemDa(t) && !FECHADOS.has(t.properties?.[env.notion.taskProps.status]?.status?.name ?? ''))
    .sort((a, b) => ordemDa(a)!.localeCompare(ordemDa(b)!) || (a.created_time ?? '').localeCompare(b.created_time ?? ''));
  return { liberada: ordenadas[0] ?? null };
}

/** Refaz " Pronto" das tarefas e "Status Geral" do post na cópia. */
export async function recalcularPost(postId: string, forcar = false): Promise<void> {
  if (!forcar && !(await estadoRapido())?.posts?.regras) return;
  const sb = await supabaseAdmin();
  const pid = comTraco(postId);
  const [{ data: post }, { data: ts }] = await Promise.all([
    sb.from('notion_espelho').select('id,pagina').eq('id', pid).maybeSingle(),
    sb.from('notion_espelho').select('id,pagina').eq('base', 'tarefas').eq('rel_post', pid).eq('arquivado', false),
  ]);
  if (!post || !ts?.length) return;
  const tarefas = ts.map((r: any) => r.pagina);
  const { liberada } = calcularEtapa(tarefas);
  const mudou: any[] = [];
  for (const t of tarefas) {
    const prop = t.properties?.[env.notion.taskProps.pronto];
    const quer = !!liberada && t.id === liberada.id;
    if (!prop || prop.formula?.boolean !== quer) {
      t.properties[env.notion.taskProps.pronto] = { id: prop?.id ?? 'pronto', type: 'formula', formula: { type: 'boolean', boolean: quer } };
      mudou.push({ base: 'tarefas' as Base, pg: t });
    }
  }
  // Etapa: post marcado como Postado, ou sem nenhuma tarefa aberta, fica "✅ Postado" (igual à fórmula do Notion).
  const statusPost = post.pagina.properties?.[env.notion.postProps.status]?.status?.name ?? '';
  const etapa = statusPost === 'Postado' || !liberada ? '✅ Postado' : textoDe(liberada.properties?.['Tarefa']?.title).trim();
  const sg = post.pagina.properties?.['Status Geral'];
  if ((sg?.formula?.string ?? '').trim() !== etapa) {
    post.pagina.properties['Status Geral'] = { id: sg?.id ?? 'sg', type: 'formula', formula: { type: 'string', string: etapa } };
    mudou.push({ base: 'posts' as Base, pg: post.pagina });
  }
  // Status do post acompanha as tarefas (decisão de 11/12/2026):
  // pauta aberta → Pauta; produção → Em Produção; publicado → Postado. Cancelado não mexe.
  const statusNovo = statusPeloAndamento(statusPost, liberada ? textoDe(liberada.properties?.['Tarefa']?.title).trim() : null, String(post.pagina.properties?.[env.notion.postProps.data]?.date?.start ?? ''));
  let colunaStatus: string | null = null;
  if (statusNovo && statusNovo !== statusPost) {
    const sp = post.pagina.properties?.[env.notion.postProps.status];
    post.pagina.properties[env.notion.postProps.status] = { id: sp?.id ?? 'status', type: 'status', status: { ...(sp?.status ?? {}), name: statusNovo } };
    colunaStatus = statusNovo;
    if (!mudou.some((m) => m.pg.id === post.pagina.id)) mudou.push({ base: 'posts' as Base, pg: post.pagina });
  }
  for (const { base, pg } of mudou) {
    const extra = colunaStatus && pg.id === post.pagina.id ? { status: colunaStatus } : {};
    await sb.from('notion_espelho').update({ pagina: pg, atualizado_em: new Date().toISOString(), ...extra }).eq('id', pg.id);
    void base;
  }
}

const TAREFAS_DE_PAUTA = /^(cria[çc][ãa]o de pauta|aprova[çc][ãa]o \| (cria[çc][ãa]o de )?pauta|altera[çc][ãa]o \| pauta|bot[ãa]o produzir post)$/i;

/**
 * Status do post pela etapa: tarefa de pauta aberta → Pauta; Conferir Postagem (ou nada aberto)
 * → Postado, ou Agendado se a data ainda não chegou; o resto → Em Produção.
 * Cancelado e Ideia ficam como estão. Exportada pra correção em massa.
 */
export function statusPeloAndamento(atual: string, etapaAberta: string | null, dataPost: string): string | null {
  if (atual === 'Cancelado' || atual === 'Ideia') return null;
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const dia = dataPost.slice(0, 10);
  // Já publicado (marcado Postado e a data passou): nunca volta pra trás por tarefa esquecida aberta.
  if (atual === 'Postado' && dia && dia <= hoje) return null;
  if (!etapaAberta || /^conferir postagem$/i.test(etapaAberta)) {
    if (dia && dia > hoje) return atual === 'Agendado' ? null : 'Agendado';
    return 'Postado';
  }
  if (TAREFAS_DE_PAUTA.test(etapaAberta)) return 'Pauta';
  // Já agendado e só falta programar/conferir: mantém Agendado.
  if (atual === 'Agendado' && /^programar$/i.test(etapaAberta)) return null;
  return 'Em Produção';
}
