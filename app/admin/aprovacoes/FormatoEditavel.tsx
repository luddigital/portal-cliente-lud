'use client';
/**
 * Formato do post + o que precisamos do cliente, editável no popup (só equipe).
 * Salvar troca o formato e ajusta as tarefas de material (cria ou exclui).
 */
import { useEffect, useRef, useState } from 'react';
import { emojiDoFormato } from '@/app/admin/esteira-copy/EsteiraNova';

const FORMATOS = ['Reels', 'Carrossel', 'Simples'] as const;
const PRECISAMOS: { valor: string; rotulo: string }[] = [
  { valor: 'Nada.', rotulo: 'Nada' },
  { valor: 'Informação', rotulo: 'Informação' },
  { valor: 'Produção Material', rotulo: 'Material' },
  { valor: 'Informação & Produção de Material', rotulo: 'Info + material' },
];

type Resposta = { criadas: { id: string; titulo: string; prazo: string | null }[]; excluidas: string[] };

function formatoInicial(f: string): string {
  if (/reel/i.test(f)) return 'Reels';
  if (/carross/i.test(f)) return 'Carrossel';
  if (/simples|foto|est[áa]tic/i.test(f)) return 'Simples';
  return '';
}

export function FormatoEditavel({
  postId,
  formato,
  demanda,
  aoSalvar,
}: {
  postId: string;
  formato: string;
  demanda: string | null;
  aoSalvar: (r: Resposta) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [fmt, setFmt] = useState(formatoInicial(formato));
  const [prec, setPrec] = useState(demanda ?? '');
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const caixa = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (aberto) return;
    setFmt(formatoInicial(formato));
    setPrec(demanda ?? '');
  }, [formato, demanda, aberto]);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  const mudouFmt = fmt && fmt !== formatoInicial(formato);

  async function salvar() {
    setSalvando(true);
    setErro(null);
    setMsg(null);
    try {
      const r = await fetch(`/api/admin/post/${postId}/formato`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // O que precisamos vai sempre: mesmo sem mudar, salvar confere as tarefas de material (cria as que faltam).
        body: JSON.stringify({ formato: mudouFmt ? fmt : undefined, precisamos: prec || undefined }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error ?? 'Não consegui salvar.');
      const partes: string[] = ['Salvo.'];
      if (j.criadas?.length) partes.push(`Criei ${j.criadas.map((c: any) => c.titulo).join(' e ')}.`);
      if (j.reabertas?.length) partes.push(`Reabri ${j.reabertas.join(' e ')}.`);
      if (j.jaTinha) partes.push('A tarefa de material já está aberta.');
      if (j.excluidas?.length) partes.push(`Excluí ${j.excluidas.length} ${j.excluidas.length === 1 ? 'tarefa' : 'tarefas'} de material.`);
      setMsg(partes.join(' '));
      aoSalvar({ criadas: j.criadas ?? [], excluidas: j.excluidas ?? [] });
    } catch (e: any) {
      setErro(e?.message ?? 'Não consegui salvar.');
    } finally {
      setSalvando(false);
    }
  }

  const pilula = (on: boolean) =>
    `rounded-full border px-3 py-1 text-[12.5px] font-semibold ${on ? 'border-[#111113] bg-[#111113] text-white' : 'border-[#D6D6D9] bg-white text-[#46464B] hover:bg-[#F4F4F5]'}`;
  const precCurto = PRECISAMOS.find((p) => p.valor === demanda)?.rotulo;

  return (
    <span ref={caixa} className="relative">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        title="Mudar formato e o que precisamos do cliente"
        className="inline-flex items-center gap-1 whitespace-nowrap rounded-[8px] px-1.5 py-0.5 text-[12.5px] font-semibold text-[#636369] hover:bg-[#F4F4F5] hover:text-[#111113]"
      >
        {emojiDoFormato(formato) ?? '📝'} {formato || 'Formato'}
        {precCurto && precCurto !== 'Nada' && <span className="text-[#8A8A90]">· precisa de {precCurto.toLowerCase()}</span>}
        <span className="text-[10px] opacity-60">▾</span>
      </button>
      {aberto && (
        <div className="absolute left-0 top-[calc(100%+6px)] z-30 flex w-[340px] flex-col gap-3 rounded-[16px] border border-[#E9E9EB] bg-white p-4 shadow-[0_14px_36px_rgba(17,17,19,0.16)]">
          <div className="flex flex-col gap-1.5">
            <span className="text-[10.5px] font-bold uppercase tracking-[.08em] text-[#8A8A90]">Formato</span>
            <div className="flex flex-wrap gap-1.5">
              {FORMATOS.map((f) => (
                <button key={f} type="button" onClick={() => setFmt(f)} className={pilula(fmt === f)}>
                  {emojiDoFormato(f) ?? ''} {f}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[10.5px] font-bold uppercase tracking-[.08em] text-[#8A8A90]">Precisamos do cliente</span>
            <div className="flex flex-wrap gap-1.5">
              {PRECISAMOS.map((p) => (
                <button key={p.valor} type="button" onClick={() => setPrec(p.valor)} className={pilula(prec === p.valor)}>
                  {p.rotulo}
                </button>
              ))}
            </div>
            <span className="text-[11.5px] text-[#8A8A90]">Com material, entram as tarefas de materiais antes da arte. Sem material, as abertas saem.</span>
          </div>
          <div className="flex items-center justify-end gap-2">
            {erro && <span className="mr-auto text-[11.5px] text-[#B42318]">{erro}</span>}
            {msg && !erro && <span className="mr-auto text-[11.5px] text-[#2E7D4F]">{msg}</span>}
            <button
              type="button"
              disabled={salvando || (!mudouFmt && !prec)}
              onClick={salvar}
              className="rounded-full bg-[#111113] px-4 py-1.5 text-[12.5px] font-bold text-white disabled:opacity-40"
            >
              {salvando ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        </div>
      )}
    </span>
  );
}
