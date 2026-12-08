import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { gravarDireto, filhosNoEspelho } from '@/lib/espelho';
import { anexarBlocos, apagarBloco, atualizarBloco, atualizarPaginaNaCopia, criarPaginaNaCopia, lerPagina } from '@/lib/espelho-escrita';
import { supabaseSemCache } from '@/lib/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * Teste da gravação na cópia SEM tocar no Notion: cria um post de mentira só na cópia,
 * conclui o "Botão Produzir Post", mexe no conteúdo e confere. Depois apaga tudo.
 * POST { projetoId }
 */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session || !env.auth.adminEmails.includes(session.email.trim().toLowerCase())) {
    return NextResponse.json({ error: 'sem permissão' }, { status: 403 });
  }
  const { projetoId } = await req.json().catch(() => ({}));
  const sb = await supabaseSemCache();
  const log: any = {};
  const criados: string[] = [];
  try {
    const post = await criarPaginaNaCopia(
      {
        parent: { database_id: env.notion.postagensDbId },
        properties: {
          'Título': { title: [{ text: { content: 'TESTE DA CÓPIA (apagar)' } }] },
          [env.notion.postProps.data]: { date: { start: '2027-03-10' } },
          [env.notion.postProps.projeto]: { relation: [{ id: projetoId }] },
        },
      },
      gravarDireto,
    );
    criados.push(post.id);
    log.post = post.id;
    const botao = await criarPaginaNaCopia(
      {
        parent: { database_id: env.notion.tarefasDbId },
        properties: {
          Tarefa: { title: [{ text: { content: 'Botão Produzir Post' } }] },
          [env.notion.taskProps.status]: { status: { name: 'Iniciar' } },
          Ordem: { select: { name: '04' } },
          [env.notion.taskProps.post]: { relation: [{ id: post.id }] },
          Projeto: { relation: [{ id: projetoId }] },
          'Data Entrega': { date: { start: '2027-01-16' } },
        },
      },
      gravarDireto,
    );
    criados.push(botao.id);
    await atualizarPaginaNaCopia({ page_id: botao.id, properties: { [env.notion.taskProps.status]: { status: { name: 'Concluído' } }, [env.notion.taskProps.finalizada]: { date: { start: new Date().toISOString() } } } }, gravarDireto);
    const { data: ts } = await sb.from('notion_espelho').select('id,pagina').eq('base', 'tarefas').eq('rel_post', post.id);
    for (const r of ts ?? []) criados.push(r.id);
    log.tarefas = (ts ?? [])
      .map((r: any) => ({
        t: (r.pagina.properties.Tarefa?.title ?? []).map((x: any) => x.plain_text).join(''),
        o: `${r.pagina.properties.Ordem?.select?.name ?? ''}.${r.pagina.properties['Ordem (1)']?.select?.name ?? ''}`,
        prazo: r.pagina.properties['Data Entrega']?.date?.start,
        pessoa: (r.pagina.properties.Pessoa?.people ?? []).map((u: any) => u.name).join(','),
        pronto: r.pagina.properties[env.notion.taskProps.pronto]?.formula?.boolean,
        status: r.pagina.properties.Status?.status?.name,
      }))
      .sort((a: any, b: any) => a.o.localeCompare(b.o));
    log.etapa = (await lerPagina(post.id))?.pagina?.properties?.['Status Geral']?.formula?.string;
    // Conteúdo
    const b = await anexarBlocos(post.id, [
      { type: 'heading_3', heading_3: { rich_text: [{ text: { content: 'Briefing' } }] } },
      { type: 'paragraph', paragraph: { rich_text: [{ text: { content: 'texto 1' } }] } },
      { type: 'toggle', toggle: { rich_text: [{ text: { content: 'toggle' } }], children: [{ type: 'paragraph', paragraph: { rich_text: [{ text: { content: 'dentro' } }] } }] } },
    ]);
    await atualizarBloco({ block_id: b[1].id, paragraph: { rich_text: [{ text: { content: 'texto 1 editado' } }] } });
    await apagarBloco(b[0].id);
    const l1 = await filhosNoEspelho({ block_id: post.id }, true);
    const l2 = await filhosNoEspelho({ block_id: b[2].id }, true);
    log.conteudo = {
      raiz: (l1?.results ?? []).map((x: any) => `${x.type}:${(x[x.type]?.rich_text ?? []).map((r: any) => r.plain_text).join('')}:${x.has_children}`),
      dentroDoToggle: (l2?.results ?? []).map((x: any) => (x[x.type]?.rich_text ?? []).map((r: any) => r.plain_text).join('')),
    };
  } catch (e: any) {
    log.erro = e?.message;
  } finally {
    // Limpa: tudo do teste sai da cópia.
    if (criados.length) {
      await sb.from('notion_blocos').delete().in('pagina_id', criados);
      await sb.from('notion_espelho').delete().in('id', criados);
    }
    log.apagados = criados.length;
  }
  return NextResponse.json(log);
}
