import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { listarResponsaveis } from '@/lib/notion';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Pessoas que podem ser responsáveis por uma tarefa (equipe primeiro). */
export async function GET() {
  const session = await getSession();
  if (!session || !env.auth.adminEmails.includes(session.email.trim().toLowerCase())) {
    return NextResponse.json({ error: 'sem permissão' }, { status: 403 });
  }
  return NextResponse.json({ pessoas: await listarResponsaveis() });
}
