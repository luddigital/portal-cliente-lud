import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { ehDaEquipe } from '@/lib/equipe';
import { getPostComDetalhes, getTarefaComPost } from '@/lib/notion';
import { nomeCurtoDoProjeto } from '@/lib/rotas';
import { TopoEquipe } from '../../_Topo';
import { AcoesArte } from './AcoesArte';

export const dynamic = 'force-dynamic';

const ddmm = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '—');

function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-[14px] border border-[#EDEDEF] bg-white p-4">
      <b className="text-[12px] font-bold uppercase tracking-[0.06em] text-[#8A8A90]">{titulo}</b>
      {children}
    </section>
  );
}

const Texto = ({ t }: { t: string | null }) =>
  t ? <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-[#26262B]">{t}</p> : <p className="text-[13px] text-[#8A8A90]">Ainda não tem.</p>;

const Links = ({ ls }: { ls: { name: string; url: string }[] }) =>
  ls.length ? (
    <ul className="flex flex-col gap-1">
      {ls.map((l) => (
        <li key={l.url}>
          <a href={l.url} target="_blank" rel="noreferrer" className="text-[13.5px] font-semibold text-[#24466B] underline underline-offset-2">
            {l.name || l.url} ↗
          </a>
        </li>
      ))}
    </ul>
  ) : (
    <p className="text-[13px] text-[#8A8A90]">Nenhum ainda.</p>
  );

export default async function TarefaArtePage({ params }: { params: { tarefaId: string } }) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!ehDaEquipe(session)) redirect('/');

  const data = await getTarefaComPost(params.tarefaId);
  if (!data) notFound();
  const t = data.tarefa;
  const post = await getPostComDetalhes(t.postId);
  if (!post) notFound();

  return (
    <div className="min-h-screen">
      <TopoEquipe aba="arte" />
      <main className="mx-auto flex max-w-4xl flex-col gap-4 px-6 py-8 lg:max-w-6xl">
        <Link href="/equipe/arte" className="text-[12.5px] font-bold text-[#636369] hover:text-ink">
          ← Arte
        </Link>
        <div className="flex flex-col gap-1">
          <span className="text-[12.5px] font-bold text-[#636369]">
            {nomeCurtoDoProjeto(t.projetoNome)} · post de {ddmm(t.postData)}
            {t.formatoNome ? ` · ${t.formatoNome}` : ''}
          </span>
          <h1 className="text-[22px] font-bold leading-tight tracking-[-0.02em]">{t.postTitulo}</h1>
          <span className="text-[13px] text-[#636369]">
            {t.tarefaTitulo} · prazo {ddmm(t.tarefaPrazo ? t.tarefaPrazo.slice(0, 10) : null)}
          </span>
        </div>

        <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
          <div className="flex flex-col gap-4">
            <Bloco titulo="Ideia do post">
              <Texto t={post.ideiaDoPost} />
            </Bloco>
            <Bloco titulo="Copy">
              <Texto t={post.legenda} />
            </Bloco>
            <details className="rounded-[14px] border border-[#EDEDEF] bg-white p-4">
              <summary className="cursor-pointer text-[12px] font-bold uppercase tracking-[0.06em] text-[#8A8A90]">Página inteira do Notion</summary>
              <div className="mt-3">
                <Texto t={post.bodyCompleto} />
              </div>
            </details>
          </div>

          <div className="flex flex-col gap-4">
            <AcoesArte tarefaId={t.tarefaId} />
            <Bloco titulo="Materiais do cliente">
              <Links ls={post.materiaisLinks} />
            </Bloco>
            <Bloco titulo="Arte no post">
              <Links ls={post.driveLinks} />
            </Bloco>
            <Link
              href={`/post/${t.postId}?tarefa=${t.tarefaId}&voltar=${encodeURIComponent(`/equipe/arte/${t.tarefaId}`)}`}
              className="text-center text-[12.5px] font-bold text-[#636369] underline underline-offset-2 hover:text-ink"
            >
              Abrir o post completo
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
