import { redirect } from 'next/navigation';
import Link from 'next/link';
import { SemPiscar as Suspense } from '@/app/_ui/SemPiscar';
import { getSession } from '@/lib/auth';
import { getAprovacoesAgrupadas, type TarefaDaEntrega } from '@/lib/notion';
import { env } from '@/lib/env';
import { lerVisualizacoes, type Visualizacao } from '@/lib/supabase';
import { TarefaRow } from './TarefaRow';

export const dynamic = 'force-dynamic';

type AbaValida = 'cliente' | 'interno';

export default async function AprovacoesAdminPage({
  searchParams,
}: {
  searchParams: { aba?: string };
}) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!env.auth.adminEmails.includes(session.email.trim().toLowerCase())) {
    redirect('/');
  }

  const abaAtiva: AbaValida =
    searchParams.aba === 'interno' ? 'interno' : 'cliente';

  return (
    <div className="min-h-screen">
      <main className="mx-auto max-w-7xl space-y-6 px-6 py-8">
        <Suspense
          fallback={
            <div className="space-y-4">
              <div className="h-[90px] rounded-2xl bg-bgSoft animate-pulse" />
              <div className="h-[300px] rounded-2xl bg-bgSoft animate-pulse" />
            </div>
          }
        >
          <Conteudo abaAtiva={abaAtiva} />
        </Suspense>
      </main>
    </div>
  );
}

/** Heurística: tarefas de aprovação cujo título referencia conteúdo que o
 *  CLIENTE revisa (pauta/post/stories/materiais/prévios). Outras aprovações
 *  são INTERNAS da equipe (briefing, copy, arte). */
function ehAprovacaoDoCliente(titulo: string): boolean {
  const t = titulo.toLowerCase();
  const palavrasCliente = [
    'pauta',
    'post',
    'stories',
    'story',
    'material',
    'conte', // "conteúdo" / "conteudo"
    'prévi', // "prévia" / "prévio"
    'previo',
    'previa',
  ];
  return palavrasCliente.some((p) => t.includes(p));
}

async function Conteudo({ abaAtiva }: { abaAtiva: AbaValida }) {
  const grupos = await getAprovacoesAgrupadas();
  const total = grupos.reduce((s, g) => s + g.tarefas.length, 0);

  // Separa cliente vs interno dentro de cada grupo.
  type GrupoSeparado = {
    categoria: string;
    entregaId: string;
    entregaNome: string;
    cliente: TarefaDaEntrega[];
    interno: TarefaDaEntrega[];
  };
  const grupos2: GrupoSeparado[] = grupos.map((g) => {
    const cliente: TarefaDaEntrega[] = [];
    const interno: TarefaDaEntrega[] = [];
    for (const t of g.tarefas) {
      if (ehAprovacaoDoCliente(t.titulo)) cliente.push(t);
      else interno.push(t);
    }
    return { categoria: g.categoria, entregaId: g.entregaId, entregaNome: g.entregaNome, cliente, interno };
  });
  const totalCliente = grupos2.reduce((s, g) => s + g.cliente.length, 0);
  const totalInterno = grupos2.reduce((s, g) => s + g.interno.length, 0);
  const visualizacoes = await lerVisualizacoes(
    grupos2.flatMap((g) => g.cliente.map((t) => t.postId).filter((id): id is string => !!id)),
  );

  return (
    <>
      <div>
        <h1 className="text-[30px] font-extrabold leading-tight tracking-[-0.02em] text-[#111113]">
          Aprovações
        </h1>
        <p className="mt-1 text-[13.5px] text-[#46464B]">
          Separadas por quem precisa agir. Alterna entre as abas abaixo.
        </p>
      </div>

      {total === 0 ? (
        <div
          className="rounded-2xl p-8 text-center"
          style={{ background: 'var(--prazo-em-dia-soft)' }}
        >
          <div className="text-[24px]">✨</div>
          <div
            className="mt-2 text-[14px] font-semibold"
            style={{ color: 'var(--prazo-em-dia)' }}
          >
            Nada pra aprovar
          </div>
          <p className="mt-1 text-[12px] text-t2">
            Nenhuma tarefa de aprovação em aberto no momento.
          </p>
        </div>
      ) : (
        <>
          {/* ABAS */}
          <div className="flex border-b border-[rgba(21,21,33,0.08)]">
            <AbaBotao
              href="/admin/aprovacoes?aba=cliente"
              ativa={abaAtiva === 'cliente'}
              label="Esperando o cliente"
              total={totalCliente}
              toneCor={{
                bg: 'var(--prazo-hoje-soft)',
                fg: 'var(--prazo-hoje)',
              }}
            />
            <AbaBotao
              href="/admin/aprovacoes?aba=interno"
              ativa={abaAtiva === 'interno'}
              label="Esperando a equipe Lud."
              total={totalInterno}
              toneCor={{
                bg: 'var(--cal-aprovacao-soft)',
                fg: 'var(--cal-aprovacao)',
              }}
            />
          </div>

          {/* CONTEÚDO DA ABA */}
          {abaAtiva === 'cliente' ? (
            totalCliente === 0 ? (
              <div className="rounded-2xl bg-bgSoft/50 p-8 text-center text-[13px] text-t3">
                Nenhuma aprovação de cliente pendente ✨
              </div>
            ) : (
              <SecaoAprovacoes
                descricao="Tarefas que o cliente precisa revisar. Clica no botão pra mandar lembrete pelo WhatsApp."
                toneCor={{
                  bg: 'var(--prazo-hoje-soft)',
                  fg: 'var(--prazo-hoje)',
                }}
                grupos={grupos2
                  .map((g) => ({ categoria: g.categoria, entregaId: g.entregaId, entregaNome: g.entregaNome, tarefas: g.cliente }))
                  .filter((g) => g.tarefas.length > 0)}
                mostrarBotaoWpp
                visualizacoes={visualizacoes}
              />
            )
          ) : totalInterno === 0 ? (
            <div className="rounded-2xl bg-bgSoft/50 p-8 text-center text-[13px] text-t3">
              Nenhuma aprovação interna pendente ✨
            </div>
          ) : (
            <SecaoAprovacoes
              descricao="Aprovações internas (briefing, copy, arte etc)."
              toneCor={{
                bg: 'var(--cal-aprovacao-soft)',
                fg: 'var(--cal-aprovacao)',
              }}
              grupos={grupos2
                .map((g) => ({ categoria: g.categoria, entregaId: g.entregaId, entregaNome: g.entregaNome, tarefas: g.interno }))
                .filter((g) => g.tarefas.length > 0)}
            />
          )}
        </>
      )}
    </>
  );
}

function AbaBotao({
  href,
  ativa,
  label,
  total,
  toneCor,
}: {
  href: string;
  ativa: boolean;
  label: string;
  total: number;
  toneCor: { bg: string; fg: string };
}) {
  return (
    <Link
      href={href}
      className={`relative flex items-center gap-2 px-5 py-3 text-[13px] transition ${
        ativa
          ? 'text-ink font-semibold'
          : 'text-t3 hover:text-ink'
      }`}
    >
      <span>{label}</span>
      <span
        className="rounded-full px-2 py-0.5 text-[10px] font-bold"
        style={{
          background: ativa ? toneCor.bg : 'rgba(21,21,33,0.06)',
          color: ativa ? toneCor.fg : 'var(--t3)',
        }}
      >
        {total}
      </span>
      {ativa && (
        <span
          className="absolute inset-x-0 bottom-[-1px] h-[2px]"
          style={{ background: toneCor.fg }}
        />
      )}
    </Link>
  );
}

function SecaoAprovacoes({
  descricao,
  toneCor,
  grupos,
  mostrarBotaoWpp = false,
  visualizacoes,
}: {
  descricao: string;
  toneCor: { bg: string; fg: string };
  grupos: { categoria: string; entregaId: string; entregaNome: string; tarefas: TarefaDaEntrega[] }[];
  mostrarBotaoWpp?: boolean;
  visualizacoes?: Record<string, Visualizacao>;
}) {
  return (
    <section className="space-y-4">
      <p className="text-[12px] text-t2">{descricao}</p>
      <div className="space-y-5">
        {grupos.map((g) => (
          <div key={g.categoria} className="space-y-2.5">
            <div className="flex items-center gap-2">
              <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-ink">
                {/* Grupo = uma entrega: leva pra página dela (todos os clientes). */}
                {g.entregaId ? (
                  <Link href={`/admin/entregas/${g.entregaId}`} className="hover:underline" title={`Abrir a entrega ${g.entregaNome}`}>
                    {g.categoria} ›
                  </Link>
                ) : (
                  g.categoria
                )}
              </h3>
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                style={{ background: toneCor.bg, color: toneCor.fg }}
              >
                {g.tarefas.length}
              </span>
            </div>
            <div className="card divide-y divide-[rgba(21,21,33,0.06)] overflow-hidden p-0">
              {g.tarefas.map((t) => (
                <TarefaRow
                  key={t.tarefaId}
                  tarefa={t}
                  mostrarBotaoWpp={mostrarBotaoWpp}
                  visto={
                    visualizacoes
                      ? (t.postId && visualizacoes[t.postId]) || null
                      : undefined
                  }
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

