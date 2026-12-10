import Link from 'next/link';
import { AvatarPessoa, AvatarProjeto, Cadeado } from '@/app/admin/_ui/Avatares';
import { corDaEtapa } from '@/lib/corEtapa';

/**
 * Tabela da área de arte, igual à tabela da página de entregas (EntregaSemanas › TabelaEntrega):
 * título da semana (ou do cliente) solto em cima, tabela branca com Data · 🔒 · Status · Post · Projeto · Resp. · ação.
 */
export type LinhaArte = {
  id: string;
  /** Prazo da arte (ou dia da entrega, nas entregues). */
  data: string | null;
  /** Horário da entrega (só nas entregues): a coluna Data mostra "02/12 · 13:28". */
  hora?: string | null;
  travada?: boolean;
  status: string;
  postTitulo: string;
  postData: string | null;
  href: string;
  handle: string;
  projetoNome?: string | null;
  foto: string | null;
  pessoa: string | null;
  pessoaAvatar: string | null;
  acao: string;
};
export type BlocoArte = {
  id: string;
  titulo: string;
  sub?: string;
  vermelho?: boolean;
  /** Cabeçalho de cliente (visão Por cliente): as semanas dele vêm logo abaixo, recuadas. */
  cliente?: { handle: string; nome?: string | null; foto: string | null };
  dentro?: boolean;
  linhas: LinhaArte[];
};

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const dia = (x: string) => Date.UTC(+x.slice(0, 4), +x.slice(5, 7) - 1, +x.slice(8, 10));
const TH = 'px-3 py-2 text-left text-[12px] font-semibold text-[#8A8A90] whitespace-nowrap';
const BTN = 'inline-flex min-w-[88px] items-center justify-center whitespace-nowrap rounded-full border border-[#D6D6D9] bg-white px-3 py-[5px] text-[12px] font-extrabold hover:bg-[#F4F4F5]';

function Chip({ texto }: { texto: string }) {
  const c = corDaEtapa(texto);
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11.5px] font-extrabold" style={{ background: c.bg, color: c.fg }}>
      {texto}
    </span>
  );
}

export function TabelaArte({ blocos, hoje, vazio = 'Nada por aqui. 🎉' }: { blocos: BlocoArte[]; hoje: string; vazio?: string }) {
  if (!blocos.some((b) => b.linhas.length || b.cliente))
    return <div className="rounded-[16px] border border-[#E9E9EB] bg-white px-5 py-8 text-center text-[13px] text-[#636369]">{vazio}</div>;
  const comHora = blocos.some((b) => b.linhas.some((l) => l.hora));
  return (
    <div className="flex flex-col gap-5">
      {blocos.map((b) =>
        b.cliente ? (
          <div key={b.id} className="mt-3 flex items-center gap-2 border-t border-[#EDEDEF] pt-5 first:mt-0 first:border-0 first:pt-0">
            <b className="flex items-center gap-2.5 text-[18px] tracking-[-0.01em]">
              <AvatarProjeto handle={b.cliente.handle} nome={b.cliente.nome} foto={b.cliente.foto} semLink />
              {b.cliente.handle.startsWith('@') ? b.cliente.handle : `@${b.cliente.handle}`}
            </b>
            <span className="text-[13px] text-[#A1A1A8]">{b.linhas.length}</span>
          </div>
        ) : (
          <section key={b.id} className={`flex flex-col gap-1.5 ${b.dentro ? 'pl-4' : ''}`}>
            {b.titulo && <div className="flex items-baseline gap-2 py-1">
              <b className={`${b.dentro ? 'text-[14px]' : 'text-[15px]'} ${b.vermelho ? 'text-[var(--prazo-atrasado)]' : ''}`}>{b.titulo}</b>
              <span className="text-[12.5px] text-[#A1A1A8]">
                {b.sub ? `${b.sub} · ` : ''}
                {b.linhas.length}
              </span>
            </div>}
            <div className="overflow-x-auto rounded-[12px] border border-[#EDEDEF] bg-white">
              {b.linhas.length === 0 ? (
                <p className="px-4 py-4 text-center text-[12.5px] text-[#A1A1A8]">Nada aqui.</p>
              ) : (
                <table className="w-full min-w-[860px] table-fixed border-collapse">
                  <thead>
                    <tr className="border-b border-[#EDEDEF]">
                      <th className={`${TH} ${comHora ? 'w-[112px]' : 'w-[76px]'}`}>Data</th>
                      <th className="w-[44px]" />
                      <th className={`${TH} w-[200px]`}>Status</th>
                      <th className={TH}>Post</th>
                      <th className={`${TH} w-[68px] text-center`}>Projeto</th>
                      <th className={`${TH} w-[60px] text-center`}>Resp.</th>
                      <th className={`${TH} w-[120px]`} />
                    </tr>
                  </thead>
                  <tbody>
                    {b.linhas.map((l) => {
                      const d = l.data;
                      const n = d ? Math.round((dia(d) - dia(hoje)) / 86_400_000) : null;
                      const cor = l.hora ? '#46464B' : n == null ? '#46464B' : n < 0 ? 'var(--prazo-atrasado)' : n === 0 ? '#8A3B0E' : '#46464B';
                      return (
                        <tr key={l.id} data-tarefa-id={l.id} className={`border-b border-[#F2F2F4] align-middle last:border-0 ${l.travada ? 'bg-[#FCFCFC]' : 'hover:bg-[#FAFAFA]'}`}>
                          <td className="whitespace-nowrap px-3 py-2.5 text-[12.5px] font-semibold tabular-nums" style={{ color: cor }}>
                            {!d ? '—' : l.hora ? `${ddmm(d)} · ${l.hora}` : n === 0 ? 'hoje' : n === 1 ? 'amanhã' : ddmm(d)}
                          </td>
                          <td className="py-2.5 pl-1">{l.travada && <Cadeado />}</td>
                          <td className="px-3 py-2.5">
                            <span className="block min-w-0 truncate" title={l.status}>
                              <Chip texto={l.status} />
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <Link href={l.href} className="flex min-w-0 items-baseline gap-2 text-[13.5px] font-semibold text-[#111113] hover:underline" title={l.postTitulo}>
                              <span className="truncate">{l.postTitulo}</span>
                              {l.postData && <span className="shrink-0 text-[12px] font-medium text-[#8A8A90]">{ddmm(l.postData)}</span>}
                            </Link>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="flex justify-center">
                              <AvatarProjeto handle={l.handle} nome={l.projetoNome} foto={l.foto} semLink />
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="flex justify-center">
                              {l.pessoa ? <AvatarPessoa nome={l.pessoa} foto={l.pessoaAvatar} titulo={`Com ${l.pessoa}`} /> : <span className="text-[#A1A1A8]">—</span>}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5">
                            <Link href={l.href} className={BTN}>
                              {l.acao}
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        ),
      )}
    </div>
  );
}
