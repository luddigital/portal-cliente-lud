import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { importarDoNotion } from '@/lib/briefing-cliente';

export const runtime = 'nodejs';
export const maxDuration = 300;

/**
 * Traz do Notion o briefing e a identidade visual de cada projeto (uma vez).
 * Corpo: { itens: [{ projetoId, briefing?, identidade? }], forcar? } (ids das páginas de Recursos).
 */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session || !env.auth.adminEmails.includes(session.email.trim().toLowerCase())) {
    return NextResponse.json({ error: 'sem permissão' }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const itens: any[] = Array.isArray(body?.itens) ? body.itens : [];
  const out: any[] = [];
  for (const it of itens) {
    try {
      out.push(await importarDoNotion(String(it.projetoId), { briefing: it.briefing ?? null, identidade: it.identidade ?? null }, !!body?.forcar));
    } catch (e: any) {
      out.push({ projetoId: it.projetoId, erro: e?.message ?? 'erro' });
    }
  }
  return NextResponse.json({ resultado: out });
}
