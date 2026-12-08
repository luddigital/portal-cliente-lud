import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { lerBriefing } from '@/lib/briefing-cliente';
import { listAllProjetos } from '@/lib/notion';
import { nomeCurtoDoProjeto } from '@/lib/rotas';
import { CascaEquipe } from '../../../_Casca';
import { EditorBriefing } from './EditorBriefing';

export const dynamic = 'force-dynamic';

const semTraco = (s: string | null | undefined) => (s ?? '').replace(/-/g, '').toLowerCase();

export default async function EditarBriefingPage({ params }: { params: { projetoId: string } }) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!env.auth.adminEmails.includes(session.email.trim().toLowerCase())) redirect(`/equipe/clientes/${params.projetoId}`);
  const [projetos, b] = await Promise.all([listAllProjetos().catch(() => []), lerBriefing(params.projetoId)]);
  const projeto = projetos.find((p) => semTraco(p.id) === semTraco(params.projetoId));
  return (
    <CascaEquipe aba="clientes">
      <EditorBriefing
        projetoId={params.projetoId}
        handle={nomeCurtoDoProjeto(projeto?.nome)}
        inicial={{
          briefing: b?.briefing ?? [],
          identidade: b?.identidade ?? [],
          links: b?.links ?? [],
          pastaIdentidadeUrl: b?.pastaIdentidadeUrl ?? '',
        }}
      />
    </CascaEquipe>
  );
}
