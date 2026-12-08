import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { ehDaEquipe } from '@/lib/equipe';
import { supabaseAdmin } from '@/lib/supabase';
import { listAllProjetos } from '@/lib/notion';
import { nomeCurtoDoProjeto } from '@/lib/rotas';
import { CascaEquipe } from '../_Casca';

export const dynamic = 'force-dynamic';

const semTraco = (s: string | null | undefined) => (s ?? '').replace(/-/g, '').toLowerCase();

/** Lista dos clientes com briefing e identidade visual. */
export default async function ClientesEquipePage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!ehDaEquipe(session)) redirect('/');
  const sb = await supabaseAdmin();
  const [projetos, { data }] = await Promise.all([
    listAllProjetos().catch(() => []),
    sb.from('clientes_briefing').select('projeto_id, briefing, identidade, pasta_identidade_url'),
  ]);
  const porId = new Map((data ?? []).map((r: any) => [semTraco(r.projeto_id), r]));
  const lista = projetos
    .filter((p) => /@/.test(p.nome ?? '') || porId.has(semTraco(p.id)))
    .map((p) => ({ id: p.id, handle: nomeCurtoDoProjeto(p.nome), r: porId.get(semTraco(p.id)) as any }))
    .sort((a, b) => a.handle.localeCompare(b.handle));

  return (
    <CascaEquipe aba="clientes">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-[18px]">
        <header>
          <p className="text-[12.5px] font-bold text-[#46464B]">Clientes</p>
          <h1 className="text-[30px] font-extrabold leading-[1.15] tracking-[-0.02em]">Briefing e identidade</h1>
        </header>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {lista.map((c) => (
            <Link key={c.id} href={`/equipe/clientes/${c.id}`} className="flex flex-col gap-2 rounded-[18px] border border-[#E9E9EB] bg-white p-4 hover:border-[#C9C9CE]">
              <b className="text-[15px] font-extrabold">{c.handle}</b>
              <span className="flex flex-wrap gap-1.5 text-[11.5px] font-bold">
                <span className={`rounded-full px-2.5 py-[3px] ${c.r?.briefing?.length ? 'bg-[#D8EDCF] text-[#2E5520]' : 'bg-[#F4F4F5] text-[#636369]'}`}>
                  {c.r?.briefing?.length ? 'Briefing' : 'Sem briefing'}
                </span>
                <span className={`rounded-full px-2.5 py-[3px] ${c.r?.identidade?.length ? 'bg-[#D8EDCF] text-[#2E5520]' : 'bg-[#F4F4F5] text-[#636369]'}`}>
                  {c.r?.identidade?.length ? 'Identidade' : 'Sem identidade'}
                </span>
                {c.r?.pasta_identidade_url && <span className="rounded-full bg-[#D3E2F3] px-2.5 py-[3px] text-[#24466B]">Pasta no Drive</span>}
              </span>
            </Link>
          ))}
        </div>
      </div>
    </CascaEquipe>
  );
}
