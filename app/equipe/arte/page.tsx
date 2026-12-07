import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { ARTE_NO_PORTAL_DESDE, ehDaEquipe } from '@/lib/equipe';
import { getColaboradorById, listAllProjetos, listarTarefasDeArte, type TarefaDeArte } from '@/lib/notion';
import { nomeCurtoDoProjeto } from '@/lib/rotas';
import { hojeEmSaoPaulo } from '@/lib/lembrete-aprovacao';
import { TopoEquipe } from '../_Topo';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const semTraco = (s: string | null) => (s ?? '').replace(/-/g, '');
const ddmm = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '—');

/** Prazo da tarefa em palavras + cor (mesmas cores de status do portal). */
function prazo(p: string | null, hoje: string): { txt: string; bg: string; cor: string } {
  if (!p) return { txt: 'sem prazo', bg: '#F4F4F5', cor: '#46464B' };
  const dia = (x: string) => Date.UTC(+x.slice(0, 4), +x.slice(5, 7) - 1, +x.slice(8, 10));
  const n = Math.round((dia(p) - dia(hoje)) / 86_400_000);
  if (n < 0) return { txt: `🔴 atrasada ${-n}d`, bg: '#F6CFCB', cor: '#7E211C' };
  if (n === 0) return { txt: '🟠 hoje', bg: '#F8D5E5', cor: '#7A1F4C' };
  if (n === 1) return { txt: '🟡 amanhã', bg: '#E2DDFA', cor: '#3D3478' };
  return { txt: `${n <= 3 ? '🔜 ' : ''}${ddmm(p)}`, bg: '#F4F4F5', cor: '#46464B' };
}

export default async function ArtePage({ searchParams }: { searchParams: { quem?: string; cliente?: string } }) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!ehDaEquipe(session)) redirect('/');

  const [tarefas, projetos, colab] = await Promise.all([
    listarTarefasDeArte(ARTE_NO_PORTAL_DESDE),
    listAllProjetos().catch(() => []),
    session.colaboradorId ? getColaboradorById(session.colaboradorId).catch(() => null) : Promise.resolve(null),
  ]);
  const hoje = hojeEmSaoPaulo();
  const handle = new Map(projetos.map((p) => [semTraco(p.id), nomeCurtoDoProjeto(p.nome)]));

  // Designer começa vendo as dele; admin vê todas.
  const meuId = colab?.pessoaUserId ?? null;
  const quem = searchParams.quem ?? (meuId ? 'minhas' : 'todas');
  const cliente = searchParams.cliente ?? 'todos';
  const filtradas = tarefas.filter(
    (t) => (quem !== 'minhas' || (meuId && t.pessoaId === meuId)) && (cliente === 'todos' || semTraco(t.projetoId) === semTraco(cliente)),
  );
  const agora = filtradas.filter((t) => t.pronto);
  const depois = filtradas.filter((t) => !t.pronto);
  const clientesComArte = [...new Set(tarefas.map((t) => semTraco(t.projetoId)))].filter(Boolean);

  const url = (q: Record<string, string>) => {
    const p = new URLSearchParams({ quem, cliente, ...q });
    return `/equipe/arte?${p}`;
  };

  const Linha = ({ t }: { t: TarefaDeArte }) => {
    const pz = prazo(t.prazo, hoje);
    return (
      <Link
        href={`/equipe/arte/${t.id}`}
        className="flex items-center gap-3 rounded-[12px] border border-[#EDEDEF] bg-white px-4 py-3 transition hover:border-[#C9C9CE]"
      >
        <span className="w-[120px] shrink-0 truncate text-[12.5px] font-bold text-[#636369]">{handle.get(semTraco(t.projetoId)) ?? '—'}</span>
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[14px]">{t.postTitulo}</b>
          <span className="text-[12px] text-[#8A8A90]">
            {t.titulo} · post de {ddmm(t.postData)}
            {t.pessoa ? ` · ${t.pessoa}` : ''}
          </span>
        </span>
        <span className="shrink-0 rounded-full px-2.5 py-[3px] text-[12px] font-bold" style={{ background: pz.bg, color: pz.cor }}>
          {pz.txt}
        </span>
      </Link>
    );
  };

  return (
    <div className="min-h-screen">
      <TopoEquipe aba="arte" />
      <main className="mx-auto flex max-w-4xl flex-col gap-5 px-6 py-8 lg:max-w-6xl">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-bold tracking-[-0.02em]">Arte</h1>
            <p className="text-[13px] text-[#8A8A90]">Posts a partir de janeiro. Tudo o que você faz aqui fica salvo no Notion também.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {meuId && (
              <div className="inline-flex rounded-full border border-[#E9E9EB] bg-white p-[3px]">
                {(['minhas', 'todas'] as const).map((q) => (
                  <Link
                    key={q}
                    href={url({ quem: q })}
                    className={`rounded-full px-3 py-1 text-[12.5px] font-bold capitalize ${quem === q ? 'bg-[#111113] text-white' : 'text-[#636369] hover:bg-[#F4F4F5]'}`}
                  >
                    {q}
                  </Link>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              <Link href={url({ cliente: 'todos' })} className={`rounded-full border px-3 py-1 text-[12px] font-bold ${cliente === 'todos' ? 'border-[#111113] bg-[#111113] text-white' : 'border-[#E9E9EB] text-[#636369]'}`}>
                Todos
              </Link>
              {clientesComArte.map((id) => (
                <Link
                  key={id}
                  href={url({ cliente: id })}
                  className={`rounded-full border px-3 py-1 text-[12px] font-bold ${semTraco(cliente) === id ? 'border-[#111113] bg-[#111113] text-white' : 'border-[#E9E9EB] text-[#636369]'}`}
                >
                  {handle.get(id) ?? 'cliente'}
                </Link>
              ))}
            </div>
          </div>
        </div>

        <section className="flex flex-col gap-2">
          <b className="text-[15px]">Pra fazer agora · {agora.length}</b>
          {agora.length ? agora.map((t) => <Linha key={t.id} t={t} />) : <p className="text-[13px] text-[#8A8A90]">Nada liberado agora.</p>}
        </section>

        {depois.length > 0 && (
          <section className="flex flex-col gap-2">
            <b className="text-[15px] text-[#636369]">Esperando a etapa anterior · {depois.length}</b>
            <p className="-mt-1 text-[12px] text-[#8A8A90]">Ainda falta copy, material ou aprovação antes da arte.</p>
            {depois.map((t) => (
              <Linha key={t.id} t={t} />
            ))}
          </section>
        )}
      </main>
    </div>
  );
}
