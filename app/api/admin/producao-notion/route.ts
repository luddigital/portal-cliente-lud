import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { mapaDoPost, rodarFilaProducao } from '@/lib/producao-notion';
import { invalidarCachesAposMudanca } from '@/lib/notion';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

async function ehAdmin() {
  const s = await getSession();
  return !!s && env.auth.adminEmails.includes(s.email.trim().toLowerCase());
}

/** ?mapa=<postId>: as seções do post no Notion (só leitura, pra conferir). */
export async function GET(req: Request) {
  if (!(await ehAdmin())) return NextResponse.json({ error: 'sem permissão' }, { status: 403 });
  const id = new URL(req.url).searchParams.get('mapa');
  if (!id) return NextResponse.json({ error: 'falta ?mapa=' }, { status: 400 });
  return NextResponse.json(await mapaDoPost(id));
}

/** Roda a fila agora (o mesmo que o cron faz de 5 em 5 min). */
export async function POST() {
  if (!(await ehAdmin())) return NextResponse.json({ error: 'sem permissão' }, { status: 403 });
  const r = await rodarFilaProducao(20);
  if (r.feitos) invalidarCachesAposMudanca();
  return NextResponse.json(r);
}
