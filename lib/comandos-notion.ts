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
 *  - 'nota' {texto}: nota interna no post;
 *  - 'texto' {ideia, porque, info, mat, refs, briefing, copy, voice, legenda}: escreve nas
 *    seções da página do post (campo ausente não mexe; texto vazio apaga a seção).
 */
import { supabaseSemCache as supabaseAdmin } from './supabase';
import { gravarDireto, idsDasBases, notionDesligado, recalcularPost } from './espelho';
import { env } from './env';
import { comentarPost, invalidarDadosDoDia, notionCliente, solicitarAlteracaoDoPost } from './notion';
import { aplicarTextoNaPagina, CAMPOS_DE_TEXTO } from './producao-notion';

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

// Formato do post é relação: id da página do Formato → nome.
const NOME_DO_FORMATO: Record<string, string> = {
  '182d04d23b4a80f2955bfde5c08dffae': 'Reels',
  '182d04d23b4a805ab410ecd5b89e24ae': 'Carrossel',
  '182d04d23b4a8040af07dae6684ffe1d': 'Simples',
};

// Nomes que o artefato pode escrever de outro jeito → nome real na base.
const APELIDOS: Record<string, string> = { Editoria: 'Editorias', Titulo: 'Título', 'O que precisamos de você': 'O que precisamos de você ' };

/** Acerta o nome das propriedades: apelido, espaço sobrando ou faltando no fim, maiúscula. */
function normalizarNomes(modelo: Record<string, any>, props: Record<string, any>): Record<string, any> {
  const porChave = new Map<string, string>();
  for (const k of Object.keys(modelo)) porChave.set(k.trim().toLowerCase(), k);
  const acerta = (nome: string) => {
    if (modelo[nome]) return nome;
    const a = APELIDOS[nome.trim()];
    if (a && modelo[a]) return a;
    return porChave.get(nome.trim().toLowerCase()) ?? nome;
  };
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(props)) {
    const d = k.match(/^date:(.+):(start|end|is_datetime)$/);
    out[d ? `date:${acerta(d[1])}:${d[2]}` : acerta(k)] = v;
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
  let mudouAlgo = false;
  for (const c of data ?? []) {
    let ignoradas: string[] = [];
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
      } else if (c.tipo === 'texto') {
        // Texto das seções da página (a página é o post): na hora, sem limite de dias.
        const { data: pg } = await sb.from('notion_espelho').select('pagina,base').eq('id', c.pagina_id).maybeSingle();
        if (!pg || pg.base !== 'posts') throw new Error('post não está na cópia');
        const p = c.propriedades ?? {};
        const campos: Record<string, string | null> = {};
        for (const k of CAMPOS_DE_TEXTO) if (k in p) campos[k] = p[k] == null ? '' : String(p[k]);
        if (!Object.keys(campos).length) throw new Error('texto sem nenhum campo conhecido (' + CAMPOS_DE_TEXTO.join(', ') + ')');
        // Formato é relação: o id diz se é Reels (pra escolher "Roteiro do Reel" se precisar criar a seção).
        const idFormato = String(pg.pagina?.properties?.['Formato']?.relation?.[0]?.id ?? '').replace(/-/g, '');
        const formato = (typeof p.formato === 'string' && p.formato) || NOME_DO_FORMATO[idFormato] || null;
        const r = await aplicarTextoNaPagina(c.pagina_id, campos, formato);
        await recalcularPost(c.pagina_id, true).catch(() => null);
        mudouAlgo = true;
        if (r.sem_lugar.length) throw new Error('sem lugar na página pra: ' + r.sem_lugar.join(', ') + (r.escritos.length ? ' (escritos: ' + r.escritos.join(', ') + ')' : ''));
      } else if (c.tipo === 'atualizar') {
        const { data: pg } = await sb.from('notion_espelho').select('pagina,base').eq('id', c.pagina_id).maybeSingle();
        if (!pg) throw new Error('página não está na cópia');
        // Modelo: propriedades da base (a página pode não ter todas) + as da própria página.
        const base = (pg as any).base ?? c.base ?? 'posts';
        modelos[base] = modelos[base] ?? (await modeloDaBase(base));
        const modelo = { ...modelos[base], ...(pg.pagina?.properties ?? {}) };
        const pedidas = normalizarNomes(modelo, c.propriedades ?? {});
        const props = traduzirPropriedades(modelo, pedidas);
        if (Object.keys(props).length) await notionCliente.pages.update({ page_id: c.pagina_id, properties: props } as any);
        ignoradas = Object.keys(pedidas).filter((k) => !/^date:.+:is_datetime$/.test(k) && !props[k] && !props[k.replace(/^date:(.+):(start|end)$/, '$1')]);
      } else {
        const base = c.base as 'posts' | 'tarefas';
        modelos[base] = modelos[base] ?? (await modeloDaBase(base));
        const props = traduzirPropriedades(modelos[base], normalizarNomes(modelos[base], c.propriedades ?? {}));
        // O Notion escolhe o próprio id; a cópia usa o que o artefato já guardou.
        const criada: any = await notionCliente.pages.create({ parent: { database_id: idsDasBases()[base] }, properties: props, ...(desligado ? { __id: c.pagina_id } : {}) } as any);
        if (base === 'posts' && desligado) {
          // Post novo do artefato: página com o modelo do Formato e as tarefas de pauta pela régua.
          const postId = criada?.id ?? c.pagina_id;
          const { modeloDaPaginaDoPost, criarTarefasDaPauta } = await import('./espelho-escrita');
          const { data: jaTem } = await sb.from('notion_blocos').select('pai_id').eq('pai_id', postId).limit(1);
          if (!jaTem?.length) {
            const idFormato = String(props['Formato']?.relation?.[0]?.id ?? '').replace(/-/g, '');
            const formato = NOME_DO_FORMATO[idFormato] ?? (typeof c.propriedades?.formato === 'string' ? c.propriedades.formato : null);
            await notionCliente.blocks.children.append({ block_id: postId, children: modeloDaPaginaDoPost(formato) } as any);
          }
          await criarTarefasDaPauta(postId, env.notion.taskProps.post, (b: any, pg: any) => gravarDireto(b, pg));
          await recalcularPost(postId, true).catch(() => null);
          mudouAlgo = true;
        }
      }
      // Feito; se alguma propriedade não existe na base, fica anotado (o resto foi aplicado).
      const aviso = ignoradas.length ? 'aplicado, mas ignorei (não existe na base): ' + ignoradas.join(', ') : null;
      await sb.from('notion_comandos').update({ feito_em: new Date().toISOString(), erro: aviso }).eq('id', c.id);
      feitos++;
    } catch (e: any) {
      erros++;
      // Texto que achou só parte do lugar não volta a ser aplicado (já escreveu o resto).
      const tentativas = c.tipo === 'texto' && /^sem lugar/.test(String(e?.message)) ? 5 : (c.tentativas ?? 0) + 1;
      await sb.from('notion_comandos').update({ erro: String(e?.message ?? e).slice(0, 500), tentativas }).eq('id', c.id);
    }
  }
  if (mudouAlgo || feitos) {
    // Mesma limpeza do botão Atualizar: as telas releem o texto novo.
    try {
      invalidarDadosDoDia();
    } catch {}
  }
  return { feitos, erros };
}
