import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { enviarResumos, marcarForaDoResumo, pularCliente, salvarTextoDoComunicado, diaDoProximoEnvio } from '@/lib/resumo-tarde';

export const runtime = 'nodejs';
export const maxDuration = 120;

/**
 * Revisão do comunicado (Comunicação › Comunicados).
 *  { postId, fora }            tira/volta um post
 *  { projetoId, texto }        salva o texto editado (texto vazio/null volta ao automático)
 *  { projetoId, pular }        não manda pra esse cliente no próximo envio
 *  { projetoId, enviarAgora }  manda agora no grupo do cliente (e tira ele do próximo envio automático)
 */
export async function POST(req: Request) {
  const s = await getSession().catch(() => null);
  if (!s || !env.auth.adminEmails.includes(s.email.trim().toLowerCase())) return NextResponse.json({ error: 'sem permissão' }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { postId?: string; fora?: boolean; projetoId?: string; texto?: string | null; pular?: boolean; enviarAgora?: boolean };
  try {
    const dia = diaDoProximoEnvio();
    if (b.postId) {
      await marcarForaDoResumo(b.postId, !!b.fora, dia);
      return NextResponse.json({ ok: true });
    }
    if (!b.projetoId) return NextResponse.json({ error: 'falta o cliente' }, { status: 400 });
    if (b.enviarAgora) {
      const r = await enviarResumos(b.projetoId);
      if (r.erros.length) return NextResponse.json({ error: r.erros.join('; ') }, { status: 500 });
      if (!r.enviados.length) return NextResponse.json({ error: 'Nada pra mandar pra esse cliente.' }, { status: 400 });
      await pularCliente(b.projetoId, true, dia);
      return NextResponse.json({ ok: true, enviados: r.enviados });
    }
    if ('pular' in b) await pularCliente(b.projetoId, !!b.pular, dia);
    if ('texto' in b) await salvarTextoDoComunicado(b.projetoId, b.texto ?? null, dia);
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? 'erro' }, { status: 500 });
  }
}
