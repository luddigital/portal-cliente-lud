'use client';

import { useEstadoNaUrl } from '@/lib/estado-na-url';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Calendario, EtapaCalendario } from '@/lib/esteiraCalendario';

// Bolinhas de status: laranja produzindo, amarelo esperando você, verde pronto
const ETAPAS: { status: EtapaCalendario; titulo: string; dica: string; cor: string }[] = [
  { status: 'produzindo', titulo: 'Produzindo', dica: 'O Claude está montando', cor: '#E8833A' },
  { status: 'revisar', titulo: 'Para você revisar', dica: 'Montado, falta seu olhar', cor: '#D4A017' },
  { status: 'pronto', titulo: 'Pronto', dica: 'Aprovado por você', cor: '#5B9370' },
];

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

function nomeDoMes(mes: string): string {
  const [a, m] = mes.split('-').map(Number);
  return `${MESES[m - 1]} ${a}`;
}

function diaCurto(data?: string | null): string {
  if (!data) return '--/--';
  const [, m, d] = data.slice(0, 10).split('-');
  return `${d}/${m}`;
}

function pedidoProClaude(c: Calendario): string {
  const acao =
    c.status === 'produzindo'
      ? 'continua de onde parou'
      : c.status === 'revisar'
        ? 'vou te passar os ajustes'
        : 'vamos seguir pra pauta';
  return (
    `Vamos continuar o calendário de ${nomeDoMes(c.mes)} de ${c.cliente}. ` +
    `Ele está na Esteira Calendário do portal (tabela conteudo_calendarios do Supabase, id ${c.id}), na etapa "${c.status}". ` +
    `Lê os posts de lá e ${acao}. Quando mudar alguma coisa, grava de volta na mesma linha e atualiza a etapa.`
  );
}

export function EsteiraCalendarioView({ calendarios: iniciais }: { calendarios: Calendario[] }) {
  const router = useRouter();
  const [cals, setCals] = useState(iniciais);
  const [clienteUrl, setClienteUrl] = useEstadoNaUrl<string>('cliente', '');
  const cliente = clienteUrl || null;
  const setCliente = (v: string | null) => setClienteUrl(v ?? '');

  useEffect(() => setCals(iniciais), [iniciais]);

  // Atualiza sozinha a cada 20 segundos: as conversas vão gravando na tabela
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 20000);
    return () => clearInterval(t);
  }, [router]);

  const clientes = useMemo(() => Array.from(new Set(cals.map((c) => c.cliente))).sort(), [cals]);
  const filtrados = cals.filter((c) => !cliente || c.cliente === cliente);

  async function mover(id: string, status: EtapaCalendario) {
    const antes = cals;
    setCals((cs) => cs.map((c) => (c.id === id ? { ...c, status } : c)));
    const r = await fetch('/api/admin/esteira-calendario', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status }),
    });
    if (!r.ok) setCals(antes);
    else router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-t3">produção</div>
        <h1 className="mt-1 text-[32px] font-semibold tracking-[-0.03em] text-ink">Esteira Calendário</h1>
        <p className="mt-2 text-[14px] text-t2">
          Os calendários do mês de cada cliente, feitos nas conversas com o Claude.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-[rgba(21,21,33,0.08)] bg-white p-4">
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
        <div className="ml-auto flex gap-3 text-[11px] text-t2">
          {ETAPAS.map((e) => (
            <span key={e.status} className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: e.cor }} />
              {e.titulo}
            </span>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {ETAPAS.map((etapa) => {
          const itens = filtrados.filter((c) => c.status === etapa.status);
          return (
            <section key={etapa.status} className="rounded-2xl bg-[#F6F2EC] p-3">
              <div className="flex items-center gap-2 px-1 pb-1">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: etapa.cor }} />
                <h2 className="text-[13px] font-semibold text-ink">{etapa.titulo}</h2>
                <span className="text-[12px] text-t3">{itens.length}</span>
              </div>
              <div className="px-1 pb-2 text-[11px] text-t3">{etapa.dica}</div>
              <div className="space-y-2">
                {itens.length === 0 && (
                  <div className="rounded-xl border border-dashed border-[rgba(21,21,33,0.12)] px-3 py-6 text-center text-[12px] text-t3">
                    Nada por aqui
                  </div>
                )}
                {itens.map((c) => (
                  <CartaoCalendario key={c.id} c={c} cor={etapa.cor} onMover={mover} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function CartaoCalendario({
  c,
  cor,
  onMover,
}: {
  c: Calendario;
  cor: string;
  onMover: (id: string, s: EtapaCalendario) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const formatos = c.posts.reduce<Record<string, number>>((acc, p) => {
    const f = p.formato || 'Sem formato';
    acc[f] = (acc[f] ?? 0) + 1;
    return acc;
  }, {});

  async function copiarPedido() {
    try {
      await navigator.clipboard.writeText(pedidoProClaude(c));
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {}
  }

  return (
    <article
      className="rounded-xl border bg-white p-3"
      style={{ borderColor: c.status === 'revisar' ? 'rgba(212,160,23,0.55)' : 'rgba(21,21,33,0.08)' }}
    >
      <div className="flex items-center gap-2">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: cor }} />
        <h3 className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink">{c.cliente}</h3>
        <span className="rounded-full bg-[#F3EEE6] px-2.5 py-[3px] text-[11px] font-semibold text-[#5C4A2E]">
          {nomeDoMes(c.mes)}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-t2">
        <span className="font-semibold text-ink">{c.posts.length} posts</span>
        {Object.entries(formatos).map(([f, n]) => (
          <span key={f}>· {n} {f}</span>
        ))}
      </div>

      {c.proximoPasso && <p className="mt-2 text-[12px] leading-relaxed text-t2">{c.proximoPasso}</p>}

      {c.posts.length > 0 && (
        <button className="mt-2 text-[12px] font-semibold text-mauve hover:text-ink" onClick={() => setAberto((v) => !v)}>
          {aberto ? 'Esconder posts' : 'Ver posts'}
        </button>
      )}
      {aberto && (
        <ol className="mt-2 space-y-1.5 border-t border-[rgba(21,21,33,0.06)] pt-2">
          {c.posts.map((p, i) => (
            <li key={i} className="flex gap-2 text-[12px] leading-snug">
              <span className="w-10 shrink-0 text-t3">{diaCurto(p.data)}</span>
              <span className="min-w-0 flex-1 text-ink">
                {p.titulo}
                {p.formato && <span className="text-t3"> · {p.formato}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {c.linkConversa && (
          <a
            href={c.linkConversa}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg bg-[#151521] px-2.5 py-1.5 text-[12px] font-semibold text-white"
          >
            Abrir conversa
          </a>
        )}
        <button className="btn-ghost text-[12px]" onClick={copiarPedido} title="Copia um pedido pronto pra colar numa conversa com o Claude">
          {copiado ? 'Copiado' : 'Levar pro Claude'}
        </button>
        {c.status === 'produzindo' && (
          <button className="btn-ghost text-[12px]" onClick={() => onMover(c.id, 'revisar')}>
            Mandar pra revisar
          </button>
        )}
        {c.status === 'revisar' && (
          <>
            <button className="btn-ghost text-[12px]" onClick={() => onMover(c.id, 'pronto')}>
              Aprovar
            </button>
            <button className="btn-ghost text-[12px]" onClick={() => onMover(c.id, 'produzindo')}>
              Voltar pra produzindo
            </button>
          </>
        )}
        {c.status === 'pronto' && (
          <button className="btn-ghost text-[12px]" onClick={() => onMover(c.id, 'revisar')}>
            Reabrir
          </button>
        )}
      </div>
    </article>
  );
}
