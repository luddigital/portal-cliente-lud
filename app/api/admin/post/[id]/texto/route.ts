import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { aplicarTextoNaPagina, aplicarTextoNaSecao, CAMPOS_DE_TEXTO, type CampoDeTexto } from '@/lib/producao-notion';
import { invalidarCachesAposMudanca, getPostComDetalhes, notionCliente } from '@/lib/notion';
import { supabaseAdmin } from '@/lib/supabase';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Coluna de conteudo_posts que guarda o mesmo texto (a Produção de pauta lê dela).
const COLUNA: Partial<Record<CampoDeTexto, string>> = {
  ideia: 'ideia',
  info: 'informacoes_necessarias',
  mat: 'materiais_necessarios',
  refs: 'referencias',
  briefing: 'briefing',
  copy: 'roteiro',
  legenda: 'legenda',
};

/** Edita uma seção (ou o título) da página do post pelo popup. POST { campo, texto } */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'não autenticado' }, { status: 401 });
  if (!env.auth.adminEmails.includes(session.email.trim().toLowerCase())) return NextResponse.json({ error: 'sem permissão' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  // Título do post: propriedade de título da página (e a linha da Produção de pauta).
  if (body?.campo === 'titulo') {
    const titulo = String(body?.texto ?? '').trim();
    if (!titulo) return NextResponse.json({ error: 'O título não pode ficar vazio.' }, { status: 400 });
    try {
      const pg: any = await notionCliente.pages.retrieve({ page_id: params.id });
      const prop = Object.entries(pg?.properties ?? {}).find(([, v]: any) => v?.type === 'title')?.[0] ?? 'Nome';
      await notionCliente.pages.update({ page_id: params.id, properties: { [prop]: { title: [{ type: 'text', text: { content: titulo } }] } } } as any);
      const sb = await supabaseAdmin();
      await sb.from('conteudo_posts').update({ titulo, atualizado_em: new Date().toISOString(), atualizado_por: session.email }).eq('id', `lud_${params.id.replace(/-/g, '')}`);
      try {
        invalidarCachesAposMudanca();
      } catch {}
      return NextResponse.json({ ok: true });
    } catch (e: any) {
      return NextResponse.json({ error: e?.message ?? 'Não consegui salvar.' }, { status: 500 });
    }
  }
  // Seção sem campo fixo (Material, Fotos e vídeos cliente, Briefing…): edita pelo título.
  if (!body?.campo && typeof body?.secao === 'string' && body.secao.trim()) {
    try {
      const ok = await aplicarTextoNaSecao(params.id, body.secao, String(body?.texto ?? ''));
      if (!ok) return NextResponse.json({ error: 'Não achei essa seção na página do post.' }, { status: 422 });
      try {
        invalidarCachesAposMudanca();
      } catch {}
      return NextResponse.json({ ok: true });
    } catch (e: any) {
      return NextResponse.json({ error: e?.message ?? 'Não consegui salvar.' }, { status: 500 });
    }
  }
  const campo = body?.campo as CampoDeTexto;
  if (!(CAMPOS_DE_TEXTO as readonly string[]).includes(campo)) return NextResponse.json({ error: 'seção desconhecida' }, { status: 400 });
  const texto = String(body?.texto ?? '');
  try {
    const post = await getPostComDetalhes(params.id).catch(() => null);
    const r = await aplicarTextoNaPagina(params.id, { [campo]: texto }, post?.formatoTipo === 'reels' ? 'Reels' : null);
    if (r.sem_lugar.length) return NextResponse.json({ error: 'Não achei essa seção na página do post.' }, { status: 422 });
    const col = COLUNA[campo];
    if (col) {
      const sb = await supabaseAdmin();
      await sb
        .from('conteudo_posts')
        .update({ [col]: texto.trim() || null, atualizado_em: new Date().toISOString(), atualizado_por: session.email })
        .eq('id', `lud_${params.id.replace(/-/g, '')}`);
    }
    try {
      invalidarCachesAposMudanca();
    } catch {}
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? 'Não consegui salvar.' }, { status: 500 });
  }
}
