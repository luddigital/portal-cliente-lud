import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { ehDaEquipe } from '@/lib/equipe';
import { getPostComDetalhes, getTarefaComPost, lerComentariosDoPost, lerCopyDoPost, lerInfoDoPostEsteira, notionCliente } from '@/lib/notion';
import { Client } from '@notionhq/client';
import { env } from '@/lib/env';
import { fetchDoNotion } from '@/lib/notionFetch';
import { ComentariosArte } from './ComentariosArte';
import { listFolderFiles } from '@/lib/drive';
import { ehPostDoPortal, getPostDoPortal } from '@/lib/conteudo-portal';
import { diffPalavras, mudou as textoMudou, type Trecho } from '@/lib/diffPalavras';
import { supabaseAdmin } from '@/lib/supabase';
import { lerBriefing } from '@/lib/briefing-cliente';
import { nomeCurtoDoProjeto } from '@/lib/rotas';
import { hojeEmSaoPaulo } from '@/lib/lembrete-aprovacao';
import { CascaEquipe } from '../../_Casca';
import { AcoesArte } from './AcoesArte';

export const dynamic = 'force-dynamic';

const ddmm = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '—');
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const diaUTC = (iso: string) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)));
const somaDias = (iso: string, n: number) => {
  const d = diaUTC(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** Régua: S = segunda da semana do post. */
const segundaDa = (iso: string) => somaDias(iso, -((diaUTC(iso).getUTCDay() + 6) % 7));

/** Cards do carrossel / takes do reel: blocos que começam com CARD N, TAKE N…; linha "↳" é a sugestão de imagem. */
function cardsDe(roteiro: string): { rotulo: string; texto: string[]; imagem: string[] }[] {
  const out: { rotulo: string; texto: string[]; imagem: string[] }[] = [];
  let atual: { rotulo: string; texto: string[]; imagem: string[] } | null = null;
  for (const l0 of roteiro.split('\n')) {
    const l = l0.trim();
    if (!l) continue;
    const cab = l.match(/^(cards?|takes?|lâminas?|laminas?|slides?|cenas?|telas?)\s*\d+.*$/i);
    if (cab) {
      atual = { rotulo: l.replace(/\s*[:–-]\s*$/, ''), texto: [], imagem: [] };
      out.push(atual);
      continue;
    }
    if (!atual) {
      atual = { rotulo: 'Texto', texto: [], imagem: [] };
      out.push(atual);
    }
    if (/^↳/.test(l)) atual.imagem.push(l.replace(/^↳\s*/, ''));
    else atual.texto.push(l);
  }
  return out;
}

/** Linhas "Deve ter:", "Não pode ter:", "Estrutura visual:" e "Tom" do briefing do post. */
function resumoDoBriefing(briefing: string) {
  const pega = (re: RegExp) => briefing.split('\n').find((l) => re.test(l))?.replace(re, '').trim() ?? '';
  const lista = (t: string) =>
    t
      .split(/;\s*/)
      .map((x) => x.replace(/\.$/, '').trim())
      .filter(Boolean);
  return {
    // Posts antigos (Notion) trazem "Arte: ..." em vez de "Deve ter:".
    deve: lista(pega(/^deve ter:\s*/i) || pega(/^arte:\s*/i).replace(/\.\s+/g, '; ')),
    naoPode: lista(pega(/^n[aã]o pode ter:\s*/i)),
    estrutura: lista(pega(/^estrutura visual:\s*/i).replace(/,\s*/g, '; ')),
    tom: pega(/^tom[^:]*:\s*/i).split('.')[0],
  };
}

const Rotulo = ({ children, cor }: { children: React.ReactNode; cor?: string }) => (
  <span className="text-[10.5px] font-extrabold tracking-[0.08em]" style={{ color: cor ?? '#8A8A90' }}>
    {children}
  </span>
);

export default async function TarefaArtePage({ params, searchParams }: { params: { tarefaId: string }; searchParams: { mudou?: string } }) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!ehDaEquipe(session)) redirect('/');

  const data = await getTarefaComPost(params.tarefaId);
  if (!data) notFound();
  const t = data.tarefa;
  const idPortal = ehPostDoPortal(t.postId) ? t.postId : `lud_${t.postId.replace(/-/g, '')}`;
  const [post, doPortal, briefingCliente, versaoAnterior] = await Promise.all([
    getPostComDetalhes(t.postId),
    getPostDoPortal(idPortal).catch(() => null),
    t.projetoId ? lerBriefing(t.projetoId).catch(() => null) : Promise.resolve(null),
    // Versão anterior da copy (guardada a cada troca), pra destacar só o que mudou.
    (async () => {
      const sb = await supabaseAdmin();
      const { data } = await sb.from('conteudo_posts_versoes').select('roteiro,legenda,criado_em').eq('post_id', idPortal).order('criado_em', { ascending: false }).limit(1);
      return (data?.[0] as { roteiro: string | null; legenda: string | null; criado_em: string } | undefined) ?? null;
    })().catch(() => null),
  ]);
  if (!post) notFound();

  // O que o artefato mandou pro portal manda (versão aprovada); a página do Notion fica de reserva
  // (posts antigos, feitos antes da página Produção de pauta, só têm a copy no Notion).
  const [copyNotion, infoNotion] = await Promise.all([
    doPortal?.roteiro ? Promise.resolve(null) : lerCopyDoPost(t.postId).catch(() => null),
    doPortal?.briefing ? Promise.resolve(null) : lerInfoDoPostEsteira(t.postId).catch(() => null),
  ]);
  const briefing = doPortal?.briefing || infoNotion?.briefing || '';
  const roteiro = doPortal?.roteiro || copyNotion?.carrossel || copyNotion?.voice || '';

  // Alteração: o que mudar fica escrito na própria tarefa (bloco 🔁 que a aprovação grava).
  const ehAlt = /altera/i.test(t.tarefaTitulo);
  const textosDe = (r: any): string[] =>
    (r?.results ?? [])
      .map((b: any) => (b[b.type]?.rich_text ?? []).map((x: any) => x.plain_text ?? x.text?.content ?? '').join('').trim())
      .filter(Boolean);
  // Tira o cabeçalho técnico das notas ("🔒 Nota interna · email" / "💬 email").
  const comentarios = (await lerComentariosDoPost(t.postId).catch(() => [])).map((c) => ({
    ...c,
    texto: c.texto.replace(/^🔒\s*Nota interna\s*·\s*\S+@\S+\s*\n+/, '').replace(/^💬\s*\S+@\S+\s*\n+/, ''),
  }));
  let pedidos: string[] = ehAlt ? textosDe(await notionCliente.blocks.children.list({ block_id: t.tarefaId, page_size: 100 }).catch(() => null)) : [];
  // Alteração antiga (pedida pelo Notion): o texto pode estar só na página do Notion…
  if (ehAlt && !pedidos.length && /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}/i.test(t.tarefaId)) {
    const bruto = new Client({ auth: env.notion.token, fetch: fetchDoNotion as any });
    pedidos = textosDe(await bruto.blocks.children.list({ block_id: t.tarefaId, page_size: 100 }).catch(() => null)).filter((x) => !/^(tarefas|checklist)/i.test(x));
  }
  // …ou no último comentário de alteração do post.
  if (ehAlt && !pedidos.length) {
    const ult = [...comentarios].reverse().find((c) => /^🔁/.test(c.texto));
    if (ult) pedidos = [ult.texto.replace(/^🔁[^\n]*\n+/, '')];
  }

  // Arte que já está no Drive (link de arquivo ou de pasta): mostra grande na página.
  const idDoArquivo = (u: string) => u.match(/\/file\/d\/([\w-]{10,})/)?.[1] ?? u.match(/[?&]id=([\w-]{10,})/)?.[1] ?? null;
  const idDaPasta = (u: string) => u.match(/\/folders\/([\w-]{10,})/)?.[1] ?? null;
  const arquivosDaArte = (
    await Promise.all(
      post.driveLinks.map(async (l) => {
        const arq = idDoArquivo(l.url);
        if (arq) return [{ id: arq, nome: l.name || 'Arte', video: false, link: l.url }];
        const pasta = idDaPasta(l.url);
        if (!pasta) return [];
        const fs = await listFolderFiles(pasta).catch(() => []);
        return fs
          .filter((f) => /^(image|video)\//.test(f.mimeType))
          .map((f) => ({ id: f.id, nome: f.name, video: f.mimeType.startsWith('video/'), link: f.webViewLink }));
      }),
    )
  )
    .flat()
    .slice(0, 20);
  const legenda = doPortal?.legenda || post.legenda || '';
  const formato = t.formatoNome ?? doPortal?.formato ?? '';
  const reel = /reel|v[ií]deo/i.test(formato);
  const cards = roteiro ? cardsDe(roteiro) : [];
  // Destacar o que mudou: compara cada card com o mesmo card da versão anterior da copy.
  const cardsAntes = versaoAnterior?.roteiro ? cardsDe(versaoAnterior.roteiro) : [];
  const temVersao = cardsAntes.length > 0 && textoMudou(versaoAnterior?.roteiro ?? '', roteiro);
  const destacar = temVersao && (searchParams.mudou === '1' || (searchParams.mudou !== '0' && ehAlt));
  const trechos = (i: number, k: number, x: string): Trecho[] | null => {
    if (!destacar) return null;
    const antes = cardsAntes[i]?.texto.join('\n') ?? '';
    if (!textoMudou(antes, cards[i].texto.join('\n'))) return null;
    const linhaAntes = cardsAntes[i]?.texto[k] ?? antes;
    return textoMudou(linhaAntes, x) ? diffPalavras(antes, x) : null;
  };
  const cardMudou = (i: number) => destacar && textoMudou((cardsAntes[i]?.texto ?? []).join('\n'), cards[i].texto.join('\n'));
  const legendaAntes = versaoAnterior?.legenda ?? '';
  const resumo = resumoDoBriefing(briefing);
  const handle = nomeCurtoDoProjeto(t.projetoNome);
  const hoje = hojeEmSaoPaulo();
  const prazo = t.tarefaPrazo?.slice(0, 10) ?? null;
  const faltam = prazo ? Math.round((diaUTC(prazo).getTime() - diaUTC(hoje).getTime()) / 86_400_000) : null;
  const S = t.postData ? segundaDa(t.postData) : null;
  const caminho = S
    ? [
        { nome: 'Copy aprovada', data: null as string | null, feito: true },
        { nome: 'Arte · você', data: prazo, feito: false, agora: true },
        { nome: 'Aprovação da Luiza', data: somaDias(S, -13), feito: false },
        { nome: 'Aprovação do cliente', data: somaDias(S, -7), feito: false },
        { nome: 'No ar', data: t.postData, feito: false },
      ]
    : [];

  return (
    <CascaEquipe aba="artes">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-[18px]">
        <nav aria-label="Caminho" className="flex gap-1.5 text-[12.5px] font-semibold text-[#636369]">
          <Link href="/equipe/arte" className="hover:text-[#111113]">
            Minhas artes
          </Link>
          <span>›</span>
          <span>{handle}</span>
          <span>›</span>
          <span className="truncate text-[#111113]">{t.postTitulo}</span>
        </nav>

        <header className="flex flex-wrap items-start justify-between gap-6">
          <div className="flex min-w-0 flex-col gap-2.5">
            <h1 className="text-[30px] font-extrabold leading-[1.15] tracking-[-0.02em]">{t.postTitulo}</h1>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold">{handle}</span>
              <span className="text-[#B4B4B9]">·</span>
              <span
                className="rounded-full px-2.5 py-[3px] text-[11.5px] font-extrabold"
                style={/altera/i.test(t.tarefaTitulo) ? { background: '#F6CFCB', color: '#7E211C' } : { background: '#E2DDFA', color: '#3D3478' }}
              >
                {t.tarefaTitulo}
              </span>
              {formato && <span className="rounded-full bg-[#F4F4F5] px-2.5 py-[3px] text-[11.5px] font-bold text-[#46464B]">{formato}{cards.length > 1 ? ` · ${cards.length} ${reel ? 'takes' : 'cards'}` : ''}</span>}
              {t.postData && (
                <span className="rounded-full bg-[#F4F4F5] px-2.5 py-[3px] text-[11.5px] font-bold text-[#46464B]">
                  Post {ddmm(t.postData)} · {DIAS[diaUTC(t.postData).getUTCDay()]}
                </span>
              )}
            </div>
          </div>
          {prazo && (
            <div className="shrink-0 text-right">
              <Rotulo>PRAZO DA ARTE</Rotulo>
              <p className="text-[22px] font-extrabold tracking-[-0.02em]">{ddmm(prazo)}</p>
              <p className="text-[12px]" style={{ color: faltam !== null && faltam < 0 ? '#B42318' : '#636369' }}>
                {faltam === null ? '' : faltam < 0 ? `atrasada ${-faltam} ${-faltam === 1 ? 'dia' : 'dias'}` : faltam === 0 ? 'é hoje' : `faltam ${faltam} ${faltam === 1 ? 'dia' : 'dias'}`}
              </p>
            </div>
          )}
        </header>

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex min-w-0 flex-col gap-4">
            {ehAlt && (
              <section className="flex flex-col gap-2 rounded-[18px] border border-[#F3D3D3] bg-[#FDF6F6] px-5 py-[18px]">
                <h2 className="text-[16px] font-extrabold text-[#7E211C]">🔁 O que mudar</h2>
                {pedidos.length ? (
                  pedidos.map((x, i) => (
                    <p key={i} className="whitespace-pre-wrap text-[14px] leading-[1.6] text-[#26262B]">
                      {x}
                    </p>
                  ))
                ) : (
                  <p className="text-[13px] text-[#636369]">O pedido não veio escrito. Veja os comentários no post completo.</p>
                )}
              </section>
            )}
            {arquivosDaArte.length > 0 && (
              <section className="flex flex-col gap-3 rounded-[18px] border border-[#E9E9EB] bg-white px-5 py-[18px]">
                <div className="flex items-baseline gap-2">
                  <h2 className="text-[16px] font-extrabold">A arte</h2>
                  <span className="text-[12.5px] text-[#A1A1A8]">{arquivosDaArte.length}</span>
                </div>
                <div className="flex snap-x gap-3 overflow-x-auto pb-1">
                  {arquivosDaArte.map((a) => (
                    <a key={a.id} href={a.link} target="_blank" rel="noreferrer" title={a.nome} className="relative aspect-[4/5] w-[300px] shrink-0 snap-start overflow-hidden rounded-[12px] border border-[#EDEDEF] bg-[#F4F4F5]">
                      {a.video ? (
                        <video src={`/api/drive/preview/${a.id}`} controls playsInline preload="metadata" className="absolute inset-0 h-full w-full bg-black object-contain" />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={`/api/drive/preview/${a.id}`} alt={a.nome} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                      )}
                    </a>
                  ))}
                </div>
              </section>
            )}
            {(resumo.deve.length > 0 || resumo.naoPode.length > 0 || briefing) && (
              <section className="flex flex-col gap-3.5 rounded-[18px] border border-[#E9E9EB] bg-white px-5 py-[18px]">
                <h2 className="text-[16px] font-extrabold">O que a arte precisa ter</h2>
                {(resumo.deve.length > 0 || resumo.naoPode.length > 0) && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <Rotulo cor="#2E5520">✓ DEVE TER</Rotulo>
                      <ul className="flex list-disc flex-col gap-[3px] pl-[18px] text-[13.5px] leading-[1.55]">
                        {resumo.deve.map((x, i) => (
                          <li key={i}>{x}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Rotulo cor="#7E211C">✕ NÃO PODE TER</Rotulo>
                      <ul className="flex list-disc flex-col gap-[3px] pl-[18px] text-[13.5px] leading-[1.55]">
                        {resumo.naoPode.map((x, i) => (
                          <li key={i}>{x}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
                {(resumo.estrutura.length > 0 || resumo.tom) && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-[#F2F2F4] pt-3">
                    <Rotulo>ESTRUTURA</Rotulo>
                    {resumo.estrutura.map((x, i) => (
                      <span key={i} className="rounded-full border border-[#E2E2E5] px-2.5 py-[3px] text-[12px] font-semibold text-[#46464B]">
                        {x}
                      </span>
                    ))}
                    {resumo.tom && <span className="rounded-full border border-[#E2E2E5] px-2.5 py-[3px] text-[12px] font-semibold text-[#46464B]">Tom: {resumo.tom}</span>}
                  </div>
                )}
                {briefing && (
                  <details className="border-t border-[#F2F2F4] pt-3">
                    <summary className="cursor-pointer text-[12.5px] font-semibold text-[#46464B] underline underline-offset-[3px]">Ver briefing completo</summary>
                    <p className="mt-2 whitespace-pre-wrap text-[13.5px] leading-[1.6] text-[#26262B]">{briefing}</p>
                  </details>
                )}
              </section>
            )}

            <section className="flex flex-col gap-3.5 rounded-[18px] border border-[#E9E9EB] bg-white px-5 py-[18px]">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[16px] font-extrabold">{reel ? 'Roteiro' : 'Copy dos cards'}</h2>
                {temVersao && (
                  <a
                    href={`?mudou=${destacar ? '0' : '1'}`}
                    className={`ml-auto rounded-full px-3 py-1 text-[12px] font-bold ${destacar ? 'bg-[#FFF1B8] text-[#5C4A00]' : 'border border-[#D6D6D9] bg-white text-[#46464B] hover:bg-[#F4F4F5]'}`}
                  >
                    {destacar ? '✓ Destacando o que mudou' : 'Destacar o que mudou'}
                  </a>
                )}
              </div>
              {cards.length ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {cards.map((c, i) => (
                    <article
                      key={i}
                      className={`flex flex-col gap-2 rounded-[14px] border px-4 py-3.5 ${cardMudou(i) ? 'border-[#E8C547] bg-[#FFFBEA]' : 'border-[#EDEDEF] bg-[#FCFCFC]'} ${destacar && !cardMudou(i) ? 'opacity-50' : ''}`}
                    >
                      <Rotulo>
                        {c.rotulo.toUpperCase()}
                        {cardMudou(i) && <span className="ml-2 rounded-full bg-[#FFF1B8] px-2 py-px text-[10px] text-[#5C4A00]">MUDOU</span>}
                      </Rotulo>
                      {c.texto.map((x, k) => {
                        const tr = trechos(i, k, x);
                        return (
                          <p key={k} className={i === 0 && !reel ? 'text-[17px] font-bold leading-[1.35]' : 'text-[13.5px] leading-[1.55]'}>
                            {tr
                              ? tr.map((p, z) =>
                                  p.novo ? (
                                    <mark key={z} className="rounded-[3px] bg-[#FFE27A] px-[1px] text-inherit">
                                      {p.t}
                                    </mark>
                                  ) : (
                                    <span key={z}>{p.t}</span>
                                  ),
                                )
                              : x}
                          </p>
                        );
                      })}
                      {c.imagem.map((x, k) => (
                        <p key={k} className="flex items-baseline gap-2 text-[12.5px] leading-[1.45] text-[#636369]">
                          <span className="shrink-0 rounded-full bg-[#EEE8FA] px-[7px] py-px text-[10px] font-extrabold tracking-[0.05em] text-[#6A4FC0]">IMAGEM</span>
                          {x}
                        </p>
                      ))}
                    </article>
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-[#636369]">A copy ainda não chegou no portal.</p>
              )}
              {legenda && (
                <details className="border-t border-[#F2F2F4] pt-3">
                  <summary className="cursor-pointer text-[12.5px] font-semibold text-[#46464B] underline underline-offset-[3px]">
                    Legenda (só pra contexto){destacar && legendaAntes && textoMudou(legendaAntes, legenda) ? ' · mudou' : ''}
                  </summary>
                  <p className="mt-2 whitespace-pre-wrap text-[13.5px] leading-[1.6] text-[#26262B]">
                    {destacar && legendaAntes && textoMudou(legendaAntes, legenda)
                      ? diffPalavras(legendaAntes, legenda).map((p, z) =>
                          p.novo ? (
                            <mark key={z} className="rounded-[3px] bg-[#FFE27A] px-[1px] text-inherit">
                              {p.t}
                            </mark>
                          ) : (
                            <span key={z}>{p.t}</span>
                          ),
                        )
                      : legenda}
                  </p>
                </details>
              )}
            </section>
            <ComentariosArte tarefaId={t.tarefaId} comentarios={comentarios} />
          </div>

          <aside className="flex flex-col gap-3.5">
            <AcoesArte tarefaId={t.tarefaId} jaTemArte={post.driveLinks.length > 0} alteracao={ehAlt} />

            {post.driveLinks.length > 0 && (
              <section className="flex flex-col gap-2 rounded-[18px] border border-[#E9E9EB] bg-white px-[18px] py-4">
                <Rotulo>ARTE NO POST</Rotulo>
                {post.driveLinks.map((l) => (
                  <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="truncate text-[13px] font-semibold underline underline-offset-2">
                    {l.name || l.url} ↗
                  </a>
                ))}
              </section>
            )}

            {caminho.length > 0 && (
              <section className="flex flex-col gap-2.5 rounded-[18px] border border-[#E9E9EB] bg-white px-[18px] py-4">
                <Rotulo>CAMINHO DO POST</Rotulo>
                <ol className="flex flex-col gap-2 text-[13px]">
                  {caminho.map((c, i) => (
                    <li key={i} className={`flex items-center gap-2.5 ${c.agora ? 'font-bold' : 'text-[#636369]'}`}>
                      {c.feito ? (
                        <span className="grid h-[18px] w-[18px] place-items-center rounded-full bg-[#2E7D4F] text-[10px] text-white">✓</span>
                      ) : (
                        <span className={`h-[18px] w-[18px] rounded-full ${c.agora ? 'border-2 border-[#111113]' : 'border-[1.5px] border-[#D6D6D9]'}`} />
                      )}
                      {c.nome}
                      {c.data ? ` · ${c.agora ? 'até ' : ''}${ddmm(c.data)}` : ''}
                    </li>
                  ))}
                </ol>
              </section>
            )}

            <section className="flex flex-col gap-2 rounded-[18px] border border-[#E9E9EB] bg-white px-[18px] py-4">
              <Rotulo>MATERIAIS DO CLIENTE</Rotulo>
              {post.materiaisLinks.length ? (
                post.materiaisLinks.map((l) => (
                  <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="truncate text-[13px] font-semibold underline underline-offset-2">
                    {l.name || l.url} ↗
                  </a>
                ))
              ) : (
                <p className="text-[13px] text-[#46464B]">Nenhum material enviado.</p>
              )}
            </section>

            <section className="flex flex-col gap-2.5 rounded-[18px] border border-[#E9E9EB] bg-white px-[18px] py-4">
              <Rotulo>SOBRE O CLIENTE · {handle.toUpperCase()}</Rotulo>
              <Link href={`/equipe/clientes/${t.projetoId}`} className="flex items-center gap-3 rounded-[14px] border border-[#E9E9EB] px-3.5 py-3 hover:border-[#C9C9CE]">
                <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] bg-[#F4F4F5] text-[#46464B]">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z" />
                    <path d="M14 2v5h5M9 13h6M9 17h6" />
                  </svg>
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <b className="text-[13.5px] font-bold">Briefing do cliente</b>
                  <span className="text-[12px] text-[#636369]">público, tom de voz, o que pode e o que não pode</span>
                </span>
                <span className="ml-auto text-[#8A8A90]">›</span>
              </Link>
              {briefingCliente?.pastaIdentidadeUrl ? (
                <a href={briefingCliente.pastaIdentidadeUrl} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-[14px] border border-[#E9E9EB] px-3.5 py-3 hover:border-[#C9C9CE]">
                  <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] bg-[#F4F4F5] text-[#46464B]">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                    </svg>
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <b className="text-[13.5px] font-bold">Pasta da identidade visual</b>
                    <span className="text-[12px] text-[#636369]">logo, cores, fontes e modelos · Drive</span>
                  </span>
                  <span className="ml-auto text-[#8A8A90]">↗</span>
                </a>
              ) : (
                <Link href={`/equipe/clientes/${t.projetoId}`} className="flex items-center gap-3 rounded-[14px] border border-[#E9E9EB] px-3.5 py-3 hover:border-[#C9C9CE]">
                  <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] bg-[#F4F4F5] text-[#46464B]">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                      <circle cx="12" cy="12" r="9" />
                      <circle cx="9" cy="9" r="1.2" />
                      <circle cx="15" cy="9" r="1.2" />
                    </svg>
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <b className="text-[13.5px] font-bold">Identidade visual</b>
                    <span className="text-[12px] text-[#636369]">fontes, cores e regras de arte</span>
                  </span>
                  <span className="ml-auto text-[#8A8A90]">›</span>
                </Link>
              )}
            </section>

            <Link
              href={`/post/${t.postId}?tarefa=${t.tarefaId}&voltar=${encodeURIComponent(`/equipe/arte/${t.tarefaId}`)}`}
              className="text-center text-[12.5px] font-bold text-[#636369] underline underline-offset-2 hover:text-[#111113]"
            >
              Abrir o post completo
            </Link>
          </aside>
        </div>
      </div>
    </CascaEquipe>
  );
}
