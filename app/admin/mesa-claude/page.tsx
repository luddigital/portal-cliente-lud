import { listarMesa, type CartaoMesa } from '@/lib/mesaClaude';
import { MesaClaudeView } from './MesaClaudeView';

export const dynamic = 'force-dynamic';

export default async function MesaClaudePage() {
  let cartoes: CartaoMesa[] = [];
  let erro: string | null = null;
  try {
    cartoes = await listarMesa();
  } catch (err: any) {
    console.error('[mesa-claude] falhou:', err);
    erro = err?.message ?? 'Erro ao carregar a Mesa';
  }
  return (
    <main className="mx-auto max-w-[1400px] px-6 py-8">
      {erro && (
        <div className="mb-6 rounded-xl border border-hubRed/30 bg-hubRed/5 px-4 py-3 text-[13px] text-hubRed">
          Não deu pra carregar a Mesa: {erro}
        </div>
      )}
      <MesaClaudeView cartoes={cartoes} />
    </main>
  );
}
