import { NextResponse } from 'next/server';
import { rodarFilaProducao, rodarFilaPortalParaPagina } from '@/lib/producao-notion';
import { notionDesligado } from '@/lib/espelho';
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
  // Notion desligado: a fila antiga (producao_posts → Notion) fica parada; o texto vem de conteudo_posts.
  const desligado = await notionDesligado();
  const r = desligado ? { feitos: 0, erros: 0, detalhes: [] as any[] } : await rodarFilaProducao(20);
  // Ponte conteudo_posts → página DESLIGADA (09/12/2026): o artefato agora escreve direto na
  // página pela fila notion_comandos ('atualizar' e 'texto'). O código fica pra religar se precisar:
  // const p = await rodarFilaPortalParaPagina(12).catch((e: any) => ({ feitos: 0, erros: 1, detalhes: [{ erro: e?.message }] }));
  void rodarFilaPortalParaPagina;
  const p = { feitos: 0, erros: 0, detalhes: [] as any[], desligada: true };
  if (r.feitos || p.feitos) {
    try {
      invalidarCachesAposMudanca();
    } catch {}
  }
  return NextResponse.json({ notion: r, portal: p });
}
