import { AlternarTema } from '@/app/_ui/Tema';
import Link from 'next/link';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { getColaboradorById } from '@/lib/notion';

/**
 * Casca da área da equipe (designers): menu do lado, no mesmo layout do admin.
 * Arte: Minhas artes, Alterações, Em aprovação, Entregues. Clientes: Briefing e identidade.
 */
export type AbaEquipe = 'artes' | 'alteracoes' | 'aprovacao' | 'entregues' | 'calendario' | 'clientes' | 'me';

const iniciais = (nome: string) =>
  nome
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('') || '?';

function Item({ href, ativo, rotulo, conta, alerta, children }: { href: string; ativo: boolean; rotulo: string; conta?: number; alerta?: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={ativo ? 'page' : undefined}
      className={`flex items-center gap-2 rounded-[9px] px-2.5 py-[7px] text-[13px] ${ativo ? 'bg-[#F4F4F5] font-bold text-[#111113]' : 'text-[#46464B] hover:bg-[#FAFAFA]'}`}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" className={ativo ? 'text-[#111113]' : 'text-[#8A8A90]'}>
        {children}
      </svg>
      {rotulo}
      {!!conta && (
        <span
          className="ml-auto grid h-[18px] min-w-[20px] place-items-center rounded-full px-[5px] text-[10.5px] font-extrabold"
          style={alerta ? { background: '#F6CFCB', color: '#7E211C' } : { background: '#111113', color: '#fff' }}
        >
          {conta}
        </span>
      )}
    </Link>
  );
}

export async function CascaEquipe({ aba, contas, como, children }: { aba: AbaEquipe; contas?: { artes?: number; alteracoes?: number }; como?: { nome: string; funcao: string | null } | null; children: React.ReactNode }) {
  const session = await getSession();
  const ehAdmin = !!session && env.auth.adminEmails.includes(session.email.trim().toLowerCase());
  const colab = session?.colaboradorId ? await getColaboradorById(session.colaboradorId).catch(() => null) : null;
  const nome = como?.nome ?? colab?.nome ?? (ehAdmin ? 'Luiza Sousa' : session?.email ?? '');
  const funcao = como ? `${como.funcao ?? 'Equipe'} · você vendo como` : colab?.funcao ?? (ehAdmin ? 'Lud.' : 'Equipe');

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#111113] lg:flex">
      <nav aria-label="Menu" className="flex flex-col gap-2.5 border-b border-[#E9E9EB] px-3 py-4 lg:sticky lg:top-0 lg:h-screen lg:w-[232px] lg:shrink-0 lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between px-2 pb-1.5">
          <b className="text-[17px] font-extrabold tracking-[-0.02em]">Lud.</b>
          <span className="text-[10.5px] font-extrabold tracking-[0.08em] text-[#8A8A90]">EQUIPE</span>
        </div>
        <div className="flex items-center gap-2.5 rounded-[14px] border border-[#EFEFF1] bg-white p-2.5">
          <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full bg-[#E2DDFA] text-[12px] font-extrabold text-[#3D3478]">{iniciais(nome)}</span>
          <span className="flex min-w-0 flex-col">
            <b className="truncate text-[13px] font-bold">{nome}</b>
            <span className="truncate text-[11.5px] text-[#636369]">{funcao}</span>
          </span>
        </div>
        <div className="flex flex-col gap-0.5 rounded-[14px] border border-[#EFEFF1] bg-white p-1">
          <span className="px-2 py-1.5 text-[11px] font-extrabold tracking-[0.08em] text-[#636369]">ARTE</span>
          <Item href="/equipe/arte" ativo={aba === 'artes'} rotulo="Minhas artes" conta={contas?.artes}>
            <rect x="3" y="3" width="18" height="18" rx="3" />
            <path d="m3 16 5-5 5 5 3-3 5 5" />
          </Item>
          <Item href="/equipe/arte?ver=alteracoes" ativo={aba === 'alteracoes'} rotulo="Alterações" conta={contas?.alteracoes} alerta>
            <path d="M12 20h9" />
            <path d="M16.4 3.6a2.1 2.1 0 0 1 3 3L7.4 18.6 3 20l1.4-4.4z" />
          </Item>
          <Item href="/equipe/arte?ver=aprovacao" ativo={aba === 'aprovacao'} rotulo="Em aprovação">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </Item>
          <Item href="/equipe/arte?ver=entregues" ativo={aba === 'entregues'} rotulo="Entregues">
            <path d="m5 12 5 5L20 7" />
          </Item>
        </div>
        <div className="flex flex-col gap-0.5 rounded-[14px] border border-[#EFEFF1] bg-white p-1">
          <span className="px-2 py-1.5 text-[11px] font-extrabold tracking-[0.08em] text-[#636369]">CLIENTES</span>
          <Item href="/equipe/calendario" ativo={aba === 'calendario'} rotulo="Calendário de postagem">
            <rect x="3" y="4" width="18" height="17" rx="3" />
            <path d="M3 9h18M8 2v4M16 2v4" />
          </Item>
          <Item href="/equipe/clientes" ativo={aba === 'clientes'} rotulo="Briefing e identidade">
            <circle cx="12" cy="12" r="9" />
            <circle cx="9" cy="9" r="1.2" />
            <circle cx="15" cy="9" r="1.2" />
            <circle cx="9" cy="15" r="1.2" />
          </Item>
        </div>
        <div className="mt-auto flex flex-col gap-1 px-2.5 pt-2 text-[12.5px] text-[#636369]">
          {ehAdmin && (
            <Link href="/admin" className="hover:text-[#111113]">
              Voltar ao admin
            </Link>
          )}
          <AlternarTema />
          <form action="/api/auth/logout" method="post">
            <button className="hover:text-[#111113]">Sair</button>
          </form>
        </div>
      </nav>
      <main className="min-w-0 flex-1 px-4 py-6 sm:px-9">{children}</main>
    </div>
  );
}
