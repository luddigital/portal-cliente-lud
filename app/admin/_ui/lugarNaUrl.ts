'use client';
/**
 * Guarda na URL onde a pessoa está (mês do calendário, visão…) sem recarregar a página,
 * pra que atualizar o navegador volte pro mesmo lugar.
 */
import { useEffect, useRef } from 'react';

export function lerDaUrl(chave: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return new URLSearchParams(window.location.search).get(chave);
  } catch {
    return null;
  }
}

export function gravarNaUrl(chave: string, valor: string | null) {
  if (typeof window === 'undefined') return;
  try {
    const u = new URL(window.location.href);
    if (valor == null || valor === '') u.searchParams.delete(chave);
    else u.searchParams.set(chave, valor);
    if (u.href !== window.location.href) window.history.replaceState(window.history.state, '', u.href);
  } catch {}
}

/**
 * Espelha `valor` no parâmetro `chave` da URL. Pula a 1ª renderização: é nela que o
 * componente ainda está com o padrão e vai ler da URL o lugar salvo.
 */
export function useEspelharNaUrl(chave: string, valor: string | null) {
  const primeira = useRef(true);
  useEffect(() => {
    if (primeira.current) {
      primeira.current = false;
      return;
    }
    gravarNaUrl(chave, valor);
  }, [chave, valor]);
}
