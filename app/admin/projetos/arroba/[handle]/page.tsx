import { notFound, redirect } from 'next/navigation';
import { listAllProjetos } from '@/lib/notion';
import { nomeCurtoDoProjeto, rotas } from '@/lib/rotas';

export const dynamic = 'force-dynamic';

/** /admin/projetos/arroba/<handle>: leva pro projeto daquele @ (pra qualquer @ na tela virar link). */
export default async function ProjetoPeloArroba({ params }: { params: { handle: string } }) {
  const alvo = decodeURIComponent(params.handle).replace(/^@/, '').toLowerCase();
  const projetos = await listAllProjetos();
  const p = projetos.find((x: any) => nomeCurtoDoProjeto(x.nome).replace(/^@/, '').toLowerCase() === alvo);
  if (!p) notFound();
  redirect(rotas.projeto(p.id));
}
