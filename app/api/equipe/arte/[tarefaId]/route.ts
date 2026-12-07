import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { ehDaEquipe } from '@/lib/equipe';
import {
  adicionarLinkDriveAoPost,
  concluirTarefa,
  getTarefaComPost,
  invalidarCachesAposMudanca,
} from '@/lib/notion';

export const runtime = 'nodejs';

/**
 * Ações da equipe de arte numa tarefa de arte (grava no Notion):
 * - { acao: 'link', url, nome? } → acrescenta a arte no "Link do Google Drive" do post
 * - { acao: 'concluir' } → conclui a tarefa (o Notion libera a próxima etapa)
 */
export async function POST(req: Request, { params }: { params: { tarefaId: string } }) {
  try {
    const session = await getSession();
    if (!ehDaEquipe(session)) return NextResponse.json({ error: 'sem permissão' }, { status: 403 });

    const body = await req.json().catch(() => ({}));
    const data = await getTarefaComPost(params.tarefaId);
    if (!data) return NextResponse.json({ error: 'tarefa não encontrada' }, { status: 404 });

    if (body?.acao === 'link') {
      const url = String(body?.url ?? '').trim();
      if (!/^https?:\/\//i.test(url)) return NextResponse.json({ error: 'link inválido' }, { status: 400 });
      const nome = String(body?.nome ?? '').trim() || 'Arte';
      await adicionarLinkDriveAoPost(data.tarefa.postId, nome, url);
      invalidarCachesAposMudanca();
      return NextResponse.json({ ok: true });
    }

    if (body?.acao === 'concluir') {
      await concluirTarefa(params.tarefaId);
      invalidarCachesAposMudanca();
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'ação desconhecida' }, { status: 400 });
  } catch (err: any) {
    console.error('[equipe/arte] erro:', err);
    let msg = err?.message ?? 'Erro inesperado';
    if (err?.body) try { msg = JSON.parse(err.body).message ?? msg; } catch {}
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
