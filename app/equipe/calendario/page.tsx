import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { ALTERACOES_NO_PORTAL_DESDE, ehDaEquipe } from '@/lib/equipe';
import { getColaboradorById, listPostsNoIntervalo, listarTarefasDeArte, type PostCalendario } from '@/lib/notion';
import { nomeCurtoDoProjeto } from '@/lib/rotas';
import { hojeEmSaoPaulo } from '@/lib/lembrete-aprovacao';
import { statusDoPost } from '@/app/admin/projetos/[id]/statusPost';
import { ST } from '@/app/admin/_ui/lud';
import { CascaEquipe } from '../_Casca';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const sem = (s: string | null | undefined) => (s ?? '').replace(/-/g, '').toLowerCase();
const soma = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const DIAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
const dow = (d: string) => (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7;
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const mes = (d: string) => new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`));

/**
 * Calendário de postagem pra equipe (designers): a semana em colunas ou a lista em ordem de postagem.
 * Designer vê só os clientes em que tem arte; admin vê todos. Só leitura: clicar abre o post.
 */
export default async function CalendarioEquipe({ searchParams }: { searchParams: { aba?: string; semana?: string } }) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!ehDaEquipe(session)) redirect('/');
  const aba = searchParams.aba === 'lista' ? 'lista' : 'semana';
  const desloc = Math.max(-8, Math.min(26, Number(searchParams.semana) || 0));
  const hoje = hojeEmSaoPaulo();

  // Período: semana (seg a dom) ou, na lista, 4 semanas a partir da segunda desta semana.
  const seg = soma(hoje, -dow(hoje) + 7 * desloc);
  const fim = soma(seg, aba === 'lista' ? 27 : 6);

  const colab = session.colaboradorId ? await getColaboradorById(session.colaboradorId).catch(() => null) : null;
  const [posts, tarefas] = await Promise.all([
    listPostsNoIntervalo(seg, fim).catch(() => [] as PostCalendario[]),
    colab?.pessoaUserId ? listarTarefasDeArte(ALTERACOES_NO_PORTAL_DESDE).catch(() => []) : Promise.resolve([]),
  ]);
  // Designer: só os clientes dele (onde tem arte). Admin: todos.
  const meus = colab?.pessoaUserId ? new Set(tarefas.filter((t) => t.pessoaId === colab.pessoaUserId).map((t) => sem(t.projetoId))) : null;
  const lista = posts
    .filter((p) => p.data && (!meus || meus.has(sem(p.projetoId))))
    .sort((a, b) => String(a.data).localeCompare(String(b.data)) || a.projetoNome.localeCompare(b.projetoNome));
  const doDia = (d: string) => lista.filter((p) => String(p.data).slice(0, 10) === d);

  const url = (q: Record<string, string | number>) => {
    const p = new URLSearchParams({ ...(aba === 'lista' ? { aba } : {}), ...(desloc ? { semana: String(desloc) } : {}), ...Object.fromEntries(Object.entries(q).map(([k, v]) => [k, String(v)])) });
    for (const [k, v] of [...p.entries()]) if (!v || v === '0' || (k === 'aba' && v === 'semana')) p.delete(k);
    return `/equipe/calendario${p.toString() ? `?${p}` : ''}`;
  };
  const passo = aba === 'lista' ? 4 : 1;
  const rotulo = seg.slice(5, 7) === fim.slice(5, 7) ? `${Number(seg.slice(8))} a ${Number(fim.slice(8))} de ${mes(fim)}` : `${Number(seg.slice(8))} de ${mes(seg)} a ${Number(fim.slice(8))} de ${mes(fim)}`;

  const Card = ({ p }: { p: PostCalendario }) => {
    const { rotulo: r, st } = statusDoPost(p);
    return (
      <Link
        href={`/post/${p.id}?voltar=${encodeURIComponent(url({}))}`}
        className="flex min-w-0 flex-col gap-0.5 rounded-[10px] px-2.5 py-2 hover:brightness-[0.97]"
        style={{ background: ST[st][0], color: ST[st][1] }}
      >
        <b className="line-clamp-2 text-[12.5px] leading-tight">{p.titulo}</b>
        <span className="text-[11px] font-bold">{r}</span>
        <span className="truncate text-[11px] opacity-80">{nomeCurtoDoProjeto(p.projetoNome)}</span>
      </Link>
    );
  };

  return (
    <CascaEquipe aba="calendario">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-4">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[12.5px] font-bold text-[#46464B]">{meus ? 'Os clientes em que você faz arte' : 'Todos os clientes'}</p>
            <h1 className="text-[30px] font-extrabold leading-[1.15] tracking-[-0.02em]">Calendário de postagem</h1>
          </div>
          <nav className="flex rounded-[12px] bg-[#F0F0F1] p-1 text-[13px]">
            {(['semana', 'lista'] as const).map((a) => (
              <Link
                key={a}
                href={`/equipe/calendario${a === 'lista' ? '?aba=lista' : ''}`}
                className={`rounded-[9px] px-3.5 py-1.5 font-extrabold ${aba === a ? 'bg-white text-[#111113] shadow-[0_1px_2px_rgba(0,0,0,0.08)]' : 'text-[#636369] hover:text-[#111113]'}`}
              >
                {a === 'semana' ? 'Semana' : 'Lista'}
              </Link>
            ))}
          </nav>
        </header>

        <div className="flex items-center gap-2">
          <Link href={url({ semana: desloc - passo })} aria-label="Anterior" className="grid h-9 w-9 place-items-center rounded-[10px] border border-[#E9E9EB] bg-white text-[16px] font-bold hover:bg-[#F4F4F5]">‹</Link>
          <b className="text-[16px]">{rotulo}</b>
          <Link href={url({ semana: desloc + passo })} aria-label="Próximo" className="grid h-9 w-9 place-items-center rounded-[10px] border border-[#E9E9EB] bg-white text-[16px] font-bold hover:bg-[#F4F4F5]">›</Link>
          {desloc !== 0 && (
            <Link href={url({ semana: 0 })} className="ml-1 text-[12.5px] font-bold text-[#636369] underline">
              voltar pra hoje
            </Link>
          )}
          <span className="ml-auto text-[12.5px] text-[#636369]">{lista.length} {lista.length === 1 ? 'post' : 'posts'}</span>
        </div>

        {aba === 'semana' ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-7">
            {Array.from({ length: 7 }, (_, k) => soma(seg, k)).map((d, k) => (
              <div key={d} className={`flex min-h-[120px] min-w-0 flex-col gap-1.5 rounded-[14px] border-2 p-2 ${d === hoje ? 'border-[#111113] bg-white' : 'border-[#E9E9EB] bg-[#FAFAFA]'}`}>
                <div className="flex items-baseline justify-between px-0.5">
                  <span className={`text-[12px] font-extrabold ${d === hoje ? 'text-[#111113]' : 'text-[#636369]'}`}>{d === hoje ? 'HOJE' : DIAS[k]}</span>
                  <b className="text-[15px]">{Number(d.slice(8))}</b>
                </div>
                {doDia(d).map((p) => (
                  <Card key={p.id} p={p} />
                ))}
                {!doDia(d).length && <span className="px-0.5 text-[11.5px] text-[#A1A1A8]">sem posts</span>}
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-col overflow-hidden rounded-[16px] border border-[#E9E9EB] bg-white">
            {!lista.length && <p className="px-5 py-8 text-center text-[13.5px] text-[#636369]">Nenhum post nesse período.</p>}
            {lista.map((p, i) => {
              const d = String(p.data).slice(0, 10);
              const novoDia = i === 0 || String(lista[i - 1].data).slice(0, 10) !== d;
              const { rotulo: r, st } = statusDoPost(p);
              return (
                <div key={p.id}>
                  {novoDia && (
                    <div className={`flex items-center gap-2 bg-[#FAFAFA] px-4 py-2 text-[12px] font-extrabold uppercase tracking-[0.05em] ${d === hoje ? 'text-[#111113]' : 'text-[#636369]'} ${i ? 'border-t border-[#F0F0F2]' : ''}`}>
                      {d === hoje ? 'Hoje' : DIAS[dow(d)]} · {ddmm(d)}
                    </div>
                  )}
                  <Link href={`/post/${p.id}?voltar=${encodeURIComponent(url({}))}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#F4F4F5] px-4 py-2.5 hover:bg-[#FAFAFA]">
                    <span className="w-[130px] shrink-0 truncate text-[12.5px] font-bold text-[#46464B]">{nomeCurtoDoProjeto(p.projetoNome)}</span>
                    <span className="min-w-0 flex-1 text-[13.5px] font-bold">{p.titulo}</span>
                    <span className="text-[12px] text-[#636369]">{p.formatoNome ?? (p.tipo === 'reels' ? 'Reels' : p.tipo === 'story' ? 'Story' : 'Post')}</span>
                    <span className="rounded-[8px] px-2 py-0.5 text-[11.5px] font-extrabold" style={{ background: ST[st][0], color: ST[st][1] }}>
                      {r}
                    </span>
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </CascaEquipe>
  );
}
