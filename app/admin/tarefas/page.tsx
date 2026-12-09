import { SemPiscar as Suspense } from '@/app/_ui/SemPiscar';
import { nomeCurtoDoProjeto } from '@/lib/rotas';
import { Trilha } from '../_components/Trilha';
import Link from 'next/link';
import { FASES, type Fase } from '@/lib/macroCalendarios';

/** Página Produção de pauta (artefato do Claude): onde a pauta e a copy são feitas. */
const PRODUCAO_DE_PAUTA = 'https://claude.ai/artifact/GicKER7PEe8jnu9MaBbXo9';
const NOME_MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
import { TarefasNotion } from './TarefasNotion';
import { montarLinhasDeTarefas } from './linhas';

export const dynamic = 'force-dynamic';
// Sem a reserva do cache (logo depois de concluir) a leitura do Notion pode passar de 15s.
export const maxDuration = 60;

const semTraco = (s: string) => s.replace(/-/g, '');

/** Tarefas: igual à "Gestão de Projetos" do Notion, por aba (atrasadas, hoje, amanhã…) e por pessoa. */
export default function TarefasPage({ searchParams }: { searchParams: { pessoa?: string; projeto?: string; mes?: string; fase?: string } }) {
  const mes = /^\d{4}-\d{2}$/.test(searchParams.mes ?? '') ? searchParams.mes! : undefined;
  const fase = FASES.some((f) => f.id === searchParams.fase) ? (searchParams.fase as Fase) : undefined;
  return (
    <main className="mx-auto max-w-4xl space-y-5 px-6 py-8 lg:max-w-7xl">
      <div className="space-y-2">
        <Trilha itens={[{ rotulo: 'Tarefas' }]} />
        <h1 className="text-[30px] font-bold tracking-[-0.03em] text-ink">Tarefas</h1>
      </div>
      <Suspense fallback={<div className="h-[420px] animate-pulse rounded-2xl bg-white/60" />}>
        <Lista pessoa={searchParams.pessoa} projeto={searchParams.projeto} mes={mes} fase={fase} />
      </Suspense>
    </main>
  );
}

async function Lista({ pessoa, projeto, mes, fase }: { pessoa?: string; projeto?: string; mes?: string; fase?: Fase }) {
  const { linhas, hoje, nomeProjeto } = await montarLinhasDeTarefas({ projeto, mes, fase });

  const filtrado = !!(mes || fase);
  const lista = <TarefasNotion tarefas={linhas} hoje={hoje} pessoaInicial={pessoa ?? (filtrado ? 'todas' : undefined)} limparFiltros={filtrado} />;
  if (!mes && !fase) return lista;

  // Cabeçalho do filtro: o que está aberto, e onde agir quando a etapa é feita fora do portal.
  const nomeCli = projeto ? nomeCurtoDoProjeto(nomeProjeto.get(semTraco(projeto)) ?? '') : '';
  const nomeFase = fase ? FASES.find((f) => f.id === fase)?.nome : null;
  const naPaginaDePauta = fase === 'pauta' || fase === 'copy';
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 rounded-[16px] border border-[#E9E9EB] bg-white px-4 py-3">
        <span className="text-[13px] text-[#636369]">Mostrando</span>
        {nomeCli && <b className="text-[13.5px]">{nomeCli}</b>}
        {mes && <span className="rounded-full bg-[#F4F4F5] px-2.5 py-[3px] text-[12px] font-bold capitalize">posts de {NOME_MES[Number(mes.slice(5, 7)) - 1]}</span>}
        {nomeFase && <span className="rounded-full bg-[#F4F4F5] px-2.5 py-[3px] text-[12px] font-bold">{nomeFase}</span>}
        <span className="text-[12.5px] text-[#8A8A90]">· {linhas.length} {linhas.length === 1 ? 'tarefa' : 'tarefas'}</span>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {naPaginaDePauta && (
            <a href={PRODUCAO_DE_PAUTA} target="_blank" rel="noreferrer" className="rounded-full bg-[#111113] px-3.5 py-1.5 text-[12.5px] font-bold text-white hover:bg-[#2C2C30]">
              {fase === 'pauta' ? 'Fazer a pauta' : 'Fazer a copy'} na Produção de pauta ↗
            </a>
          )}
          <Link href={projeto ? `/admin/tarefas?projeto=${projeto}` : '/admin/tarefas'} className="rounded-full border border-[#D6D6D9] bg-white px-3 py-1.5 text-[12.5px] font-bold hover:bg-[#F4F4F5]">
            Ver todas as tarefas
          </Link>
        </span>
      </div>
      {linhas.length === 0 ? (
        <div className="rounded-[16px] border border-dashed border-[#D6D6D9] px-5 py-8 text-center text-[13px] text-[#636369]">
          {fase === 'pauta' ? 'Nenhuma tarefa aberta aqui. A pauta desse mês se faz na página Produção de pauta.' : 'Nenhuma tarefa aberta nesse filtro.'}
        </div>
      ) : (
        lista
      )}
    </div>
  );
}
