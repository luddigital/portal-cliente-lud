import { NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { ajustarFormatoEMateriais, FORMATOS, PRECISAMOS, type Formato, type Precisamos } from '@/lib/formato-post';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * Troca o formato do post e o que precisamos do cliente, ajustando as tarefas de material.
 * POST { formato?: 'Reels'|'Carrossel'|'Simples', precisamos?: 'Nada.'|'Informação'|'Produção Material'|'Informação & Produção de Material' }
 */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'não autenticado' }, { status: 401 });
  if (!env.auth.adminEmails.includes(session.email.trim().toLowerCase())) {
    return NextResponse.json({ error: 'sem permissão' }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const formato = body?.formato && body.formato in FORMATOS ? (body.formato as Formato) : null;
  const precisamos = (PRECISAMOS as readonly string[]).includes(body?.precisamos) ? (body.precisamos as Precisamos) : null;
  if (!formato && !precisamos) return NextResponse.json({ error: 'Escolha o formato ou o que precisamos.' }, { status: 400 });
  try {
    const r = await ajustarFormatoEMateriais(params.id, { formato, precisamos });
    try {
      revalidateTag(`post-${params.id.replace(/-/g, '')}`);
    } catch {}
    return NextResponse.json({ ok: true, ...r });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? 'Não consegui salvar.' }, { status: 500 });
  }
}
