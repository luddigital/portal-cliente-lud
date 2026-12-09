'use client';

import { useEffect, useRef } from 'react';

/**
 * Aviso entre telas: o popup do post (PreviaPostModal) dispara 'lud:post-mudou' quando fecha
 * depois de alguma mudança (concluiu etapa, mudou prazo, pediu alteração…). Calendários e listas
 * que guardam os posts no próprio estado escutam e recarregam, pra etapa/status aparecer certo na hora.
 */
export const EVENTO_POST_MUDOU = 'lud:post-mudou';

export function avisarPostMudou(postId: string) {
  try {
    window.dispatchEvent(new CustomEvent(EVENTO_POST_MUDOU, { detail: { postId } }));
  } catch {}
}

export function useAoMudarPost(fn: (postId: string) => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const h = (e: Event) => ref.current((e as CustomEvent).detail?.postId ?? '');
    window.addEventListener(EVENTO_POST_MUDOU, h);
    return () => window.removeEventListener(EVENTO_POST_MUDOU, h);
  }, []);
}
