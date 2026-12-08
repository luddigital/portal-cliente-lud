'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

/** Comentários do post (os mesmos da página do post), com campo pra escrever. */
export function ComentariosArte({ tarefaId, comentarios }: { tarefaId: string; comentarios: { id: string; texto: string; criadoEm: string }[] }) {
  const router = useRouter();
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const quando = (iso: string) => {
    const d = new Date(iso);
    const f = (o: Intl.DateTimeFormatOptions) => d.toLocaleString('pt-BR', { ...o, timeZone: 'America/Sao_Paulo' });
    return `${f({ day: '2-digit', month: '2-digit' })} · ${f({ hour: '2-digit', minute: '2-digit' })}`;
  };
  async function enviar() {
    setOcupado(true);
    setErro(null);
    try {
      const r = await fetch(`/api/equipe/arte/${tarefaId}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ acao: 'comentar', texto }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? 'Não deu certo');
      setTexto('');
      router.refresh();
    } catch (e: any) {
      setErro(e?.message ?? 'Não deu certo');
    } finally {
      setOcupado(false);
    }
  }
  return (
    <section className="flex flex-col gap-3 rounded-[18px] border border-[#E9E9EB] bg-white px-5 py-[18px]">
      <div className="flex items-baseline gap-2">
        <h2 className="text-[16px] font-extrabold">Comentários</h2>
        <span className="text-[12.5px] text-[#A1A1A8]">{comentarios.length}</span>
      </div>
      {comentarios.length > 0 && (
        <ul className="flex flex-col gap-2">
          {[...comentarios].reverse().map((c) => (
            <li key={c.id} className="rounded-[12px] border border-[#F2F2F4] bg-[#FAFAFA] px-3.5 py-2.5">
              <p className="text-[11.5px] font-semibold text-[#8A8A90]">{quando(c.criadoEm)}</p>
              <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-[1.55] text-[#26262B]">{c.texto}</p>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-2">
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={2}
          placeholder="Escreve um comentário pra Luiza"
          className="resize-y rounded-[12px] border border-[#E2E2E5] px-3 py-2.5 text-[13px] outline-none focus:border-[#111113]"
        />
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={ocupado || texto.trim().length < 2}
            onClick={enviar}
            className="rounded-full bg-[#111113] px-4 py-[7px] text-[12.5px] font-bold text-white disabled:opacity-40"
          >
            {ocupado ? 'Enviando…' : 'Comentar'}
          </button>
          {erro && <span className="text-[12.5px] text-[#B42318]">{erro}</span>}
        </div>
      </div>
    </section>
  );
}
