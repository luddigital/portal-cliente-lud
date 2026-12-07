import {
  listAllClientes,
  listAllProjetos,
  type ClienteResumo,
  type ProjetoListItem,
} from '@/lib/notion';
import { TrafegoPagoView } from './TrafegoPagoView';

export const dynamic = 'force-dynamic';

export default async function TrafegoPagoPage() {
  const [clientes, projetos] = await Promise.all([
    listAllClientes(),
    listAllProjetos(),
  ]);
  return (
    <main className="mx-auto max-w-7xl px-6 py-8">
      <h1 className="text-[30px] font-extrabold leading-tight tracking-[-0.02em] text-[#111113]">
        Tráfego pago
      </h1>
      <p className="mt-1 text-[13.5px] text-[#46464B]">
        Preencha o contexto da campanha, suba o relatório da Meta e veja o
        dashboard pronto pra mandar pro cliente.
      </p>
      <div className="mt-6">
        <TrafegoPagoView
          clientes={clientes as ClienteResumo[]}
          projetos={projetos as ProjetoListItem[]}
        />
      </div>
    </main>
  );
}
