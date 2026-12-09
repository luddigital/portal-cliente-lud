import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { ETAPAS_CALENDARIO, mudarEtapaCalendario, type EtapaCalendario } from '@/lib/esteiraCalendario';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Muda a etapa de um calendário da Esteira Calendário (só admin). */
export async function PATCH(req: Request): Promise<Response> {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'não autenticado' }, { status: 401 });
  if (!env.auth.adminEmails.includes(session.email.trim().toLowerCase())) {
    return NextResponse.json({ error: 'sem permissão' }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as { id?: string; status?: string };
  if (!body.id || !ETAPAS_CALENDARIO.includes(body.status as EtapaCalendario)) {
    return NextResponse.json({ error: 'pedido inválido' }, { status: 400 });
  }
  try {
    await mudarEtapaCalendario(body.id, body.status as EtapaCalendario);
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message ?? 'falhou' }, { status: 500 });
  }
}
