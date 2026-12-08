import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { ehDaEquipe } from '@/lib/equipe';
import { lerBriefing } from '@/lib/briefing-cliente';
import { listAllProjetos } from '@/lib/notion';
import { nomeCurtoDoProjeto } from '@/lib/rotas';
import { CascaEquipe } from '../../_Casca';
import { TextoSecao } from '../_Texto';

export const dynamic = 'force-dynamic';

const semTraco = (s: string | null | undefined) => (s ?? '').replace(/-/g, '').toLowerCase();

/** Briefing e identidade visual do cliente: o que a equipe precisa saber antes de produzir. */
export default async function BriefingClientePage({ params }: { params: { projetoId: string } }) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!ehDaEquipe(session)) redirect('/');
  const ehAdmin = env.auth.adminEmails.includes(session.email.trim().toLowerCase());

  const [projetos, b] = await Promise.all([listAllProjetos().catch(() => []), lerBriefing(params.projetoId)]);
  const projeto = projetos.find((p) => semTraco(p.id) === semTraco(params.projetoId));
  if (!projeto && !b) notFound();
  const handle = nomeCurtoDoProjeto(projeto?.nome);
  const nome = handle.replace(/^@/, '');

  return (
    <CascaEquipe aba="clientes">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-[18px]">
        <nav aria-label="Caminho" className="flex gap-1.5 text-[12.5px] font-semibold text-[#636369]">
          <Link href="/equipe/clientes" className="hover:text-[#111113]">
            Briefing e identidade
          </Link>
          <span>›</span>
          <span className="text-[#111113]">{handle}</span>
        </nav>

        <header className="flex items-center gap-4">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-[#F2D0EA] text-[18px] font-extrabold text-[#6A2B5F]">
            {nome.slice(0, 2).toUpperCase()}
          </span>
          <div className="min-w-0">
            <h1 className="text-[30px] font-extrabold leading-[1.15] tracking-[-0.02em]">{handle}</h1>
            <p className="text-[13px] text-[#636369]">
              {b?.atualizadoEm ? `Atualizado em ${new Date(b.atualizadoEm).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}` : 'Ainda sem briefing no portal'}
            </p>
          </div>
          {ehAdmin && (
            <Link
              href={`/equipe/clientes/${params.projetoId}/editar`}
              className="ml-auto rounded-full border border-[#D6D6D9] bg-white px-3.5 py-[7px] text-[12.5px] font-bold hover:bg-[#F4F4F5]"
            >
              Editar
            </Link>
          )}
        </header>

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_420px]">
          <section aria-label="Briefing" className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[18px] font-extrabold">Briefing</h2>
              <span className="text-[12px] text-[#636369]">o que a equipe precisa saber do cliente</span>
            </div>
            {b?.briefing.length ? (
              b.briefing.map((s, i) => (
                <details key={i} open={i < 2} className="group rounded-[18px] border border-[#E9E9EB] bg-white px-5 py-4">
                  <summary className="cursor-pointer list-none text-[15px] font-extrabold [&::-webkit-details-marker]:hidden">
                    <span className="mr-2 inline-block text-[#8A8A90] transition group-open:rotate-90">›</span>
                    {s.titulo}
                  </summary>
                  <div className="mt-2.5">
                    <TextoSecao texto={s.texto} />
                  </div>
                </details>
              ))
            ) : (
              <p className="rounded-[18px] border border-dashed border-[#D6D6D9] p-5 text-[13px] text-[#636369]">Ainda não tem briefing deste cliente no portal.</p>
            )}
          </section>

          <aside aria-label="Identidade visual" className="flex flex-col gap-3.5">
            <h2 className="text-[18px] font-extrabold">Identidade visual</h2>
            {b?.pastaIdentidadeUrl ? (
              <a href={b.pastaIdentidadeUrl} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-[16px] bg-[#111113] px-4 py-3.5 text-white hover:bg-[#2C2C30]">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                </svg>
                <span className="flex flex-col">
                  <b className="text-[14px] font-bold">Pasta da identidade no Drive</b>
                  <span className="text-[12px] text-[#C9C9CE]">logo, fontes, elementos e modelos</span>
                </span>
                <span className="ml-auto">↗</span>
              </a>
            ) : (
              <p className="rounded-[16px] border border-dashed border-[#D6D6D9] px-4 py-3 text-[12.5px] text-[#636369]">
                Pasta da identidade no Drive ainda não cadastrada{ehAdmin ? ': coloque em Editar.' : '.'}
              </p>
            )}
            {!!b?.links.length && (
              <section className="flex flex-col rounded-[18px] border border-[#E9E9EB] bg-white px-[18px] py-4">
                <span className="mb-1 text-[10.5px] font-extrabold tracking-[0.08em] text-[#8A8A90]">ATALHOS</span>
                {b.links.map((l, i) => (
                  <a key={i} href={l.url} target="_blank" rel="noreferrer" className="flex justify-between gap-3 border-b border-[#F2F2F4] py-2 text-[13.5px] font-semibold last:border-b-0 hover:text-[#46464B]">
                    <span className="truncate">{l.nome}</span>
                    <span className="text-[#8A8A90]">↗</span>
                  </a>
                ))}
              </section>
            )}
            {b?.identidade.map((s, i) => (
              <section key={i} className="flex flex-col gap-2 rounded-[18px] border border-[#E9E9EB] bg-white px-[18px] py-4">
                <span className="text-[10.5px] font-extrabold uppercase tracking-[0.08em] text-[#8A8A90]">{s.titulo}</span>
                <TextoSecao texto={s.texto} />
              </section>
            ))}
            {!b?.identidade.length && <p className="text-[12.5px] text-[#636369]">Sem guia de identidade no portal ainda.</p>}
          </aside>
        </div>
      </div>
    </CascaEquipe>
  );
}
