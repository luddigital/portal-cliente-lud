import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { gravarBriefing } from '@/lib/briefing-cliente';

export const runtime = 'nodejs';

/** Salva briefing e identidade visual do cliente (só admin edita; a equipe só lê). */
export async function POST(req: Request, { params }: { params: { projetoId: string } }) {
  const session = await getSession();
  if (!session || !env.auth.adminEmails.includes(session.email.trim().toLowerCase())) {
    return NextResponse.json({ error: 'sem permissão' }, { status: 403 });
  }
  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: 'pedido inválido' }, { status: 400 });
  try {
    await gravarBriefing(
      params.projetoId,
      {
        briefing: Array.isArray(body.briefing) ? body.briefing : [],
        identidade: Array.isArray(body.identidade) ? body.identidade : [],
        links: Array.isArray(body.links) ? body.links : [],
        pastaIdentidadeUrl: typeof body.pastaIdentidadeUrl === 'string' ? body.pastaIdentidadeUrl : null,
      },
      session.email,
    );
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? 'erro' }, { status: 500 });
  }
}
