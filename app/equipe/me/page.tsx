import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import {
  getColaboradorByEmail,
  getColaboradorById,
  listProducaoDoColaborador,
} from '@/lib/notion';
import { TopoEquipe } from '../_Topo';
import { ProducaoColaboradorView } from '@/app/_components/ProducaoColaboradorView';

export const dynamic = 'force-dynamic';

export default async function EquipeMePage() {
  const session = await getSession();
  if (!session) redirect('/login');

  // Pega o colaborador pela session (preferência) ou pelo email (fallback —
  // caso a session venha de antes da feature de colaborador existir).
  const colaborador = session.colaboradorId
    ? await getColaboradorById(session.colaboradorId)
    : await getColaboradorByEmail(session.email);

  if (!colaborador) {
    // Não é colaborador — manda pra área certa
    const ehAdmin = env.auth.adminEmails.includes(
      session.email.trim().toLowerCase(),
    );
    if (ehAdmin) redirect('/admin');
    redirect('/');
  }

  // Designer: a área dele agora é Minhas artes.
  if (/design/i.test(colaborador.funcao ?? '')) redirect('/equipe/arte');

  const { pendentes, concluidas } = colaborador.pessoaUserId
    ? await listProducaoDoColaborador(colaborador.pessoaUserId)
    : { pendentes: [], concluidas: [] };

  return (
    <div className="min-h-screen">
      <TopoEquipe aba="me" />

      <main className="mx-auto max-w-4xl lg:max-w-6xl px-6 py-10">
        <ProducaoColaboradorView
          colaborador={colaborador}
          pendentes={pendentes}
          concluidas={concluidas}
          fromSlug="equipe/me"
        />
      </main>
    </div>
  );
}
