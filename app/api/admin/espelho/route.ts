import { NextResponse } from 'next/server';
import { Client } from '@notionhq/client';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { fetchDoNotion } from '@/lib/notionFetch';
import { consultarNoEspelho, filhosNoEspelho, idsDasBases, lerEstados, recalcularPost, rodarEspelho } from '@/lib/espelho';
import { supabaseAdmin } from '@/lib/supabase';
import { semTarefasDePost } from '@/lib/notion';
import { processarComandos } from '@/lib/comandos-notion';
import { limparCadeiasDuplicadas } from '@/lib/cadeias-duplicadas';
import { desligarNotion, voltarProNotion } from '@/lib/voltar-notion';
import { importarComentariosDoNotion } from '@/lib/importar-comentarios';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const notion = new Client({ auth: env.notion.token, fetch: fetchDoNotion as any });

async function todasNotion(args: any): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | undefined;
  do {
    const r: any = await notion.databases.query({ ...args, start_cursor: cursor, page_size: 100 });
    ids.push(...r.results.map((p: any) => p.id));
    cursor = r.has_more ? r.next_cursor ?? undefined : undefined;
  } while (cursor);
  return ids;
}

async function todasEspelho(args: any): Promise<string[] | null> {
  const ids: string[] = [];
  let cursor: string | undefined;
  do {
    const r: any = await consultarNoEspelho({ ...args, start_cursor: cursor, page_size: 100 }, true);
    if (!r) return null;
    ids.push(...r.results.map((p: any) => p.id));
    cursor = r.has_more ? r.next_cursor ?? undefined : undefined;
  } while (cursor);
  return ids;
}

/**
 * GET: situação da cópia. ?comparar=1 roda as consultas principais do portal
 * no Notion e na cópia e mostra as diferenças. POST {ligar: true|false} liga/desliga.
 */
export async function GET(req: Request) {
  const session = await getSession();
  if (!session || !env.auth.adminEmails.includes(session.email.trim().toLowerCase())) {
    return NextResponse.json({ error: 'sem permissão' }, { status: 403 });
  }
  const url = new URL(req.url);
  const sb = await supabaseAdmin();
  const [estados, nPosts, nTarefas] = await Promise.all([
    lerEstados(),
    sb.from('notion_espelho').select('id', { count: 'exact', head: true }).eq('base', 'posts'),
    sb.from('notion_espelho').select('id', { count: 'exact', head: true }).eq('base', 'tarefas'),
  ]);
  const out: any = { estados, copiados: { posts: nPosts.count, tarefas: nTarefas.count } };
  // ?blocos=<postId>,<postId>: compara o conteúdo (blocos de 1º nível e filhos) com o Notion.
  const blocos = url.searchParams.get('blocos');
  if (blocos) {
    out.blocos = {};
    for (const pid of blocos.split(',').filter(Boolean)) {
      const fila = [pid];
      let iguais = 0;
      const diferentes: string[] = [];
      while (fila.length && iguais + diferentes.length < 60) {
        const b = fila.shift()!;
        const e = await filhosNoEspelho({ block_id: b }, true);
        const n: any = await notion.blocks.children.list({ block_id: b, page_size: 100 });
        if (!e) {
          diferentes.push(`${b}: sem cópia`);
          continue;
        }
        const ie = e.results.map((x: any) => `${x.id}:${x.last_edited_time}`).join('|');
        const iN = n.results.map((x: any) => `${x.id}:${x.last_edited_time}`).join('|');
        if (ie === iN) iguais++;
        else diferentes.push(b);
        for (const x of n.results) if (x.has_children && !['child_page', 'child_database'].includes(x.type)) fila.push(x.id);
      }
      out.blocos[pid] = { iguais, diferentes };
    }
  }
  if (url.searchParams.get('comparar')) {
    const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    const d = (n: number) => new Date(Date.parse(`${hoje}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const P = env.notion.postagensDbId;
    const T = env.notion.tarefasDbId;
    const consultas: Record<string, any> = {
      'posts do período': { database_id: P, filter: { and: [{ property: env.notion.postProps.data, date: { on_or_after: d(-30) } }, { property: env.notion.postProps.data, date: { on_or_before: d(60) } }] }, sorts: [{ property: env.notion.postProps.data, direction: 'ascending' }] },
      'tarefas abertas (dashboard)': semTarefasDePost({ database_id: T, filter: { and: [{ property: 'Data Entrega', date: { on_or_after: d(-90) } }, { property: 'Data Entrega', date: { on_or_before: `${d(31)}T23:59:59-03:00` } }, ...['Concluído', 'Cancelado', 'Reprovado', 'Excluída'].map((s) => ({ property: env.notion.taskProps.status, status: { does_not_equal: s } }))] } }),
      'tarefas de arte abertas': semTarefasDePost({ database_id: T, filter: { and: [{ property: 'Tarefa', title: { contains: 'Arte' } }, ...['Concluído', 'Cancelado', 'Reprovado', 'Excluída'].map((s) => ({ property: env.notion.taskProps.status, status: { does_not_equal: s } }))] } }),
      'concluídas nos últimos 14 dias': semTarefasDePost({ database_id: T, filter: { and: [{ property: env.notion.taskProps.finalizada, date: { on_or_after: d(-14) } }, { property: 'Data Entrega', date: { on_or_after: d(-120) } }] } }),
    };
    for (const b of ['projetos', 'clientes', 'entregas', 'acessos', 'prestadores'] as const) {
      consultas[`banco ${b}`] = { database_id: idsDasBases()[b] };
    }
    const pid = url.searchParams.get('post');
    if (pid) consultas['tarefas de um post'] = semTarefasDePost({ database_id: T, filter: { property: env.notion.taskProps.post, relation: { contains: pid } } });
    out.comparacao = {};
    const so = url.searchParams.get('so');
    for (const [nome, args] of Object.entries(consultas)) {
      if (so && !nome.startsWith(so)) continue;
      const t0 = Date.now();
      const tb = Date.now();
      const b = await todasEspelho(args);
      const msEspelho = Date.now() - tb;
      const a = await todasNotion(args);
      if (!b) {
        out.comparacao[nome] = { notion: a.length, espelho: 'não respondeu', msEspelho };
        continue;
      }
      const sa = new Set(a);
      const sbb = new Set(b);
      const faltam = a.filter((x) => !sbb.has(x));
      const sobram = b.filter((x) => !sa.has(x));
      const ordemIgual = faltam.length === 0 && sobram.length === 0 && a.every((x, i) => x === b[i]);
      out.comparacao[nome] = { notion: a.length, espelho: b.length, faltam: faltam.slice(0, 10), sobram: sobram.slice(0, 10), ordemIgual, msNotion: Date.now() - t0 - msEspelho, msEspelho };
    }
  }
  return NextResponse.json(out);
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session || !env.auth.adminEmails.includes(session.email.trim().toLowerCase())) {
    return NextResponse.json({ error: 'sem permissão' }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const sb = await supabaseAdmin();
  if (typeof body?.ligar === 'boolean') {
    await sb.from('notion_espelho_estado').update({ ligado: body.ligar }).in('base', body.bases ?? ['posts', 'tarefas', 'projetos', 'clientes', 'entregas', 'acessos', 'prestadores']);
  }
  // {notion: 'estado' | 'desligar' | 'voltar'}: liga/desliga o Notion (ver lib/voltar-notion).
  if (body?.notion) {
    if (body.notion === 'desligar') await desligarNotion();
    const volta = body.notion === 'voltar' ? await voltarProNotion() : null;
    const { data } = await sb.from('notion_espelho_estado').select('notion_desligado').eq('base', 'posts').maybeSingle();
    const { count } = await sb.from('notion_espelho').select('id', { count: 'exact', head: true }).eq('dono_portal', true);
    return NextResponse.json({ desligado: !!data?.notion_desligado, mexidasNoPortal: count ?? 0, volta });
  }
  // {comentarios: 'importar', de, quantos}: traz os comentários dos posts do Notion pro portal.
  if (body?.comentarios === 'importar') {
    return NextResponse.json(await importarComentariosDoNotion(Number(body.de ?? 0), Math.min(Number(body.quantos ?? 100), 200)));
  }
  // {duplicadas: 'ver' | 'limpar'}: tarefas abertas de cadeias repetidas (ver lib/cadeias-duplicadas).
  // 'limpar' só quando a Luiza pede (botão no admin).
  if (body?.duplicadas) {
    return NextResponse.json({ duplicadas: await limparCadeiasDuplicadas(body.duplicadas === 'limpar', body.postId ?? null) });
  }
  if (body?.comandos) {
    return NextResponse.json({ comandos: await processarComandos() });
  }
  if (body?.regras !== undefined) {
    await sb.from('notion_espelho_estado').update({ regras: !!body.regras }).eq('base', 'posts');
  }
  if (body?.recalcular) {
    // Refaz etapa/tarefa liberada de todos os posts da cópia.
    const ids: string[] = [];
    let ultimo: string | null = null;
    for (;;) {
      let q = sb.from('notion_espelho').select('id').eq('base', 'posts').eq('arquivado', false).order('id').limit(1000);
      if (ultimo) q = q.gt('id', ultimo);
      const { data } = await q;
      ids.push(...(data ?? []).map((r: any) => r.id));
      if (!data || data.length < 1000) break;
      ultimo = data[data.length - 1].id;
    }
    for (let i = 0; i < ids.length; i += 8) await Promise.all(ids.slice(i, i + 8).map((id) => recalcularPost(id, true).catch(() => null)));
    return NextResponse.json({ recalculados: ids.length });
  }
  // Status do post pelas tarefas: { statusPosts: 'ver' } lista o que mudaria; 'corrigir' aplica.
  if (body?.statusPosts === 'ver' || body?.statusPosts === 'corrigir') {
    const { calcularEtapa, statusPeloAndamento, recalcularPost: recalc } = await import('@/lib/espelho');
    const { env } = await import('@/lib/env');
    const posts: any[] = [];
    let ult: string | null = null;
    for (;;) {
      let q = sb.from('notion_espelho').select('id,titulo,status,data_principal,pagina,rel_projeto').eq('base', 'posts').eq('arquivado', false).order('id').limit(500);
      if (ult) q = q.gt('id', ult);
      const { data } = await q;
      posts.push(...(data ?? []));
      if (!data || data.length < 500) break;
      ult = data[data.length - 1].id;
    }
    const lista: any[] = [];
    for (let i = 0; i < posts.length; i += 50) {
      const lote = posts.slice(i, i + 50);
      const { data: ts } = await sb.from('notion_espelho').select('rel_post,pagina').eq('base', 'tarefas').eq('arquivado', false).in('rel_post', lote.map((p) => p.id));
      for (const p of lote) {
        const tarefas = (ts ?? []).filter((t: any) => t.rel_post === p.id).map((t: any) => t.pagina);
        if (!tarefas.length) continue;
        const { liberada } = calcularEtapa(tarefas);
        const etapa = liberada ? ((liberada.properties?.['Tarefa']?.title ?? []) as any[]).map((r) => r.plain_text ?? r.text?.content ?? '').join('').trim() : null;
        const atual = p.pagina?.properties?.[env.notion.postProps.status]?.status?.name ?? p.status ?? '';
        const novo = statusPeloAndamento(atual, etapa, String(p.data_principal ?? ''));
        if (novo && novo !== atual) lista.push({ id: p.id, titulo: p.titulo, data: p.data_principal, projeto: p.rel_projeto, de: atual, para: novo, etapa: etapa ?? '(nada aberto)' });
      }
    }
    if (body.statusPosts === 'corrigir') {
      for (let i = 0; i < lista.length; i += 8) await Promise.all(lista.slice(i, i + 8).map((x) => recalc(x.id, true).catch(() => null)));
    }
    return NextResponse.json({ total: lista.length, lista });
  }
  // Voice colado dentro do roteiro: { voiceNoRoteiro: 'ver' | 'corrigir', ids?: string[] }.
  // Tira o "Texto para gravação…" do roteiro; o voice só vai pra caixa se ela estiver vazia
  // (não apaga o que a cliente já editou lá).
  if (body?.voiceNoRoteiro === 'ver' || body?.voiceNoRoteiro === 'corrigir') {
    const { aplicarTextoNaPagina } = await import('@/lib/producao-notion');
    const { lerTextoDeGravacao } = await import('@/lib/notion');
    const ids: string[] = Array.isArray(body.ids) ? body.ids : [];
    const out: any[] = [];
    for (const pid of ids) {
      const { data: cp } = await sb.from('conteudo_posts').select('roteiro,formato').eq('id', `lud_${pid.replace(/-/g, '')}`).maybeSingle();
      const roteiro = String(cp?.roteiro ?? '');
      const m = roteiro.match(/\n\s*\**\s*texto (para|pra) grava[çc][ãa]o( de voice ?over)?\s*\**\s*:?\s*\**\s*\n?/i);
      const caixa = await lerTextoDeGravacao(pid).catch(() => null);
      const item: any = { pid, temRoteiro: !!roteiro, separa: !!m, caixaComTexto: !!caixa };
      if (m && m.index !== undefined && body.voiceNoRoteiro === 'corrigir') {
        const copy = roteiro.slice(0, m.index).trim();
        const voice = roteiro.slice(m.index + m[0].length).trim();
        const campos: any = { copy };
        if (!caixa && voice) campos.voice = voice;
        item.r = await aplicarTextoNaPagina(pid, campos, cp?.formato ?? null).catch((e: any) => ({ erro: e?.message }));
        await sb.from('conteudo_posts').update({ roteiro: copy }).eq('id', `lud_${pid.replace(/-/g, '')}`);
      }
      out.push(item);
    }
    return NextResponse.json({ out });
  }
  if (body?.rodar) {
    return NextResponse.json(await rodarEspelho(Math.min(Number(body.segundos) || 50, 270), true));
  }
  return NextResponse.json({ ok: true, estados: await lerEstados() });
}
