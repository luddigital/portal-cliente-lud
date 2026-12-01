import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { ajustarCopyComFeedback } from '@/lib/ajustarCopy';
import {
  concluirTarefa,
  editarCopyNoPost,
  feedbacksAnterioresDoCliente,
  invalidarCachesAposMudanca,
  lerCopyDoPost,
  lerInfoDoPostEsteira,
  salvarFeedbackCopy,
  solicitarAlteracaoDoPost,
  type CampoCopy,
  type TipoAlteracao,
} from '@/lib/notion';

export const runtime = 'nodejs';
export const maxDuration = 120;

const ROTULO: Record<CampoCopy, 'Voice over' | 'Carrossel' | 'Legenda'> = { voice: 'Voice over', carrossel: 'Carrossel', legenda: 'Legenda' };
const CAMPOS: CampoCopy[] = ['voice', 'carrossel', 'legenda'];

function proximoDiaUtil(): string {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const d = new Date(`${hoje}T12:00:00Z`);
  do d.setUTCDate(d.getUTCDate() + 1);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}

/**
 * "✨ Aplicar com o Claude" (visão Lud.): o Claude refaz a copy a partir do pedido de alteração da cliente.
 * POST { acao: 'gerar', pedido, extra?, campos, handle, titulo } → { resultados: [{ campo, antes, depois }] } (não grava nada)
 * POST { acao: 'usar', resultados, pedido, handle, titulo, alteracaoPostId?, arte? } → grava no Notion; com pedido da
 *   cliente, conclui a "Alteração | Post" e abre a reaprovação da copy (e a alteração de arte, se marcada).
 */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'não autenticado' }, { status: 401 });
  if (!env.auth.adminEmails.includes(session.email.trim().toLowerCase())) {
    return NextResponse.json({ error: 'sem permissão' }, { status: 403 });
  }
  const postId = params.id;
  const b = (await req.json().catch(() => ({}))) as {
    acao?: 'gerar' | 'usar';
    pedido?: string;
    extra?: string;
    campos?: CampoCopy[];
    handle?: string;
    titulo?: string;
    resultados?: { campo: CampoCopy; antes: string; depois: string }[];
    alteracaoPostId?: string | null;
    arte?: boolean;
  };
  const pedido = (b.pedido ?? '').trim();
  const extra = (b.extra ?? '').trim();
  const handle = b.handle ?? '';
  const titulo = b.titulo ?? '';

  try {
    if (b.acao === 'gerar') {
      if (pedido.length < 2 && extra.length < 2) return NextResponse.json({ error: 'Escreve o que mudar.' }, { status: 400 });
      const [copy, info, anteriores] = await Promise.all([
        lerCopyDoPost(postId),
        lerInfoDoPostEsteira(postId).catch(() => null),
        feedbacksAnterioresDoCliente(handle).catch(() => [] as string[]),
      ]);
      const pedidos = (b.campos ?? []).filter((c) => CAMPOS.includes(c));
      const campos = (pedidos.length ? pedidos : CAMPOS).filter((c) => (copy[c] ?? '').trim());
      if (!campos.length) return NextResponse.json({ error: 'O post ainda não tem copy escrita nesses campos.' }, { status: 400 });
      const outros = (c: CampoCopy) =>
        CAMPOS.filter((x) => x !== c && (copy[x] ?? '').trim())
          .map((x) => `${ROTULO[x].toUpperCase()} (só pra contexto, não reescreva):\n${copy[x]}`)
          .join('\n\n');
      const feedback = [
        pedido ? `Pedido de alteração da cliente: "${pedido}"` : null,
        extra ? `Observação da Luiza: ${extra}` : null,
        'Mude só o que o pedido pede neste campo e mantenha o resto do texto igual. Se o pedido não fala deste campo, devolva o texto igual.',
      ]
        .filter(Boolean)
        .join('\n\n');
      const resultados = await Promise.all(
        campos.map(async (c) => {
          const depois = await ajustarCopyComFeedback({
            modo: 'geral',
            campo: ROTULO[c],
            feedback,
            textoCampo: copy[c]!,
            frase: null,
            cliente: handle,
            titulo,
            ideia: info?.ideia ?? null,
            briefing: [info?.briefing, outros(c)].filter(Boolean).join('\n\n'),
            feedbacksAnteriores: anteriores,
          });
          return { campo: c, antes: copy[c]!, depois };
        }),
      );
      const mudou = resultados.filter((r) => r.depois.trim() && r.depois.trim() !== r.antes.trim());
      return NextResponse.json({ ok: true, resultados: mudou });
    }

    if (b.acao === 'usar') {
      const rs = (b.resultados ?? []).filter((r) => CAMPOS.includes(r.campo) && r.depois?.trim());
      if (!rs.length) return NextResponse.json({ error: 'Nada pra gravar.' }, { status: 400 });
      for (const r of rs) await editarCopyNoPost(postId, r.campo, r.antes, r.depois, 'geral');
      await salvarFeedbackCopy({
        tipo: 'Post inteiro',
        campo: rs.length === 1 ? rs[0].campo : null,
        texto: [pedido && `Pedido da cliente: ${pedido}`, extra].filter(Boolean).join('\n') || 'Ajuste com o Claude',
        cliente: handle,
        post: titulo,
        postId,
        link: `${env.app.url}/post/${postId}`,
        original: rs.map((r) => `${ROTULO[r.campo]}:\n${r.antes}`).join('\n\n'),
        novo: rs.map((r) => `${ROTULO[r.campo]}:\n${r.depois}`).join('\n\n'),
        skills: [],
      }).catch((e: any) => console.warn('[ajustar-copy] feedback:', e?.message));

      let criadas: { titulo: string; pessoa: string | null; id: string }[] = [];
      if (b.alteracaoPostId) {
        // Mesmo caminho do "Pedir alteração": conclui a "Alteração | Post" e abre a nova aprovação da copy.
        // A alteração da copy já foi feita aqui, então ela nasce e já é concluída.
        const tipos: TipoAlteracao[] = b.arte ? ['copy', 'arte'] : ['copy'];
        const r = await solicitarAlteracaoDoPost({
          postId,
          tipos,
          prazo: proximoDiaUtil(),
          nota: pedido ? `Pedido da cliente: ${pedido}${extra ? `\n${extra}` : ''}` : extra || null,
          alteracaoPostId: b.alteracaoPostId,
        });
        criadas = r.criadas;
        const altCopy = criadas.find((c) => c.titulo === 'Alteração | Briefing & Copy');
        if (altCopy) await concluirTarefa(altCopy.id);
      }
      invalidarCachesAposMudanca();
      return NextResponse.json({ ok: true, criadas: criadas.filter((c) => c.titulo !== 'Alteração | Briefing & Copy') });
    }
    return NextResponse.json({ error: 'ação inválida' }, { status: 400 });
  } catch (err: any) {
    console.error('[ajustar-copy] erro:', err?.message);
    return NextResponse.json({ error: err?.message ?? 'Erro inesperado' }, { status: 500 });
  }
}
