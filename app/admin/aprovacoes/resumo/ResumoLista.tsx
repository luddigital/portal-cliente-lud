'use client';

import { useState, startTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { ResumoDoCliente } from '@/lib/resumo-tarde';
import { LinkPrevia } from '../../_components/LinkPrevia';

const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const hojeSp = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

function Prazo({ prazo }: { prazo: string | null }) {
  if (!prazo) return <span className="rounded-[8px] border border-dashed border-[#D6D6D9] px-2 py-0.5 text-[11.5px] font-bold text-[#8A8A90]">sem prazo</span>;
  const d = prazo.slice(0, 10);
  const h = hojeSp();
  const [bg, fg, txt] = d < h ? ['#F6CFCB', '#7E211C', 'atrasado'] : d === h ? ['#F8D5E5', '#7A1F4C', 'vence hoje'] : ['#F4F4F5', '#46464B', 'prazo'];
  return (
    <span className="whitespace-nowrap rounded-[8px] px-2 py-0.5 text-[11.5px] font-extrabold" style={{ background: bg, color: fg }}>
      {txt} · {SEM[new Date(`${d}T12:00:00Z`).getUTCDay()]} {d.slice(8, 10)}/{d.slice(5, 7)}
    </span>
  );
}

async function chamar(corpo: object) {
  const r = await fetch('/api/admin/resumo-tarde', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `Erro ${r.status}`);
  return j;
}

function Cliente({ c, rotuloEnvio }: { c: ResumoDoCliente; rotuloEnvio: string }) {
  const router = useRouter();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const vao = c.posts.filter((p) => !p.fora).length;
  async function fazer(chave: string, corpo: object, ok?: string) {
    setOcupado(chave);
    setErro(null);
    try {
      await chamar(corpo);
      if (ok) setAviso(ok);
      startTransition(() => router.refresh());
    } catch (e: any) {
      setErro(e?.message ?? 'Não deu certo.');
    } finally {
      setOcupado(null);
    }
  }
  const status = c.pulado ? 'não vai nesse envio' : vao ? `${vao} ${vao === 1 ? 'item' : 'itens'} · sai ${rotuloEnvio}` : 'nada pra mandar';
  return (
    <section className={`flex flex-col gap-3 rounded-[18px] border border-[#E9E9EB] bg-white p-5 ${c.pulado ? 'opacity-60' : ''}`}>
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-[16px]">{c.projetoNome}</b>
        <span className="text-[12px] text-[#636369]">{c.grupoNome ? `grupo ${c.grupoNome}` : 'sem grupo do WhatsApp'}</span>
        <span className="ml-auto text-[12px] font-bold text-[#46464B]">{status}</span>
      </div>
      <div className="flex flex-col divide-y divide-[#F4F4F5] rounded-[12px] border border-[#F0F0F2]">
        {c.posts.map((p) => (
          <div key={p.postId} className={`flex flex-wrap items-center gap-2 px-3 py-2.5 ${p.fora ? 'opacity-50' : ''}`}>
            <LinkPrevia postId={p.postId} tarefaId={p.tarefaId} className="!w-auto text-[13.5px] font-bold hover:underline">
              {p.titulo}
            </LinkPrevia>
            <span className="rounded-[8px] bg-[#F4F4F5] px-2 py-0.5 text-[11.5px] font-bold text-[#46464B]">{p.etapa}</span>
            <Prazo prazo={p.prazo} />
            {!p.abriu && <span className="rounded-[8px] bg-[#F2D0EA] px-2 py-0.5 text-[11.5px] font-extrabold text-[#6A2B5F]">ainda não abriu</span>}
            <span className="ml-auto flex items-center gap-2">
              {p.motivoFora && p.motivoFora !== 'você tirou do resumo de hoje' ? (
                <span className="text-[12px] text-[#636369]">{p.motivoFora}</span>
              ) : (
                <button
                  type="button"
                  disabled={ocupado === p.postId}
                  onClick={() => fazer(p.postId, { postId: p.postId, fora: !p.fora })}
                  className="rounded-full border border-[#D6D6D9] bg-white px-3 py-1 text-[12px] font-extrabold hover:bg-[#F4F4F5] disabled:opacity-50"
                >
                  {p.fora ? 'Voltar pro comunicado' : 'Tirar'}
                </button>
              )}
            </span>
          </div>
        ))}
      </div>
      {editando !== null ? (
        <div className="flex flex-col gap-2">
          <textarea
            value={editando}
            onChange={(e) => setEditando(e.target.value)}
            rows={Math.min(24, Math.max(8, editando.split('\n').length + 2))}
            className="w-full rounded-[12px] border border-[#D6D6D9] bg-white p-3 text-[13px] leading-[1.5] outline-none focus:border-[#111113]"
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            {c.editada && (
              <button type="button" onClick={() => { setEditando(null); fazer('texto', { projetoId: c.projetoId, texto: null }, 'Voltou pro texto automático.'); }} className="mr-auto text-[12px] text-[#636369] underline">
                Voltar pro texto automático
              </button>
            )}
            <button type="button" onClick={() => setEditando(null)} className="rounded-full px-3 py-1.5 text-[12.5px] font-semibold text-[#636369] hover:bg-[#F4F4F5]">
              Cancelar
            </button>
            <button
              type="button"
              disabled={ocupado === 'texto'}
              onClick={() => { const t = editando; setEditando(null); fazer('texto', { projetoId: c.projetoId, texto: t }, 'Texto salvo pro próximo envio.'); }}
              className="rounded-full bg-[#111113] px-4 py-1.5 text-[12.5px] font-bold text-white disabled:opacity-50"
            >
              Salvar texto
            </button>
          </div>
        </div>
      ) : (
        c.mensagem && (
          <details open={c.editada}>
            <summary className="cursor-pointer text-[12.5px] font-bold text-[#46464B]">Ver a mensagem{c.editada ? ' (editada por você)' : ''}</summary>
            <pre className="mt-2 whitespace-pre-wrap rounded-[12px] bg-[#F7F7F8] p-3 font-sans text-[13px] leading-[1.5] text-[#2C2C30]">{c.mensagem}</pre>
          </details>
        )
      )}
      {(vao > 0 || c.pulado) && editando === null && (
        <div className="flex flex-wrap items-center gap-2">
          {vao > 0 && (
            <button type="button" onClick={() => setEditando(c.mensagem)} className="rounded-full border border-[#D6D6D9] bg-white px-3.5 py-1.5 text-[12.5px] font-bold hover:bg-[#F4F4F5]">
              ✎ Editar mensagem
            </button>
          )}
          <button
            type="button"
            disabled={ocupado === 'pular'}
            onClick={() => fazer('pular', { projetoId: c.projetoId, pular: !c.pulado })}
            className="rounded-full border border-[#D6D6D9] bg-white px-3.5 py-1.5 text-[12.5px] font-bold hover:bg-[#F4F4F5] disabled:opacity-50"
          >
            {c.pulado ? 'Voltar pro envio' : 'Não mandar nesse envio'}
          </button>
          {vao > 0 && c.grupoId && !c.pulado && (
            <button
              type="button"
              disabled={ocupado === 'agora'}
              onClick={() => fazer('agora', { projetoId: c.projetoId, enviarAgora: true }, 'Enviado no grupo. Esse cliente saiu do próximo envio automático.')}
              className="btn-enviar rounded-full px-3.5 py-1.5 text-[12.5px] font-bold disabled:opacity-50"
            >
              {ocupado === 'agora' ? 'Enviando…' : 'Mandar agora'}
            </button>
          )}
        </div>
      )}
      {aviso && <span className="text-[12px] text-[#2E5520]">✓ {aviso}</span>}
      {erro && <span className="text-[12px] text-[#B42318]">{erro}</span>}
    </section>
  );
}

export function ResumoLista({ clientes, rotuloEnvio }: { clientes: ResumoDoCliente[]; rotuloEnvio: string }) {
  if (!clientes.length) return <div className="rounded-[16px] border border-[#E9E9EB] bg-white px-5 py-8 text-center text-[13.5px] text-[#636369]">Nada com os clientes agora.</div>;
  const comEnvio = clientes.filter((c) => !c.pulado && c.posts.some((p) => !p.fora));
  const total = comEnvio.reduce((n, c) => n + c.posts.filter((p) => !p.fora).length, 0);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[13px] text-[#46464B]">
        Próximo envio: <b>{rotuloEnvio}</b> · <b>{total} {total === 1 ? 'item' : 'itens'}</b> em <b>{comEnvio.length} {comEnvio.length === 1 ? 'grupo' : 'grupos'}</b>. Clique no post pra abrir e mudar o prazo.
      </p>
      {[...comEnvio, ...clientes.filter((c) => !comEnvio.includes(c))].map((c) => (
        <Cliente key={c.projetoId} c={c} rotuloEnvio={rotuloEnvio} />
      ))}
    </div>
  );
}
