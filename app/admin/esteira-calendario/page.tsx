import { listarCalendarios, type Calendario } from '@/lib/esteiraCalendario';
import { EsteiraCalendarioView } from './EsteiraCalendarioView';

export const dynamic = 'force-dynamic';

export default async function EsteiraCalendarioPage() {
  let calendarios: Calendario[] = [];
  let erro: string | null = null;
  try {
    calendarios = await listarCalendarios();
  } catch (err: any) {
    console.error('[esteira-calendario] falhou:', err);
    erro = err?.message ?? 'Erro ao carregar os calendários';
  }
  return (
    <main className="mx-auto max-w-[1400px] px-6 py-8">
      {erro && (
        <div className="mb-6 rounded-xl border border-hubRed/30 bg-hubRed/5 px-4 py-3 text-[13px] text-hubRed">
          Não deu pra carregar a esteira: {erro}
        </div>
      )}
      <EsteiraCalendarioView calendarios={calendarios} />
    </main>
  );
}
