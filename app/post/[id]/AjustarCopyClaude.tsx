'use client';

import { useState, startTransition } from 'react';
import { useRouter } from 'next/navigation';
import { avisarMudanca } from '@/app/_ui/DesfazerConcluir';

type Campo = 'legenda' | 'carrossel' | 'voice';
type Resultado = { campo: Campo; antes: string; depois: string };

const ROTULO: Record<Campo, string> = { legenda: 'Legenda', carrossel: 'Carrossel', voice: 'Voice over' };
const ORDEM: Campo[] = ['legenda', 'carrossel', 'voice'];
const ATALHOS = ['Mais curta', 'Mais experiencial', 'Outro gancho', 'Outro CTA'];

/** O Claude já marca onde mudar pelo que o pedido cita; se não cita nada, marca tudo. */
function camposDoPedido(pedido: string): Campo[] {
  const p = pedido.toLowerCase();
  const c: Campo[] = [];
  if (/legenda|hashtag|cta/.test(p)) c.push('legenda');
  if (/card|carrossel|slide|capa|t[íi]tulo/.test(p)) c.push('carrossel');
  if (/voice|narra|roteiro|v[íi]deo|fala|locu/.test(p)) c.push('voice');
  return c.length ? c : [...ORDEM];
}

/**
 * "✨ Aplicar com o Claude" (visão Lud.). Com pedido da cliente, ele vem preenchido; sem pedido,
 * é um ajuste seu (atalhos ou texto livre). Mostra antes e depois e só grava no "Usar essa".
 */
export function AjustarCopyClaude({
  postId,
  handle,
  titulo,
  pedido,
  alteracaoPostId,
  campoInicial,
  aoUsar,
  rotulo,
  classe,
}: {
  postId: string;
  handle: string;
  titulo: string;
  /** O que a cliente escreveu no pedido de alteração (null = ajuste seu). */
  pedido: string | null;
  /** "Alteração | Post" aberta: ao usar, conclui ela e abre a reaprovação. */
  alteracaoPostId: string | null;
  campoInicial?: Campo;
  aoUsar?: () => void;
  rotulo?: string;
  classe?: string;
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [campos, setCampos] = useState<Campo[]>([]);
  const [extra, setExtra] = useState('');
  const [etapa, setEtapa] = useState<'pedido' | 'gerando' | 'resultado' | 'gravando' | 'feito'>('pedido');
  const [resultados, setResultados] = useState<Resultado[]>([]);
  const [arte, setArte] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [criadas, setCriadas] = useState<{ titulo: string; pessoa: string | null }[]>([]);

  function abrir() {
    setCampos(campoInicial ? [campoInicial] : pedido ? camposDoPedido(pedido) : [...ORDEM]);
    setExtra('');
    setEtapa('pedido');
    setResultados([]);
    setArte(false);
    setErro(null);
    setAberto(true);
  }

  async function gerar() {
    if (!pedido && extra.trim().length < 2) {
      setErro('Escolhe um atalho ou escreve o que mudar.');
      return;
    }
    if (!campos.length) {
      setErro('Escolhe onde mudar.');
      return;
    }
    setErro(null);
    setEtapa('gerando');
    try {
      const r = await fetch(`/api/admin/post/${postId}/ajustar-copy`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ acao: 'gerar', pedido: pedido ?? '', extra, campos, handle, titulo }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Erro ${r.status}`);
      if (!j.resultados?.length) {
        setErro('O Claude não viu nada pra mudar nesses campos. Tenta explicar melhor ou marcar outro campo.');
        setEtapa('pedido');
        return;
      }
      setResultados(j.resultados);
      setEtapa('resultado');
    } catch (e: any) {
      setErro(e?.message ?? 'Não consegui falar com o Claude.');
      setEtapa('pedido');
    }
  }

  async function usar() {
    setErro(null);
    setEtapa('gravando');
    try {
      const r = await fetch(`/api/admin/post/${postId}/ajustar-copy`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ acao: 'usar', resultados, pedido: pedido ?? '', extra, handle, titulo, alteracaoPostId, arte }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Erro ${r.status}`);
      setCriadas(j.criadas ?? []);
      setEtapa('feito');
      avisarMudanca(postId);
      aoUsar?.();
      startTransition(() => router.refresh());
    } catch (e: any) {
      setErro(e?.message ?? 'Não consegui gravar no Notion.');
      setEtapa('resultado');
    }
  }

  const chip = (on: boolean) =>
    `rounded-full px-3 py-1.5 text-[12.5px] font-bold transition ${on ? 'bg-[#111113] text-white' : 'border border-[#E2E2E5] bg-white text-[#46464B] hover:bg-[#F4F4F5]'}`;
  const LAB = 'text-[10.5px] font-extrabold uppercase tracking-[0.08em] text-[#8A8A90]';

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        className={
          classe ??
          'inline-flex items-center gap-1.5 rounded-full bg-[#111113] px-4 py-2 text-[12.5px] font-extrabold text-white transition hover:opacity-90'
        }
      >
        {rotulo ?? '✨ Aplicar com o Claude'}
      </button>

      {aberto && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#111113]/50 p-4" onClick={() => etapa !== 'gravando' && setAberto(false)}>
          <div
            className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-[20px] bg-white shadow-2xl ${etapa === 'resultado' || etapa === 'gravando' ? 'max-w-[880px]' : 'max-w-[520px]'}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-[#EDEDEF] px-5 py-3.5">
              <b className="text-[15px]">
                {etapa === 'resultado' || etapa === 'gravando' ? '✨ Nova copy' : etapa === 'feito' ? 'Pronto ✓' : pedido ? '✨ Aplicar o pedido da cliente' : '✨ O que o Claude muda?'}
              </b>
              {pedido && (etapa === 'resultado' || etapa === 'gravando') && (
                <span className="rounded-full bg-[#FBEDED] px-2 py-0.5 text-[11.5px] font-extrabold text-[#8B2A2A]">pedido da cliente</span>
              )}
              <button type="button" onClick={() => setAberto(false)} disabled={etapa === 'gravando'} className="ml-auto text-[13px] font-bold text-[#8A8A90] hover:text-[#111113]">
                Fechar
              </button>
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
              {(etapa === 'pedido' || etapa === 'gerando') && (
                <>
                  {pedido ? (
                    <>
                      <span className={LAB}>O que a cliente pediu</span>
                      <p className="whitespace-pre-line border-l-[3px] border-[#E8A3A3] pl-3 text-[13.5px] leading-[1.5]">{pedido}</p>
                    </>
                  ) : (
                    <>
                      <span className={LAB}>Rápido</span>
                      <div className="flex flex-wrap gap-1.5">
                        {ATALHOS.map((a) => {
                          const on = extra.includes(a);
                          return (
                            <button
                              key={a}
                              type="button"
                              className={chip(on)}
                              onClick={() => setExtra((x) => (on ? x.replace(a, '').replace(/^[.\s]+|[.\s]+$/g, '') : [x.trim(), a].filter(Boolean).join('. ')))}
                            >
                              {a}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                  <span className={LAB}>Onde mudar</span>
                  <div className="flex flex-wrap gap-1.5">
                    {ORDEM.map((c) => {
                      const on = campos.includes(c);
                      return (
                        <button key={c} type="button" className={chip(on)} onClick={() => setCampos((cs) => (on ? cs.filter((x) => x !== c) : [...cs, c]))}>
                          {on ? '✓ ' : ''}
                          {ROTULO[c]}
                        </button>
                      );
                    })}
                  </div>
                  {pedido && <span className="-mt-1.5 text-[11.5px] text-[#8A8A90]">Já marquei o que o pedido cita. Pode mudar.</span>}
                  <span className={LAB}>{pedido ? 'Quer acrescentar algo? (opcional)' : 'Ou escreve'}</span>
                  <textarea
                    value={extra}
                    onChange={(e) => setExtra(e.target.value)}
                    rows={pedido ? 2 : 3}
                    placeholder={pedido ? 'Ex.: mantém o CTA do Guia' : 'Ex.: corta o começo, tá repetindo o carrossel'}
                    className="w-full resize-y rounded-[12px] border border-[#E2E2E5] px-3 py-2.5 text-[13px] outline-none focus:border-[#111113]"
                  />
                </>
              )}

              {(etapa === 'resultado' || etapa === 'gravando') &&
                [...resultados]
                  .sort((a, b) => ORDEM.indexOf(a.campo) - ORDEM.indexOf(b.campo))
                  .map((r) => (
                    <div key={r.campo} className="flex flex-col gap-2">
                      <b className="text-[13.5px]">{ROTULO[r.campo]}</b>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <div className="rounded-[12px] bg-[#FAFAFA] p-3">
                          <span className={LAB}>Antes</span>
                          <p className="mt-1.5 whitespace-pre-line text-[13px] leading-[1.55] text-[#8A8A90]">{r.antes}</p>
                        </div>
                        <div className="rounded-[12px] bg-[#F1F6EE] p-3">
                          <span className={`${LAB} !text-[#2E5520]`}>Depois</span>
                          <p className="mt-1.5 whitespace-pre-line text-[13px] leading-[1.55] text-[#111113]">{r.depois}</p>
                        </div>
                      </div>
                    </div>
                  ))}

              {etapa === 'feito' && (
                <div className="flex flex-col gap-1.5 text-[13.5px]">
                  <p>A copy nova já está no Notion.</p>
                  {criadas.length > 0 && (
                    <>
                      <p className="text-[#46464B]">"Alteração | Post" concluída. Criei:</p>
                      <ul className="list-disc pl-5 text-[#46464B]">
                        {criadas.map((c) => (
                          <li key={c.titulo}>
                            {c.titulo}
                            {c.pessoa ? ` · ${c.pessoa.split(' ')[0]}` : ''}
                          </li>
                        ))}
                      </ul>
                      <p className="text-[12px] text-[#8A8A90]">A reaprovação só vai pra cliente quando você mandar.</p>
                    </>
                  )}
                </div>
              )}

              {erro && <p className="rounded-[10px] bg-[var(--prazo-atrasado-soft)] px-3 py-2 text-[12.5px] text-[var(--prazo-atrasado)]">{erro}</p>}
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-[#EDEDEF] px-5 py-3">
              {(etapa === 'pedido' || etapa === 'gerando') && (
                <>
                  <span className="text-[11.5px] text-[#8A8A90]">{etapa === 'gerando' ? 'O Claude está escrevendo… leva uns 30 segundos.' : 'Nada é gravado antes de você escolher.'}</span>
                  <button type="button" onClick={gerar} disabled={etapa === 'gerando'} className="ml-auto rounded-full bg-[#111113] px-4 py-2 text-[12.5px] font-extrabold text-white disabled:opacity-50">
                    {etapa === 'gerando' ? 'Refazendo…' : '✨ Refazer'}
                  </button>
                </>
              )}
              {(etapa === 'resultado' || etapa === 'gravando') && (
                <>
                  {alteracaoPostId ? (
                    <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[#46464B]">
                      <input type="checkbox" checked={arte} onChange={(e) => setArte(e.target.checked)} />
                      Também pedir alteração de arte
                    </label>
                  ) : (
                    <span className="text-[11.5px] text-[#8A8A90]">Grava só a copy no Notion.</span>
                  )}
                  <span className="ml-auto" />
                  <button type="button" onClick={() => setAberto(false)} disabled={etapa === 'gravando'} className="px-3 py-2 text-[12.5px] font-extrabold text-[#46464B]">
                    Descartar
                  </button>
                  <button type="button" onClick={gerar} disabled={etapa === 'gravando'} className="whitespace-nowrap rounded-full border border-[#D6D6D9] px-3.5 py-2 text-[12.5px] font-extrabold disabled:opacity-50">
                    ↻ Outra versão
                  </button>
                  <button type="button" onClick={usar} disabled={etapa === 'gravando'} className="whitespace-nowrap rounded-full bg-[#2E7D4F] px-4 py-2 text-[12.5px] font-extrabold text-white disabled:opacity-50">
                    {etapa === 'gravando' ? 'Gravando…' : '✓ Usar essa'}
                  </button>
                </>
              )}
              {etapa === 'feito' && (
                <button type="button" onClick={() => setAberto(false)} className="ml-auto rounded-full bg-[#111113] px-4 py-2 text-[12.5px] font-extrabold text-white">
                  Fechar
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
