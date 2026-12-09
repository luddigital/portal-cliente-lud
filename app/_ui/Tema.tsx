'use client';
/**
 * Modo claro / escuro, escolhido por cada pessoa (fica guardado no navegador dela, cookie `lud_tema`).
 * O layout raiz lê o cookie e já abre no tema certo, sem piscar.
 */
import { useEffect, useState } from 'react';

export type Tema = 'claro' | 'escuro';

function aplicar(t: Tema) {
  document.documentElement.dataset.tema = t;
  document.cookie = `lud_tema=${t}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
}

export function AlternarTema({ variante = 'texto' }: { variante?: 'texto' | 'icone' | 'lista' }) {
  const [tema, setTema] = useState<Tema>('claro');
  useEffect(() => {
    setTema(document.documentElement.dataset.tema === 'escuro' ? 'escuro' : 'claro');
  }, []);
  const trocar = () => {
    const novo: Tema = tema === 'escuro' ? 'claro' : 'escuro';
    aplicar(novo);
    setTema(novo);
  };
  const rotulo = tema === 'escuro' ? 'Modo claro' : 'Modo escuro';
  const icone =
    tema === 'escuro' ? (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    ) : (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
      </svg>
    );
  if (variante === 'icone')
    return (
      <button type="button" onClick={trocar} title={rotulo} className="flex h-[38px] w-[38px] items-center justify-center rounded-[11px] text-[#8A8A90] hover:bg-[#F0F0F1] hover:text-[#111113]">
        {icone}
      </button>
    );
  if (variante === 'lista')
    return (
      <button type="button" onClick={trocar} className="flex w-full items-center gap-3 rounded-[9px] px-2.5 py-2 text-[13px] text-[#46464B] transition hover:bg-white hover:text-[#111113]">
        <span className="text-[#8A8A90]">{icone}</span>
        {rotulo}
      </button>
    );
  return (
    <button type="button" onClick={trocar} className="self-start text-left hover:text-[#111113]">
      {rotulo}
    </button>
  );
}
