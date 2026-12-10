'use client';

import { useCallback } from 'react';
import { useSearchParams } from 'next/navigation';

/**
 * Guarda estados de tela (aba, filtro, popup aberto…) na URL, pra que recarregar
 * a página ou copiar o link devolva a pessoa pra MESMA tela.
 *
 * Usa history.replaceState: não cria entrada nova no histórico (o "voltar" do
 * navegador continua indo pra página anterior) e não refaz a página no servidor.
 * O Next 14.2 escuta o replaceState, então o useSearchParams acompanha a mudança.
 */
export function trocarParametrosNaUrl(mudancas: Record<string, string | null | undefined>) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  for (const [chave, valor] of Object.entries(mudancas)) {
    if (valor === null || valor === undefined || valor === '') url.searchParams.delete(chave);
    else url.searchParams.set(chave, valor);
  }
  const atual = window.location.pathname + window.location.search + window.location.hash;
  const novo = url.pathname + url.search + url.hash;
  if (novo !== atual) window.history.replaceState(null, '', novo);
}

/** Tira da URL os parâmetros de popup (pra links de "voltar" não reabrirem o popup). */
export function semParametrosDePopup(caminhoComBusca: string) {
  const url = new URL(caminhoComBusca, 'http://x');
  for (const k of ['previa', 'previaTarefa', 'previaAba']) url.searchParams.delete(k);
  return url.pathname + url.search;
}

/**
 * Igual a useState<string>, mas o valor mora num parâmetro da URL.
 * O valor padrão não aparece na URL (fica limpa). `validos` descarta lixo.
 */
export function useEstadoNaUrl<T extends string>(
  chave: string,
  padrao: T,
  validos?: readonly T[],
): [T, (v: T) => void] {
  const sp = useSearchParams();
  const bruto = sp?.get(chave) ?? null;
  const valor = (bruto !== null && (!validos || (validos as readonly string[]).includes(bruto)) ? bruto : padrao) as T;
  const mudar = useCallback(
    (v: T) => trocarParametrosNaUrl({ [chave]: v === padrao ? null : v }),
    [chave, padrao],
  );
  return [valor, mudar];
}

/** Chave do localStorage com a última página aberta (usada pelo login pra voltar pra ela). */
export const CHAVE_ULTIMA_PAGINA = 'lud:ultima-pagina';
