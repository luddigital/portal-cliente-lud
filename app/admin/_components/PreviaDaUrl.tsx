'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { PreviaPostModal, haPreviaAberta } from '../aprovacoes/PreviaPostModal';
import { trocarParametrosNaUrl } from '@/lib/estado-na-url';

/**
 * Reabre o popup de prévia depois de recarregar a página: se a URL tem
 * ?previa=<post> e nenhuma tela abriu o popup, abre aqui. Fica no layout do admin,
 * então vale pra qualquer tela que use o PreviaPostModal.
 */
export function PreviaDaUrl() {
  const sp = useSearchParams();
  const postId = sp?.get('previa') ?? null;
  const tarefaId = sp?.get('previaTarefa') ?? null;
  const [aberta, setAberta] = useState<{ postId: string; tarefaId: string | null } | null>(null);

  useEffect(() => {
    if (!postId) {
      setAberta(null);
      return;
    }
    if (!aberta && !haPreviaAberta()) setAberta({ postId, tarefaId });
  }, [postId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!aberta) return null;
  return (
    <PreviaPostModal
      postId={aberta.postId}
      tarefaId={aberta.tarefaId}
      fechar={() => {
        setAberta(null);
        trocarParametrosNaUrl({ previa: null, previaTarefa: null, previaAba: null });
      }}
    />
  );
}
