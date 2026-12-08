'use client';

import { useRouter } from 'next/navigation';
import { BarraFiltros, MenuFiltro } from '@/app/admin/_ui/BarraFiltros';

/** Barra de filtros da área de arte, no mesmo padrão das outras páginas (Pessoa ▾ · Projeto ▾). Escolha vai pro endereço. */
export function FiltrosArte({
  base,
  temPessoa,
  quem,
  cliente,
  clientes,
}: {
  base: Record<string, string>;
  temPessoa: boolean;
  quem: string;
  cliente: string;
  clientes: { v: string; rot: string; n: number }[];
}) {
  const router = useRouter();
  const ir = (q: Record<string, string>) => {
    const p = new URLSearchParams({ ...base, quem, cliente, ...q });
    if (p.get('cliente') === 'todos') p.delete('cliente');
    router.push(`/equipe/arte?${p}`);
  };
  return (
    <BarraFiltros
      esquerda={
        <>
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
    />
  );
}
