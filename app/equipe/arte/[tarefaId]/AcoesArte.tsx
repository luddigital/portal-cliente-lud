'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

/** Colar o link da arte (Drive/Canva) e concluir a tarefa. Grava no Notion. */
export function AcoesArte({ tarefaId }: { tarefaId: string }) {
  const router = useRouter();
  const [url, setUrl] = useState('');
  const [nome, setNome] = useState('');
  const [ocupado, setOcupado] = useState<'link' | 'concluir' | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [feita, setFeita] = useState(false);

  async function enviar(acao: 'link' | 'concluir') {
    setOcupado(acao);
    setMsg(null);
    try {
      const r = await fetch(`/api/equipe/arte/${tarefaId}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(acao === 'link' ? { acao, url, nome } : { acao }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? 'Não deu certo');
      if (acao === 'link') {
        setUrl('');
        setNome('');
        setMsg('Arte colocada no post.');
      } else {
        setFeita(true);
        setMsg('Tarefa concluída. A próxima etapa já foi liberada.');
      }
      router.refresh();
    } catch (e: any) {
      setMsg(e?.message ?? 'Não deu certo');
    } finally {
      setOcupado(null);
    }
  }

  return (
    <section className="flex flex-col gap-2.5 rounded-[14px] border border-[#111113] bg-white p-4">
      <b className="text-[12px] font-bold uppercase tracking-[0.06em] text-[#8A8A90]">Entregar a arte</b>
      <input
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="Link da arte (Drive ou Canva)"
        className="rounded-[10px] border border-[#E9E9EB] px-3 py-2 text-[13.5px]"
      />
      <input
        value={nome}
        onChange={(e) => setNome(e.target.value)}
        placeholder="Nome (opcional, ex.: Capa + 6 cards)"
        className="rounded-[10px] border border-[#E9E9EB] px-3 py-2 text-[13.5px]"
      />
      <button
        type="button"
        disabled={!url.trim() || !!ocupado}
        onClick={() => enviar('link')}
        className="rounded-full border border-[#111113] px-4 py-2 text-[13px] font-bold disabled:opacity-40"
      >
        {ocupado === 'link' ? 'Salvando…' : 'Colocar no post'}
      </button>
      <button
        type="button"
        disabled={!!ocupado || feita}
        onClick={() => enviar('concluir')}
        className="btn-enviar rounded-full px-4 py-2 text-[13px] font-bold disabled:opacity-40"
      >
        {ocupado === 'concluir' ? 'Concluindo…' : feita ? 'Concluída' : 'Concluir tarefa'}
      </button>
      {msg && <p className="text-[12.5px] font-semibold text-[#46464B]">{msg}</p>}
    </section>
  );
}
