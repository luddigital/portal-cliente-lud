'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

/**
 * Entregar a arte: cola o link do Drive, põe no post e conclui a tarefa (vai pra aprovação).
 * Ou só salva o link no post e deixa a tarefa aberta, pra concluir depois.
 * Na alteração, o designer escreve o que mudou (vira comentário no post).
 */
export function AcoesArte({ tarefaId, jaTemArte, alteracao = false }: { tarefaId: string; jaTemArte: boolean; alteracao?: boolean }) {
  const router = useRouter();
  const [url, setUrl] = useState('');
  const [mudou, setMudou] = useState('');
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
      if (alteracao && mudou.trim()) await chamar({ acao: 'comentar', texto: mudou.trim(), alterado: true });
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

  // Só guarda o link no post, sem concluir: o designer conclui depois, quando quiser.
  async function soSalvarLink() {
    setOcupado(true);
    setMsg(null);
    try {
      await chamar({ acao: 'link', url: url.trim(), nome: 'Arte' });
      setUrl('');
      setMsg('Link salvo. A tarefa continua aberta: conclua quando quiser.');
      router.refresh();
    } catch (e: any) {
      setMsg(e?.message ?? 'Não deu certo');
    } finally {
      setOcupado(false);
    }
  }

  const link = url.trim();
  const valido = !link || /^https?:\/\//i.test(link);
  const faltaMudou = alteracao && mudou.trim().length < 3;
  return (
    <section className="flex flex-col gap-3 rounded-[18px] border-[1.5px] border-[#111113] bg-white p-[18px]">
      <h2 className="text-[16px] font-extrabold">{alteracao ? 'Entregar a alteração' : 'Entregar a arte'}</h2>
      <label className="flex flex-col gap-1.5 text-[10.5px] font-extrabold tracking-[0.08em] text-[#8A8A90]">
        LINK DA ARTE
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder={jaTemArte ? 'Só se mudou o link do Drive' : 'Cole o link do Drive'}
          className="rounded-[12px] border border-[#E2E2E5] px-3 py-2.5 text-[13px] font-medium tracking-normal text-[#111113] outline-none focus:border-[#111113]"
        />
      </label>
      {alteracao && (
        <label className="flex flex-col gap-1.5 text-[10.5px] font-extrabold tracking-[0.08em] text-[#8A8A90]">
          O QUE VOCÊ ALTEROU
          <textarea
            value={mudou}
            onChange={(e) => setMudou(e.target.value)}
            rows={3}
            placeholder="Ex.: troquei o título da capa e tirei a neve do 0:30"
            className="resize-y rounded-[12px] border border-[#E2E2E5] px-3 py-2.5 text-[13px] font-medium tracking-normal text-[#111113] outline-none focus:border-[#111113]"
          />
        </label>
      )}
      <button
        type="button"
        disabled={ocupado || feita || !valido || (!link && !jaTemArte) || faltaMudou}
        onClick={enviar}
        className="rounded-full bg-[#2E7D4F] px-4 py-[11px] text-[13.5px] font-bold text-white hover:bg-[#256641] disabled:opacity-40"
      >
        {ocupado ? 'Enviando…' : feita ? 'Enviada' : 'Enviar pra aprovação'}
      </button>
      <button
        type="button"
        disabled={ocupado || feita || !link || !valido}
        onClick={soSalvarLink}
        className="-mt-1 rounded-full border border-[#D6D6D9] bg-white px-4 py-[9px] text-[13px] font-bold text-[#46464B] hover:bg-[#F4F4F5] disabled:opacity-40"
      >
        Só salvar o link (concluir depois)
      </button>
      {msg && <p className="text-[12.5px] font-semibold text-[#46464B]">{msg}</p>}
    </section>
  );
}
