import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { Sidebar, TopbarMobile } from './Sidebar';
import { AbrirPostEmPopup } from './AbrirPostEmPopup';

/**
 * Páginas fora de /admin que estão no menu (Programação, Objetivos da semana):
 * pra admin aparecem dentro do mesmo layout (menu do lado); colaborador vê a página sozinha.
 */
export async function CascaAdminSeAdmin({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  const ehAdmin = !!session && env.auth.adminEmails.includes(session.email.trim().toLowerCase());
  if (!ehAdmin) return <>{children}</>;
  return (
    <div className="min-h-screen">
      <Sidebar />
      <TopbarMobile />
      <div className="conteudo-admin transition-[padding] lg:pl-[var(--sb,68px)]">{children}</div>
      <AbrirPostEmPopup />
    </div>
  );
}
