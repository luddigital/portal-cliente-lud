import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { comentarPost, getPostComDetalhes, invalidarCachesAposMudanca, registrarMateriaisNoPost } from '@/lib/notion';
import { criarUploadSession, ensurePastaMateriaisDoPost } from '@/lib/drive';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * Materiais do post pela Visão Lud. (popup e post completo).
 *  - { acao: 'init', nome, mimeType, tamanho } → { uploadUrl, driveLink }: o navegador manda o
 *    arquivo direto pro Drive (pasta de materiais do post), sem o limite de 4,5 MB da Vercel.
 *  - { acao: 'registrar', link, nome?, arquivos? } → coloca o link na seção Material(is) do post.
 */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await getSession();
    if (!session || !env.auth.adminEmails.includes(session.email.trim().toLowerCase())) {
      return NextResponse.json({ error: 'sem permissão' }, { status: 403 });
    }
    const body = (await req.json().catch(() => ({}))) as any;
    if (body.acao === 'init') {
      const post = await getPostComDetalhes(params.id);
      if (!post) return NextResponse.json({ error: 'post não encontrado' }, { status: 404 });
      const tamanho = Number(body.tamanho);
      if (!body.nome || !Number.isFinite(tamanho) || tamanho <= 0) return NextResponse.json({ error: 'arquivo inválido' }, { status: 400 });
      const folder = await ensurePastaMateriaisDoPost({ cliente: post.projetoNome, postTitulo: post.titulo, dataPostagem: post.data });
      const { uploadUrl } = await criarUploadSession({
        folderId: folder.folderId,
        name: String(body.nome),
        mimeType: String(body.mimeType || 'application/octet-stream'),
        size: tamanho,
        origem: req.headers.get('origin') ?? new URL(req.url).origin,
      });
      return NextResponse.json({ uploadUrl, driveLink: folder.webViewLink });
    }
    if (body.acao === 'registrar') {
      const link = String(body.link ?? '').trim();
      if (!/^https?:\/\//.test(link)) return NextResponse.json({ error: 'Cole um link válido (começando com http).' }, { status: 400 });
      const nome = String(body.nome ?? '').trim() || (body.arquivos ? 'Pasta de materiais' : 'Material');
      const ok = await registrarMateriaisNoPost(params.id, link, nome);
      if (!ok) return NextResponse.json({ error: 'Não achei a seção Material nesse post.' }, { status: 422 });
      const n = Number(body.arquivos) || 0;
      await comentarPost(
        params.id,
        `📎 ${session.email} adicionou material pela Visão Lud.\n${n ? `${n} arquivo${n > 1 ? 's' : ''} no Drive: ` : ''}${link}`,
      ).catch(() => {});
      invalidarCachesAposMudanca();
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: 'ação desconhecida' }, { status: 400 });
  } catch (err: any) {
    console.error('[post material] erro:', err);
    return NextResponse.json({ error: err?.message ?? 'Erro inesperado' }, { status: 500 });
  }
}
