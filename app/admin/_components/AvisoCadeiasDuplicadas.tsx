'use client';

import { useEffect, useState } from 'react';

type Item = { postId: string; post: string; tarefaId: string; tarefa: string };

/**
 * Faixa no topo do admin quando um post tem a cadeia de tarefas repetida (duas "Arte"…).
 * Mostra os posts e, por post, o botão que manda a cópia antiga (só as tarefas não feitas)
 * pra lixeira do Notion. Nada sai sem o clique.
 */
export function AvisoCadeiasDuplicadas() {
  const [itens, setItens] = useState<Item[]>([]);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aberto, setAberto] = useState(false);
  const chamar = (corpo: object) =>
    fetch('/api/admin/espelho', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j?.duplicadas ?? []) as Item[]);
  const ver = () => chamar({ duplicadas: 'ver' }).then(setItens).catch(() => {});
  useEffect(() => {
    ver();
  }, []);
  if (!itens.length) return null;
  const posts = [...new Map(itens.map((i) => [i.postId, i.post])).entries()];
  return (
    <div className="border-b border-[#F3D3D3] bg-[#FDF6F6] px-4 py-2 text-[13px] text-[#7E211C]">
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
        <b>
          ⚠️ {posts.length} {posts.length === 1 ? 'post está' : 'posts estão'} com as tarefas repetidas
        </b>
        <button type="button" onClick={() => setAberto(!aberto)} className="font-semibold underline underline-offset-2">
          {aberto ? 'Fechar' : 'Ver quais'}
        </button>
      </div>
      {aberto && (
        <ul className="mx-auto mt-2 flex max-w-[760px] flex-col gap-1.5">
          {posts.map(([id, nome]) => {
            const n = itens.filter((i) => i.postId === id).length;
            return (
              <li key={id} className="flex items-center gap-3 rounded-[10px] bg-white px-3 py-2 text-[#111113]">
                <span className="min-w-0 flex-1 truncate font-semibold" title={nome}>
                  {nome}
                </span>
                <span className="shrink-0 text-[12px] text-[#636369]">{n} tarefas da cópia antiga</span>
                <button
                  type="button"
                  disabled={ocupado === id}
                  onClick={async () => {
                    setOcupado(id);
                    await chamar({ duplicadas: 'limpar', postId: id }).catch(() => null);
                    await ver();
                    setOcupado(null);
                  }}
                  className="shrink-0 rounded-full border border-[#D6D6D9] bg-white px-3 py-[5px] text-[12px] font-extrabold hover:bg-[#F4F4F5] disabled:opacity-50"
                >
                  {ocupado === id ? 'Arquivando…' : 'Arquivar a cópia antiga'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
