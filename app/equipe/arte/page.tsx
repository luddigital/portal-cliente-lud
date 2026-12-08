import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { ALTERACOES_NO_PORTAL_DESDE, ARTE_NO_PORTAL_DESDE, ehDaEquipe, listarArtesEntregues, type ArteEntregue } from '@/lib/equipe';
import { getColaboradorById, listColaboradores, listAllProjetos, listarTarefasDeArte, type TarefaDeArte } from '@/lib/notion';
import { nomeCurtoDoProjeto } from '@/lib/rotas';
import { hojeEmSaoPaulo } from '@/lib/lembrete-aprovacao';
import { CascaEquipe, type AbaEquipe } from '../_Casca';
import { FiltrosArte } from './FiltrosArte';
import { TabelaArte, type BlocoArte, type LinhaArte } from './TabelaArte';
import { getFotoDoInstagramDoProjeto } from '@/lib/instagram';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const semTraco = (s: string | null | undefined) => (s ?? '').replace(/-/g, '').toLowerCase();
const ddmm = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '—');
const dia = (x: string) => Date.UTC(+x.slice(0, 4), +x.slice(5, 7) - 1, +x.slice(8, 10));
const ehAlteracao = (t: { titulo: string }) => /altera/i.test(t.titulo);
/** Data e horário da entrega, no fuso de São Paulo: "02/12 · 13:28". */
const emSP = (iso: string) => {
  const d = new Date(iso);
  const f = (o: Intl.DateTimeFormatOptions) => d.toLocaleString('en-CA', { ...o, timeZone: 'America/Sao_Paulo' });
  return { dia: f({ year: 'numeric', month: '2-digit', day: '2-digit' }), hora: d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }) };
};

export default async function ArtePage({ searchParams }: { searchParams: { quem?: string; cliente?: string; ver?: string; como?: string; mes?: string; per?: string; visao?: string; lib?: string } }) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!ehDaEquipe(session)) redirect('/');

  // Admin pode ver a tela como um designer: ?como=<id do colaborador> (só leitura da lista).
  const ehAdmin = !session.colaboradorId;
  // Admin: "Ver como" um designer (igual ao ver como cliente). Lista os designers do time.
  const colaboradores = ehAdmin ? await listColaboradores().catch(() => []) : [];
  const designers = colaboradores.filter((c) => /design/i.test(c.funcao ?? ''));
  const como = ehAdmin && searchParams.como ? colaboradores.find((c) => c.id.replace(/-/g, '') === searchParams.como!.replace(/-/g, '')) ?? null : null;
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
  // Só quem tem arte aberta agora (quem saiu do time, como o Esdras, não aparece no Ver como).
  const designersAtivos = designers.filter((d) => d.pessoaUserId && tarefas.some((t) => t.pessoaId === d.pessoaUserId));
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
  // Padrão: só as liberadas (o que dá pra fazer agora). ?lib=0 mostra tudo, com as travadas.
  const liberadas = searchParams.lib !== '0';
  const noPeriodo = (t: TarefaDeArte) => !per || periodo(t) === per;

  // Abertas: liberadas e travadas (🔒 esperando a etapa anterior), a não ser com "Liberadas" ligado.
  const abertas = minhas.filter((t) => t.pronto || !liberadas);
  const contaPer = { atr: 0, esta: 0, prox: 0, depois: 0 };
  for (const t of abertas.filter((t) => (ver === 'alteracoes' ? ehAlteracao(t) : true))) contaPer[periodo(t)]++;
  const alteracoes = abertas.filter((t) => ehAlteracao(t) && noPeriodo(t)).sort(ordPrazo);
  const praFazer = abertas.filter((t) => !ehAlteracao(t) && noPeriodo(t)).sort(ordPrazo);
  const prontasAlt = minhas.filter((t) => t.pronto && ehAlteracao(t));
  const prontasArte = minhas.filter((t) => t.pronto && !ehAlteracao(t));

  const entreguesF = entregues.filter((a) => doFiltro(a.projetoId));
  const emAprovacao = entreguesF.filter((a) => a.emAprovacao);
  // Entregues: tudo o que o designer já entregou (inclusive o que está em aprovação; a etapa aparece no Status).
  const todasEntregues = entreguesF;
  // Entregues: uma aba por mês da entrega (o mais recente primeiro).
  const mesDe = (a: ArteEntregue) => (a.finalizada ? emSP(a.finalizada).dia.slice(0, 7) : '');
  const meses = [...new Set(todasEntregues.map(mesDe).filter(Boolean))].sort().reverse();
  const mes = searchParams.mes && meses.includes(searchParams.mes) ? searchParams.mes : meses[0] ?? '';
  const jaEntregues = todasEntregues.filter((a) => mesDe(a) === mes);
  const nomeMes = (m: string) => {
    const t = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1, 15)).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(' de ', ' ');
    return t.charAt(0).toUpperCase() + t.slice(1);
  };

  const liberadasAgora = [...prontasAlt, ...prontasArte];
  const atrasadas = liberadasAgora.filter((t) => t.prazo && t.prazo <= hoje).length;
  const semana = liberadasAgora.filter((t) => t.prazo && t.prazo > hoje && dia(t.prazo) - dia(hoje) <= 7 * 86_400_000).length;
  const idsClientes = [...new Set([...tarefas.map((t) => semTraco(t.projetoId)), ...entregues.map((a) => semTraco(a.projetoId))])].filter((id) => id && ehMeuCliente(id));
  const clientesComArte = idsClientes
    .map((id) => ({ v: id, rot: handle.get(id) ?? 'cliente', n: tarefas.filter((t) => t.pronto && semTraco(t.projetoId) === id && (!filtroPessoa || t.pessoaId === filtroPessoa)).length }))
    .sort((x, y) => x.rot.localeCompare(y.rot, 'pt-BR'));

  // Foto do Instagram de cada cliente (a mesma da página de entregas).
  const nomeProjeto = new Map(projetos.map((p) => [semTraco(p.id), p.nome]));
  const fotos = new Map(
    await Promise.all(
      idsClientes.map(async (id) => {
        const p = projetos.find((x) => semTraco(x.id) === id);
        return [id, p ? await getFotoDoInstagramDoProjeto(p.id, p.nome).catch(() => null) : null] as const;
      }),
    ),
  );

  const url = (q: Record<string, string>) => {
    const p = new URLSearchParams({ quem, cliente, ...(ver !== 'artes' ? { ver } : {}), ...(como ? { como: como.id } : {}), ...(per ? { per } : {}), ...(visao === 'cliente' ? { visao } : {}), ...(liberadas ? {} : { lib: '0' }), ...q });
    for (const k of ['per', 'visao', 'lib']) if (!p.get(k)) p.delete(k);
    if (p.get('cliente') === 'todos') p.delete('cliente');
    if (p.get('ver') === 'artes') p.delete('ver');
    return `/equipe/arte?${p}`;
  };

  // Linhas da tabela (iguais às da página de entregas).
  const linhaTarefa = (t: TarefaDeArte): LinhaArte => ({
    id: t.id,
    data: t.prazo,
    travada: !t.pronto,
    status: t.titulo,
    postTitulo: t.postTitulo,
    postData: t.postData,
    href: `/equipe/arte/${t.id}`,
    handle: hDe(t.projetoId),
    projetoNome: nomeProjeto.get(semTraco(t.projetoId)) ?? null,
    foto: fotos.get(semTraco(t.projetoId)) ?? null,
    pessoa: t.pessoa,
    pessoaAvatar: t.pessoaAvatar,
    acao: t.pronto ? 'Abrir' : 'Ver',
  });
  const linhaEntregue = (a: ArteEntregue): LinhaArte => {
    const q = a.finalizada ? emSP(a.finalizada) : null;
    return {
      id: a.tarefaId,
      data: q?.dia ?? null,
      hora: q?.hora ?? null,
      status: a.etapa || 'Entregue',
      postTitulo: a.postTitulo,
      postData: a.postData,
      href: `/post/${a.postId}?voltar=${encodeURIComponent('/equipe/arte?ver=' + ver)}`,
      handle: hDe(a.projetoId),
      projetoNome: nomeProjeto.get(semTraco(a.projetoId)) ?? null,
      foto: fotos.get(semTraco(a.projetoId)) ?? null,
      pessoa: filtroPessoa && colab ? colab.nome : null,
      pessoaAvatar: filtroPessoa ? tarefas.find((t) => t.pessoaId === filtroPessoa && t.pessoaAvatar)?.pessoaAvatar ?? null : null,
      acao: 'Ver post',
    };
  };

  // Atrasados primeiro; depois uma tabela por semana (segunda a domingo). Por cliente: cada cliente com as mesmas semanas.
  const porSemanas = (ls: TarefaDeArte[], prefixo: string, dentro: boolean): BlocoArte[] => {
    const out: BlocoArte[] = [];
    const atr = ls.filter((t) => t.prazo && t.prazo < hoje);
    if (atr.length) out.push({ id: `${prefixo}atr`, titulo: 'Atrasados', vermelho: true, linhas: atr.map(linhaTarefa), dentro });
    const porSemana = new Map<string, TarefaDeArte[]>();
    for (const t of ls) if (t.prazo && t.prazo >= hoje) porSemana.set(seg(t.prazo), [...(porSemana.get(seg(t.prazo)) ?? []), t]);
    for (const s0 of [...porSemana.keys()].sort()) {
      const n = Math.round((dia(s0) - dia(seg0)) / (7 * 86_400_000));
      const fim = new Date(dia(s0) + 6 * 86_400_000).toISOString().slice(0, 10);
      out.push({
        id: `${prefixo}sem-${s0}`,
        titulo: n <= 0 ? 'Esta semana' : n === 1 ? 'Próxima semana' : `Semana de ${ddmm(s0)}`,
        sub: `${ddmm(s0)} a ${ddmm(fim)}`,
        linhas: porSemana.get(s0)!.map(linhaTarefa),
        dentro,
      });
    }
    const sem = ls.filter((t) => !t.prazo);
    if (sem.length) out.push({ id: `${prefixo}sem`, titulo: 'Sem prazo', linhas: sem.map(linhaTarefa), dentro });
    return out;
  };
  const blocosDe = (ls: TarefaDeArte[]): BlocoArte[] => {
    if (visao !== 'cliente') return porSemanas(ls, '', false);
    const m = new Map<string, TarefaDeArte[]>();
    for (const t of ls) m.set(semTraco(t.projetoId), [...(m.get(semTraco(t.projetoId)) ?? []), t]);
    return [...m.entries()]
      .sort((a, b) => hDe(a[0]).localeCompare(hDe(b[0]), 'pt-BR'))
      .flatMap(([pid, lt]) => [
        { id: `cli-${pid}`, titulo: hDe(pid), cliente: { handle: hDe(pid), nome: nomeProjeto.get(pid) ?? null, foto: fotos.get(pid) ?? null }, linhas: lt.map(linhaTarefa) },
        ...porSemanas(lt, `${pid}-`, true),
      ]);
  };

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
  const Titulo = ({ t, n }: { t: string; n: number }) => (
    <div className="flex items-baseline gap-2 pt-2">
      <h2 className="text-[18px] font-extrabold tracking-[-0.01em]">{t}</h2>
      <span className="text-[13px] text-[#A1A1A8]">{n}</span>
    </div>
  );

  const titulo = { artes: 'Minhas artes', alteracoes: 'Alterações', aprovacao: 'Em aprovação', entregues: 'Entregues' }[ver];
  const aba: AbaEquipe = ver;
  const hojeTxt = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Sao_Paulo' });
  const comPeriodo = ver === 'artes' || ver === 'alteracoes';

  return (
    <CascaEquipe aba={aba} contas={{ artes: prontasAlt.length + prontasArte.length, alteracoes: prontasAlt.length }} como={como ? { nome: como.nome, funcao: como.funcao } : null}>
      <div className="mx-auto flex max-w-[1180px] flex-col gap-[18px]">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[12.5px] font-bold text-[#46464B]">{hojeTxt.charAt(0).toUpperCase() + hojeTxt.slice(1)}</p>
            <h1 className="text-[30px] font-extrabold leading-[1.15] tracking-[-0.02em]">{quem === 'todas' && ver === 'artes' ? 'Artes' : titulo}</h1>
          </div>
          {ehAdmin && designersAtivos.length > 0 && (
            <nav aria-label="Ver como" className="flex items-center gap-1 rounded-[12px] bg-[#F0F0F1] p-1 text-[12.5px]">
              <span className="px-2 font-semibold text-[#636369]">Ver como</span>
              {[{ id: '', nome: 'Eu' }, ...designersAtivos.map((d) => ({ id: d.id.replace(/-/g, ''), nome: d.nome.trim().split(' ')[0] }))].map((d) => {
                const ativo = d.id ? como?.id.replace(/-/g, '') === d.id : !como;
                const p = new URLSearchParams({ ...(ver !== 'artes' ? { ver } : {}), ...(d.id ? { como: d.id } : {}) });
                return (
                  <Link
                    key={d.id || 'eu'}
                    href={`/equipe/arte${p.toString() ? `?${p}` : ''}`}
                    className={`whitespace-nowrap rounded-[9px] px-3 py-1 font-extrabold ${ativo ? 'bg-white text-[#111113] shadow-[0_1px_2px_rgba(0,0,0,0.08)]' : 'text-[#636369] hover:text-[#111113]'}`}
                  >
                    {d.nome}
                  </Link>
                );
              })}
            </nav>
          )}
        </header>

        {ver === 'artes' && (
          <section aria-label="Resumo" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Numero rot="ALTERAÇÕES" n={prontasAlt.length} sub="voltaram pra você" cor="#B42318" href={url({ ver: 'alteracoes' })} />
            <Numero rot="ATRASADAS OU HOJE" n={atrasadas} sub="prazo da arte" cor="#C2417E" href={url({ per: 'atr' })} />
            <Numero rot="PRÓXIMOS 7 DIAS" n={semana} sub="prazo da arte" cor="#7462D6" href={url({ per: 'esta' })} />
            <Numero rot="EM APROVAÇÃO" n={emAprovacao.length} sub="com a Luiza ou o cliente" href={url({ ver: 'aprovacao' })} />
          </section>
        )}

        <FiltrosArte
          base={{ ...(ver !== 'artes' ? { ver } : {}), ...(como ? { como: como.id } : {}), ...(per ? { per } : {}), ...(visao === 'cliente' ? { visao } : {}), ...(liberadas ? {} : { lib: '0' }) }}
          temPessoa={!!meuId}
          quem={quem}
          cliente={semTraco(cliente) || 'todos'}
          clientes={clientesComArte}
          periodo={comPeriodo ? { per, contas: contaPer, visao, liberadas } : null}
        />

        {ver === 'artes' && alteracoes.length > 0 && (
          <>
            <Titulo t="Alterações" n={alteracoes.length} />
            <TabelaArte blocos={blocosDe(alteracoes)} hoje={hoje} />
            <Titulo t="Artes novas" n={praFazer.length} />
          </>
        )}
        {ver === 'artes' && <TabelaArte blocos={blocosDe(praFazer)} hoje={hoje} vazio={per ? 'Nada nesse período.' : 'Nada por aqui. 🎉'} />}
        {ver === 'alteracoes' && <TabelaArte blocos={blocosDe(alteracoes)} hoje={hoje} vazio="Nenhuma alteração pedida. 🎉" />}

        {ver === 'aprovacao' && (
          <TabelaArte blocos={[{ id: 'aprov', titulo: '', linhas: emAprovacao.map(linhaEntregue) }]} hoje={hoje} vazio="Nada em aprovação." />
        )}

        {ver === 'entregues' && (
          <>
            {meses.length > 1 && (
              <nav aria-label="Meses" className="flex gap-1 overflow-x-auto border-b border-[#E9E9EB]">
                {meses.map((m) => {
                  const n = todasEntregues.filter((a) => mesDe(a) === m).length;
                  return (
                    <Link
                      key={m}
                      href={url({ mes: m })}
                      className={`-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-[14px] ${m === mes ? 'border-[#111113] font-bold text-[#111113]' : 'border-transparent text-[#636369] hover:text-[#111113]'}`}
                    >
                      {nomeMes(m)}
                      <span className="rounded-full bg-[#F0F0F1] px-1.5 text-[11.5px] text-[#636369]">{n}</span>
                    </Link>
                  );
                })}
              </nav>
            )}
            <TabelaArte blocos={[{ id: 'ent', titulo: meses.length > 1 ? '' : mes ? nomeMes(mes) : 'Entregues', linhas: jaEntregues.map(linhaEntregue) }]} hoje={hoje} vazio="Nada ainda." />
          </>
        )}
      </div>
    </CascaEquipe>
  );
}
