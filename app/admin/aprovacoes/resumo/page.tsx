import { redirect } from 'next/navigation';
import { SemPiscar as Suspense } from '@/app/_ui/SemPiscar';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { diaDoProximoEnvio, planejarResumo, rotuloDoDia } from '@/lib/resumo-tarde';
import { Cabecalho, Pagina } from '../../_ui/lud';
import { Trilha } from '../../_components/Trilha';
import { ResumoLista } from './ResumoLista';

export const dynamic = 'force-dynamic';
// Sem a reserva do cache (logo depois de concluir) a leitura do Notion pode passar de 15s.
export const maxDuration = 60;

/** Comunicados: revisão do que sai no grupo de cada cliente (seg, qua e sex às 10h). */
export default async function ResumoPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!env.auth.adminEmails.includes(session.email.trim().toLowerCase())) redirect('/');
  return (
    <Pagina>
      <Trilha itens={[{ rotulo: 'Comunicação' }, { rotulo: 'Comunicados' }]} />
      <Cabecalho
        titulo="Comunicados"
        sub="Segunda, quarta e sexta às 10h, sai sozinho no grupo de cada cliente tudo que está com ele no portal: aprovar pauta e post, mandar materiais e informações. Atrasado aparece primeiro. Antes disso, revise aqui: tire post, edite o texto, pule o cliente ou mande na hora."
      />
      <Suspense fallback={<div className="h-[420px] animate-pulse rounded-[20px] bg-[#F0F0F1]" />}>
        <Conteudo />
      </Suspense>
    </Pagina>
  );
}

async function Conteudo() {
  try {
    const dia = diaDoProximoEnvio();
    return <ResumoLista clientes={await planejarResumo(dia)} rotuloEnvio={`${rotuloDoDia(dia)} às 10h`} />;
  } catch (err: any) {
    return <div className="rounded-[16px] border border-[#F3C4BE] bg-[#FBE3E0] px-5 py-4 text-[13.5px] text-[#7E211C]">Não consegui montar o resumo ({err?.message ?? 'erro'}).</div>;
  }
}
