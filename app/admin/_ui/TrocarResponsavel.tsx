'use client';

/**
 * Responsável editável de uma tarefa: clicar abre a lista de pessoas (equipe primeiro,
 * depois clientes) e troca na hora. Usado em todo lugar que mostra quem faz a tarefa.
 * `children` é o que aparece no lugar (avatar + nome); sem children, mostra o padrão.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { AvatarPessoa } from './Avatares';

type Pessoa = { id: string; nome: string; equipe: boolean };

let cache: Promise<Pessoa[]> | null = null;
function carregarPessoas(): Promise<Pessoa[]> {
  if (!cache) {
    cache = fetch('/api/admin/responsaveis')
      .then((r) => (r.ok ? r.json() : { pessoas: [] }))
      .then((j) => j.pessoas ?? [])
      .catch(() => {
        cache = null;
        return [];
      });
  }
  return cache;
}

export function TrocarResponsavel({
  tarefaId,
  nome,
  children,
  className,
  onMudou,
}: {
  tarefaId: string;
  nome: string | null;
  children?: ReactNode;
  className?: string;
  onMudou?: (nome: string | null) => void;
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [pessoas, setPessoas] = useState<Pessoa[] | null>(null);
  const [busca, setBusca] = useState('');
  const [atual, setAtual] = useState(nome);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const caixa = useRef<HTMLSpanElement>(null);

  useEffect(() => setAtual(nome), [nome]);
  useEffect(() => {
    if (!aberto) return;
    carregarPessoas().then(setPessoas);
    const fora = (e: MouseEvent) => {
      if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  async function escolher(p: Pessoa | null) {
    setAberto(false);
    setErro(null);
    const antes = atual;
    setAtual(p?.nome ?? null);
    setSalvando(true);
    try {
      const r = await fetch(`/api/admin/tarefas/${tarefaId}/responsavel`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pessoaId: p?.id ?? null }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Erro ${r.status}`);
      onMudou?.(p?.nome ?? null);
      window.dispatchEvent(new Event('lud:dados-mudaram'));
      router.refresh();
    } catch (e: any) {
      setAtual(antes);
      setErro(e?.message ?? 'Não salvou');
    } finally {
      setSalvando(false);
    }
  }

  const q = busca.trim().toLowerCase();
  const lista = (pessoas ?? []).filter((p) => !q || p.nome.toLowerCase().includes(q));
  const equipe = lista.filter((p) => p.equipe);
  const outros = lista.filter((p) => !p.equipe);

  const item = (p: Pessoa) => (
    <button
      key={p.id}
      type="button"
      onClick={() => escolher(p)}
      className={`flex w-full items-center gap-2 rounded-[8px] px-2 py-1.5 text-left text-[12.5px] hover:bg-[#F4F4F5] ${p.nome === atual ? 'font-bold' : ''}`}
    >
      <AvatarPessoa nome={p.nome} tamanho={20} />
      <span className="truncate">{p.nome}</span>
      {p.nome === atual && <span className="ml-auto text-[11px]">✓</span>}
    </button>
  );

  return (
    <span ref={caixa} className={`relative inline-flex min-w-0 ${className ?? ''}`} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setAberto((a) => !a)}
        title={atual ? `Responsável: ${atual} · clique pra trocar` : 'Escolher responsável'}
        className={`flex min-w-0 items-center gap-1.5 rounded-full py-0.5 pr-2 text-left transition hover:bg-[#F4F4F5] ${salvando ? 'animate-pulse' : ''}`}
      >
        {children && atual === nome ? children : (
          <>
            {atual ? <AvatarPessoa nome={atual} tamanho={20} /> : <span className="flex h-5 w-5 items-center justify-center rounded-full border border-dashed border-[#B4B4B9] text-[11px] text-[#8A8A90]">+</span>}
            <span className="truncate text-[11.5px] text-[#46464B]">{atual ? atual.split(' ')[0] : 'Sem responsável'}</span>
          </>
        )}
      </button>
      {erro && <span className="ml-1 self-center text-[10.5px] text-[var(--prazo-atrasado)]" title={erro}>não salvou</span>}
      {aberto && (
        <div className="absolute right-0 top-[calc(100%+4px)] z-[90] w-[240px] rounded-[12px] border border-[#E9E9EB] bg-white p-2 text-[#111113] shadow-[0_8px_28px_rgba(0,0,0,0.14)]">
          <input
            autoFocus
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar pessoa…"
            className="mb-1.5 w-full rounded-[8px] border border-[#E9E9EB] px-2 py-1.5 text-[12.5px] outline-none focus:border-[#111113]"
          />
          <div className="max-h-[280px] overflow-y-auto">
            {pessoas === null && <p className="px-2 py-2 text-[12px] text-[#8A8A90]">Carregando…</p>}
            {equipe.length > 0 && <p className="px-2 pb-0.5 pt-1 text-[10px] font-bold uppercase tracking-[0.06em] text-[#8A8A90]">Equipe</p>}
            {equipe.map(item)}
            {outros.length > 0 && <p className="px-2 pb-0.5 pt-2 text-[10px] font-bold uppercase tracking-[0.06em] text-[#8A8A90]">Clientes e outros</p>}
            {outros.map(item)}
            {atual && (
              <button type="button" onClick={() => escolher(null)} className="mt-1 w-full rounded-[8px] px-2 py-1.5 text-left text-[12px] text-[#636369] hover:bg-[#F4F4F5]">
                Tirar responsável
              </button>
            )}
          </div>
        </div>
      )}
    </span>
  );
}
