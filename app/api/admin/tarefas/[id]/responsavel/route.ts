import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { atualizarResponsavelTarefa } from '@/lib/notion';

export const runtime = 'nodejs';

/** Troca o responsável da tarefa. POST { pessoaId: string | null } → { ok, nome } */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await getSession();
    if (!session || !env.auth.adminEmails.includes(session.email.trim().toLowerCase())) {
      return NextResponse.json({ error: 'sem permissão' }, { status: 403 });
    }
    const body = (await req.json().catch(() => ({}))) as { pessoaId?: string | null };
    const r = await atualizarResponsavelTarefa(params.id, body.pessoaId ? String(body.pessoaId) : null);
    return NextResponse.json({ ok: true, ...r });
  } catch (err: any) {
    console.error('[responsavel tarefa] erro:', err);
    return NextResponse.json({ error: err?.message ?? 'Erro inesperado' }, { status: 500 });
  }
}
