'use client';

import { startTransition, useEffect } from 'react';
import { useRouter } from 'next/navigation';

/**
 * Concluiu uma tarefa em qualquer lugar (lista, popup, página da tarefa): a tela de trás
 * relê os dados sozinha, sem ficar branca. Duas vezes: logo depois (o que o Notion já tem)
 * e uns segundos depois (quando o aquecimento terminou de trazer a versão nova).
 */
export function RefrescoAposConcluir() {
  const router = useRouter();
  useEffect(() => {
    let timers: ReturnType<typeof setTimeout>[] = [];
    function agendar() {
      timers.forEach(clearTimeout);
      timers = [6000, 20000].map((ms) => setTimeout(() => startTransition(() => router.refresh()), ms));
    }
    window.addEventListener('lud:tarefa-concluida', agendar);
    return () => {
      window.removeEventListener('lud:tarefa-concluida', agendar);
      timers.forEach(clearTimeout);
    };
  }, [router]);
  return null;
}
