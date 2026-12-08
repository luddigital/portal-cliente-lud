/**
 * Resumo do fim da tarde (16h): uma mensagem por cliente, no GRUPO, com o que ainda está com ele.
 *
 * Quando sai (pra não virar excesso de aviso):
 *  - SEXTA: tudo que está com o cliente, pra ele resolver no fim de semana;
 *  - SEGUNDA: o que continua com ele, avisando que hoje é o último dia;
 *  - TERÇA A QUINTA: só o pontual: post com prazo hoje/amanhã ou que vai ao ar em até 3 dias,
 *    e só se não teve mensagem sobre ele nos últimos 2 dias.
 *
 *  - entra só post que o cliente já recebeu nessa rodada (houve mensagem depois da última mudança);
 *  - sai o post que já teve mensagem do portal hoje (reaprovação automática, lembrete…);
 *  - sai o post que a Luiza tirou do resumo na revisão da manhã;
 *  - marca "ainda não abriu" quando o cliente não viu a versão atual.
 */
import { env } from '@/lib/env';
import { ehTarefaDoCliente } from '@/lib/etapas-projeto';
import { listAllProjetos, listarTarefasAbertasDeTodos, ultimaConclusaoPorPost } from '@/lib/notion';
import { getGruposWhatsappDoProjeto, lerEnviosRecentesDosPosts, lerVisualizacoesDetalhe, registrarEnvioAvulso, supabaseAdmin } from '@/lib/supabase';
import { enviarMensagemTexto, zapiConfigured } from '@/lib/zapi';
import { hojeEmSaoPaulo } from '@/lib/lembrete-aprovacao';
import { lerMensagensEditadas } from '@/lib/mensagens-padrao';
import { nomeCurtoDoProjeto } from '@/lib/rotas';

export type PostDoResumo = {
  postId: string;
  tarefaId: string;
  titulo: string;
  etapa: string;
  prazo: string | null;
  abriu: boolean;
  fora: boolean;
  motivoFora?: string;
};
export type ModoResumo = 'sexta' | 'segunda' | 'pontual' | 'nenhum';
/** Qual resumo sai hoje (dia da semana em São Paulo). */
export function modoDoResumo(hoje = hojeEmSaoPaulo()): ModoResumo {
  const d = new Date(`${hoje}T12:00:00Z`).getUTCDay();
  return d === 5 ? 'sexta' : d === 1 ? 'segunda' : d >= 2 && d <= 4 ? 'pontual' : 'nenhum';
}
const somaDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export type ResumoDoCliente = { projetoId: string; projetoNome: string; grupoId: string | null; grupoNome: string | null; posts: PostDoResumo[]; mensagem: string };

const sem = (id: string) => id.replace(/-/g, '');
const diaSp = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso));
const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const diaCurto = (d: string) => `${SEM[new Date(`${d}T12:00:00Z`).getUTCDay()]} ${d.slice(8, 10)}/${d.slice(5, 7)}`;

// "Tirar do resumo de hoje" fica guardado em mensagens_padrao (chave por dia), sem tabela nova.
const chaveFora = (dia: string) => `resumo_fora:${dia}`;
export async function lerForaDoResumo(dia = hojeEmSaoPaulo()): Promise<Set<string>> {
  const sb = await supabaseAdmin();
  const { data } = await sb.from('mensagens_padrao').select('texto').eq('chave', chaveFora(dia)).maybeSingle();
  try {
    return new Set((JSON.parse((data as any)?.texto ?? '[]') as string[]).map(sem));
  } catch {
    return new Set();
  }
}
export async function marcarForaDoResumo(postId: string, fora: boolean, dia = hojeEmSaoPaulo()): Promise<void> {
  const atual = await lerForaDoResumo(dia);
  if (fora) atual.add(sem(postId));
  else atual.delete(sem(postId));
  const sb = await supabaseAdmin();
  const { error } = await sb.from('mensagens_padrao').upsert({ chave: chaveFora(dia), texto: JSON.stringify([...atual]) });
  if (error) throw new Error(error.message);
}

/** Grupo da etapa na mensagem: aprovar, mandar materiais, mandar informações, o resto. */
export function grupoDaEtapa(etapa: string): string {
  if (/aprova/i.test(etapa)) return 'Pra aprovar';
  if (/materia|envio de conte|grava/i.test(etapa)) return 'Materiais pra enviar';
  if (/informa|direcionamento|briefing/i.test(etapa)) return 'Informações pra mandar';
  return 'Outras coisas com você';
}
const ORDEM_GRUPOS = ['Pra aprovar', 'Materiais pra enviar', 'Informações pra mandar', 'Outras coisas com você'];

function montarMensagem(apelido: string, posts: PostDoResumo[], _textos: Record<string, string>, hoje: string, modo: ModoResumo = 'sexta'): string {
  const linha = (p: PostDoResumo) => {
    const prazo = !p.prazo ? '' : p.prazo.slice(0, 10) < hoje ? `prazo era ${diaCurto(p.prazo.slice(0, 10))}` : p.prazo.slice(0, 10) === hoje ? 'prazo termina hoje' : `prazo até ${diaCurto(p.prazo.slice(0, 10))}`;
    const info = [prazo, p.abriu ? '' : 'você ainda não abriu'].filter(Boolean).join(' · ');
    return [`▸ ${p.titulo}`, info, `${env.app.url}/post/${p.postId}?tarefa=${p.tarefaId}`].filter(Boolean).join('\n');
  };
  const blocos = ORDEM_GRUPOS.map((g) => {
    const doGrupo = posts.filter((p) => grupoDaEtapa(p.etapa) === g);
    return doGrupo.length ? [`*${g}*`, ...doGrupo.map(linha)].join('\n\n') : '';
  }).filter(Boolean);
  // Copy da Luiza: resumo + empurrãozinho pro portal (educar o cliente a usar o portal).
  return [
    modo === 'segunda'
      ? `Oi, ${apelido}! Hoje é o último dia pra resolver o que está abaixo e a gente manter as datas de postagem.`
      : modo === 'pontual'
        ? `Oi, ${apelido}! Passando só porque esses posts estão perto do prazo.`
        : `Oi, ${apelido}! Antes do fim de semana, um resumo do que ainda está com você. Se der, aproveita o fim de semana pra resolver.`,
    ...blocos,
    `Os links de cada post estão aqui, mas você pode conferir tudo o que está aberto no portal:\n${env.app.url}`,
  ].join('\n\n');
}

export async function planejarResumo(): Promise<ResumoDoCliente[]> {
  const hoje = hojeEmSaoPaulo();
  const modo = modoDoResumo(hoje);
  const tarefas = await listarTarefasAbertasDeTodos();
  const porPost = new Map<string, (typeof tarefas)[number]>();
  for (const t of tarefas) {
    if (!t.pronto || !t.postId || !t.projetoId || !ehTarefaDoCliente(t.titulo)) continue;
    if (!porPost.has(t.postId)) porPost.set(t.postId, t);
  }
  const ids = [...porPost.keys()];
  const [envios, vistas, mudouEm, fora, projetos, textos] = await Promise.all([
    lerEnviosRecentesDosPosts(ids, 30),
    lerVisualizacoesDetalhe(ids).catch(() => ({}) as Record<string, string[]>),
    ultimaConclusaoPorPost(10).catch(() => ({}) as Record<string, string>),
    lerForaDoResumo(hoje).catch(() => new Set<string>()),
    listAllProjetos().catch(() => []),
    lerMensagensEditadas().catch(() => ({}) as Record<string, string>),
  ]);
  const nomeProjeto = new Map(projetos.map((p) => [sem(p.id), p.nome]));

  const porProjeto = new Map<string, PostDoResumo[]>();
  for (const [postId, t] of porPost) {
    const inicio = mudouEm[sem(postId)] ?? null;
    const daRodada = (q: string) => !inicio || Date.parse(q) >= Date.parse(inicio);
    const msgs = (envios[postId] ?? []).filter((m) => daRodada(m.enviadoEm));
    if (!msgs.length) continue; // cliente ainda não recebeu essa versão: não cobra
    const p: PostDoResumo = {
      postId,
      tarefaId: t.id,
      titulo: t.postTitulo || t.titulo,
      etapa: t.titulo,
      prazo: t.prazo ?? null,
      // "Ainda não abriu" só faz sentido pra aprovação.
      abriu: !/aprova/i.test(t.titulo) || (vistas[postId] ?? []).some(daRodada),
      fora: false,
    };
    const prazoDia = p.prazo?.slice(0, 10) ?? null;
    const postDia = ((t as any).postData ?? null)?.slice(0, 10) ?? null;
    const urgente = (!!prazoDia && prazoDia >= hoje && prazoDia <= somaDias(hoje, 1)) || (!!postDia && postDia >= hoje && postDia <= somaDias(hoje, 3));
    if (modo === 'nenhum') Object.assign(p, { fora: true, motivoFora: 'fim de semana' });
    else if (msgs.some((m) => diaSp(m.enviadoEm) === hoje)) Object.assign(p, { fora: true, motivoFora: 'já teve mensagem hoje' });
    else if (fora.has(sem(postId))) Object.assign(p, { fora: true, motivoFora: 'você tirou do resumo de hoje' });
    else if (modo === 'pontual' && !urgente) Object.assign(p, { fora: true, motivoFora: 'sem urgência: vai na sexta' });
    else if (modo === 'pontual' && msgs.some((m) => diaSp(m.enviadoEm) >= somaDias(hoje, -2))) Object.assign(p, { fora: true, motivoFora: 'já teve mensagem nos últimos 2 dias' });
    porProjeto.set(t.projetoId!, [...(porProjeto.get(t.projetoId!) ?? []), p]);
  }

  const out: ResumoDoCliente[] = [];
  for (const [projetoId, posts] of porProjeto) {
    posts.sort((a, b) => (a.prazo ?? '9999').localeCompare(b.prazo ?? '9999'));
    const grupos = await getGruposWhatsappDoProjeto(projetoId).catch(() => []);
    const grupo = grupos[0] ?? null;
    const nome = nomeCurtoDoProjeto(nomeProjeto.get(sem(projetoId)) ?? 'Projeto');
    const vao = posts.filter((p) => !p.fora);
    out.push({
      projetoId,
      projetoNome: nome,
      grupoId: grupo?.id ?? null,
      grupoNome: grupo?.nome ?? null,
      posts,
      mensagem: vao.length ? montarMensagem(grupo?.apelido?.trim() || nome, vao, textos, hoje, modo) : '',
    });
  }
  return out.sort((a, b) => a.projetoNome.localeCompare(b.projetoNome, 'pt-BR'));
}

export async function enviarResumos(): Promise<{ enviados: string[]; erros: string[] }> {
  const r = { enviados: [] as string[], erros: [] as string[] };
  if (!zapiConfigured()) return { ...r, erros: ['WhatsApp (Z-API) não configurado'] };
  for (const c of await planejarResumo()) {
    const vao = c.posts.filter((p) => !p.fora);
    if (!vao.length || !c.mensagem) continue;
    if (!c.grupoId) {
      r.erros.push(`${c.projetoNome}: sem grupo`);
      continue;
    }
    const e = await enviarMensagemTexto(c.grupoId, c.mensagem);
    if (!e.ok) {
      r.erros.push(`${c.projetoNome}: ${e.erro}`);
      continue;
    }
    await registrarEnvioAvulso({
      projetoId: c.projetoId,
      postId: null,
      postIds: vao.map((p) => p.postId),
      momento: 'resumo_tarde',
      situacao: 'resumo',
      texto: c.mensagem,
      grupoId: c.grupoId,
      messageId: e.messageId ?? null,
      email: 'resumo automatico',
    });
    r.enviados.push(`${c.projetoNome} (${vao.length})`);
  }
  return r;
}
