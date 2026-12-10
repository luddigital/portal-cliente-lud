import { NextResponse } from 'next/server';
import { contaIgDoProjeto } from '@/lib/instagram';
import { listAllProjetos } from '@/lib/notion';

/** Nome do projeto ("IG | @nyorquina"), pra achar a conta do Instagram pelo @. */
async function nomeDoProjeto(id: string | null | undefined, nome: string | null | undefined): Promise<string | null> {
  if (nome) return nome;
  if (!id) return null;
  const ps = await listAllProjetos().catch(() => []);
  return ps.find((p) => p.id.replace(/-/g, '') === id.replace(/-/g, ''))?.nome ?? null;
}
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import {
  atualizarStatusPost,
  getColaboradorByEmail,
  getPostComDetalhes,
  invalidarCachesAposMudanca,
} from '@/lib/notion';
import { enfileirarIGPublicacao, salvarConfigProgramacao } from '@/lib/supabase';
import { resolverMidiaDoPost } from '@/lib/postMedia';
import { publicarNoIG } from '@/lib/instagramPublish';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300; // publicar_agora com vídeo pode levar minutos

/**
 * POST /api/programar/config
 * Body: { postId, horario, plataformas, formato, legenda, acao }
 *   acao = 'confirmar' → salva config + status pra 'Agendado'
 *   acao = 'postado'   → salva config + status pra 'Postado' (equipe já postou manualmente)
 *   acao = 'rascunho'  → só salva config (não muda status)
 */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'não autenticado' }, { status: 401 });

  const ehAdmin = env.auth.adminEmails.includes(session.email.trim().toLowerCase());
  let ehColaborador = !!session.colaboradorId;
  if (!ehColaborador && !ehAdmin) {
    try {
      const c = await getColaboradorByEmail(session.email);
      ehColaborador = !!c;
    } catch {
      /* mantém false */
    }
  }
  if (!ehAdmin && !ehColaborador) {
    return NextResponse.json({ error: 'só equipe Lud.' }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    postId?: string;
    data?: string;
    horario?: string;
    plataformas?: string[];
    formato?: string;
    legenda?: string;
    acao?: 'confirmar' | 'postado' | 'rascunho' | 'publicar_agora';
  };

  const postId = (body.postId ?? '').trim();
  if (!postId) return NextResponse.json({ error: 'postId obrigatório' }, { status: 400 });
  const acao: 'confirmar' | 'postado' | 'rascunho' | 'publicar_agora' =
    body.acao === 'confirmar' ? 'confirmar'
      : body.acao === 'postado' ? 'postado'
      : body.acao === 'publicar_agora' ? 'publicar_agora'
      : 'rascunho';

  // Data em YYYY-MM-DD (validação simples pra evitar lixo no banco)
  const dataRaw = (body.data ?? '').trim();
  const data = /^\d{4}-\d{2}-\d{2}$/.test(dataRaw) ? dataRaw : '';

  const config = {
    data,
    horario: (body.horario ?? '').slice(0, 10),
    plataformas: Array.isArray(body.plataformas)
      ? body.plataformas.filter((s) => typeof s === 'string').slice(0, 10)
      : [],
    formato: (body.formato ?? '').slice(0, 40),
    legenda: (body.legenda ?? '').slice(0, 10_000),
  };

  try {
    await salvarConfigProgramacao(postId, config, session.email);

    // Publicar AGORA no Instagram (teste/urgência): resolve a arte do Drive e
    // sobe na hora, sem passar pela fila do cron.
    if (acao === 'publicar_agora') {
      const post = await getPostComDetalhes(postId);
      const conta = (await contaIgDoProjeto(post?.projetoId, await nomeDoProjeto(post?.projetoId, post?.projetoNome))) ?? '';
      if (!conta) {
        return NextResponse.json({ error: 'Este projeto não tem conta de Instagram conectada (IG_ACCOUNTS).' }, { status: 400 });
      }
      const midia = await resolverMidiaDoPost(postId);
      if ('erro' in midia) return NextResponse.json({ error: midia.erro }, { status: 400 });
      const caption = config.legenda?.trim() || midia.legenda;
      const r = await publicarNoIG({
        igUserId: conta,
        formato: midia.formato,
        itens: midia.itens,
        caption,
        coverUrl: midia.coverUrl,
      });
      if (!r.ok) return NextResponse.json({ error: r.error, etapa: r.etapa }, { status: 502 });
      try {
        await atualizarStatusPost(postId, 'Postado');
      } catch {
        /* publicou de verdade; o status no Notion é secundário */
      }
      invalidarCachesAposMudanca();
      return NextResponse.json({ ok: true, acao: 'publicar_agora', permalink: r.permalink });
    }

    if (acao === 'confirmar') {
      await atualizarStatusPost(postId, 'Agendado');
      // Instagram: entra na fila do cron pra publicar na hora marcada.
      if (config.plataformas.includes('instagram')) {
        try {
          const post = await getPostComDetalhes(postId);
          const conta = (await contaIgDoProjeto(post?.projetoId, await nomeDoProjeto(post?.projetoId, post?.projetoNome))) ?? '';
          const dataFinal = config.data || post?.data || '';
          const horaFinal = config.horario || '10:00';
          if (dataFinal) {
            // Horário da Lud. é BRT (UTC-3, sem horário de verão) -> instante UTC.
            const agendadoPara = new Date(`${dataFinal}T${horaFinal}:00-03:00`).toISOString();
            await enfileirarIGPublicacao(postId, { conta, agendadoPara });
          }
        } catch {
          /* não bloqueia o Confirmar se a fila falhar — só não agenda o IG */
        }
      }
      invalidarCachesAposMudanca();
    } else if (acao === 'postado') {
      await atualizarStatusPost(postId, 'Postado');
      invalidarCachesAposMudanca();
    }
    return NextResponse.json({ ok: true, acao });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message ?? 'erro' }, { status: 500 });
  }
}
