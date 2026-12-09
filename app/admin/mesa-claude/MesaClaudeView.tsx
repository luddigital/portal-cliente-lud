'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { CartaoMesa, StatusMesa } from '@/lib/mesaClaude';

// Mesma linguagem da Esteira Copy: colunas em kanban, etiquetas em pill
// com a paleta warm da Lud.
const COLUNAS: { status: StatusMesa; titulo: string; dica: string; cor: string }[] = [
  { status: 'fazendo', titulo: 'Fazendo agora', dica: 'Conversas em andamento', cor: '#D4A017' },
  { status: 'revisar', titulo: 'Para você revisar', dica: 'Pronto do meu lado, falta seu olhar', cor: '#E85A4F' },
  { status: 'pronto', titulo: 'Pronto', dica: 'Últimos 14 dias', cor: '#5B9370' },
];

const DIA = 24 * 60 * 60 * 1000;

function quandoFoi(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'ontem' : `há ${d} dias`;
}

export function MesaClaudeView({ cartoes: iniciais }: { cartoes: CartaoMesa[] }) {
  const router = useRouter();
  const [cartoes, setCartoes] = useState(iniciais);
  const [busca, setBusca] = useState('');
  const [cliente, setCliente] = useState<string | null>(null);

  useEffect(() => setCartoes(iniciais), [iniciais]);

  // Atualiza sozinha a cada 20 segundos: as conversas vão gravando na tabela
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 20000);
    return () => clearInterval(t);
  }, [router]);

  const clientes = useMemo(
    () => Array.from(new Set(cartoes.map((c) => c.cliente).filter(Boolean))) as string[],
    [cartoes],
  );

  const filtrados = cartoes.filter((c) => {
    if (cliente && c.cliente !== cliente) return false;
    if (!busca.trim()) return true;
    const alvo = `${c.titulo} ${c.cliente ?? ''} ${c.projeto ?? ''} ${c.proximoPasso ?? ''}`.toLowerCase();
    return alvo.includes(busca.trim().toLowerCase());
  });

  // "Parado" e "fazendo sem mexer há mais de 2 dias" aparecem juntos em Fazendo, com aviso
  const porColuna = (s: StatusMesa) =>
    filtrados.filter((c) => (s === 'fazendo' ? c.status === 'fazendo' || c.status === 'parado' : c.status === s));

  async function mover(id: string, status: StatusMesa) {
    const antes = cartoes;
    setCartoes((cs) => cs.map((c) => (c.id === id ? { ...c, status, atualizadoEm: new Date().toISOString() } : c)));
    const r = await fetch('/api/admin/mesa-claude', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status }),
    });
    if (!r.ok) setCartoes(antes);
    else router.refresh();
  }

  const nRevisar = cartoes.filter((c) => c.status === 'revisar').length;

  return (
    <div className="space-y-6">
      <div>
        <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-t3">produção</div>
        <h1 className="mt-1 text-[32px] font-semibold tracking-[-0.03em] text-ink">Mesa do Claude</h1>
        <p className="mt-2 text-[14px] text-t2">
          Tudo que está sendo feito nas conversas com o Claude, e onde voltar.
          {nRevisar > 0 && (
            <span className="ml-1 font-semibold text-ink">
              {nRevisar} {nRevisar === 1 ? 'coisa espera' : 'coisas esperam'} sua revisão.
            </span>
          )}
        </p>
      </div>

      <div className="rounded-2xl border border-[rgba(21,21,33,0.08)] bg-white p-4 space-y-3">
        <input
          className="input w-full text-[13px]"
          placeholder="Procurar por assunto, cliente ou projeto"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        {clientes.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {[null, ...clientes].map((c) => (
              <button
                key={c ?? 'todos'}
                onClick={() => setCliente(c)}
                className="rounded-full border px-2.5 py-1 text-[11px] font-semibold transition"
                style={
                  cliente === c
                    ? { background: '#151521', color: '#fff', borderColor: '#151521' }
                    : { background: '#fff', color: '#5C4A2E', borderColor: 'rgba(21,21,33,0.12)' }
                }
              >
                {c ?? 'Todos'}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {COLUNAS.map((col) => {
          const itens = porColuna(col.status);
          return (
            <section key={col.status} className="rounded-2xl bg-[#F6F2EC] p-3">
              <div className="flex items-center gap-2 px-1 pb-2">
                <span className="h-2 w-2 rounded-full" style={{ background: col.cor }} />
                <h2 className="text-[13px] font-semibold text-ink">{col.titulo}</h2>
                <span className="text-[12px] text-t3">{itens.length}</span>
              </div>
              <div className="px-1 pb-2 text-[11px] text-t3">{col.dica}</div>
              <div className="space-y-2">
                {itens.length === 0 && (
                  <div className="rounded-xl border border-dashed border-[rgba(21,21,33,0.12)] px-3 py-6 text-center text-[12px] text-t3">
                    Nada por aqui
                  </div>
                )}
                {itens.map((c) => (
                  <Cartao key={c.id} c={c} onMover={mover} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Cartao({ c, onMover }: { c: CartaoMesa; onMover: (id: string, s: StatusMesa) => void }) {
  const parado =
    c.status === 'parado' ||
    (c.status === 'fazendo' && Date.now() - new Date(c.atualizadoEm).getTime() > 2 * DIA);
  return (
    <article
      className="rounded-xl border bg-white p-3"
      style={{ borderColor: c.status === 'revisar' ? 'rgba(232,90,79,0.45)' : 'rgba(21,21,33,0.08)' }}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {c.cliente && (
          <span className="rounded-full bg-[#F3EEE6] px-2.5 py-[3px] text-[11px] font-semibold text-[#5C4A2E]">
            {c.cliente}
          </span>
        )}
        {c.tipo && (
          <span className="rounded-full bg-[#E7ECF3] px-2.5 py-[3px] text-[11px] font-semibold text-[#3D5A80]">
            {c.tipo}
          </span>
        )}
        {parado && (
          <span className="rounded-full bg-[#FDECEA] px-2.5 py-[3px] text-[11px] font-semibold text-[#B02E2A]">
            Parado
          </span>
        )}
      </div>
      <h3 className="mt-2 text-[14px] font-semibold leading-snug text-ink">{c.titulo}</h3>
      {c.proximoPasso && <p className="mt-1 text-[12px] leading-relaxed text-t2">{c.proximoPasso}</p>}
      <div className="mt-2 text-[11px] text-t3">
        {c.projeto ? `Projeto ${c.projeto} · ` : ''}
        {quandoFoi(c.atualizadoEm)}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {c.linkConversa ? (
          <a
            href={c.linkConversa}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg bg-[#151521] px-2.5 py-1.5 text-[12px] font-semibold text-white"
          >
            Abrir conversa
          </a>
        ) : (
          <span className="text-[11px] text-t3">Sem link: procure no projeto {c.projeto ?? ''}</span>
        )}
        {c.status === 'revisar' && (
          <>
            <button className="btn-ghost text-[12px]" onClick={() => onMover(c.id, 'pronto')}>
              Aprovar
            </button>
            <button className="btn-ghost text-[12px]" onClick={() => onMover(c.id, 'fazendo')}>
              Voltar pra fazendo
            </button>
          </>
        )}
        {(c.status === 'fazendo' || c.status === 'parado') && (
          <button className="btn-ghost text-[12px]" onClick={() => onMover(c.id, 'pronto')}>
            Marcar pronto
          </button>
        )}
        {c.status === 'pronto' && (
          <button className="btn-ghost text-[12px]" onClick={() => onMover(c.id, 'fazendo')}>
            Reabrir
          </button>
        )}
      </div>
    </article>
  );
}
