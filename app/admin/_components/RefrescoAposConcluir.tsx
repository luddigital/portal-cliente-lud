'use client';

import { startTransition, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';

/**
 * Concluiu uma tarefa em qualquer lugar (lista, popup, página da tarefa): a tela de trás
 * relê os dados sozinha, sem ficar branca. Duas vezes: logo depois (o que o Notion já tem)
 * e uns segundos depois (quando o aquecimento terminou de trazer a versão nova).
 */
export function RefrescoAposConcluir() {
  const router = useRouter();
  const pathname = usePathname();
  // Na lista de Tarefas a própria tela tira a linha concluída; recarregar tudo bagunça a ordem.
  const pular = pathname === '/admin/tarefas';
  useEffect(() => {
    if (pular) return;
    let timers: ReturnType<typeof setTimeout>[] = [];
    function agendar() {
      timers.forEach(clearTimeout);
      timers = [6000, 20000].map((ms) => setTimeout(() => startTransition(() => router.refresh()), ms));
    }
    window.addEventListener('lud:tarefa-concluida', agendar);
    // Pedido de alteração, copy refeita pelo Claude etc.: mesma releitura.
    window.addEventListener('lud:dados-mudaram', agendar);
    return () => {
      window.removeEventListener('lud:tarefa-concluida', agendar);
      window.removeEventListener('lud:dados-mudaram', agendar);
      timers.forEach(clearTimeout);
    };
  }, [router, pular]);
  return null;
}
