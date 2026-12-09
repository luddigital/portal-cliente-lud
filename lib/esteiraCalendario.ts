/**
 * Esteira Calendário — um calendário mensal por cliente.
 *
 * O calendário é produzido nas conversas com o Claude (onde rodam as skills
 * da Lud.) e gravado na tabela `conteudo_calendarios`. A página
 * /admin/esteira-calendario mostra cada um numa das três etapas:
 * produzindo (laranja) → revisar → pronto (verde).
 * Os posts só seguem pra Esteira Copy quando a Luiza mandar.
 * Só backend (usa service_role).
 */
import { supabaseAdmin } from './supabase';

export type EtapaCalendario = 'produzindo' | 'revisar' | 'pronto';
export const ETAPAS_CALENDARIO: EtapaCalendario[] = ['produzindo', 'revisar', 'pronto'];

export type PostDoCalendario = {
  data?: string | null;
  titulo: string;
  formato?: string | null;
  editoria?: string | null;
  funil?: string | null;
  objetivo?: string | null;
  ideia?: string | null;
};

export type Calendario = {
  id: string;
  projetoId: string | null;
  cliente: string;
  mes: string; // AAAA-MM-01
  status: EtapaCalendario;
  posts: PostDoCalendario[];
  observacao: string | null;
  proximoPasso: string | null;
  linkConversa: string | null;
  enviadoCopyEm: string | null;
  atualizadoEm: string;
};

function paraCalendario(r: any): Calendario {
  return {
    id: r.id,
    projetoId: r.projeto_id,
    cliente: r.cliente,
    mes: r.mes,
    status: r.status,
    posts: Array.isArray(r.posts) ? r.posts : [],
    observacao: r.observacao,
    proximoPasso: r.proximo_passo,
    linkConversa: r.link_conversa,
    enviadoCopyEm: r.enviado_copy_em,
    atualizadoEm: r.atualizado_em,
  };
}

/** Calendários do mês passado em diante (os antigos saem da esteira). */
export async function listarCalendarios(): Promise<Calendario[]> {
  const sb = await supabaseAdmin();
  const hoje = new Date();
  const corte = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1).toISOString().slice(0, 10);
  const { data, error } = await sb
    .from('conteudo_calendarios')
    .select('*')
    .gte('mes', corte)
    .order('mes', { ascending: true })
    .order('cliente', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map(paraCalendario);
}

export async function mudarEtapaCalendario(id: string, status: EtapaCalendario): Promise<void> {
  const sb = await supabaseAdmin();
  const { error } = await sb.from('conteudo_calendarios').update({ status }).eq('id', id);
  if (error) throw new Error(error.message);
}
