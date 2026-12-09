import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { Suspense } from 'react';
import { Sidebar, TopbarMobile } from './_components/Sidebar';
import { AbrirPostEmPopup } from './_components/AbrirPostEmPopup';
import { AvisoWhatsapp } from './_components/AvisoWhatsapp';
import { AvisoCadeiasDuplicadas } from './_components/AvisoCadeiasDuplicadas';
import { AvisoNotionDesligado } from './_components/AvisoNotionDesligado';
import { RefrescoAposConcluir } from './_components/RefrescoAposConcluir';
import { PreviaDaUrl } from './_components/PreviaDaUrl';

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!env.auth.adminEmails.includes(session.email.trim().toLowerCase())) {
    redirect('/');
  }

  return (
    <div className="min-h-screen">
      <Sidebar />
      <TopbarMobile />
      <div className="conteudo-admin transition-[padding] lg:pl-[var(--sb,68px)]">
        <AvisoWhatsapp />
        <AvisoCadeiasDuplicadas />
        <AvisoNotionDesligado />
        <RefrescoAposConcluir />
        {children}
      </div>
      <AbrirPostEmPopup />
      {/* Popup de prévia que estava aberto antes de recarregar a página. */}
      <Suspense fallback={null}>
        <PreviaDaUrl />
      </Suspense>
    </div>
  );
}
