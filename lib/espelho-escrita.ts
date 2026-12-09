/**
 * Gravação direto na cópia (sem Notion).
 *
 * Quando o Notion for desligado ("notion_desligado" no estado da cópia), o que o portal
 * gravaria no Notion (pages.update/create, blocos) passa a ser aplicado aqui, na página
 * guardada no Supabase, no mesmo formato que o Notion devolveria. Assim todas as telas e
 * funções que já existem continuam iguais.
 *
 * Só vale pras páginas que estão na cópia (posts de agosto/2026 pra frente, tarefas
 * deles e os bancos pequenos). O resto continua indo pro Notion, que fica de arquivo.
 */
import { randomUUID } from 'crypto';
import { supabaseSemCache as supabaseAdmin } from './supabase';
import { baseDoBanco } from './espelho';

// ---------------------------------------------------------------------------
// Conversões: formato de gravação (pedido) → formato de leitura (resposta)
// ---------------------------------------------------------------------------

const ANOTACOES = { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: 'default' };

export function textoRico(itens: any[] | undefined): any[] {
  return (itens ?? []).map((r: any) => {
    if (r?.type === 'mention' || r?.mention) {
      return { type: 'mention', mention: r.mention, annotations: { ...ANOTACOES, ...(r.annotations ?? {}) }, plain_text: r.plain_text ?? '', href: r.href ?? null };
    }
    const content = r?.text?.content ?? r?.plain_text ?? '';
    const link = r?.text?.link ?? null;
    return {
      type: 'text',
      text: { content, link },
      annotations: { ...ANOTACOES, ...(r?.annotations ?? {}) },
      plain_text: content,
      href: link?.url ?? null,
    };
  });
}

/** Nome das pessoas (id → nome/foto), lido das próprias páginas da cópia. */
let pessoasMem: { ts: number; mapa: Map<string, any> } = { ts: 0, mapa: new Map() };
async function pessoas(): Promise<Map<string, any>> {
  if (Date.now() - pessoasMem.ts < 10 * 60_000 && pessoasMem.mapa.size) return pessoasMem.mapa;
  const sb = await supabaseAdmin();
  const { data } = await sb
    .from('notion_espelho')
    .select('pagina')
    .eq('base', 'tarefas')
    .neq('pessoa_ids', '{}')
    .order('editado', { ascending: false })
    .limit(800);
  const mapa = new Map<string, any>();
  for (const r of data ?? []) for (const u of r.pagina?.properties?.['Pessoa']?.people ?? []) if (u?.id && u.name) mapa.set(u.id, u);
  pessoasMem = { ts: Date.now(), mapa };
  return mapa;
}

/** Aplica as propriedades de um pages.update/create na página guardada. */
export async function aplicarPropriedades(pagina: any, props: Record<string, any>): Promise<void> {
  pagina.properties = pagina.properties ?? {};
  const gente = await pessoas();
  for (const [nome, v] of Object.entries(props ?? {})) {
    const atual = pagina.properties[nome] ?? {};
    const id = atual.id ?? nome;
    if (v == null) continue;
    if ('status' in v) {
      pagina.properties[nome] = { id, type: 'status', status: v.status ? { ...(atual.status?.name === v.status.name ? atual.status : {}), name: v.status.name } : null };
    } else if ('select' in v) {
      pagina.properties[nome] = { id, type: 'select', select: v.select ? { ...(atual.select?.name === v.select.name ? atual.select : {}), name: v.select.name } : null };
    } else if ('multi_select' in v) {
      pagina.properties[nome] = { id, type: 'multi_select', multi_select: (v.multi_select ?? []).map((o: any) => ({ name: o.name })) };
    } else if ('date' in v) {
      pagina.properties[nome] = { id, type: 'date', date: v.date ? { start: v.date.start, end: v.date.end ?? null, time_zone: v.date.time_zone ?? null } : null };
    } else if ('rich_text' in v) {
      pagina.properties[nome] = { id, type: 'rich_text', rich_text: textoRico(v.rich_text) };
    } else if ('title' in v) {
      pagina.properties[nome] = { id: 'title', type: 'title', title: textoRico(v.title) };
    } else if ('relation' in v) {
      pagina.properties[nome] = { id, type: 'relation', relation: (v.relation ?? []).map((r: any) => ({ id: r.id })), has_more: false };
    } else if ('people' in v) {
      pagina.properties[nome] = { id, type: 'people', people: (v.people ?? []).map((u: any) => gente.get(u.id) ?? { object: 'user', id: u.id }) };
    } else if ('checkbox' in v) {
      pagina.properties[nome] = { id, type: 'checkbox', checkbox: !!v.checkbox };
    } else if ('number' in v) {
      pagina.properties[nome] = { id, type: 'number', number: v.number };
    } else if ('url' in v) {
      pagina.properties[nome] = { id, type: 'url', url: v.url };
    } else if ('email' in v) {
      pagina.properties[nome] = { id, type: 'email', email: v.email };
    } else if ('phone_number' in v) {
      pagina.properties[nome] = { id, type: 'phone_number', phone_number: v.phone_number };
    } else if ('files' in v) {
      pagina.properties[nome] = { id, type: 'files', files: v.files ?? [] };
    } else {
      throw new Error(`tipo de propriedade não suportado na cópia: ${nome}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Páginas
// ---------------------------------------------------------------------------

const agoraIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, '.000Z');

export async function lerPagina(id: string): Promise<{ base: string; pagina: any } | null> {
  const sb = await supabaseAdmin();
  const { data } = await sb.from('notion_espelho').select('base,pagina').eq('id', id).maybeSingle();
  return data ?? null;
}

/** pages.update na cópia. null = página não está na cópia (vai pro Notion). */
export async function atualizarPaginaNaCopia(args: any, gravar: (base: any, pg: any) => Promise<void>): Promise<any | null> {
  const achada = await lerPagina(args.page_id);
  if (!achada) return null;
  const pg = achada.pagina;
  if (args.properties) await aplicarPropriedades(pg, args.properties);
  if ('archived' in args) pg.archived = !!args.archived;
  if ('in_trash' in args) pg.in_trash = !!args.in_trash;
  if (args.icon !== undefined) pg.icon = args.icon;
  if (args.cover !== undefined) pg.cover = args.cover;
  pg.last_edited_time = agoraIso();
  await gravar(achada.base, pg);
  return pg;
}

/** pages.create na cópia (só nos bancos que estão nela). null = não é banco da cópia. */
export async function criarPaginaNaCopia(args: any, gravar: (base: any, pg: any) => Promise<void>): Promise<any | null> {
  const dbId = args?.parent?.database_id;
  const base = baseDoBanco(dbId);
  if (!base) return null;
  // `__id`: id já escolhido por quem pediu (artefato Produção de pauta, via notion_comandos).
  const id = typeof args.__id === 'string' && /^[0-9a-f-]{36}$/i.test(args.__id) ? args.__id.toLowerCase() : randomUUID();
  const agora = agoraIso();
  const pg: any = {
    object: 'page',
    id,
    created_time: agora,
    last_edited_time: agora,
    archived: false,
    in_trash: false,
    icon: args.icon ?? null,
    cover: args.cover ?? null,
    url: `https://www.notion.so/${id.replace(/-/g, '')}`,
    parent: { type: 'database_id', database_id: dbId },
    properties: {},
  };
  await aplicarPropriedades(pg, args.properties ?? {});
  await gravar(base, pg);
  if (Array.isArray(args.children) && args.children.length) await anexarBlocos(id, args.children, id);
  return pg;
}

// ---------------------------------------------------------------------------
// Blocos (conteúdo da página)
// ---------------------------------------------------------------------------

/** Converte um bloco do pedido no formato de resposta; devolve também os filhos dele. */
function blocoDeResposta(b: any, paiId: string, paginaId: string): { bloco: any; filhos: any[] } {
  const tipo = b.type ?? Object.keys(b).find((k) => k !== 'object');
  const conteudo = { ...(b[tipo] ?? {}) };
  const filhos = Array.isArray(conteudo.children) ? conteudo.children : Array.isArray(b.children) ? b.children : [];
  delete conteudo.children;
  if (Array.isArray(conteudo.rich_text)) conteudo.rich_text = textoRico(conteudo.rich_text);
  if (Array.isArray(conteudo.caption)) conteudo.caption = textoRico(conteudo.caption);
  if (tipo === 'to_do') conteudo.checked = !!conteudo.checked;
  if (['paragraph', 'heading_1', 'heading_2', 'heading_3', 'bulleted_list_item', 'numbered_list_item', 'to_do', 'toggle', 'quote', 'callout'].includes(tipo) && !conteudo.color) conteudo.color = 'default';
  const agora = agoraIso();
  const bloco = {
    object: 'block',
    id: randomUUID(),
    parent: paiId === paginaId ? { type: 'page_id', page_id: paginaId } : { type: 'block_id', block_id: paiId },
    created_time: agora,
    last_edited_time: agora,
    has_children: filhos.length > 0,
    archived: false,
    in_trash: false,
    type: tipo,
    [tipo]: conteudo,
  };
  return { bloco, filhos };
}

/** Linha de filhos de um pai (cria vazia se não existe). */
async function filhosDe(paiId: string): Promise<{ pagina_id: string; filhos: any[] } | null> {
  const sb = await supabaseAdmin();
  const { data } = await sb.from('notion_blocos').select('pagina_id,filhos').eq('pai_id', paiId).maybeSingle();
  return data ?? null;
}

async function salvarFilhos(paiId: string, paginaId: string, filhos: any[]) {
  const sb = await supabaseAdmin();
  await sb.from('notion_espelho').update({ dono_portal: true }).eq('id', paginaId);
  const { error } = await sb.from('notion_blocos').upsert({ pai_id: paiId, pagina_id: paginaId, filhos, atualizado_em: new Date().toISOString() }, { onConflict: 'pai_id' });
  if (error) throw new Error(`blocos: ${error.message}`);
}

/** blocks.children.append na cópia. Devolve os blocos criados (1º nível). */
export async function anexarBlocos(paiId: string, novos: any[], paginaIdConhecida?: string, depoisDe?: string): Promise<any[]> {
  const sb = await supabaseAdmin();
  let paginaId = paginaIdConhecida ?? null;
  const linha = await filhosDe(paiId);
  if (!paginaId) paginaId = linha?.pagina_id ?? null;
  if (!paginaId) {
    const { data } = await sb.from('notion_espelho').select('id').eq('id', paiId).maybeSingle();
    paginaId = data?.id ?? null;
  }
  if (!paginaId) {
    const { data } = await sb.from('notion_blocos').select('pagina_id').filter('filhos', 'cs', JSON.stringify([{ id: paiId }])).limit(1);
    paginaId = data?.[0]?.pagina_id ?? null;
  }
  if (!paginaId) throw new Error('bloco fora da cópia');
  const atuais = linha?.filhos ?? [];
  const criados: any[] = [];
  for (const b of novos) {
    const { bloco, filhos } = blocoDeResposta(b, paiId, paginaId);
    criados.push(bloco);
    if (filhos.length) await anexarBlocos(bloco.id, filhos, paginaId);
  }
  let lista: any[];
  if (depoisDe) {
    const i = atuais.findIndex((x: any) => x.id === depoisDe);
    lista = i < 0 ? [...atuais, ...criados] : [...atuais.slice(0, i + 1), ...criados, ...atuais.slice(i + 1)];
  } else lista = [...atuais, ...criados];
  await salvarFilhos(paiId, paginaId, lista);
  // O pai passa a ter filhos (se for um bloco).
  if (!linha && paiId !== paginaId) await marcarTemFilhos(paiId, true);
  await sb.from('notion_espelho').update({ conteudo_em: new Date().toISOString(), dono_portal: true }).eq('id', paginaId);
  return criados;
}

async function marcarTemFilhos(blocoId: string, tem: boolean) {
  const sb = await supabaseAdmin();
  const { data } = await sb.from('notion_blocos').select('pai_id,pagina_id,filhos').filter('filhos', 'cs', JSON.stringify([{ id: blocoId }])).limit(1);
  const linha = data?.[0];
  if (!linha) return;
  const filhos = linha.filhos.map((x: any) => (x.id === blocoId ? { ...x, has_children: tem } : x));
  await salvarFilhos(linha.pai_id, linha.pagina_id, filhos);
}

/** blocks.update na cópia. */
export async function atualizarBloco(args: any): Promise<any | null> {
  const sb = await supabaseAdmin();
  const { data } = await sb.from('notion_blocos').select('pai_id,pagina_id,filhos').filter('filhos', 'cs', JSON.stringify([{ id: args.block_id }])).limit(1);
  const linha = data?.[0];
  if (!linha) return null;
  let novo: any = null;
  const filhos = linha.filhos.map((x: any) => {
    if (x.id !== args.block_id) return x;
    novo = { ...x, last_edited_time: agoraIso() };
    if (args.archived || args.in_trash) novo.archived = true;
    const tipo = x.type;
    if (args[tipo]) {
      const c = { ...x[tipo], ...args[tipo] };
      if (Array.isArray(args[tipo].rich_text)) c.rich_text = textoRico(args[tipo].rich_text);
      if (Array.isArray(args[tipo].caption)) c.caption = textoRico(args[tipo].caption);
      novo[tipo] = c;
    }
    return novo;
  });
  await salvarFilhos(linha.pai_id, linha.pagina_id, filhos.filter((x: any) => !x.archived));
  return novo;
}

/** blocks.delete na cópia (tira da lista do pai e apaga os filhos dele). */
export async function apagarBloco(blocoId: string): Promise<any | null> {
  const sb = await supabaseAdmin();
  const { data } = await sb.from('notion_blocos').select('pai_id,pagina_id,filhos').filter('filhos', 'cs', JSON.stringify([{ id: blocoId }])).limit(1);
  const linha = data?.[0];
  if (!linha) return null;
  const alvo = linha.filhos.find((x: any) => x.id === blocoId);
  await salvarFilhos(linha.pai_id, linha.pagina_id, linha.filhos.filter((x: any) => x.id !== blocoId));
  // Apaga a árvore de baixo dele.
  let fila = [blocoId];
  while (fila.length) {
    const id = fila.shift()!;
    const { data: sub } = await sb.from('notion_blocos').select('filhos').eq('pai_id', id).maybeSingle();
    for (const f of sub?.filhos ?? []) if (f.has_children) fila.push(f.id);
    await sb.from('notion_blocos').delete().eq('pai_id', id);
  }
  return alvo ? { ...alvo, archived: true, in_trash: true } : null;
}

// ---------------------------------------------------------------------------
// "Produzir post" (o que a automação do Notion fazia): quando o "Botão Produzir Post"
// é concluído, cria a cadeia de produção do post. A lista de tarefas, responsáveis e
// ligações (Mãe, Entregas, Serviço…) é copiada do post mais recente do mesmo projeto;
// os prazos seguem a régua da Lud. (docs/PROCESSO-NO-PORTAL.md).
// ---------------------------------------------------------------------------

const iso = (d: Date) => d.toISOString().slice(0, 10);
function somarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
}
function segundaDa(dia: string): string {
  const d = new Date(`${dia}T12:00:00Z`);
  return somarDias(dia, -((d.getUTCDay() + 6) % 7));
}
function diaDoMesAntes(dia: string, mesesAntes: number, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - mesesAntes, n, 12)));
}
const hojeSp = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

/** Prazo de cada tarefa pela régua (null = usa a mesma distância do post de origem). */
export function prazoPelaRegua(titulo: string, D: string): string | null {
  const S = segundaDa(D);
  const bc = diaDoMesAntes(D, 2, 28);
  const t = titulo.trim();
  const tabela: Record<string, string> = {
    'Envio de Conteúdos Prévios': diaDoMesAntes(D, 2, 20),
    'Briefing & Copy': bc,
    'Aprovação | Briefing & Copy': somarDias(bc, 1),
    'Solicitação Produção': somarDias(bc, 2),
    'Materiais para Produção': somarDias(S, -22),
    'Aprovação | Materiais para Produção': somarDias(S, -21),
    Arte: somarDias(S, -14),
    'Aprovação | Arte': somarDias(S, -13),
    'Aprovação | Geral': somarDias(S, -13),
    'Enviar Post Aprovação': somarDias(S, -11),
    'Aprovação | Post': somarDias(S, -7),
    Programar: somarDias(S, -3),
    'Conferir Postagem': D,
  };
  return tabela[t] ?? null;
}

const COPIAR = ['Projeto', 'Entregas', 'Serviço', 'Área', 'Empresa', 'Time', 'CRM', 'Pessoa', 'tipo original', 'Ordem'];

export async function criarCadeiaDeProducao(postId: string, propPost: string, gravar: (base: any, pg: any) => Promise<void>): Promise<number> {
  const sb = await supabaseAdmin();
  const { data: post } = await sb.from('notion_espelho').select('pagina,rel_projeto,data_principal').eq('id', postId).maybeSingle();
  if (!post?.data_principal) return 0;
  const { data: atuais } = await sb.from('notion_espelho').select('pagina').eq('base', 'tarefas').eq('rel_post', postId).eq('arquivado', false);
  const ordemNum = (pg: any) => Number(pg.properties?.['Ordem']?.select?.name ?? 0);
  if ((atuais ?? []).some((r: any) => ordemNum(r.pagina) >= 10)) return 0; // já está em produção

  // Post de origem: o mais recente do mesmo projeto que já tem a cadeia.
  // Posts do projeto que já têm "Conferir Postagem" (cadeia completa), do mais recente pro mais antigo.
  const { data: comCadeia } = await sb
    .from('notion_espelho')
    .select('rel_post,data_principal')
    .eq('base', 'tarefas')
    .eq('rel_projeto', post.rel_projeto)
    .eq('titulo', 'Conferir Postagem')
    .eq('arquivado', false)
    .not('rel_post', 'is', null)
    .order('data_principal', { ascending: false })
    .limit(10);
  const candidatos = (comCadeia ?? []).map((r: any) => ({ id: r.rel_post, data_principal: r.data_principal })).filter((c: any) => c.id !== postId);
  let origem: { post: any; tarefas: any[] } | null = null;
  for (const c of candidatos ?? []) {
    const { data: ts } = await sb.from('notion_espelho').select('pagina').eq('base', 'tarefas').eq('rel_post', c.id).eq('arquivado', false);
    const cadeia = (ts ?? []).map((r: any) => r.pagina).filter((t: any) => ordemNum(t) >= 10 || t.properties?.['tipo original']?.select?.name === 'POST');
    if (cadeia.filter((t: any) => ordemNum(t) >= 10).length >= 5) {
      origem = { post: c, tarefas: cadeia };
      break;
    }
  }
  if (!origem) throw new Error('Não achei um post do mesmo projeto pra copiar a cadeia de tarefas.');

  // Só a versão original de cada etapa (sem as alterações e reaprovações).
  const modelo = origem.tarefas.filter((t: any) => ['01', undefined, null].includes(t.properties?.['Ordem (1)']?.select?.name));
  const D = String(post.data_principal).slice(0, 10);
  const Do = String(origem.post.data_principal).slice(0, 10);
  const tituloPost = (post.pagina.properties && Object.values(post.pagina.properties).find((p: any) => p?.type === 'title')) as any;
  const nomePost = (tituloPost?.title ?? []).map((r: any) => r.plain_text).join('');
  const hoje = hojeSp();
  const novoId = new Map<string, string>();
  const criadas: any[] = [];
  for (const t of modelo) {
    const ehMae = t.properties?.['tipo original']?.select?.name === 'POST';
    const titulo = ehMae ? `Post ${nomePost}` : (t.properties?.['Tarefa']?.title ?? []).map((r: any) => r.plain_text).join('');
    const dataOrigem = t.properties?.['Data Entrega']?.date?.start?.slice(0, 10) ?? null;
    let prazo = ehMae ? D : prazoPelaRegua(titulo, D);
    if (!prazo && dataOrigem) prazo = somarDias(D, Math.round((Date.parse(dataOrigem) - Date.parse(Do)) / 86_400_000));
    if (prazo && prazo < hoje) prazo = hoje; // régua já passou: vence hoje
    const id = randomUUID();
    novoId.set(t.id, id);
    const agora = agoraIso();
    const pg: any = {
      object: 'page',
      id,
      created_time: agora,
      last_edited_time: agora,
      archived: false,
      in_trash: false,
      icon: t.icon ?? null,
      cover: null,
      url: `https://www.notion.so/${id.replace(/-/g, '')}`,
      parent: t.parent,
      properties: {},
    };
    for (const k of COPIAR) if (t.properties?.[k]) pg.properties[k] = JSON.parse(JSON.stringify(t.properties[k]));
    pg.properties['Tarefa'] = { id: 'title', type: 'title', title: textoRico([{ text: { content: titulo } }]) };
    pg.properties[propPost] = { id: t.properties?.[propPost]?.id ?? 'post', type: 'relation', relation: [{ id: postId }], has_more: false };
    pg.properties['Status'] = { id: t.properties?.['Status']?.id ?? 'status', type: 'status', status: { name: 'Iniciar' } };
    if (!ehMae) pg.properties['Ordem (1)'] = { id: t.properties?.['Ordem (1)']?.id ?? 'o1', type: 'select', select: { name: '01' } };
    pg.properties['Data Entrega'] = { id: t.properties?.['Data Entrega']?.id ?? 'de', type: 'date', date: prazo ? { start: prazo, end: null, time_zone: null } : null };
    pg.properties['Data Inicial'] = { id: t.properties?.['Data Inicial']?.id ?? 'di', type: 'date', date: prazo ? { start: prazo, end: null, time_zone: null } : null };
    criadas.push({ origem: t, pg });
  }
  // Mãe: liga do mesmo jeito que no post de origem.
  for (const { origem: t, pg } of criadas) {
    const mae = t.properties?.['Mãe']?.relation?.[0]?.id;
    const nova = mae ? novoId.get(mae) : null;
    pg.properties['Mãe'] = { id: t.properties?.['Mãe']?.id ?? 'mae', type: 'relation', relation: nova ? [{ id: nova }] : [], has_more: false };
  }
  for (const { pg } of criadas) await gravar('tarefas', pg);
  return criadas.length;
}
