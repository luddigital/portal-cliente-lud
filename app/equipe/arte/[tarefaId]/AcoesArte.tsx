'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

/** Entregar a arte: cola o link (Drive/Canva), põe no post e conclui a tarefa (vai pra aprovação). */
export function AcoesArte({ tarefaId, jaTemArte }: { tarefaId: string; jaTemArte: boolean }) {
  const router = useRouter();
  const [url, setUrl] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [feita, setFeita] = useState(false);

  async function chamar(corpo: object) {
    const r = await fetch(`/api/equipe/arte/${tarefaId}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(corpo),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? 'Não deu certo');
  }

  async function enviar() {
    setOcupado(true);
    setMsg(null);
    try {
      if (url.trim()) await chamar({ acao: 'link', url: url.trim(), nome: 'Arte' });
      await chamar({ acao: 'concluir' });
      setFeita(true);
      setUrl('');
      setMsg('Enviada pra aprovação.');
      router.refresh();
    } catch (e: any) {
      setMsg(e?.message ?? 'Não deu certo');
    } finally {
      setOcupado(false);
    }
  }

  const link = url.trim();
  const valido = !link || /^https?:\/\//i.test(link);
  return (
    <section className="flex flex-col gap-3 rounded-[18px] border-[1.5px] border-[#111113] bg-white p-[18px]">
      <h2 className="text-[16px] font-extrabold">Entregar a arte</h2>
      <label className="flex flex-col gap-1.5 text-[10.5px] font-extrabold tracking-[0.08em] text-[#8A8A90]">
        LINK DA ARTE
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="Cole o link do Drive ou do Canva"
          className="rounded-[12px] border border-[#E2E2E5] px-3 py-2.5 text-[13px] font-medium tracking-normal text-[#111113] outline-none focus:border-[#111113]"
        />
      </label>
      <button
        type="button"
        disabled={ocupado || feita || !valido || (!link && !jaTemArte)}
        onClick={enviar}
        className="rounded-full bg-[#2E7D4F] px-4 py-[11px] text-[13.5px] font-bold text-white hover:bg-[#256641] disabled:opacity-40"
      >
        {ocupado ? 'Enviando…' : feita ? 'Enviada' : 'Enviar pra aprovação'}
      </button>
      {!link && !jaTemArte && !feita && <p className="text-[12px] text-[#636369]">Cole o link da arte pra enviar.</p>}
      {msg && <p className="text-[12.5px] font-semibold text-[#46464B]">{msg}</p>}
    </section>
  );
}
