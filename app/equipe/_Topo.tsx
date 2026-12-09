import { AlternarTema } from '@/app/_ui/Tema';
import Link from 'next/link';

/** Cabeçalho da área da equipe, com as abas Minha produção / Arte. */
export function TopoEquipe({ aba }: { aba: 'me' | 'arte' }) {
  const item = (href: string, chave: 'me' | 'arte', rotulo: string) => (
    <Link
      href={href}
      className={`rounded-full px-3 py-1 text-[12.5px] font-bold ${aba === chave ? 'bg-[#111113] text-white' : 'text-[#636369] hover:bg-[#F4F4F5]'}`}
    >
      {rotulo}
    </Link>
  );
  return (
    <header className="sticky top-0 z-10 border-b border-[rgba(21,21,33,0.08)] bg-white">
      <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-6 py-4 lg:max-w-6xl">
        <div>
          <div className="text-[20px] font-bold tracking-[-0.02em] text-ink">
            Lud<span className="font-light text-mauve">.</span>
          </div>
          <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-t3">Área da equipe</div>
        </div>
        <nav className="inline-flex rounded-full border border-[#E9E9EB] bg-white p-[3px]">
          {item('/equipe/me', 'me', 'Minha produção')}
          {item('/equipe/arte', 'arte', 'Arte')}
        </nav>
        <AlternarTema />
          <form action="/api/auth/logout" method="post">
          <button className="text-[12px] text-mauve transition hover:text-ink">Sair</button>
        </form>
      </div>
    </header>
  );
}
