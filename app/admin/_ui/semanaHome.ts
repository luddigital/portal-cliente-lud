/**
 * Dados do calendário da semana da home (servidor). Usado pela página e pela API das setas.
 */
import { listPostsNoIntervalo } from '@/lib/notion';
import { statusDoPost } from '../projetos/[id]/statusPost';
import { nomeCurtoDoProjeto } from '@/lib/rotas';
import { ST, hojeSP, somaDias, type St } from './lud';
import type { PostSemana } from './SemanaArrastavel';

export type SemanaHome = { deslocamento: number; hoje: string; dias: string[]; rotulo: string; erro: boolean; posts: PostSemana[] };

// Mesma regra de cor dos outros calendários (projeto e Calendário geral).
export async function montarSemana(deslocamento: number): Promise<SemanaHome> {
  const hoje = hojeSP();
  const dow = (new Date(hoje + 'T12:00:00Z').getUTCDay() + 6) % 7;
  const seg = somaDias(hoje, -dow + 7 * deslocamento);
  const dias = Array.from({ length: 7 }, (_, k) => somaDias(seg, k));
  const lidos = await listPostsNoIntervalo(dias[0], dias[6], { comCancelados: true }).catch(() => null);
  const fim = dias[6];
  const mes = (d: string) => new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));
  const rotulo =
    seg.slice(5, 7) === fim.slice(5, 7)
      ? `${Number(seg.slice(8))} a ${Number(fim.slice(8))} de ${mes(fim)}`
      : `${Number(seg.slice(8))} de ${mes(seg)} a ${Number(fim.slice(8))} de ${mes(fim)}`;
  const posts: PostSemana[] = (lidos ?? [])
    .filter((p) => p.data)
    .map((p) => {
      const { rotulo: r, st } = statusDoPost(p);
      const data = p.data as string;
      return {
        id: p.id,
        dia: data.slice(0, 10),
        hora: data.length > 10 ? data.slice(10) : null,
        handle: nomeCurtoDoProjeto(p.projetoNome),
        titulo: p.titulo,
        rotulo: r,
        fundo: ST[st][0],
        cor: ST[st][1],
        postado: p.etapa === 'publicado' || r === 'Postado',
        cancelado: p.status === 'Cancelado',
      };
    });
  return { deslocamento, hoje, dias, rotulo, erro: lidos === null, posts };
}
