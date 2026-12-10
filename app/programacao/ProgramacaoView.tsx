'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, startTransition } from 'react';
import type { PostCalendario, ProjetoListItem } from '@/lib/notion';

const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];
const MES_ABREV = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const DIAS_SEMANA = ['SEG','TER','QUA','QUI','SEX','SÁB','DOM'];

type Bucket = 'pronto' | 'programado' | 'publicado' | 'ajuste' | 'outro';

const BUCKET_INFO: Record<Bucket, { label: string; bg: string; fg: string }> = {
  pronto:    { label: 'Programar',               bg: 'var(--cal-programar-soft)', fg: 'var(--cal-programar)' },
  programado:{ label: 'Programado',              bg: 'var(--cal-agendado-soft)',   fg: 'var(--cal-agendado)'   },
  publicado: { label: 'Publicado',               bg: 'var(--prazo-em-dia-soft)',   fg: 'var(--prazo-em-dia)'   },
  ajuste:    { label: 'Ajuste pendente',         bg: 'var(--prazo-atrasado-soft)', fg: 'var(--prazo-atrasado)' },
  outro:     { label: 'Em produção',             bg: 'var(--prazo-hoje-soft)',     fg: 'var(--prazo-hoje)'     },
};

const FORMATO_LABELS: Record<PostCalendario['tipo'], string> = {
  post: 'Carrossel',
  reels: 'Reels',
  story: 'Stories',
};

/** Remove emojis, símbolos e espaços do começo/fim da string.
 *  A fórmula Status Geral do Notion vem com prefixo tipo "✅ Postado" —
 *  a gente quer só o texto. */
function semEmoji(s: string): string {
  return s
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}\p{So}\p{Sk}️‍]+/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Label específico pra chip/pill do post — reflete o Status Geral do
 *  Notion (que aparece nos chips coloridos do calendário lá) ou a tarefa
 *  atual como fallback. Mantém a cor do balde pra agrupar visualmente. */
function labelChip(p: PostCalendario, bucket: Bucket): string {
  const sg = semEmoji(p.statusGeral ?? '');
  if (sg) return sg;
  const t = semEmoji(p.tarefaAtualTitulo ?? '');
  if (t) return t;
  return BUCKET_INFO[bucket].label;
}

/** Cor específica por Status Geral do Notion. Diferentes estágios ganham
 *  cores distintas mesmo caindo no mesmo balde (ex: "Postado" e "Conferir
 *  Postagem" caem em publicado, mas visualmente se distinguem). Fallback:
 *  cor do balde. */
function coresChip(p: PostCalendario, bucket: Bucket): { bg: string; fg: string } {
  const sg = (p.statusGeral ?? '').trim().toLowerCase();
  if (sg.includes('postado')) return { bg: 'var(--prazo-em-dia-soft)', fg: 'var(--prazo-em-dia)' };
  if (sg.includes('conferir postagem')) return { bg: 'var(--cal-agendado-soft)', fg: 'var(--cal-agendado)' };
  if (sg === 'programar') return { bg: 'var(--prazo-chegando-soft)', fg: 'var(--prazo-chegando)' };
  if (sg.includes('aprova')) return { bg: 'var(--cal-aprovacao-soft)', fg: 'var(--cal-aprovacao)' };
  if (sg.includes('altera')) return { bg: 'var(--prazo-atrasado-soft)', fg: 'var(--prazo-atrasado)' };
  if (sg.includes('arte')) return { bg: '#EFE9F5', fg: '#7A5AA6' };
  if (sg.includes('copy') || sg.includes('briefing')) return { bg: '#E7ECF3', fg: '#4A6280' };
  if (sg.includes('curador')) return { bg: '#F5EEE1', fg: '#8A6E3E' };
  if (sg.includes('material') || sg.includes('info')) return { bg: '#EEEEEE', fg: '#5A5A5A' };
  return BUCKET_INFO[bucket];
}

/** Classifica o post em um dos 5 baldes visíveis na página.
 *
 *  Prioridade: statusGeral (fórmula do Notion — o que aparece na tag verde
 *  do calendário lá) tem precedência sobre `p.cor`, que vem da etapa
 *  derivada de tarefas. Assim o balde bate com o que a equipe vê no Notion,
 *  mesmo quando a etapa interna (producao/etc) discorda. */
function balde(p: PostCalendario): Bucket {
  const sg = (p.statusGeral ?? '').trim().toLowerCase();
  const t = (p.tarefaAtualTitulo ?? '').toLowerCase();

  // 1. Status Geral do Notion tem precedência
  if (sg.includes('postado')) return 'publicado';
  if (sg.includes('conferir postagem')) {
    // Data futura: programado, ainda não foi ao ar.
    const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    return p.data && p.data.slice(0, 10) > hoje ? 'programado' : 'publicado';
  }
  if (sg === 'programar' || t.includes('programar')) return 'pronto';
  if (sg.includes('altera')) return 'ajuste';

  // 2. Fallback pela cor derivada da etapa
  if (p.cor === 'publicado') return 'publicado';
  if (p.cor === 'agendado') return 'programado';
  if (p.cor === 'alteracao') return 'ajuste';
  return 'outro';
}

function tituloSeguro(t: string): string {
  const trim = t.trim();
  if (!trim) return 'Sem título';
  if (/^https?:\/\/\S+$/.test(trim) && !trim.includes(' ')) return 'Sem título';
  return trim;
}

function fmtDia(iso: string): string {
  if (!iso) return '';
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
}
function fmtDiaLongo(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const s = dt.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  return `${d}/${MES_ABREV[m - 1]} · ${s}`;
}

function rotuloSemana(inicio: string, fim: string): string {
  const [, mi, di] = inicio.split('-').map(Number);
  const [yf, mf, df] = fim.split('-').map(Number);
  if (mi === mf) return `${di} – ${df} ${MES_ABREV[mi - 1]} ${yf}`;
  return `${di} ${MES_ABREV[mi - 1]} – ${df} ${MES_ABREV[mf - 1]} ${yf}`;
}

export function ProgramacaoView({
  projetos,
  projetoIdSelecionado,
  year,
  month,
  anchor,
  weekStart,
  weekEnd,
  posts,
  thumbnails,
  legendas,
}: {
  projetos: ProjetoListItem[];
  projetoIdSelecionado: string;
  year: number;
  month: number;
  anchor: string;
  weekStart: string;
  weekEnd: string;
  posts: PostCalendario[];
  thumbnails: Record<string, string | null>;
  legendas: Record<string, string | null>;
}) {
  const router = useRouter();
  const [postAberto, setPostAberto] = useState<PostCalendario | null>(null);
  const [mostrarComoProgramar, setMostrarComoProgramar] = useState(false);

  // Buckets
  const cats = useMemo(() => {
    const g: Record<Bucket, PostCalendario[]> = {
      pronto: [], programado: [], publicado: [], ajuste: [], outro: [],
    };
    for (const p of posts) g[balde(p)].push(p);
    // sort each by date asc
    for (const k of Object.keys(g) as Bucket[]) {
      g[k].sort((a, b) => (a.data > b.data ? 1 : -1));
    }
    return g;
  }, [posts]);

  const total = posts.length;
  const publicadosCount = cats.publicado.length;
  const programadosCount = cats.programado.length;
  const prontosCount = cats.pronto.length;
  const encaminhados = publicadosCount + programadosCount + prontosCount;

  // Área de programação = só posts prontos (arte aprovada aguardando agenda).
  // Posts em alteração vão pra "Em produção" — ainda em andamento.
  const areaProgramacao = cats.pronto;
  const emProducao = useMemo(
    () => [...cats.outro, ...cats.ajuste].sort((a, b) => (a.data > b.data ? 1 : -1)),
    [cats.outro, cats.ajuste],
  );

  const verTodos = projetoIdSelecionado === 'todos';
  const projetoNome = verTodos
    ? 'Todos os clientes'
    : projetos.find((p) => p.id === projetoIdSelecionado)?.nome ?? 'Projeto';

  // Nav de semana / projeto — navegação hard (window.location) porque
  // router.push com searchParams no App Router às vezes não re-renderiza
  // o Server Component. Full nav sempre re-avalia o page.tsx.
  function irPara(delta: number) {
    // Anda semanas (delta * 7 dias) a partir do início da semana atual.
    const [y, m, d] = weekStart.split('-').map(Number);
    const alvo = new Date(y, m - 1, d + delta * 7);
    const novoAnchor = `${alvo.getFullYear()}-${String(alvo.getMonth() + 1).padStart(2, '0')}-${String(alvo.getDate()).padStart(2, '0')}`;
    const params = new URLSearchParams({
      projetoId: projetoIdSelecionado, anchor: novoAnchor,
    });
    window.location.href = `/programacao?${params.toString()}`;
  }
  function trocarProjeto(id: string) {
    const params = new URLSearchParams({ projetoId: id, anchor });
    window.location.href = `/programacao?${params.toString()}`;
  }

  // Posts por data ISO (funciona pra mês e pra semana).
  const postsPorData = new Map<string, PostCalendario[]>();
  for (const p of posts) {
    if (!postsPorData.has(p.data)) postsPorData.set(p.data, []);
    postsPorData.get(p.data)!.push(p);
  }

  // 7 células — sempre semana Dom → Sáb.
  const [ys, ms, ds] = weekStart.split('-').map(Number);
  const celulas = Array.from({ length: 7 }, (_, i) => {
    const dt = new Date(ys, ms - 1, ds + i);
    const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    return { iso, dia: dt.getDate() };
  });
  const hojeIso = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();

  // Bar segmentos: publicados / programados / aguardando (dos "encaminhados")
  const barra = total > 0 ? {
    pub: (publicadosCount / total) * 100,
    prg: (programadosCount / total) * 100,
    aguard: (prontosCount / total) * 100,
  } : { pub: 0, prg: 0, aguard: 0 };

  const pct = total > 0 ? Math.round((encaminhados / total) * 100) : 0;
  const kpis: { rot: string; ponto: string; n: number; sub: string }[] = [
    { rot: 'PRA PROGRAMAR', ponto: '#C2417E', n: prontosCount, sub: prontosCount ? 'arte aprovada, falta agendar' : 'nada esperando' },
    { rot: 'PROGRAMADOS', ponto: '#5E89B5', n: programadosCount, sub: 'esperando a data chegar' },
    { rot: 'PUBLICADOS', ponto: '#2E7D4F', n: publicadosCount, sub: 'já foram pro ar' },
    { rot: 'ENCAMINHADOS', ponto: '#B4B4B9', n: encaminhados, sub: `de ${total} da semana · ${pct}%` },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-[18px] px-4 pb-16 pt-7 sm:px-8">
      {/* Cabeçalho no padrão das outras páginas */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[12.5px] font-bold text-[#46464B]">Produção</p>
          <h1 className="text-[30px] font-extrabold leading-tight tracking-[-0.02em] text-[#111113]">Programação</h1>
          <p className="text-[13.5px] text-[#636369]">{projetoNome} · {rotuloSemana(weekStart, weekEnd)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={projetoIdSelecionado}
            onChange={(e) => trocarProjeto(e.target.value)}
            className="h-[34px] rounded-full border border-[#E9E9EB] bg-white px-3.5 text-[12.5px] font-semibold text-[#111113]"
          >
            <option value="todos">Todos os clientes</option>
            {projetos.map((p) => (
              <option key={p.id} value={p.id}>{p.nome}</option>
            ))}
          </select>
          <div className="flex h-[34px] items-center rounded-full border border-[#E9E9EB] bg-white px-1">
            <button type="button" onClick={() => irPara(-1)} aria-label="Semana anterior" className="h-7 w-7 rounded-full text-[13px] text-[#46464B] hover:bg-[#F4F4F5]">‹</button>
            <span className="min-w-[120px] px-1 text-center text-[12.5px] font-semibold text-[#111113]">{rotuloSemana(weekStart, weekEnd)}</span>
            <button type="button" onClick={() => irPara(1)} aria-label="Próxima semana" className="h-7 w-7 rounded-full text-[13px] text-[#46464B] hover:bg-[#F4F4F5]">›</button>
          </div>
          <button
            type="button"
            onClick={() => setMostrarComoProgramar(true)}
            className="h-[34px] rounded-full border border-[#E9E9EB] bg-white px-3.5 text-[12.5px] font-semibold text-[#46464B] hover:bg-[#F4F4F5]"
          >
            Como programar
          </button>
        </div>
      </header>

      {/* Números (mesmo cartão da Home) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.rot} className="flex min-w-0 flex-col gap-1 rounded-[18px] border border-[#E9E9EB] bg-white px-4 py-3.5">
            <span className="flex items-center gap-1.5 text-[10.5px] font-extrabold tracking-[0.08em] text-[#8A8A90]">
              <span className="h-[7px] w-[7px] rounded-full" style={{ background: k.ponto }} />
              {k.rot}
            </span>
            <b className="text-[26px] font-extrabold leading-[1.1] tabular-nums text-[#111113]">{k.n}</b>
            <span className="truncate text-[12px] text-[#636369]">{k.sub}</span>
          </div>
        ))}
      </div>

      {/* Semana */}
      <section className="overflow-x-auto rounded-[14px] border border-[#EDEDEF] bg-white">
        <div className="grid min-w-[840px] grid-cols-7">
          {celulas.map((c, i) => {
            const doDia = postsPorData.get(c.iso) ?? [];
            const ehHoje = c.iso === hojeIso;
            return (
              <div key={c.iso} className={`flex min-h-[200px] flex-col gap-1.5 p-2 ${i ? 'border-l border-[#F2F2F4]' : ''} ${ehHoje ? 'bg-[#FAFAFA]' : ''}`}>
                <div className="flex items-center gap-1.5 px-1 pb-1">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A8A90]">{DIAS_SEMANA[i]}</span>
                  <span className={`flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[12.5px] font-bold ${ehHoje ? 'bg-[#111113] text-white' : 'text-[#111113]'}`}>{c.dia}</span>
                </div>
                {doDia.map((p) => {
                  const b = balde(p);
                  const cores = coresChip(p, b);
                  const label = labelChip(p, b);
                  return (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => setPostAberto(p)}
                      className="flex w-full flex-col items-start gap-1 rounded-[10px] border border-[#EDEDEF] bg-white px-2 py-1.5 text-left hover:border-[#B4B4B9]"
                      title={`${tituloSeguro(p.titulo)} · ${label}${p.projetoNome ? ` · ${p.projetoNome}` : ''}`}
                    >
                      <span className="line-clamp-2 text-[11.5px] font-semibold leading-[1.3] text-[#111113]">{tituloSeguro(p.titulo)}</span>
                      <span className="max-w-full truncate rounded-full px-2 py-[1px] text-[10px] font-bold" style={{ background: cores.bg, color: cores.fg }}>
                        {label}
                      </span>
                      {verTodos && p.projetoNome && <span className="max-w-full truncate text-[10.5px] text-[#8A8A90]">{p.projetoNome}</span>}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </section>

      <GrupoPosts titulo="Pra programar" posts={areaProgramacao} vazio="Nenhum post pronto pra programar nesta semana." verTodos={verTodos} acao={(p) => (
        <Link href={`/programacao/${p.id}`} className="inline-flex h-[30px] items-center rounded-full bg-[#111113] px-3.5 text-[12px] font-bold text-white hover:bg-[#2C2C30]">
          Programar
        </Link>
      )} />
      {emProducao.length > 0 && <GrupoPosts titulo="Em produção" posts={emProducao} vazio="" verTodos={verTodos} />}
      <GrupoPosts titulo="Programados" posts={cats.programado} vazio="Nenhum post agendado nesta semana." verTodos={verTodos} fechado acao={(p) => (
        <button type="button" onClick={() => setPostAberto(p)} className="inline-flex h-[30px] items-center rounded-full border border-[#D6D6D9] bg-white px-3.5 text-[12px] font-bold text-[#46464B] hover:bg-[#F4F4F5]">
          Reprogramar
        </button>
      )} />
      <GrupoPosts titulo="Publicados" posts={cats.publicado} vazio="Nenhum post publicado nesta semana ainda." verTodos={verTodos} fechado acao={(p) => (
        <button type="button" onClick={() => setPostAberto(p)} className="inline-flex h-[30px] items-center rounded-full border border-[#D6D6D9] bg-white px-3.5 text-[12px] font-bold text-[#46464B] hover:bg-[#F4F4F5]">
          Abrir
        </button>
      )} />
      {cats.publicado.length > 0 && encaminhados === total && total > 0 && (
        <p className="text-[12.5px] text-[#2E5520]">
          ✓ Todos os posts da semana estão encaminhados. Os números entram na <Link href="/admin/analise" className="font-semibold underline">Análise</Link>.
        </p>
      )}

      {postAberto && (
        <PostModal
          post={postAberto}
          thumbnailFileId={thumbnails[postAberto.id] ?? null}
          onClose={() => setPostAberto(null)}
          onProgramado={() => { setPostAberto(null); startTransition(() => router.refresh()); }}
        />
      )}

      {mostrarComoProgramar && (
        <ComoProgramarModal onClose={() => setMostrarComoProgramar(false)} />
      )}
    </div>
  );
}

function ComoProgramarModal({ onClose }: { onClose: () => void }) {
  const passos: React.ReactNode[] = [
    <><b className="text-ink">Confirme o status Aprovado.</b> Só programe posts com arte e copy aprovadas pelo cliente. Cards em ajuste ficam bloqueados.</>,
    <><b className="text-ink">Confira data e horário</b> previstos no calendário do mês. Se precisar mudar, ajuste na página de programação e registre o motivo.</>,
    <><b className="text-ink">Revise a copy final</b> — legenda sem travessão, CTA no fim e de 5 a 12 hashtags.</>,
    <><b className="text-ink">Selecione o canal e formato</b> — Feed, Reels ou Stories. Confirme se a arte está no tamanho certo.</>,
    <><b className="text-ink">Anexe arte + copy aprovadas.</b> O sistema puxa direto do material curado, sem copy-paste manual.</>,
    <><b className="text-ink">Defina horário</b> e confirme. O status muda pra <span style={{ color: 'var(--cal-agendado)' }} className="font-semibold">Programado</span>.</>,
    <><b className="text-ink">No dia, verifique a publicação.</b> Foi ao ar? Marque como <span style={{ color: 'var(--prazo-em-dia)' }} className="font-semibold">Publicado</span> e feche o ciclo.</>,
  ];
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[rgba(21,21,33,0.06)] px-5 py-4">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-t3">
              Educação
            </div>
            <h3 className="text-[16px] font-semibold text-ink">Como programar um post</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-t3 transition hover:bg-bgSoft hover:text-ink"
            aria-label="Fechar"
          >
            ✕
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto p-5">
          <p className="mb-4 text-[12px] text-t3">
            Passo a passo padrão da Lud. — use quando estiver aprendendo ou cobrindo alguém.
          </p>
          <ol className="space-y-3">
            {passos.map((li, i) => (
              <li
                key={i}
                className="flex items-start gap-3 border-b border-dashed border-[rgba(21,21,33,0.06)] pb-3 text-[13px] leading-[1.55] text-t2 last:border-b-0 last:pb-0"
              >
                <span
                  className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
                  style={{ background: 'var(--cal-aprovacao-soft)', color: 'var(--cal-aprovacao)' }}
                >
                  {i + 1}
                </span>
                <span>{li}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}

// ─────────── COMPONENTES ───────────

function LegendaSwatch({ cor, label }: { cor: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-block h-2 w-2 rounded-sm" style={{ background: cor }} />
      {label}
    </span>
  );
}

function Tile({ cor, label, valor }: { cor: string; label: string; valor: number }) {
  return (
    <div className="card p-4">
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-t3">
        <span className="inline-block h-2 w-2 rounded-full" style={{ background: cor }} />
        {label}
      </div>
      <div className="mt-2 font-mono text-[32px] font-semibold tracking-[-0.03em] text-ink">
        {valor}
      </div>
    </div>
  );
}

function Filtro({ ativo, onClick, children }: { ativo: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-[11px] font-medium transition ${
        ativo
          ? 'border-[var(--cal-aprovacao)] bg-[var(--cal-aprovacao-soft)] text-[var(--cal-aprovacao)]'
          : 'border-[rgba(21,21,33,0.1)] bg-white text-t2 hover:text-ink'
      }`}
    >
      {children}
    </button>
  );
}

function PostCard({
  post,
  thumbnailFileId,
  legenda,
  bucket,
  onProgramar,
}: {
  post: PostCalendario;
  thumbnailFileId: string | null;
  legenda: string | null;
  bucket: Bucket;
  onProgramar?: () => void;
}) {
  const info = BUCKET_INFO[bucket];
  const bloqueado = bucket === 'ajuste';
  const legendaResumida = legenda ? legenda.trim().slice(0, 240) : '';
  const legendaHashtags = legenda
    ? (legenda.match(/#[\p{L}0-9_]+/gu) ?? []).slice(0, 6).join(' ')
    : '';

  return (
    <div className="card grid gap-4 p-4 sm:grid-cols-[112px_1fr_auto]">
      {/* thumb */}
      <div className="relative aspect-square w-28 overflow-hidden rounded-xl bg-bgSoft">
        {thumbnailFileId ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/drive/preview/${thumbnailFileId}`} alt="" className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <div className="flex h-full items-center justify-center text-[10px] text-t3">
            sem prévia
          </div>
        )}
        <span className="absolute left-2 top-2 rounded-md bg-ink/85 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.06em] text-white">
          {FORMATO_LABELS[post.tipo] ?? 'Post'}
        </span>
      </div>

      {/* body */}
      <div className="min-w-0">
        <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-ink">
          {tituloSeguro(post.titulo)}
        </h3>
        <div className="mt-1.5 flex flex-wrap gap-3 text-[11px] text-t3">
          <span><b className="text-t2">{fmtDiaLongo(post.data)}</b></span>
          {post.projetoNome && <span>{post.projetoNome}</span>}
          {post.etapaLabel && <span>{post.etapaLabel}</span>}
        </div>
        {legendaResumida && (
          <div className="mt-2 rounded-lg bg-bgSoft/60 px-3 py-2">
            <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-t3">
              Legenda
            </span>
            <p className="mt-1 line-clamp-3 whitespace-pre-line text-[12px] leading-[1.55] text-t2">
              {legendaResumida}
              {legenda && legenda.length > 240 && '…'}
            </p>
            {legendaHashtags && (
              <p className="mt-1 truncate text-[11px] text-[var(--cal-aprovacao)]">
                {legendaHashtags}
              </p>
            )}
          </div>
        )}
        {post.tarefaAtualTitulo && (
          <div className="mt-2 rounded-lg bg-bgSoft/60 px-3 py-2 text-[12px] text-t2">
            <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-t3">Próximo passo</span>
            <div className="mt-0.5">{post.tarefaAtualTitulo}</div>
          </div>
        )}
      </div>

      {/* side */}
      <div className="flex min-w-[150px] flex-col items-end gap-2">
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.06em]"
          style={{ background: info.bg, color: info.fg }}
        >
          <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: info.fg }} />
          {info.label}
        </span>
        {onProgramar && !bloqueado && (
          <button
            type="button"
            onClick={onProgramar}
            className="btn-primary w-full justify-center whitespace-nowrap"
          >
            📅 Programar
          </button>
        )}
        {bloqueado && (
          <button type="button" disabled className="btn-primary w-full cursor-not-allowed justify-center opacity-40">
            Programar
          </button>
        )}
        <Link
          href={`/post/${post.id}`}
          className="w-full rounded-full border border-[rgba(21,21,33,0.13)] bg-white px-3 py-1.5 text-center text-[11px] font-medium text-ink transition hover:bg-bgSoft"
        >
          Ver material
        </Link>
      </div>
    </div>
  );
}

function PostTabela({
  posts,
  vazioLabel,
  acaoLabel,
  onAcao,
}: {
  posts: PostCalendario[];
  vazioLabel: string;
  acaoLabel: string;
  onAcao: (p: PostCalendario) => void;
}) {
  if (posts.length === 0) {
    return <div className="card p-6 text-center text-[13px] text-t3">{vazioLabel}</div>;
  }
  return (
    <div className="card divide-y divide-[rgba(21,21,33,0.06)] p-0">
      <div className="grid grid-cols-[1.6fr_1fr_1fr_auto] gap-3 bg-bgSoft/50 px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-t3">
        <span>Post</span>
        <span>Formato</span>
        <span>Data</span>
        <span></span>
      </div>
      {posts.map((p) => (
        <div key={p.id} className="grid grid-cols-[1.6fr_1fr_1fr_auto] items-center gap-3 px-4 py-3 text-[13px]">
          <Link href={`/post/${p.id}`} className="min-w-0 truncate font-semibold text-ink hover:text-mauve">
            {tituloSeguro(p.titulo)}
          </Link>
          <span className="text-t2">{FORMATO_LABELS[p.tipo] ?? 'Post'}</span>
          <span className="text-t2">{fmtDiaLongo(p.data)}</span>
          <button
            type="button"
            onClick={() => onAcao(p)}
            className="text-[12px] font-semibold text-[var(--cal-aprovacao)] transition hover:opacity-80"
          >
            {acaoLabel} →
          </button>
        </div>
      ))}
    </div>
  );
}

/** Grupo de posts no padrão da página Tarefas: título com contador, tabela branca. */
function GrupoPosts({
  titulo,
  posts,
  vazio,
  verTodos,
  acao,
  fechado = false,
}: {
  titulo: string;
  posts: PostCalendario[];
  vazio: string;
  verTodos: boolean;
  acao?: (p: PostCalendario) => React.ReactNode;
  fechado?: boolean;
}) {
  return (
    <details open={!fechado || undefined} className="group">
      <summary className="mb-1.5 flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
        <span className="text-[10px] text-[#8A8A90] transition-transform group-open:rotate-90">▶</span>
        <b className="text-[14.5px]">{titulo}</b>
        <span className="text-[12.5px] text-[#8A8A90]">{posts.length}</span>
      </summary>
      {posts.length === 0 ? (
        vazio ? <div className="rounded-[12px] border border-[#EDEDEF] bg-white px-5 py-6 text-center text-[13px] text-[#8A8A90]">{vazio}</div> : null
      ) : (
        <div className="overflow-x-auto rounded-[12px] border border-[#EDEDEF] bg-white">
          <table className="w-full min-w-[720px] table-fixed border-collapse">
            <thead>
              <tr className="border-b border-[#EDEDEF] text-left text-[12px] font-semibold text-[#8A8A90]">
                <th className="w-[96px] px-3 py-2 font-semibold">Data</th>
                <th className="px-3 py-2 font-semibold">Post</th>
                <th className="w-[180px] px-3 py-2 font-semibold">Etapa</th>
                <th className="w-[110px] px-3 py-2 font-semibold">Formato</th>
                {acao && <th className="w-[140px] px-3 py-2" />}
              </tr>
            </thead>
            <tbody>
              {posts.map((p) => {
                const b = balde(p);
                const cores = coresChip(p, b);
                const label = labelChip(p, b);
                return (
                  <tr key={p.id} className="border-b border-[#F2F2F4] last:border-0 hover:bg-[#FAFAFA]">
                    <td className="px-3 py-2.5">
                      <span className="rounded-full bg-[#F4F4F5] px-2 py-[3px] text-[12px] font-bold tabular-nums text-[#46464B]">{fmtDia(p.data)}</span>
                    </td>
                    <td className="truncate px-3 py-2.5 text-[13.5px] font-bold text-[#111113]">
                      <Link href={`/post/${p.id}`} className="hover:underline">
                        {verTodos && p.projetoNome && <span className="font-normal text-[#8A8A90]">{p.projetoNome} · </span>}
                        {tituloSeguro(p.titulo)}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="inline-block max-w-full truncate rounded-full px-2.5 py-[3px] text-[11.5px] font-bold" style={{ background: cores.bg, color: cores.fg }} title={label}>
                        {label}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-[13px] text-[#46464B]">{FORMATO_LABELS[p.tipo] ?? 'Post'}</td>
                    {acao && <td className="px-3 py-2 text-right">{acao(p)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}

/** Versão cinza/apagada da PostTabela — pra Programados e Publicados
 *  (indicam "já foi"). Menor destaque visual que a área ativa em cima. */
function PostTabelaCinza({
  posts,
  vazioLabel,
  acaoLabel,
  onAcao,
  mostrarCliente = false,
}: {
  posts: PostCalendario[];
  vazioLabel: string;
  acaoLabel: string;
  onAcao: (p: PostCalendario) => void;
  mostrarCliente?: boolean;
}) {
  if (posts.length === 0) {
    return (
      <div className="rounded-2xl border border-[rgba(21,21,33,0.06)] bg-bgSoft/30 p-5 text-center text-[12px] text-t3">
        {vazioLabel}
      </div>
    );
  }
  return (
    <div className="divide-y divide-[rgba(21,21,33,0.04)] rounded-2xl border border-[rgba(21,21,33,0.06)] bg-bgSoft/30 p-0">
      <div className="grid grid-cols-[1.6fr_1fr_1fr_auto] gap-3 px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-t3">
        <span>Post</span>
        <span>Formato</span>
        <span>Data</span>
        <span></span>
      </div>
      {posts.map((p) => (
        <div key={p.id} className="grid grid-cols-[1.6fr_1fr_1fr_auto] items-center gap-3 px-4 py-2.5 text-[12.5px]">
          <Link href={`/post/${p.id}`} className="min-w-0 truncate text-t2 hover:text-ink">
            {mostrarCliente && p.projetoNome && (
              <span className="text-t3">{p.projetoNome} · </span>
            )}
            {tituloSeguro(p.titulo)}
          </Link>
          <span className="text-t3">{FORMATO_LABELS[p.tipo] ?? 'Post'}</span>
          <span className="text-t3">{fmtDiaLongo(p.data)}</span>
          <button
            type="button"
            onClick={() => onAcao(p)}
            className="text-[11px] font-medium text-t3 transition hover:text-ink"
          >
            {acaoLabel}
          </button>
        </div>
      ))}
    </div>
  );
}

function PostModal({
  post,
  thumbnailFileId,
  onClose,
}: {
  post: PostCalendario;
  thumbnailFileId: string | null;
  onClose: () => void;
  onProgramado: () => void;
}) {
  const bucket = balde(post);
  const info = BUCKET_INFO[bucket];

  const chipLabel = labelChip(post, bucket);

  // Label do botão conforme estado:
  // - publicado    → Reagendar (mudar data/hora de algo que já foi)
  // - programado   → Reprogramar
  // - pronto/outro → Programar
  // - ajuste       → botão desabilitado
  const acao = (() => {
    if (bucket === 'publicado') return { label: '↻ Reagendar', ativo: true };
    if (bucket === 'programado') return { label: '↻ Reprogramar', ativo: true };
    if (bucket === 'ajuste') return { label: 'Em alteração', ativo: false };
    return { label: 'Programar', ativo: true };
  })();

  return (
    <div
      className="fixed inset-0 z-50 flex items-stretch justify-end bg-black/40 sm:items-center sm:justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden bg-white shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {thumbnailFileId ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/drive/preview/${thumbnailFileId}`} alt="" className="h-48 w-full object-cover" />
        ) : (
          <div className="flex h-20 items-center justify-center" style={{ background: info.bg, color: info.fg }}>
            <span className="text-[11px] font-bold uppercase tracking-[0.1em]">{chipLabel}</span>
          </div>
        )}
        <div className="space-y-4 p-5">
          <div>
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em]"
              style={{ background: info.bg, color: info.fg }}
            >
              {chipLabel}
            </span>
            <h3 className="mt-2 text-[16px] font-semibold leading-snug text-ink">
              {tituloSeguro(post.titulo)}
            </h3>
            <div className="mt-2 text-[12px] text-t2">
              {fmtDiaLongo(post.data)}
              {post.projetoNome && ` · ${post.projetoNome}`}
              {post.tarefaAtualTitulo && ` · ${post.tarefaAtualTitulo}`}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {acao.ativo ? (
              <Link
                href={`/programacao/${post.id}`}
                className="btn-primary flex-1 justify-center whitespace-nowrap"
              >
                {acao.label}
              </Link>
            ) : (
              <button
                type="button"
                disabled
                className="btn-primary flex-1 cursor-not-allowed justify-center whitespace-nowrap opacity-40"
              >
                {acao.label}
              </button>
            )}
            <Link
              href={`/post/${post.id}`}
              className="rounded-full border border-[rgba(21,21,33,0.13)] bg-white px-4 py-2 text-[12px] font-medium text-ink transition hover:bg-bgSoft"
            >
              Abrir post →
            </Link>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full bg-bgSoft px-4 py-2 text-[12px] text-t2 transition hover:bg-white hover:text-ink"
            >
              Fechar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
