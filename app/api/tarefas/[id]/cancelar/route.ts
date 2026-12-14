import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { cancelarPostPeloCliente, getTarefaComPost, invalidarCachesAposMudanca } from '@/lib/notion';
import { env } from '@/lib/env';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/tarefas/[id]/cancelar  { motivo? }
 * Na aprovação do post, o cliente escolhe cancelar: o post não vai mais ser postado.
 */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: 'não autenticado' }, { status: 401 });
    const body = (await req.json().catch(() => ({}))) as { motivo?: string };

    const data = await getTarefaComPost(params.id);
    if (!data) return NextResponse.json({ error: 'tarefa não encontrada' }, { status: 404 });
    const t = data.tarefa;
    const ehAdmin = env.auth.adminEmails.includes(session.email.trim().toLowerCase());
    if (!ehAdmin && (!t.projetoId || !session.projetoIds.includes(t.projetoId))) {
      return NextResponse.json({ error: 'sem permissão' }, { status: 403 });
    }

    const r = await cancelarPostPeloCliente(params.id, String(body.motivo ?? '').slice(0, 2000), session.email);
    invalidarCachesAposMudanca();
    return NextResponse.json({ ok: true, ...r });
  } catch (err: any) {
    console.error('[cancelar] erro:', err);
    return NextResponse.json({ error: err?.message ?? 'Erro inesperado' }, { status: 500 });
  }
}
