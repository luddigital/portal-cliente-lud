'use client';

import { useRouter } from 'next/navigation';
import { BarraFiltros, MenuFiltro } from '@/app/admin/_ui/BarraFiltros';

type Per = '' | 'atr' | 'esta' | 'prox' | 'depois';

/**
 * Barra de filtros da área de arte, no mesmo padrão das outras páginas.
 * Período (Tudo · Atrasados · Esta semana · Próxima · Depois) · Pessoa ▾ · Projeto ▾, e à direita Por data | Por cliente
 * (igual à página de entregas). Cada escolha vai pro endereço.
 */
export function FiltrosArte({
  base,
  temPessoa,
  quem,
  cliente,
  clientes,
  periodo,
}: {
  base: Record<string, string>;
  temPessoa: boolean;
  quem: string;
  cliente: string;
  clientes: { v: string; rot: string; n: number }[];
  periodo: { per: Per; contas: Record<Exclude<Per, ''>, number>; visao: 'data' | 'cliente' } | null;
}) {
  const router = useRouter();
  const ir = (q: Record<string, string>) => {
    const p = new URLSearchParams({ ...base, quem, cliente, ...q });
    if (p.get('cliente') === 'todos') p.delete('cliente');
    for (const k of ['per', 'visao']) if (!p.get(k)) p.delete(k);
    router.push(`/equipe/arte?${p}`);
  };
  const pilula = (on: boolean) =>
    `inline-flex items-center whitespace-nowrap rounded-full border px-3 py-1 text-[12.5px] font-semibold ${on ? 'border-[#111113] bg-[#111113] text-white' : 'border-[#E2E2E5] bg-white text-[#46464B] hover:bg-[#F4F4F5]'}`;
  return (
    <BarraFiltros
      esquerda={
        <>
          {periodo &&
            (
              [
                ['', 'Tudo'],
                ['atr', 'Atrasados'],
                ['esta', 'Esta semana'],
                ['prox', 'Próxima'],
                ['depois', 'Depois'],
              ] as [Per, string][]
            ).map(([id, rot]) => {
              const on = periodo.per === id;
              const n = id ? periodo.contas[id] : 0;
              return (
                <button key={id || 'tudo'} type="button" onClick={() => ir({ per: id })} className={pilula(on)}>
                  {rot}
                  {id && n > 0 ? <span className={`ml-1 ${id === 'atr' && !on ? 'text-[#B42318]' : 'opacity-60'}`}>{n}</span> : null}
                </button>
              );
            })}
          {periodo && <span className="mx-0.5 h-5 w-px bg-[#E9E9EB]" />}
          {temPessoa && (
            <MenuFiltro
              rot="Pessoa"
              todos="Todas as pessoas"
              valor={quem === 'minhas' ? 'minhas' : null}
              set={(v) => ir({ quem: v ?? 'todas' })}
              opcoes={[{ v: 'minhas', rot: 'Só as minhas' }]}
            />
          )}
          <MenuFiltro rot="Projeto" valor={cliente === 'todos' ? null : cliente} set={(v) => ir({ cliente: v ?? 'todos' })} opcoes={clientes} />
        </>
      }
      direita={
        periodo ? (
          <span className="flex gap-1 rounded-[12px] bg-[#F0F0F1] p-1">
            {(
              [
                ['data', '📅 Por data'],
                ['cliente', '👤 Por cliente'],
              ] as const
            ).map(([id, rot]) => (
              <button
                key={id}
                type="button"
                onClick={() => ir({ visao: id === 'cliente' ? 'cliente' : '' })}
                className={`whitespace-nowrap rounded-[9px] px-3 py-1 text-[12.5px] font-extrabold ${periodo.visao === id ? 'bg-white text-[#111113] shadow-[0_1px_2px_rgba(0,0,0,0.08)]' : 'text-[#636369] hover:text-[#111113]'}`}
              >
                {rot}
              </button>
            ))}
          </span>
        ) : undefined
      }
    />
  );
}
