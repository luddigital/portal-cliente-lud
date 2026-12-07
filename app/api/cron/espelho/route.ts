import { NextResponse } from 'next/server';
import { rodarEspelho } from '@/lib/espelho';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * A cada minuto: mantém a cópia do Notion (Postagens e Tarefas) no Supabase.
 * Enquanto a carga inicial não termina, carrega mais um pedaço (50 s por vez).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    console.warn('[espelho] cron sem autorização');
    return NextResponse.json({ error: 'não autorizado' }, { status: 401 });
  }
  const r = await rodarEspelho();
  console.log('[espelho] cron', JSON.stringify(r));
  return NextResponse.json(r);
}

