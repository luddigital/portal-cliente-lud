'use client';

import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { CHAVE_ULTIMA_PAGINA } from '@/lib/estado-na-url';
import { destinoSeguro } from '@/lib/destino-seguro';

/**
 * Guarda a página aberta agora (com abas/filtros da URL). Se a sessão cair e a
 * pessoa precisar entrar de novo, o login manda ela de volta pra cá.
 */
export function LembrarPagina() {
  const pathname = usePathname();
  const sp = useSearchParams();
  const busca = sp?.toString() ?? '';
  useEffect(() => {
    const caminho = destinoSeguro(pathname + (busca ? `?${busca}` : ''));
    if (!caminho) return;
    try {
      window.localStorage.setItem(CHAVE_ULTIMA_PAGINA, caminho);
    } catch {
      /* localStorage indisponível — segue */
    }
  }, [pathname, busca]);
  return null;
}
