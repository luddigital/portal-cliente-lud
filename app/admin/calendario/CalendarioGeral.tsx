'use client';

/**
 * Calendário com os posts de todos os clientes (página Calendário), nos mesmos 3 meses da visão macro.
 * Cada post mostra a foto do cliente e o título, com a cor do status; clicar abre a prévia.
 */
import { useEffect, useMemo, useState } from 'react';
import { lerDaUrl, useEspelharNaUrl } from '../_ui/lugarNaUrl';
import type { PostCalendario } from '@/lib/notion';
import { PreviaPostModal } from '../aprovacoes/PreviaPostModal';
import { ST, type St } from '../_ui/lud';
import { statusDoPost } from '../projetos/[id]/statusPost';

const NOME_MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const DIAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
const dow = (iso: string) => (new Date(iso + 'T12:00:00Z').getUTCDay() + 6) % 7;
const semTraco = (s: string) => s.replace(/-/g, '');

/** Prazo da etapa atual: emoji no post e frase no cartão do hover. */
function prazoDaEtapa(p: PostCalendario, hoje: string): { emoji: string; texto: string } | null {
  const prazo = p.tarefaAtualPrazo;
  if (!prazo || p.etapa === 'publicado') return null;
  const dia = (x: string) => Date.UTC(Number(x.slice(0, 4)), Number(x.slice(5, 7)) - 1, Number(x.slice(8, 10)));
  const n = Math.round((dia(prazo) - dia(hoje)) / 86_400_000);
  const dd = `${prazo.slice(8, 10)}/${prazo.slice(5, 7)}`;
  if (n < 0) return { emoji: '🔴', texto: `atrasada ${-n} ${n === -1 ? 'dia' : 'dias'} (era ${dd})` };
  if (n === 0) return { emoji: '🟠', texto: `vence hoje (${dd})` };
  if (n === 1) return { emoji: '🟡', texto: `vence amanhã (${dd})` };
  if (n <= 3) return { emoji: '🔜', texto: `vence em ${n} dias (${dd})` };
  return { emoji: '', texto: `vence ${dd}` };
}

export type ClienteCal = { projetoId: string; handle: string; foto: string | null };

export function CalendarioGeral({
  meses,
  posts,
  clientes,
  hoje,
}: {
  meses: string[];
  posts: PostCalendario[];
  clientes: ClienteCal[];
  hoje: string;
}) {
  const [mes, setMes] = useState(meses[0]);
  const [cli, setCli] = useState('todos');
  const [previa, setPrevia] = useState<string | null>(null);
  // Cartão do hover: etapa atual do post (Status Geral do Notion) sem precisar abrir.
  const [hover, setHover] = useState<{ p: PostCalendario; x: number; y: number } | null>(null);
  // Atualizou a página: volta pro mês e cliente que estavam na tela (ficam na URL).
  useEffect(() => {
    const m0 = lerDaUrl('cal');
    if (m0 && meses.includes(m0)) setMes(m0);
    const c0 = lerDaUrl('cli');
    if (c0) setCli(c0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEspelharNaUrl('cal', mes === meses[0] ? null : mes);
  useEspelharNaUrl('cli', cli === 'todos' ? null : cli);

  const porId = useMemo(() => new Map(clientes.map((c) => [semTraco(c.projetoId), c])), [clientes]);
  const doMes = useMemo(
    () =>
      posts
        .filter((p) => p.data?.startsWith(mes) && (cli === 'todos' || semTraco(p.projetoId) === semTraco(cli)))
        .sort((a, b) => a.data.localeCompare(b.data) || (porId.get(semTraco(a.projetoId))?.handle ?? '').localeCompare(porId.get(semTraco(b.projetoId))?.handle ?? '')),
    [posts, mes, cli, porId],
  );
  const [ano, m] = mes.split('-').map(Number);
  const nDias = new Date(Date.UTC(ano, m, 0)).getUTCDate();

  const legenda: [St, string][] = [
    ['ok', 'postado'],
    ['info', 'programado ou conferir'],
    ['cli', 'com o cliente'],
    ['atr', 'em alteração'],
    ['cheg', 'em produção'],
  ];

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <b className="text-[16px]">Posts no calendário</b>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-[#E9E9EB] bg-white p-[3px]">
            {meses.map((mm) => (
              <button
                key={mm}
                type="button"
                onClick={() => setMes(mm)}
                className={`rounded-full px-3 py-1 text-[12.5px] font-bold capitalize ${mm === mes ? 'bg-[#111113] text-white' : 'text-[#636369] hover:bg-[#F4F4F5]'}`}
              >
                {NOME_MES[Number(mm.slice(5, 7)) - 1]}
              </button>
            ))}
          </div>
          <select
            value={cli}
            onChange={(e) => setCli(e.target.value)}
            className="rounded-full border border-[#E9E9EB] bg-white px-3 py-1.5 text-[12.5px] font-bold"
          >
            <option value="todos">Todos os clientes</option>
            {clientes.map((c) => (
              <option key={c.projetoId} value={c.projetoId}>
                {c.handle}
              </option>
            ))}
          </select>
          <span className="text-[12.5px] text-[#8A8A90]">{doMes.length} posts</span>
        </div>
      </div>

      <div className="overflow-x-auto rounded-[16px] border border-[#E9E9EB] bg-white p-3">
        <div className="grid min-w-[900px] grid-cols-7 gap-1.5">
          {DIAS.map((d) => (
            <span key={d} className="px-1 text-[11px] font-bold uppercase tracking-[0.06em] text-[#8A8A90]">
              {d}
            </span>
          ))}
          {Array.from({ length: dow(`${mes}-01`) }, (_, i) => (
            <span key={`v${i}`} />
          ))}
          {Array.from({ length: nDias }, (_, i) => {
            const d = `${mes}-${String(i + 1).padStart(2, '0')}`;
            const ehHoje = d === hoje;
            const lista = doMes.filter((p) => p.data.slice(0, 10) === d);
            return (
              <div key={d} className={`flex min-h-[96px] min-w-0 flex-col gap-1 rounded-[10px] border p-1.5 ${ehHoje ? 'border-2 border-[#111113]' : 'border-[#EDEDEF]'}`}>
                <b className="text-[11.5px] text-[#46464B]">
                  {i + 1}
                  {ehHoje && ' · HOJE'}
                </b>
                {lista.map((p) => {
                  const c = porId.get(semTraco(p.projetoId));
                  const { rotulo, st } = statusDoPost(p);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setHover(null);
                        setPrevia(p.id);
                      }}
                      onMouseEnter={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        setHover({ p, x: Math.min(r.left, window.innerWidth - 300), y: r.bottom + 6 });
                      }}
                      onMouseLeave={() => setHover(null)}
                      aria-label={`${c?.handle ?? ''} · ${p.titulo} · ${rotulo}`}
                      className={`flex w-full min-w-0 items-center gap-1.5 rounded-[8px] px-1.5 py-1 text-left ${p.status === 'Cancelado' ? 'line-through opacity-40' : ''}`}
                      style={{ background: ST[st][0], color: ST[st][1] }}
                    >
                      {c?.foto ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={c.foto} alt="" className="h-4 w-4 shrink-0 rounded-full object-cover" />
                      ) : (
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#111113] text-[8px] font-bold text-white">
                          {(c?.handle ?? '?').replace(/^@/, '')[0]?.toUpperCase()}
                        </span>
                      )}
                      {(() => {
                        const pz = prazoDaEtapa(p, hoje);
                        return pz?.emoji ? <span className="shrink-0 text-[10px] leading-none">{pz.emoji}</span> : null;
                      })()}
                      <span className="truncate text-[11px] font-semibold leading-tight">{p.titulo}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap gap-3.5 text-[12px] text-[#46464B]">
        <span>🔴 atrasada</span>
        <span>🟠 vence hoje</span>
        <span>🟡 amanhã</span>
        <span>🔜 em até 3 dias</span>
        <span className="text-[#D6D6D9]">|</span>
        {legenda.map(([st, t]) => (
          <span key={t} className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: ST[st][2] }} />
            {t}
          </span>
        ))}
      </div>
      {hover &&
        (() => {
          const p = hover.p;
          const c = porId.get(semTraco(p.projetoId));
          const { rotulo, st } = statusDoPost(p);
          const embaixo = hover.y + 170 < window.innerHeight;
          return (
            <div
              className="pointer-events-none fixed z-50 flex w-[290px] flex-col gap-2 rounded-[14px] border border-[#E9E9EB] bg-white p-3 shadow-[0_8px_24px_rgba(17,17,19,.12)]"
              style={embaixo ? { left: hover.x, top: hover.y } : { left: hover.x, bottom: window.innerHeight - hover.y + 40 }}
            >
              <span className="text-[12px] font-bold text-[#636369]">
                {c?.handle} · {p.data.slice(8, 10)}/{p.data.slice(5, 7)}
                {p.formatoNome ? ` · ${p.formatoNome}` : ''}
              </span>
              <b className="text-[13.5px] leading-snug">{p.titulo}</b>
              <span className="flex flex-wrap items-center gap-2">
                <span className="rounded-full px-2.5 py-[3px] text-[12px] font-bold" style={{ background: ST[st][0], color: ST[st][1] }}>
                  {rotulo}
                </span>
                {(() => {
                  const pz = prazoDaEtapa(p, hoje);
                  return pz ? (
                    <span className="text-[12px] font-semibold text-[#46464B]">
                      {pz.emoji} {pz.texto}
                    </span>
                  ) : null;
                })()}
              </span>
            </div>
          );
        })()}
      {previa && <PreviaPostModal postId={previa} fechar={() => setPrevia(null)} />}
    </section>
  );
}
