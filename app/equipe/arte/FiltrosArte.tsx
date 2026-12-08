'use client';

import { useRouter } from 'next/navigation';
import { AlternarLiberadas, BarraFiltros, MenuFiltro, PilulasPeriodo } from '@/app/admin/_ui/BarraFiltros';

type Per = '' | 'atr' | 'esta' | 'prox' | 'depois';

/**
 * Barra de filtros da área de arte, no mesmo padrão das outras páginas.
 * Tudo | ● Liberadas · Período (Tudo · Atrasados · Esta semana · Próxima · Depois) · Pessoa ▾ · Projeto ▾, e à direita Por data | Por cliente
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
  periodo: { per: Per; contas: Record<Exclude<Per, ''>, number>; visao: 'data' | 'cliente'; liberadas: boolean } | null;
}) {
  const router = useRouter();
  const ir = (q: Record<string, string>) => {
    const p = new URLSearchParams({ ...base, quem, cliente, ...q });
    if (p.get('cliente') === 'todos') p.delete('cliente');
    for (const k of ['per', 'visao', 'lib']) if (!p.get(k)) p.delete(k);
    router.push(`/equipe/arte?${p}`);
  };
  return (
    <BarraFiltros
      esquerda={
        <>
          {periodo && <AlternarLiberadas valor={periodo.liberadas} set={(v) => ir({ lib: v ? '1' : '' })} />}
          {periodo && (
            <PilulasPeriodo
              valor={periodo.per}
              set={(v) => ir({ per: v })}
              opcoes={[
                { v: '', rot: 'Tudo', n: periodo.contas.atr + periodo.contas.esta + periodo.contas.prox + periodo.contas.depois },
                { v: 'atr', rot: 'Atrasados', n: periodo.contas.atr, cor: 'var(--prazo-atrasado)' },
                { v: 'esta', rot: 'Esta semana', n: periodo.contas.esta },
                { v: 'prox', rot: 'Próxima', n: periodo.contas.prox },
                { v: 'depois', rot: 'Depois', n: periodo.contas.depois },
              ]}
            />
          )}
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
