import { NextResponse } from 'next/server';
import { rodarFilaProducao } from '@/lib/producao-notion';
import { invalidarCachesAposMudanca } from '@/lib/notion';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** De 5 em 5 min: escreve no Notion a pauta e a copy que mudaram na página "Produção de pauta". */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'não autorizado' }, { status: 401 });
  }
  const r = await rodarFilaProducao(20);
  if (r.feitos) {
    try {
      invalidarCachesAposMudanca();
    } catch {}
  }
  return NextResponse.json(r);
}
