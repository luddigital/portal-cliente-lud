import type { SessionPayload } from '@/lib/auth';
import { env } from '@/lib/env';

/** Admin da Lud. ou colaborador (Prestadores de Serviço): quem pode mexer nas tarefas internas. */
export function ehDaEquipe(session: SessionPayload | null): boolean {
  if (!session) return false;
  return env.auth.adminEmails.includes(session.email.trim().toLowerCase()) || !!session.colaboradorId;
}

/** Primeiro mês que já roda no portal pra equipe de arte. */
export const ARTE_NO_PORTAL_DESDE = '2026-12-01';
/** Alterações de arte entram antes: as de dezembro também ficam no portal. */
export const ALTERACOES_NO_PORTAL_DESDE = '2026-12-01';

// ---------------------------------------------------------------------------
// Artes já entregues pelo designer (lidas direto da cópia do Notion no Supabase)
// ---------------------------------------------------------------------------

export type ArteEntregue = {
  tarefaId: string;
  titulo: string;
  finalizada: string | null;
  postId: string;
  postTitulo: string;
  postData: string | null;
  projetoId: string | null;
  etapa: string;
  emAprovacao: boolean;
};

const ETAPAS_EM_APROVACAO = /aprova[cç][aã]o \| (arte|geral|post)|enviar post/i;

/** Artes concluídas de posts a partir de `desde`; `pessoaId` filtra pelo designer (null = todos). */
export async function listarArtesEntregues(pessoaId: string | null, desde: string): Promise<ArteEntregue[]> {
  const { supabaseSemCache } = await import('./supabase');
  const sb = await supabaseSemCache();
  const { data, error } = await sb.rpc('artes_entregues', { p_pessoa: pessoaId, p_desde: desde });
  if (error) {
    console.warn('[artes_entregues]', error.message);
    return [];
  }
  const out: ArteEntregue[] = (data ?? []).map((r: any) => ({
    tarefaId: r.tarefa_id,
    titulo: r.titulo,
    finalizada: r.finalizada ?? null,
    postId: r.post_id,
    postTitulo: r.post_titulo,
    postData: r.post_data ?? null,
    projetoId: r.projeto_id ?? null,
    etapa: r.etapa ?? '',
    emAprovacao: ETAPAS_EM_APROVACAO.test(r.etapa ?? ''),
  }));
  // Um post só uma vez (a entrega mais recente dele).
  const porPost = new Map<string, ArteEntregue>();
  for (const a of out.sort((x, y) => String(y.finalizada).localeCompare(String(x.finalizada)))) if (!porPost.has(a.postId)) porPost.set(a.postId, a);
  return [...porPost.values()];
}
