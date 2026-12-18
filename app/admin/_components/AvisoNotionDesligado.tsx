'use client';

import { useEffect, useState } from 'react';

/**
 * Faixa no topo do admin enquanto o Notion está desligado (o portal é o original).
 * "Voltar pro Notion" devolve pro Notion o que o portal mexeu e religa (lib/voltar-notion).
 */
export function AvisoNotionDesligado() {
  const [estado, setEstado] = useState<{ desligado: boolean; mexidasNoPortal: number } | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const chamar = (notion: string) =>
    fetch('/api/admin/espelho', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ notion }) }).then((r) => r.json());
  useEffect(() => {
    chamar('estado').then(setEstado).catch(() => {});
  }, []);
  if (msg) return <div className="border-b border-[#CFE6D6] bg-[#EEF7F1] px-4 py-2 text-center text-[13px] text-[#1E5B35]">{msg}</div>;
  if (!estado?.desligado) return null;
  return (
    <div className="hidden flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-[#E9E9EB] bg-[#F4F4F5] px-4 py-2 text-[13px] text-[#46464B] md:flex">
      <b className="text-[#111113]">Notion desligado</b>
      <span>o portal é o original · {estado.mexidasNoPortal} {estado.mexidasNoPortal === 1 ? 'página mexida' : 'páginas mexidas'} só aqui</span>
      {!confirmar ? (
        <button type="button" onClick={() => setConfirmar(true)} className="rounded-full border border-[#D6D6D9] bg-white px-3 py-[3px] text-[12px] font-extrabold hover:bg-[#FAFAFA]">
          Voltar pro Notion
        </button>
      ) : (
        <span className="flex items-center gap-2">
          <span>Manda tudo pro Notion e religa?</span>
          <button
            type="button"
            disabled={ocupado}
            onClick={async () => {
              setOcupado(true);
              const r = await chamar('voltar').catch((e) => ({ erro: String(e) }));
              const v = r?.volta;
              setMsg(
                v
                  ? `Notion ligado de novo. Voltaram pro Notion: ${v.criadas} criadas, ${v.atualizadas} atualizadas, ${v.lixeira} na lixeira, ${v.blocos} blocos.${v.erros?.length ? ` ${v.erros.length} não foram (me avisa).` : ''}`
                  : 'Não deu certo. Tenta de novo.',
              );
              setOcupado(false);
            }}
            className="rounded-full bg-[#111113] px-3 py-[3px] text-[12px] font-extrabold text-white disabled:opacity-50"
          >
            {ocupado ? 'Voltando…' : 'Sim, voltar'}
          </button>
          <button type="button" onClick={() => setConfirmar(false)} className="text-[12px] font-semibold underline">
            Cancelar
          </button>
        </span>
      )}
    </div>
  );
}
