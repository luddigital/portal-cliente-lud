/**
 * Comunicado do que está em aberto: uma mensagem por cliente, no GRUPO, com tudo que ele
 * precisa resolver no portal (aprovar pauta e post, mandar materiais e informações…).
 *
 * Quando sai: segunda, quarta e sexta às 10h (São Paulo), automático. Antes disso a Luiza
 * revisa em Comunicação › Comunicados: tira post, edita o texto, pula o cliente ou manda na hora.
 *
 *  - Aprovação de post só entra depois que o cliente recebeu o post (mensagem depois da última mudança);
 *    materiais, informações e pauta entram sempre que estiverem com ele;
 *  - atrasado (prazo antes do dia do envio) fica de fora;
 *  - sai o post que já teve mensagem do portal hoje e o que a Luiza tirou na revisão;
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
export type ModoResumo = 'segunda' | 'quarta' | 'sexta' | 'nenhum';
/** Dias de envio: segunda, quarta e sexta. */
export function modoDoResumo(dia = hojeEmSaoPaulo()): ModoResumo {
  const d = new Date(`${dia}T12:00:00Z`).getUTCDay();
  return d === 1 ? 'segunda' : d === 3 ? 'quarta' : d === 5 ? 'sexta' : 'nenhum';
}
const somaDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** Dia do próximo comunicado: hoje se hoje é dia de envio e ainda não passou das 10h; senão o próximo seg/qua/sex. */
export function diaDoProximoEnvio(agora = new Date()): string {
  const hoje = hojeEmSaoPaulo();
  const hora = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hour12: false }).format(agora));
  if (modoDoResumo(hoje) !== 'nenhum' && hora < 10) return hoje;
  for (let n = 1; n <= 7; n++) if (modoDoResumo(somaDias(hoje, n)) !== 'nenhum') return somaDias(hoje, n);
  return hoje;
}
export const rotuloDoDia = (d: string) => diaCurto(d);

// Texto editado e clientes pulados no comunicado de um dia (mensagens_padrao, sem tabela nova).
const chaveTexto = (dia: string, projetoId: string) => `resumo_texto:${dia}:${sem(projetoId)}`;
const chavePular = (dia: string) => `resumo_pular:${dia}`;
async function lerChave(chave: string): Promise<string | null> {
  const sb = await supabaseAdmin();
  const { data } = await sb.from('mensagens_padrao').select('texto').eq('chave', chave).maybeSingle();
  return ((data as any)?.texto as string | undefined) ?? null;
}
async function gravarChave(chave: string, texto: string | null): Promise<void> {
  const sb = await supabaseAdmin();
  const { error } = texto === null ? await sb.from('mensagens_padrao').delete().eq('chave', chave) : await sb.from('mensagens_padrao').upsert({ chave, texto });
  if (error) throw new Error(error.message);
}
export async function salvarTextoDoComunicado(projetoId: string, texto: string | null, dia = diaDoProximoEnvio()): Promise<void> {
  await gravarChave(chaveTexto(dia, projetoId), texto && texto.trim() ? texto : null);
}
export async function lerPulados(dia = diaDoProximoEnvio()): Promise<Set<string>> {
  try {
    return new Set((JSON.parse((await lerChave(chavePular(dia))) ?? '[]') as string[]).map(sem));
  } catch {
    return new Set();
  }
}
export async function pularCliente(projetoId: string, pular: boolean, dia = diaDoProximoEnvio()): Promise<void> {
  const atual = await lerPulados(dia);
  if (pular) atual.add(sem(projetoId));
  else atual.delete(sem(projetoId));
  await gravarChave(chavePular(dia), JSON.stringify([...atual]));
}

export type ResumoDoCliente = {
  projetoId: string;
  projetoNome: string;
  grupoId: string | null;
  grupoNome: string | null;
  posts: PostDoResumo[];
  /** Mensagem que vai (a editada, se a Luiza editou). */
  mensagem: string;
  /** Mensagem montada automaticamente (pra voltar ao padrão). */
  mensagemPadrao: string;
  editada: boolean;
  pulado: boolean;
};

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
    const prazo = !p.prazo ? '' : p.prazo.slice(0, 10) < hoje ? `⚠️ atrasado desde ${diaCurto(p.prazo.slice(0, 10))}` : p.prazo.slice(0, 10) === hoje ? 'prazo termina hoje' : `prazo até ${diaCurto(p.prazo.slice(0, 10))}`;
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
      ? `Bom dia, ${apelido}! Começando a semana com o que está com você no portal pra gente manter as datas de postagem:`
      : modo === 'quarta'
        ? `Oi, ${apelido}! Passando pra lembrar o que ainda está com você no portal:`
        : `Oi, ${apelido}! Antes do fim de semana, um resumo do que ainda está com você no portal:`,
    ...blocos,
    `Os links de cada post estão aqui, mas você pode conferir tudo o que está aberto no portal:\n${env.app.url}`,
  ].join('\n\n');
}

export async function planejarResumo(dia = diaDoProximoEnvio()): Promise<ResumoDoCliente[]> {
  const hoje = hojeEmSaoPaulo();
  const modo = modoDoResumo(dia);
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
    lerForaDoResumo(dia).catch(() => new Set<string>()),
    listAllProjetos().catch(() => []),
    lerMensagensEditadas().catch(() => ({}) as Record<string, string>),
  ]);
  const nomeProjeto = new Map(projetos.map((p) => [sem(p.id), p.nome]));

  const porProjeto = new Map<string, PostDoResumo[]>();
  for (const [postId, t] of porPost) {
    const inicio = mudouEm[sem(postId)] ?? null;
    const daRodada = (q: string) => !inicio || Date.parse(q) >= Date.parse(inicio);
    const msgs = (envios[postId] ?? []).filter((m) => daRodada(m.enviadoEm));
    // Aprovação de post só depois que o cliente recebeu essa versão; o resto (pauta, materiais, informações) sempre.
    if (!msgs.length && /aprova[çc][ãa]o\s*\|\s*(post|arte)/i.test(t.titulo)) continue;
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
    // Atrasado não vai no comunicado (a Luiza resolve direto com o cliente ou muda a data).
    if (p.prazo && p.prazo.slice(0, 10) < dia) Object.assign(p, { fora: true, motivoFora: 'atrasado: fica de fora' });
    else if (dia === hoje && msgs.some((m) => diaSp(m.enviadoEm) === hoje)) Object.assign(p, { fora: true, motivoFora: 'já teve mensagem hoje' });
    else if (fora.has(sem(postId))) Object.assign(p, { fora: true, motivoFora: 'você tirou do resumo de hoje' });
    porProjeto.set(t.projetoId!, [...(porProjeto.get(t.projetoId!) ?? []), p]);
  }

  const pulados = await lerPulados(dia).catch(() => new Set<string>());
  const out: ResumoDoCliente[] = [];
  for (const [projetoId, posts] of porProjeto) {
    posts.sort((a, b) => (a.prazo ?? '9999').localeCompare(b.prazo ?? '9999'));
    const grupos = await getGruposWhatsappDoProjeto(projetoId).catch(() => []);
    const grupo = grupos[0] ?? null;
    const nome = nomeCurtoDoProjeto(nomeProjeto.get(sem(projetoId)) ?? 'Projeto');
    const vao = posts.filter((p) => !p.fora);
    const padrao = vao.length ? montarMensagem(grupo?.apelido?.trim() || nome, vao, textos, hoje, modo) : '';
    const editado = await lerChave(chaveTexto(dia, projetoId)).catch(() => null);
    out.push({
      projetoId,
      projetoNome: nome,
      grupoId: grupo?.id ?? null,
      grupoNome: grupo?.nome ?? null,
      posts,
      mensagem: editado ?? padrao,
      mensagemPadrao: padrao,
      editada: !!editado,
      pulado: pulados.has(sem(projetoId)),
    });
  }
  return out.sort((a, b) => a.projetoNome.localeCompare(b.projetoNome, 'pt-BR'));
}

export async function enviarResumos(soProjetoId?: string): Promise<{ enviados: string[]; erros: string[] }> {
  const r = { enviados: [] as string[], erros: [] as string[] };
  if (!zapiConfigured()) return { ...r, erros: ['WhatsApp (Z-API) não configurado'] };
  const hoje = hojeEmSaoPaulo();
  // Automático só em dia de envio; "mandar agora" (soProjetoId) usa o comunicado montado pra hoje.
  if (!soProjetoId && modoDoResumo(hoje) === 'nenhum') return r;
  const dia = soProjetoId ? diaDoProximoEnvio() : hoje;
  for (const c of await planejarResumo(dia)) {
    if (soProjetoId && sem(c.projetoId) !== sem(soProjetoId)) continue;
    if (!soProjetoId && c.pulado) continue;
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
