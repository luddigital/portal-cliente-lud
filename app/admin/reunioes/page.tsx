import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { listAllProjetos } from '@/lib/notion';
import { listarReunioes } from '@/lib/supabase';
import { classificarProjeto } from '@/lib/projetoServico';
import { ReunioesView } from './ReunioesView';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export default async function ReunioesPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!env.auth.adminEmails.includes(session.email.trim().toLowerCase())) {
    redirect('/');
  }

  const [projetos, reunioes] = await Promise.all([
    listAllProjetos(),
    listarReunioes({ limite: 200 }),
  ]);

  const projetosOrdenados = [...projetos].sort((a, b) => a.nome.localeCompare(b.nome));

  return (
    <div className="min-h-screen bg-bg pb-16">
      <div className="mx-auto max-w-7xl px-6 pt-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[30px] font-extrabold leading-tight tracking-[-0.02em] text-[#111113]">
              Reuniões com clientes
            </h1>
            <p className="mt-1 text-[13.5px] text-[#46464B]">
              Agende, marque como feita e guarde as anotações.
            </p>
          </div>
        </div>
        <div className="mt-5">
          <ReunioesView
            reunioes={reunioes}
            projetos={projetosOrdenados.map((p) => ({
              id: p.id,
              nome: p.nome,
              servico: classificarProjeto(p.nome),
            }))}
          />
        </div>
      </div>
    </div>
  );
}
