/**
 * Pedidos de mudança que chegam de fora do portal (artefato Produção de pauta).
 *
 * Com o Notion desligado, o artefato não grava mais no Notion: ele deixa o pedido na
 * tabela `notion_comandos`, no mesmo formato de propriedades do MCP do Notion
 * ("Status": "Concluído", "date:Data Postagem:start": "2027-01-04", relação como lista de
 * links...). Aqui o portal traduz pro formato da API e aplica pelo cliente de sempre
 * (`notionCliente`), que grava na cópia e refaz as regras do post.
 *
 * Também recebe das skills do Claude:
 *  - 'alteracao' {tipos, prazo, nota, alteracaoPostId?}: o mesmo do botão Pedir alteração;
 *  - 'nota' {texto}: nota interna no post.
 */
import { supabaseSemCache as supabaseAdmin } from './supabase';
import { idsDasBases, notionDesligado } from './espelho';
import { comentarPost, notionCliente, solicitarAlteracaoDoPost } from './notion';

// Fontes de dados do Notion (como o MCP chama) → base da cópia.
const FONTES: Record<string, 'posts' | 'tarefas'> = {
  '15bd04d23b4a8131be94000b60fb7a9b': 'posts',
  '63170f6338c54010aae7628adfeb141d': 'tarefas',
};
export const baseDaFonte = (id: string | null | undefined) => FONTES[String(id ?? '').replace(/-/g, '').toLowerCase()] ?? null;

const idDeLink = (v: any): string | null => {
  const m = String(v ?? '').replace(/-/g, '').match(/([0-9a-f]{32})/i);
  if (!m) return null;
  const x = m[1].toLowerCase();
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
};
const lista = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string' && v.trim().startsWith('[')) {
    try {
      return JSON.parse(v);
    } catch {
      /* texto comum */
    }
  }
  return v == null || v === '' ? [] : [v];
};

/** Propriedades no formato do MCP → formato da API, usando os tipos de uma página da mesma base. */
export function traduzirPropriedades(modelo: Record<string, any>, props: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  const datas: Record<string, { start?: string | null; end?: string | null }> = {};
  for (const [chave, v] of Object.entries(props ?? {})) {
    const d = chave.match(/^date:(.+):(start|end|is_datetime)$/);
    if (d) {
      if (d[2] === 'is_datetime') continue;
      (datas[d[1]] = datas[d[1]] ?? {})[d[2] as 'start' | 'end'] = v == null || v === '' ? null : String(v);
      continue;
    }
    const tipo = modelo[chave]?.type;
    if (!tipo) continue; // propriedade que a base não tem: ignora (o Notion também recusaria)
    switch (tipo) {
      case 'title':
        out[chave] = { title: [{ text: { content: String(v ?? '') } }] };
        break;
      case 'rich_text':
        out[chave] = { rich_text: v ? [{ text: { content: String(v) } }] : [] };
        break;
      case 'status':
        out[chave] = { status: v ? { name: String(v) } : null };
        break;
      case 'select':
        out[chave] = { select: v ? { name: String(v) } : null };
        break;
      case 'multi_select':
        out[chave] = { multi_select: lista(v).map((n) => ({ name: String(n) })) };
        break;
      case 'relation':
        out[chave] = { relation: lista(v).map(idDeLink).filter(Boolean).map((id) => ({ id })) };
        break;
      case 'people':
        out[chave] = { people: lista(v).map(idDeLink).filter(Boolean).map((id) => ({ id })) };
        break;
      case 'number':
        out[chave] = { number: v == null || v === '' ? null : Number(v) };
        break;
      case 'checkbox':
        out[chave] = { checkbox: v === true || v === '__YES__' || v === 'true' };
        break;
      case 'url':
        out[chave] = { url: v ? String(v) : null };
        break;
      default:
        break; // fórmula, rollup etc.: não se grava
    }
  }
  for (const [nome, d] of Object.entries(datas)) {
    if (!modelo[nome]) continue;
    out[nome] = { date: d.start ? { start: d.start, end: d.end ?? null } : null };
  }
  return out;
}

async function modeloDaBase(base: string): Promise<Record<string, any>> {
  const sb = await supabaseAdmin();
  const { data } = await sb.from('notion_espelho').select('pagina').eq('base', base).eq('arquivado', false).order('editado', { ascending: false }).limit(1).maybeSingle();
  return data?.pagina?.properties ?? {};
}

/**
 * Aplica os pedidos pendentes, na ordem em que chegaram. Com o Notion desligado vai pra
 * cópia; ligado, vai pro Notion (o cliente de sempre decide).
 */
export async function processarComandos(limite = 60): Promise<{ feitos: number; erros: number }> {
  const desligado = await notionDesligado();
  const sb = await supabaseAdmin();
  const { data } = await sb.from('notion_comandos').select('*').is('feito_em', null).lt('tentativas', 5).order('id').limit(limite);
  let feitos = 0;
  let erros = 0;
  const modelos: Record<string, Record<string, any>> = {};
  for (const c of data ?? []) {
    try {
      if (c.tipo === 'alteracao') {
        // Mesmo que o botão "Pedir alteração" do portal: cria Alteração | X + Aprovação | X com o texto na tarefa.
        const p = c.propriedades ?? {};
        const tipos = (Array.isArray(p.tipos) ? p.tipos : []).filter((t: any) => t === 'arte' || t === 'copy');
        if (!tipos.length) throw new Error('alteração sem tipos (arte/copy)');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.prazo ?? ''))) throw new Error('alteração sem prazo YYYY-MM-DD');
        await solicitarAlteracaoDoPost({ postId: c.pagina_id, tipos, prazo: p.prazo, nota: p.nota ?? null, alteracaoPostId: p.alteracaoPostId ?? null });
      } else if (c.tipo === 'nota') {
        // Nota interna no post (o cliente não vê no portal).
        const texto = String(c.propriedades?.texto ?? '').trim();
        if (!texto) throw new Error('nota vazia');
        await comentarPost(c.pagina_id, `🔒 Nota interna · oi@lud.digital\n\n${texto.slice(0, 1800)}`);
      } else if (c.tipo === 'atualizar') {
        const { data: pg } = await sb.from('notion_espelho').select('pagina').eq('id', c.pagina_id).maybeSingle();
        if (!pg) throw new Error('página não está na cópia');
        const props = traduzirPropriedades(pg.pagina?.properties ?? {}, c.propriedades);
        if (Object.keys(props).length) await notionCliente.pages.update({ page_id: c.pagina_id, properties: props } as any);
      } else {
        const base = c.base as 'posts' | 'tarefas';
        modelos[base] = modelos[base] ?? (await modeloDaBase(base));
        const props = traduzirPropriedades(modelos[base], c.propriedades);
        // O Notion escolhe o próprio id; a cópia usa o que o artefato já guardou.
        await notionCliente.pages.create({ parent: { database_id: idsDasBases()[base] }, properties: props, ...(desligado ? { __id: c.pagina_id } : {}) } as any);
      }
      await sb.from('notion_comandos').update({ feito_em: new Date().toISOString(), erro: null }).eq('id', c.id);
      feitos++;
    } catch (e: any) {
      erros++;
      await sb.from('notion_comandos').update({ erro: String(e?.message ?? e).slice(0, 500), tentativas: (c.tentativas ?? 0) + 1 }).eq('id', c.id);
    }
  }
  return { feitos, erros };
}
