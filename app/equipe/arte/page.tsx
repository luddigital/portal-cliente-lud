import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { ALTERACOES_NO_PORTAL_DESDE, ARTE_NO_PORTAL_DESDE, ehDaEquipe, listarArtesEntregues, type ArteEntregue } from '@/lib/equipe';
import { getColaboradorById, listColaboradores, listAllProjetos, listarTarefasDeArte, type TarefaDeArte } from '@/lib/notion';
import { nomeCurtoDoProjeto } from '@/lib/rotas';
import { hojeEmSaoPaulo } from '@/lib/lembrete-aprovacao';
import { CascaEquipe, type AbaEquipe } from '../_Casca';
import { FiltrosArte } from './FiltrosArte';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const semTraco = (s: string | null | undefined) => (s ?? '').replace(/-/g, '').toLowerCase();
const ddmm = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '—');
const dia = (x: string) => Date.UTC(+x.slice(0, 4), +x.slice(5, 7) - 1, +x.slice(8, 10));
const ehAlteracao = (t: { titulo: string }) => /altera/i.test(t.titulo);
/** Data e horário da entrega, no fuso de São Paulo: "02/12 · 13:28". */
const quando = (iso: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  const f = (o: Intl.DateTimeFormatOptions) => d.toLocaleString('pt-BR', { ...o, timeZone: 'America/Sao_Paulo' });
  return `${f({ day: '2-digit', month: '2-digit' })} · ${f({ hour: '2-digit', minute: '2-digit' })}`;
};

/** Prazo da arte: chip com as cores de prazo do portal. */
function chipPrazo(p: string | null, hoje: string): { txt: string; bg: string; cor: string } {
  if (!p) return { txt: 'sem prazo', bg: '#F4F4F5', cor: '#46464B' };
  const n = Math.round((dia(p) - dia(hoje)) / 86_400_000);
  if (n < 0) return { txt: `atrasada ${-n} ${-n === 1 ? 'dia' : 'dias'}`, bg: '#F6CFCB', cor: '#7E211C' };
  if (n === 0) return { txt: 'hoje', bg: '#F8D5E5', cor: '#7A1F4C' };
  if (n === 1) return { txt: 'amanhã', bg: '#F8D5E5', cor: '#7A1F4C' };
  if (n <= 7) return { txt: ddmm(p), bg: '#E2DDFA', cor: '#3D3478' };
  return { txt: ddmm(p), bg: '#F4F4F5', cor: '#46464B' };
}

const CORES = [
  ['#D3E2F3', '#24466B'],
  ['#F2D0EA', '#6A2B5F'],
  ['#D8EDCF', '#2E5520'],
  ['#E2DDFA', '#3D3478'],
  ['#F5CBA7', '#6E2E0A'],
  ['#F8D5E5', '#7A1F4C'],
];
const corDo = (h: string) => CORES[[...h].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 997, 0) % CORES.length];

function Cliente({ handle }: { handle: string }) {
  const [bg, fg] = corDo(handle);
  const ini = handle.replace(/^@/, '').slice(0, 2).toUpperCase();
  return (
    <span className="flex min-w-0 items-center gap-2 text-[13px]">
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[9px] font-extrabold" style={{ background: bg, color: fg }}>
        {ini}
      </span>
      <span className="truncate">{handle}</span>
    </span>
  );
}


export default async function ArtePage({ searchParams }: { searchParams: { quem?: string; cliente?: string; ver?: string; como?: string; mes?: string; per?: string; visao?: string } }) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!ehDaEquipe(session)) redirect('/');

  // Admin pode ver a tela como um designer: ?como=<id do colaborador> (só leitura da lista).
  const ehAdmin = !session.colaboradorId;
  const como = ehAdmin && searchParams.como ? (await listColaboradores().catch(() => [])).find((c) => c.id.replace(/-/g, '') === searchParams.como!.replace(/-/g, '')) ?? null : null;
  const colab = como ?? (session.colaboradorId ? await getColaboradorById(session.colaboradorId).catch(() => null) : null);
  const meuId = colab?.pessoaUserId ?? null;
  const quem = searchParams.quem ?? (meuId ? 'minhas' : 'todas');
  const filtroPessoa = quem === 'minhas' ? meuId : null;
  const ver = (['alteracoes', 'aprovacao', 'entregues'].includes(searchParams.ver ?? '') ? searchParams.ver : 'artes') as 'artes' | 'alteracoes' | 'aprovacao' | 'entregues';

  const [tarefas, projetos, entregues] = await Promise.all([
    listarTarefasDeArte(ALTERACOES_NO_PORTAL_DESDE),
    listAllProjetos().catch(() => []),
    listarArtesEntregues(filtroPessoa, ARTE_NO_PORTAL_DESDE).catch(() => [] as ArteEntregue[]),
  ]);
  const hoje = hojeEmSaoPaulo();
  const handle = new Map(projetos.map((p) => [semTraco(p.id), nomeCurtoDoProjeto(p.nome)]));
  const hDe = (id: string | null) => handle.get(semTraco(id)) ?? '—';

  // Designer só vê os clientes em que tem arte (aberta ou entregue). Admin vê todos.
  const meusClientes = meuId
    ? new Set([...tarefas.filter((t) => t.pessoaId === meuId).map((t) => semTraco(t.projetoId)), ...(filtroPessoa === meuId ? entregues.map((a) => semTraco(a.projetoId)) : [])])
    : null;
  const ehMeuCliente = (projetoId: string | null) => !meusClientes || meusClientes.has(semTraco(projetoId));
  const cliente = searchParams.cliente && ehMeuCliente(searchParams.cliente) ? searchParams.cliente : 'todos';
  const doFiltro = (projetoId: string | null) => ehMeuCliente(projetoId) && (cliente === 'todos' || semTraco(projetoId) === semTraco(cliente));
  // Arte nova: posts de janeiro em diante. Alteração: de dezembro em diante.
  const minhas = tarefas.filter(
    (t) => (!filtroPessoa || t.pessoaId === filtroPessoa) && doFiltro(t.projetoId) && (ehAlteracao(t) || String(t.postData) >= ARTE_NO_PORTAL_DESDE),
  );
  const ordPrazo = (a: TarefaDeArte, b: TarefaDeArte) => String(a.prazo ?? '9').localeCompare(String(b.prazo ?? '9')) || String(a.postData).localeCompare(String(b.postData));
  // Semanas (segunda a domingo), como na página de entregas: Atrasados · Esta semana · Próxima · Depois.
  const seg = (x: string) => {
    const d = dia(x);
    const w = (new Date(d).getUTCDay() + 6) % 7;
    return new Date(d - w * 86_400_000).toISOString().slice(0, 10);
  };
  const seg0 = seg(hoje);
  const nSemana = (x: string) => Math.round((dia(seg(x)) - dia(seg0)) / (7 * 86_400_000));
  const periodo = (t: TarefaDeArte): 'atr' | 'esta' | 'prox' | 'depois' => {
    if (!t.prazo) return 'depois';
    if (t.prazo < hoje) return 'atr';
    const n = nSemana(t.prazo);
    return n <= 0 ? 'esta' : n === 1 ? 'prox' : 'depois';
  };
  const per = (['atr', 'esta', 'prox', 'depois'].includes(searchParams.per ?? '') ? searchParams.per : '') as '' | 'atr' | 'esta' | 'prox' | 'depois';
  const visao = searchParams.visao === 'cliente' ? 'cliente' : 'data';
  const prontas = minhas.filter((t) => t.pronto);
  const contaPer = { atr: 0, esta: 0, prox: 0, depois: 0 };
  for (const t of prontas) contaPer[periodo(t)]++;
  const noPeriodo = (t: TarefaDeArte) => !per || periodo(t) === per;
  const alteracoes = prontas.filter((t) => ehAlteracao(t) && noPeriodo(t)).sort(ordPrazo);
  const praFazer = prontas.filter((t) => !ehAlteracao(t) && noPeriodo(t)).sort(ordPrazo);
  const esperando = minhas.filter((t) => !t.pronto).sort(ordPrazo);
  const entreguesF = entregues.filter((a) => doFiltro(a.projetoId));
  const emAprovacao = entreguesF.filter((a) => a.emAprovacao);
  const todasEntregues = entreguesF.filter((a) => !a.emAprovacao);
  // Entregues: uma aba por mês da entrega (o mais recente primeiro).
  const mesDe = (a: ArteEntregue) => String(a.finalizada ?? '').slice(0, 7);
  const meses = [...new Set(todasEntregues.map(mesDe).filter(Boolean))].sort().reverse();
  const mes = searchParams.mes && meses.includes(searchParams.mes) ? searchParams.mes : meses[0] ?? '';
  const jaEntregues = todasEntregues.filter((a) => mesDe(a) === mes);
  const nomeMes = (m: string) => {
    const t = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1, 15)).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(' de ', ' ');
    return t.charAt(0).toUpperCase() + t.slice(1);
  };

  const atrasadas = [...alteracoes, ...praFazer].filter((t) => t.prazo && t.prazo <= hoje).length;
  const semana = [...alteracoes, ...praFazer].filter((t) => t.prazo && t.prazo > hoje && dia(t.prazo) - dia(hoje) <= 7 * 86_400_000).length;
  const clientesComArte = [...new Set([...tarefas.map((t) => semTraco(t.projetoId)), ...entregues.map((a) => semTraco(a.projetoId))])]
    .filter((id) => id && ehMeuCliente(id))
    .map((id) => ({ v: id, rot: handle.get(id) ?? 'cliente', n: tarefas.filter((t) => t.pronto && semTraco(t.projetoId) === id && (!filtroPessoa || t.pessoaId === filtroPessoa)).length }))
    .sort((x, y) => x.rot.localeCompare(y.rot, 'pt-BR'));

  const url = (q: Record<string, string>) => {
    const p = new URLSearchParams({ quem, cliente, ...(ver !== 'artes' ? { ver } : {}), ...(como ? { como: como.id } : {}), ...(per ? { per } : {}), ...(visao === 'cliente' ? { visao } : {}), ...q });
    if (!p.get('per')) p.delete('per');
    if (p.get('ver') === 'artes') p.delete('ver');
    return `/equipe/arte?${p}`;
  };

  // Pra fazer: por data (uma caixa por semana) ou por cliente (uma caixa por cliente).
  const tituloSemana = (t: TarefaDeArte) => {
    const p = periodo(t);
    if (p === 'atr') return { id: 'atr', titulo: 'Atrasados', sub: undefined as string | undefined };
    if (!t.prazo) return { id: 'sem', titulo: 'Sem prazo', sub: undefined };
    const s0 = seg(t.prazo);
    const n = nSemana(t.prazo);
    const fim = new Date(dia(s0) + 6 * 86_400_000).toISOString().slice(0, 10);
    return { id: s0, titulo: n <= 0 ? 'Esta semana' : n === 1 ? 'Próxima semana' : `Semana de ${ddmm(s0)}`, sub: `${ddmm(s0)} a ${ddmm(fim)}` };
  };
  const gruposPraFazer: { id: string; titulo: string; sub?: string; linhas: TarefaDeArte[] }[] = [];
  for (const t of praFazer) {
    const k = visao === 'cliente' ? { id: semTraco(t.projetoId), titulo: hDe(t.projetoId), sub: undefined } : tituloSemana(t);
    const g = gruposPraFazer.find((x) => x.id === k.id);
    if (g) g.linhas.push(t);
    else gruposPraFazer.push({ ...k, linhas: [t] });
  }
  if (visao === 'cliente') gruposPraFazer.sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'));

  const Linha = ({ t, destaque }: { t: TarefaDeArte; destaque?: boolean }) => {
    const pz = chipPrazo(t.prazo, hoje);
    return (
      <Link
        href={`/equipe/arte/${t.id}`}
        className="grid grid-cols-[100px_minmax(0,1fr)_96px] items-center gap-3.5 border-t border-[#F2F2F4] py-3 hover:bg-[#FAFAFA] md:grid-cols-[100px_minmax(0,1fr)_190px_150px_96px]"
      >
        <span className="justify-self-start whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11.5px] font-extrabold" style={{ background: pz.bg, color: pz.cor }}>
          {pz.txt}
        </span>
        <span className="flex min-w-0 flex-col gap-[3px]">
          <b className="truncate text-[14px] font-bold">{t.postTitulo}</b>
          <span className="truncate text-[12.5px] text-[#636369]">
            post de {ddmm(t.postData)}
            {quem === 'todas' && t.pessoa ? ` · ${t.pessoa}` : ''}
          </span>
        </span>
        <span className="hidden md:block">
          <Cliente handle={hDe(t.projetoId)} />
        </span>
        <span
          className="hidden justify-self-start rounded-full px-2.5 py-[3px] text-[11.5px] font-extrabold md:inline"
          style={ehAlteracao(t) ? { background: '#F6CFCB', color: '#7E211C' } : { background: '#F4F4F5', color: '#46464B' }}
        >
          {t.titulo}
        </span>
        <span
          className={`justify-self-end rounded-full px-3.5 py-[7px] text-[12.5px] font-bold ${destaque ? 'bg-[#111113] text-white' : 'border border-[#D6D6D9] bg-white text-[#111113]'}`}
        >
          Abrir ›
        </span>
      </Link>
    );
  };

  const LinhaEntregue = ({ a }: { a: ArteEntregue }) => (
    <Link
      href={`/post/${a.postId}?voltar=${encodeURIComponent('/equipe/arte?ver=' + ver)}`}
      className="grid grid-cols-[112px_minmax(0,1fr)] items-center gap-3.5 border-t border-[#F2F2F4] py-3 hover:bg-[#FAFAFA] md:grid-cols-[112px_minmax(0,1fr)_190px_190px]"
    >
      <span className="justify-self-start whitespace-nowrap rounded-full bg-[#F4F4F5] px-2.5 py-[3px] text-[11.5px] font-extrabold text-[#46464B]">{quando(a.finalizada)}</span>
      <span className="flex min-w-0 flex-col gap-[3px]">
        <b className="truncate text-[14px] font-bold">{a.postTitulo}</b>
        <span className="truncate text-[12.5px] text-[#636369]">post de {ddmm(a.postData)}</span>
      </span>
      <span className="hidden md:block">
        <Cliente handle={hDe(a.projetoId)} />
      </span>
      <span
        className="hidden justify-self-start rounded-full px-2.5 py-[3px] text-[11.5px] font-extrabold md:inline"
        style={a.emAprovacao ? { background: '#F2D0EA', color: '#6A2B5F' } : { background: '#D8EDCF', color: '#2E5520' }}
      >
        {a.etapa || 'Entregue'}
      </span>
    </Link>
  );

  const Bloco = ({ titulo, sub, children, n, vermelho }: { titulo: string; sub?: string; n: number; vermelho?: boolean; children: React.ReactNode }) => (
    <section className="rounded-[18px] border border-[#E9E9EB] bg-white px-[18px] pb-2 pt-1.5">
      <div className="flex items-baseline gap-2.5 pb-2 pt-3">
        <h2 className={`text-[16px] font-extrabold ${vermelho ? 'text-[var(--prazo-atrasado,#B42318)]' : ''}`}>
          {titulo} · {n}
        </h2>
        {sub && <span className="text-[12.5px] text-[#636369]">{sub}</span>}
      </div>
      {children}
    </section>
  );

  const Numero = ({ rot, n, sub, cor, href }: { rot: string; n: number; sub: string; cor?: string; href: string }) => (
    <Link href={href} className="flex flex-col gap-1 rounded-[18px] border border-[#E9E9EB] bg-white px-[18px] py-4 hover:border-[#C9C9CE]">
      <span className="flex items-center gap-1.5 text-[10.5px] font-extrabold tracking-[0.08em] text-[#8A8A90]">
        {cor && <span className="h-2 w-2 rounded-full" style={{ background: cor }} />}
        {rot}
      </span>
      <b className="text-[34px] font-extrabold leading-[1.1]">{n}</b>
      <span className="text-[12px] text-[#636369]">{sub}</span>
    </Link>
  );

  const titulo = { artes: 'Minhas artes', alteracoes: 'Alterações', aprovacao: 'Em aprovação', entregues: 'Entregues' }[ver];
  const aba: AbaEquipe = ver;
  const hojeTxt = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Sao_Paulo' });

  return (
    <CascaEquipe aba={aba} contas={{ artes: alteracoes.length + praFazer.length, alteracoes: alteracoes.length }} como={como ? { nome: como.nome, funcao: como.funcao } : null}>
      <div className="mx-auto flex max-w-[1180px] flex-col gap-[18px]">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[12.5px] font-bold text-[#46464B]">{hojeTxt.charAt(0).toUpperCase() + hojeTxt.slice(1)}</p>
            <h1 className="text-[30px] font-extrabold leading-[1.15] tracking-[-0.02em]">{quem === 'todas' && ver === 'artes' ? 'Artes' : titulo}</h1>
          </div>
        </header>

        {ver === 'artes' && (
          <section aria-label="Resumo" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Numero rot="ALTERAÇÕES" n={alteracoes.length} sub="voltaram pra você" cor="#B42318" href={url({ ver: 'alteracoes' })} />
            <Numero rot="ATRASADAS OU HOJE" n={atrasadas} sub="prazo da arte" cor="#C2417E" href={url({})} />
            <Numero rot="PRÓXIMOS 7 DIAS" n={semana} sub="prazo da arte" cor="#7462D6" href={url({})} />
            <Numero rot="EM APROVAÇÃO" n={emAprovacao.length} sub="com a Luiza ou o cliente" href={url({ ver: 'aprovacao' })} />
          </section>
        )}

        <FiltrosArte
          base={{ ...(ver !== 'artes' ? { ver } : {}), ...(como ? { como: como.id } : {}), ...(per ? { per } : {}), ...(visao === 'cliente' ? { visao } : {}) }}
          temPessoa={!!meuId}
          quem={quem}
          cliente={semTraco(cliente) || 'todos'}
          clientes={clientesComArte}
          periodo={ver === 'artes' || ver === 'alteracoes' ? { per, contas: contaPer, visao } : null}
        />

        {(ver === 'artes' || ver === 'alteracoes') && (
          <Bloco titulo="Alterações" sub="faça antes das novas" n={alteracoes.length}>
            {alteracoes.length ? alteracoes.map((t) => <Linha key={t.id} t={t} destaque />) : <p className="border-t border-[#F2F2F4] py-3 text-[13px] text-[#636369]">Nenhuma alteração pedida.</p>}
          </Bloco>
        )}

        {ver === 'artes' && (
          <>
            {gruposPraFazer.length ? (
              gruposPraFazer.map((g) => (
                <Bloco key={g.id} titulo={g.titulo} sub={g.sub} n={g.linhas.length} vermelho={g.id === 'atr'}>
                  {g.linhas.map((t) => (
                    <Linha key={t.id} t={t} />
                  ))}
                </Bloco>
              ))
            ) : (
              <Bloco titulo="Pra fazer" n={0}>
                <p className="border-t border-[#F2F2F4] py-3 text-[13px] text-[#636369]">Nada liberado {per ? 'nesse período' : 'agora'}.</p>
              </Bloco>
            )}
            {esperando.length > 0 && (
              <details className="rounded-[18px] border border-[#E9E9EB] bg-white px-[18px] py-3">
                <summary className="cursor-pointer text-[14px] font-bold text-[#46464B]">
                  Esperando a etapa anterior · {esperando.length} <span className="font-normal text-[#636369]">(falta copy, material ou aprovação)</span>
                </summary>
                <div className="mt-2">
                  {esperando.map((t) => (
                    <Linha key={t.id} t={t} />
                  ))}
                </div>
              </details>
            )}
          </>
        )}

        {ver === 'aprovacao' && (
          <Bloco titulo="Em aprovação" n={emAprovacao.length}>
            {emAprovacao.length ? emAprovacao.map((a) => <LinhaEntregue key={a.tarefaId} a={a} />) : <p className="border-t border-[#F2F2F4] py-3 text-[13px] text-[#636369]">Nada em aprovação.</p>}
          </Bloco>
        )}

        {ver === 'entregues' && (
          <>
          {meses.length > 1 && (
            <nav aria-label="Meses" className="flex flex-wrap gap-1.5">
              {meses.map((m) => (
                <Link
                  key={m}
                  href={url({ mes: m })}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-[12.5px] font-semibold ${m === mes ? 'border-[#111113] bg-[#111113] text-white' : 'border-[#E2E2E5] bg-white text-[#46464B] hover:bg-[#F4F4F5]'}`}
                >
                  {nomeMes(m)} <span className={m === mes ? 'text-white/70' : 'text-[#8A8A90]'}>{todasEntregues.filter((a) => mesDe(a) === m).length}</span>
                </Link>
              ))}
            </nav>
          )}
          <Bloco titulo={mes ? `Entregues em ${nomeMes(mes).split(' ')[0].toLowerCase()}` : 'Entregues'} n={jaEntregues.length}>
            {jaEntregues.length ? jaEntregues.map((a) => <LinhaEntregue key={a.tarefaId} a={a} />) : <p className="border-t border-[#F2F2F4] py-3 text-[13px] text-[#636369]">Nada ainda.</p>}
          </Bloco>
          </>
        )}
      </div>
    </CascaEquipe>
  );
}
