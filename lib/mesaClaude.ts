/**
 * Mesa do Claude — o que está sendo feito nas conversas com o Claude.
 *
 * Cada conversa registra (e vai atualizando) um cartão na tabela
 * `claude_mesa` do Supabase. A página /admin/mesa-claude lê daqui.
 * Só backend (usa service_role).
 */
import { supabaseAdmin } from './supabase';

export type StatusMesa = 'fazendo' | 'revisar' | 'pronto' | 'parado';

export type CartaoMesa = {
  id: string;
  titulo: string;
  cliente: string | null;
  projeto: string | null;
  tipo: string | null;
  status: StatusMesa;
  proximoPasso: string | null;
  linkConversa: string | null;
  origem: string;
  criadoEm: string;
  atualizadoEm: string;
};

export const STATUS_MESA: StatusMesa[] = ['fazendo', 'revisar', 'pronto', 'parado'];

function paraCartao(r: any): CartaoMesa {
  return {
    id: r.id,
    titulo: r.titulo,
    cliente: r.cliente,
    projeto: r.projeto,
    tipo: r.tipo,
    status: r.status,
    proximoPasso: r.proximo_passo,
    linkConversa: r.link_conversa,
    origem: r.origem,
    criadoEm: r.criado_em,
    atualizadoEm: r.atualizado_em,
  };
}

/** Tudo que está aberto + o que ficou pronto nos últimos 14 dias. */
export async function listarMesa(): Promise<CartaoMesa[]> {
  const sb = await supabaseAdmin();
  const corte = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await sb
    .from('claude_mesa')
    .select('*')
    .or(`status.neq.pronto,atualizado_em.gte.${corte}`)
    .order('atualizado_em', { ascending: false })
    .limit(300);
  if (error) throw new Error(error.message);
  return (data ?? []).map(paraCartao);
}

export async function mudarStatusMesa(id: string, status: StatusMesa): Promise<void> {
  const sb = await supabaseAdmin();
  const { error } = await sb.from('claude_mesa').update({ status }).eq('id', id);
  if (error) throw new Error(error.message);
}
