'use client';
/**
 * Criar um post avulso no calendário do projeto: tema, dia, formato e o que precisamos do cliente.
 * Usa a mesma criação da Nova pauta (/api/admin/pauta/criar).
 */
import { CampoData } from '@/app/_ui/CampoData';
import { useState } from 'react';

const FORMATOS = [
  ['Reels', '182d04d2-3b4a-80f2-955b-fde5c08dffae'],
  ['Carrossel', '182d04d2-3b4a-805a-b410-ecd5b89e24ae'],
  ['Simples', '182d04d2-3b4a-8040-af07-dae6684ffe1d'],
] as const;
const PRECISAMOS = [
  ['Nada', 'Nada.'],
  ['Informação', 'Informação'],
  ['Material', 'Produção Material'],
  ['Info + material', 'Informação & Produção de Material'],
] as const;

export function NovoPost({ projetoId, data, fechar, criado }: { projetoId: string; data: string; fechar: () => void; criado: (id: string) => void }) {
  const [titulo, setTitulo] = useState('');
  const [dia, setDia] = useState(data);
  const [formato, setFormato] = useState<string>(FORMATOS[1][1]);
  const [prec, setPrec] = useState<string>('Nada.');
  const [ideia, setIdeia] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function criar() {
    setSalvando(true);
    setErro(null);
    try {
      const r = await fetch('/api/admin/pauta/criar', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ projetoId, data: dia, titulo, formatoId: formato, demanda: prec, ideia }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error ?? 'Não consegui criar o post.');
      criado(j.postId ?? j.id ?? '');
    } catch (e: any) {
      setErro(e?.message ?? 'Não consegui criar o post.');
      setSalvando(false);
    }
  }

  const pilula = (on: boolean) =>
    `rounded-full border px-3 py-1 text-[12.5px] font-semibold ${on ? 'border-[#111113] bg-[#111113] text-white' : 'border-[#D6D6D9] bg-white text-[#46464B] hover:bg-[#F4F4F5]'}`;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(17,17,19,0.35)] p-4" onClick={fechar}>
      <div className="flex w-full max-w-[460px] flex-col gap-4 rounded-[20px] bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <b className="text-[17px] font-extrabold">Novo post</b>
          <button type="button" onClick={fechar} aria-label="Fechar" className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F4F4F5] text-[16px] text-[#46464B]">×</button>
        </div>
        <label className="flex flex-col gap-1.5 text-[10.5px] font-extrabold tracking-[0.08em] text-[#8A8A90]">
          TEMA DO POST
          <input
            autoFocus
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && titulo.trim() && !salvando && criar()}
            placeholder="Ex.: 5 lugares pra ver neve em Paris"
            className="rounded-[12px] border border-[#D6D6D9] px-3 py-2.5 text-[14px] font-semibold tracking-normal text-[#111113] outline-none focus:border-[#111113]"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-[10.5px] font-extrabold tracking-[0.08em] text-[#8A8A90]">
          DIA
          <CampoData value={dia} onChange={(e) => setDia(e.target.value)} className="w-fit rounded-full border border-[#D6D6D9] px-3 py-1.5 text-[13px] font-semibold tracking-normal text-[#111113]" />
        </label>
        <div className="flex flex-col gap-1.5">
          <span className="text-[10.5px] font-extrabold tracking-[0.08em] text-[#8A8A90]">FORMATO</span>
          <div className="flex flex-wrap gap-1.5">
            {FORMATOS.map(([r, id]) => (
              <button key={id} type="button" onClick={() => setFormato(id)} className={pilula(formato === id)}>{r}</button>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-[10.5px] font-extrabold tracking-[0.08em] text-[#8A8A90]">PRECISAMOS DO CLIENTE</span>
          <div className="flex flex-wrap gap-1.5">
            {PRECISAMOS.map(([r, v]) => (
              <button key={v} type="button" onClick={() => setPrec(v)} className={pilula(prec === v)}>{r}</button>
            ))}
          </div>
        </div>
        <label className="flex flex-col gap-1.5 text-[10.5px] font-extrabold tracking-[0.08em] text-[#8A8A90]">
          IDEIA (OPCIONAL)
          <textarea value={ideia} onChange={(e) => setIdeia(e.target.value)} rows={3} className="rounded-[12px] border border-[#D6D6D9] px-3 py-2 text-[13.5px] font-normal tracking-normal text-[#111113] outline-none focus:border-[#111113]" />
        </label>
        <div className="flex items-center justify-end gap-2">
          {erro && <span className="mr-auto text-[12px] text-[#B42318]">{erro}</span>}
          <button type="button" onClick={fechar} className="rounded-full px-3.5 py-1.5 text-[13px] font-semibold text-[#636369] hover:bg-[#F4F4F5]">Cancelar</button>
          <button type="button" disabled={!titulo.trim() || !dia || salvando} onClick={criar} className="rounded-full bg-[#111113] px-4 py-1.5 text-[13px] font-bold text-white disabled:opacity-40">
            {salvando ? 'Criando…' : 'Criar post'}
          </button>
        </div>
      </div>
    </div>
  );
}
