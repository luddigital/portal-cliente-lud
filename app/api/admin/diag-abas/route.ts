import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { temBriefingNoPost } from '@/lib/notion';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Temporário: confere quais posts perderam a aba de briefing.
export async function GET(req: Request) {
  const session = await getSession();
  if (!session || !env.auth.adminEmails.includes(session.email.trim().toLowerCase())) return NextResponse.json({ error: 'sem permissão' }, { status: 403 });
  const ids = (new URL(req.url).searchParams.get('ids') ?? '').split(',').filter(Boolean);
  const out: Record<string, unknown> = {};
  await Promise.all(ids.map(async (id) => { out[id] = await temBriefingNoPost(id).catch((e) => ({ erro: e?.message })); }));
  return NextResponse.json(out);
}
