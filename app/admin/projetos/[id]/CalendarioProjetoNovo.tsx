'use client';

/**
 * Calendário da página do projeto (proposta NOVA), com as visões Semana, Mês
 * e Lista no padrão do calendário da Dashboard. Trocar de mês ou semana busca
 * só os posts do mês que falta (/api/admin/projetos/[id]/posts). Clicar num
 * post abre a prévia (PreviaPostModal).
 */
import { useEffect, useMemo, useState } from 'react';
import { lerDaUrl, useEspelharNaUrl } from '../../_ui/lugarNaUrl';
import { useAoMudarPost } from '@/app/admin/_ui/postMudou';
import Link from 'next/link';
import type { PostCalendario } from '@/lib/notion';
import { PreviaPostModal } from '../../aprovacoes/PreviaPostModal';
import { ST, Tag, Vazio, type St } from '../../_ui/lud';
import { statusDoPost } from './statusPost';
import { NovoPost } from './NovoPost';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const DIAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];

function somaDias(iso: string, n: number): string {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const dow = (iso: string) => (new Date(iso + 'T12:00:00Z').getUTCDay() + 6) % 7;
const chaveMes = (ano: number, mes: number) => `${ano}-${String(mes).padStart(2, '0')}`;

type Visao = 'semana' | 'mes' | 'lista';

export function CalendarioProjetoNovo({
  projetoId,
  ano,
  mes,
  postsIniciais,
  hojeIso,
}: {
  projetoId: string;
  ano: number;
  mes: number;
  postsIniciais: PostCalendario[];
  hojeIso: string;
}) {
  const [visao, setVisao] = useState<Visao>('mes');
  const [atual, setAtual] = useState({ ano, mes });
  const [semanaSeg, setSemanaSeg] = useState(() => somaDias(hojeIso, -dow(hojeIso)));
  const [porMes, setPorMes] = useState<Record<string, PostCalendario[]>>({ [chaveMes(ano, mes)]: postsIniciais });
  const [carregando, setCarregando] = useState(0);
  const [erro, setErro] = useState(false);
  const [previa, setPrevia] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  // Dia do post novo (abre a caixinha de criar).
  const [novoEm, setNovoEm] = useState<string | null>(null);
  // Atualizou a página: o servidor já abre no ?mes= da URL; a visão (mês/semana/lista) volta daqui.
  useEffect(() => {
    const v0 = lerDaUrl('vis') as Visao | null;
    if (v0 && v0 !== visao) setVisao(v0);
    const s0 = lerDaUrl('sem');
    if (s0 && /^\d{4}-\d{2}-\d{2}$/.test(s0)) setSemanaSeg(s0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEspelharNaUrl('mes', `${atual.ano}-${String(atual.mes).padStart(2, '0')}`);
  useEspelharNaUrl('vis', visao === 'mes' ? null : visao);
  useEspelharNaUrl('sem', visao === 'semana' ? semanaSeg : null);
  // Mudou algo no popup do post: esquece os meses guardados e busca de novo o que está na tela.
  useAoMudarPost(() => {
    setPorMes({});
    setVersao((v) => v + 1);
  });

  async function garantirMes(a: number, m: number) {
    const k = chaveMes(a, m);
    if (porMes[k]) return;
    setCarregando((c) => c + 1);
    setErro(false);
    try {
      const r = await fetch(`/api/admin/projetos/${projetoId}/posts?mes=${k}`);
      if (!r.ok) throw new Error();
      const j = (await r.json()) as { posts: PostCalendario[] };
      setPorMes((s) => ({ ...s, [k]: j.posts }));
    } catch {
      setErro(true);
    } finally {
      setCarregando((c) => c - 1);
    }
  }

  // Semana pode cair em dois meses: busca os dois.
  const semana = useMemo(() => Array.from({ length: 7 }, (_, k) => somaDias(semanaSeg, k)), [semanaSeg]);
  useEffect(() => {
    if (visao !== 'semana') return;
    for (const d of [semana[0], semana[6]]) garantirMes(Number(d.slice(0, 4)), Number(d.slice(5, 7)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [semana, visao, versao]);
  useEffect(() => {
    if (visao === 'semana') return;
    garantirMes(atual.ano, atual.mes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atual, visao, versao]);

  const todos = useMemo(() => Object.values(porMes).flat(), [porMes]);
  const doDia = (iso: string) => todos.filter((p) => p.data?.slice(0, 10) === iso);
  const doMes = (porMes[chaveMes(atual.ano, atual.mes)] ?? []).slice().sort((a, b) => a.data.localeCompare(b.data));

  function andar(delta: number) {
    if (visao === 'semana') setSemanaSeg((s) => somaDias(s, 7 * delta));
    else {
      const idx = atual.ano * 12 + (atual.mes - 1) + delta;
      setAtual({ ano: Math.floor(idx / 12), mes: (idx % 12) + 1 });
    }
  }
  function voltarHoje() {
    setSemanaSeg(somaDias(hojeIso, -dow(hojeIso)));
    setAtual({ ano: Number(hojeIso.slice(0, 4)), mes: Number(hojeIso.slice(5, 7)) });
  }

  const rotulo =
    visao === 'semana'
      ? `${Number(semana[0].slice(8))} a ${Number(semana[6].slice(8))} de ${MESES[Number(semana[6].slice(5, 7)) - 1]}`
      : `${MESES[atual.mes - 1]} ${atual.ano}`;
  // Cancelado aparece apagado, mas não conta como post do mês.
  const valer = (l: PostCalendario[]) => l.filter((p) => p.status !== 'Cancelado').length;
  const nPosts = visao === 'semana' ? semana.reduce((s, d) => s + valer(doDia(d)), 0) : valer(doMes);

  // Arrastar o card pra outro dia muda a data do post (mantém o horário).
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [alvoDia, setAlvoDia] = useState<string | null>(null);
  const [erroMover, setErroMover] = useState<string | null>(null);
  async function moverPost(id: string, dia: string) {
    const p = todos.find((x) => x.id === id);
    if (!p || p.data?.slice(0, 10) === dia || p.etapa === 'publicado') return;
    const novaData = `${dia}${(p.data ?? '').slice(10)}`;
    const mudar = (data: string) =>
      setPorMes((s) => Object.fromEntries(Object.entries(s).map(([k, ps]) => [k, ps.map((x) => (x.id === id ? { ...x, data } : x))])));
    const antes = p.data;
    setErroMover(null);
    mudar(novaData);
    try {
      const r = await fetch(`/api/pauta/${id}/props`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: novaData }) });
      if (!r.ok) throw new Error();
      setPorMes({});
      setVersao((v) => v + 1);
    } catch {
      mudar(antes);
      setErroMover(`Não deu pra mudar a data de "${p.titulo}". Tenta de novo.`);
    }
  }
  const soltar = (dia: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!arrastando) return;
      e.preventDefault();
      if (alvoDia !== dia) setAlvoDia(dia);
    },
    onDragLeave: () => setAlvoDia((a) => (a === dia ? null : a)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const id = e.dataTransfer.getData('text/plain') || arrastando;
      setAlvoDia(null);
      setArrastando(null);
      if (id) moverPost(id, dia);
    },
  });

  // Função (não componente): se fosse <Chip/>, cada re-render criaria um componente novo,
  // o React trocaria o card no meio do arraste e o navegador cancelaria o arrastar.
  function chip(p: PostCalendario, curto = false) {
    const { rotulo: r, st } = statusDoPost(p);
    const cancelado = p.status === 'Cancelado';
    const arrasta = p.etapa !== 'publicado' && !cancelado;
    return (
      <button
        key={p.id}
        type="button"
        draggable={arrasta}
        onDragStart={(e) => {
          e.dataTransfer.setData('text/plain', p.id);
          e.dataTransfer.effectAllowed = 'move';
          setArrastando(p.id);
        }}
        onDragEnd={() => {
          setArrastando(null);
          setAlvoDia(null);
        }}
        onClick={() => setPrevia(p.id)}
        title={`${p.titulo} · ${r}`}
        className={`flex w-full min-w-0 flex-col gap-0.5 rounded-[10px] p-1.5 text-left ${arrasta ? 'cursor-grab active:cursor-grabbing' : ''} ${arrastando === p.id || cancelado ? 'opacity-40' : ''}`}
        style={{ background: ST[st][0], color: ST[st][1] }}
      >
        <b className={`${curto ? 'truncate text-[10.5px]' : 'line-clamp-2 text-[12px]'} leading-tight ${cancelado ? 'line-through' : ''}`}>{p.titulo}</b>
        {!curto && <span className="text-[10.5px] font-bold">{r}</span>}
      </button>
    );
  }

  const legenda: [St, string][] = [
    ['cheg', 'em produção (Lud.)'],
    ['hoje', 'com o cliente'],
    ['atr', 'em alteração'],
    ['prog', 'falta programar'],
    ['info', 'programado ou conferir'],
    ['ok', 'postado'],
    ['neu', 'cancelado'],
  ];

  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-[20px] border border-[#E9E9EB] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <b className="text-[16px] font-bold">Calendário</b>
          <button type="button" aria-label="Anterior" onClick={() => andar(-1)} className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-[#E9E9EB] text-[15px] font-bold hover:bg-[#F4F4F5]">‹</button>
          <button type="button" onClick={voltarHoje} className="text-[13.5px] font-bold capitalize text-[#46464B] hover:text-[#111113]" title="Voltar pra hoje">
            {rotulo} · {nPosts} {nPosts === 1 ? 'post' : 'posts'}
          </button>
          <button type="button" aria-label="Próximo" onClick={() => andar(1)} className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-[#E9E9EB] text-[15px] font-bold hover:bg-[#F4F4F5]">›</button>
          {carregando > 0 && <span className="text-[12px] text-[#8A8A90]">carregando…</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Sempre a visão do mês (pedido da Luiza): sem Semana/Lista. */}
          <button
            type="button"
            onClick={() => setNovoEm(hojeIso.slice(0, 7) === chaveMes(atual.ano, atual.mes) ? hojeIso : `${chaveMes(atual.ano, atual.mes)}-01`)}
            className="rounded-[11px] border border-[#D6D6D9] bg-white px-3 py-1.5 text-[12.5px] font-extrabold hover:bg-[#F4F4F5]"
          >
            + Novo post
          </button>
          <Link href={`/admin/projetos/${projetoId}/calendario-workspace`} className="rounded-[11px] border border-[#D6D6D9] bg-white px-3 py-1.5 text-[12.5px] font-extrabold hover:bg-[#F4F4F5]">
            + Criar calendário
          </Link>
        </div>
      </div>

      {erro && <p className="rounded-[10px] px-3 py-2 text-[12px]" style={{ background: ST.atr[0], color: ST.atr[1] }}>Não consegui carregar esse período. Tente de novo.</p>}

      <div className={carregando > 0 ? 'opacity-60 transition' : 'transition'}>
        {visao === 'semana' && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-7">
            {semana.map((d, k) => {
              const ehHoje = d === hojeIso;
              const lista = doDia(d);
              return (
                <div key={d} {...soltar(d)} className={`flex min-h-[150px] min-w-0 flex-col gap-1.5 rounded-[14px] border-2 p-2 ${alvoDia === d ? 'border-dashed border-[#7462D6] bg-[#F3F1FD]' : ehHoje ? 'border-[#111113] bg-white' : 'border-[#E9E9EB] bg-[#FAFAFA]'}`}>
                  <div className="group/dia flex items-center justify-between">
                    <span className={`text-[12px] font-extrabold ${ehHoje ? 'text-[#111113]' : 'text-[#636369]'}`}>{ehHoje ? 'HOJE' : DIAS[k]}</span>
                    <span className="flex items-center gap-1">
                      <button type="button" onClick={() => setNovoEm(d)} title="Novo post neste dia" className="flex h-6 w-6 items-center justify-center rounded-full text-[15px] font-bold text-[#8A8A90] hover:bg-[#E9E9EB] hover:text-[#111113]">+</button>
                      <b className="text-[16px]">{Number(d.slice(8))}</b>
                    </span>
                  </div>
                  {lista.length === 0 && <span className="text-[11.5px] text-[#8A8A90]">sem post</span>}
                  {lista.map((p) => chip(p))}
                </div>
              );
            })}
          </div>
        )}

        {visao === 'mes' && (
          // Celular: agenda do mês (só os dias com post e hoje), a grade de 7 colunas não cabe.
          <div className="flex flex-col gap-2 md:hidden">
            {Array.from({ length: new Date(Date.UTC(atual.ano, atual.mes, 0)).getUTCDate() }, (_, i) => `${chaveMes(atual.ano, atual.mes)}-${String(i + 1).padStart(2, '0')}`)
              .filter((d) => doDia(d).length || d === hojeIso)
              .map((d) => {
                const ehHoje = d === hojeIso;
                return (
                  <div key={d} className={`flex gap-2.5 rounded-[12px] border p-2 ${ehHoje ? 'border-2 border-[#111113] bg-white' : 'border-[#E9E9EB] bg-[#FAFAFA]'}`}>
                    <div className="flex w-[44px] shrink-0 flex-col items-center pt-1">
                      <b className="text-[17px] leading-none">{Number(d.slice(8))}</b>
                      <span className="mt-0.5 text-[10.5px] font-extrabold uppercase text-[#636369]">{ehHoje ? 'hoje' : DIAS[dow(d)]}</span>
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      {doDia(d).map((p) => chip(p))}
                      {!doDia(d).length && <span className="py-1.5 text-[12px] text-[#8A8A90]">sem post</span>}
                    </div>
                  </div>
                );
              })}
            {!doMes.length && <Vazio>Nenhum post nesse mês.</Vazio>}
          </div>
        )}
        {visao === 'mes' && (
          <div className="hidden min-h-fit overflow-x-auto md:block">
            <div className="grid min-w-[760px] grid-cols-7 gap-1.5">
              {DIAS.map((d) => (
                <span key={d} className="px-1 text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#636369]">{d}</span>
              ))}
              {Array.from({ length: dow(`${chaveMes(atual.ano, atual.mes)}-01`) }, (_, i) => (
                <span key={`v${i}`} />
              ))}
              {Array.from({ length: new Date(Date.UTC(atual.ano, atual.mes, 0)).getUTCDate() }, (_, i) => {
                const d = `${chaveMes(atual.ano, atual.mes)}-${String(i + 1).padStart(2, '0')}`;
                const ehHoje = d === hojeIso;
                const lista = doDia(d);
                return (
                  <div key={d} {...soltar(d)} className={`group/dia flex min-h-[104px] min-w-0 flex-col gap-1 rounded-[10px] border p-1.5 ${alvoDia === d ? 'border-2 border-dashed border-[#7462D6] bg-[#F3F1FD]' : ehHoje ? 'border-2 border-[#111113] bg-white' : 'border-[#E9E9EB] bg-[#FAFAFA]'}`}>
                    <div className="flex items-center justify-between">
                      <b className="text-[12px]">{i + 1}{ehHoje && ' · HOJE'}</b>
                      <button
                        type="button"
                        onClick={() => setNovoEm(d)}
                        title="Novo post neste dia"
                        className="flex h-6 w-6 items-center justify-center rounded-full text-[15px] font-bold text-[#8A8A90] opacity-0 transition hover:bg-[#E9E9EB] hover:text-[#111113] focus:opacity-100 group-hover/dia:opacity-100"
                      >
                        +
                      </button>
                    </div>
                    {lista.map((p) => chip(p))}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {visao === 'lista' && (
          <div className="flex flex-col">
            {doMes.length === 0 && <Vazio>Nenhum post nesse mês.</Vazio>}
            {doMes.map((p) => {
              const iso = p.data.slice(0, 10);
              const { rotulo: r, st } = statusDoPost(p);
              const passado = iso < hojeIso;
              return (
                <button key={p.id} type="button" onClick={() => setPrevia(p.id)} className={`flex items-center gap-3 border-t border-[#F4F4F5] py-2.5 text-left first:border-t-0 ${p.status === 'Cancelado' ? 'opacity-45' : ''}`}>
                  <span className={`w-[52px] shrink-0 text-[13px] font-extrabold ${passado ? 'text-[#8A8A90]' : ''}`}>{iso.slice(8)}/{iso.slice(5, 7)}</span>
                  <span className="w-[34px] shrink-0 text-[12px] font-bold text-[#636369]">{iso === hojeIso ? 'HOJE' : DIAS[dow(iso)]}</span>
                  <span className="min-w-0 flex-1 truncate text-[13.5px] font-bold">{p.titulo}</span>
                  <span className="hidden w-[90px] truncate text-[12px] text-[#636369] sm:block">{p.formatoNome ?? (p.tipo === 'reels' ? 'Reels' : p.tipo === 'story' ? 'Story' : 'Post')}</span>
                  <Tag st={st} className="max-w-[160px] truncate">{r}</Tag>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-3.5 text-[12px] text-[#46464B]">
        {legenda.map(([st, t]) => (
          <span key={t} className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: ST[st][2] }} />
            {t}
          </span>
        ))}
        <span className="ml-auto hidden text-[#8A8A90] md:inline">Arraste o card pra mudar o dia.</span>
      </div>
      {erroMover && <p className="text-[12.5px] font-semibold text-[#B42318]">{erroMover}</p>}
      {previa && <PreviaPostModal postId={previa} fechar={() => setPrevia(null)} />}
      {novoEm && (
        <NovoPost
          projetoId={projetoId}
          data={novoEm}
          fechar={() => setNovoEm(null)}
          criado={(id) => {
            setNovoEm(null);
            setPorMes({});
            setVersao((v) => v + 1);
            if (id) setPrevia(id);
          }}
        />
      )}
    </section>
  );
}
