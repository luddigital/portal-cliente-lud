import { NextResponse } from 'next/server';
import { revalidateTag, unstable_cache } from 'next/cache';
import { cookies } from 'next/headers';
import { getSession } from '@/lib/auth';
import { env } from '@/lib/env';
import { getProjetoColaborativoMap, lerSecoesDoPost, lerCopyDoPost, lerInfoDoPostEsteira, getHorarioDoProjeto, getPostComDetalhes, getProjetoNome, lerComentariosDoPost, listColaboradores, listarTarefasDoPost } from '@/lib/notion';
import { lerHistoricoComunicacao, supabaseAdmin } from '@/lib/supabase';
import { notasDoPost, tarefasClienteDoHistorico } from '@/lib/historico-post';
import { compararNoFluxo } from '@/lib/etapas-projeto';
import { extractDriveFileId, extractDriveFolderId, listFolderFiles, listarMateriaisDoPost } from '@/lib/drive';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Preview enxuto de um post pra renderizar num modal/popup rápido na página
 * de aprovações. Não é a página inteira — só o essencial pra decidir se
 * aprova direto ou precisa abrir a página completa.
 *
 * GET /api/post/[id]/preview → { titulo, legenda, formatoTipo, arquivos: [...] }
 */
export async function GET(
  _req: Request,
  { params }: { params: { id: string } },
): Promise<Response> {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'não autenticado' }, { status: 401 });

  const ehAdmin = env.auth.adminEmails.includes(session.email.trim().toLowerCase());
  // Equipe (admin e designers): vê qualquer post, como na página do post (Visão Lud.).
  if (ehAdmin || session.colaboradorId) {
    // Equipe: prévia guardada (o botão Atualizar recarrega todas). Quem acabou de mexer vê a versão nova.
    const v = Number(cookies().get('lud_post_mudou')?.value ?? 0);
    const aquecer = new URL(_req.url).searchParams.get('aquecer') === '1';
    const fresca = Date.now() - v < 120_000 && !aquecer;
    const dados: any = fresca ? await montarPrevia(params.id, true) : await previaGuardada(params.id);
    if (!dados) return NextResponse.json({ error: 'post não encontrado' }, { status: 404 });
    if (!fresca && !aquecer) {
      const arte = await arteFresca(params.id).catch(() => null);
      if (arte) dados.arquivos = arte;
    }
    return NextResponse.json(dados);
  }
  const post0 = await getPostComDetalhes(params.id);
  if (!post0) return NextResponse.json({ error: 'post não encontrado' }, { status: 404 });
  // Permissão: cliente só vê posts dos próprios projetos.
  if (!post0.projetoId || !session.projetoIds.includes(post0.projetoId)) {
    return NextResponse.json({ error: 'sem permissão' }, { status: 403 });
  }
  return NextResponse.json(await montarPrevia(params.id, false));
}

// Resolve arquivos (igual ao fluxo da página do post).
type Arquivo = {
  id: string;
  name: string;
  mimeType: string;
  webViewLink: string;
  criadoEm?: string | null;
};
async function arquivosDoLinkF (link: { name: string; url: string }): Promise<Arquivo[]> {
  const folderId = extractDriveFolderId(link.url);
  if (folderId) {
    try {
      const files = await listFolderFiles(folderId);
      return files
        .filter((f) => !f.isFolder)
        .map((f) => ({ id: f.id, name: f.name, mimeType: f.mimeType ?? '', webViewLink: f.webViewLink, criadoEm: f.criadoEm ?? null }));
    } catch {
      return []; // pula pasta com erro
    }
  }
  const fileId = extractDriveFileId(link.url);
  return fileId ? [{ id: fileId, name: link.name, mimeType: '', webViewLink: link.url }] : [];
}
const arquivosDoLink = arquivosDoLinkF;

/**
 * Arte sempre lida na hora (o resto da prévia fica guardado até 5 min): quando o designer troca
 * a capa ou um card no Drive, o popup já mostra o arquivo novo.
 */
async function arteFresca(id: string): Promise<Arquivo[] | null> {
  const post = await getPostComDetalhes(id).catch(() => null);
  if (!post) return null;
  return (await Promise.all(post.driveLinks.map(arquivosDoLink))).flat();
}

/** Prévia da equipe guardada por post: abre na hora; depois de 5 min se renova sozinha por trás. */
async function previaGuardada(id: string) {
  // Listas comuns a todos os posts lidas aqui fora (onde o cache funciona) e guardadas na memória:
  // lá dentro o Next ignora os outros caches.
  await Promise.all([getProjetoColaborativoMap().catch(() => null), listColaboradores().catch(() => null)]);
  const guardada = await unstable_cache(
    async () => {
      const p = await montarPrevia(id, true);
      return p ? { ...p, geradoEm: Date.now() } : null;
    },
    ['previa-post-v4', id],
    { revalidate: 300, tags: ['previas', `previa:${id.replace(/-/g, '')}`] },
  )();
  // A reserva do Next devolve a versão velha uma vez antes de renovar. Se ela tem mais de 5 min
  // (ex.: alguém concluiu a tarefa direto no Notion ontem), monta de novo agora: a etapa do post
  // não pode aparecer errada ("em alteração" quando a alteração já foi feita).
  if (guardada && Date.now() - guardada.geradoEm > 300_000) {
    revalidateTag(`previa:${id.replace(/-/g, '')}`);
    return montarPrevia(id, true);
  }
  return guardada;
}

async function montarPrevia(postId: string, ehAdmin: boolean) {
  const params = { id: postId };
  // Tarefas, equipe e comentários só precisam do id: saem junto com o post
  // (antes era tudo em fila, um depois do outro). Tarefas internas só pra admin.
  type Extras = [
    Awaited<ReturnType<typeof listarTarefasDoPost>>,
    Awaited<ReturnType<typeof listColaboradores>>,
    Awaited<ReturnType<typeof lerComentariosDoPost>>,
  ];
  const extrasP: Promise<Extras> = ehAdmin
    ? Promise.all([
        listarTarefasDoPost(params.id).catch(() => []),
        listColaboradores().catch(() => []),
        lerComentariosDoPost(params.id).catch(() => []),
      ])
    : Promise.resolve([[], [], []] as Extras);

  const post = await getPostComDetalhes(params.id);
  if (!post) return null;


  const historicoVazio = { visualizacoes: [], envios: [] };
  // Nome do projeto e horário saem junto (antes eram buscados só no fim, depois de tudo).
  const projetoP = post.projetoId
    ? Promise.all([getProjetoNome(post.projetoId).catch(() => null), getHorarioDoProjeto(post.projetoId).catch(() => null)])
    : Promise.resolve([null, null] as const);
  // Briefing e copy (só equipe): mesmos blocos da página completa, em versão curta no popup.
  const briefingP = ehAdmin
    ? Promise.all([lerInfoDoPostEsteira(params.id).catch(() => null), lerCopyDoPost(params.id).catch(() => null)])
    : Promise.resolve([null, null] as const);
  // Todas as seções da página do Notion (só equipe): o popup mostra tudo, sem "ver mais".
  const secoesP = ehAdmin ? lerSecoesDoPost(params.id).catch(() => []) : Promise.resolve([]);
  // Copy antes da última mudança (até 10 dias): o popup pinta de laranja o que mudou, igual à página da arte.
  const antesP: Promise<{ copy: string; legenda: string; quando: string } | null> = ehAdmin
    ? (async () => {
        const sb = await supabaseAdmin();
        const { data } = await sb
          .from('conteudo_posts_versoes')
          .select('roteiro,legenda,criado_em')
          .eq('post_id', 'lud_' + params.id.replace(/-/g, ''))
          .gte('criado_em', new Date(Date.now() - 10 * 86_400_000).toISOString())
          .order('criado_em', { ascending: false })
          .limit(1);
        const v = data?.[0];
        return v ? { copy: v.roteiro ?? '', legenda: v.legenda ?? '', quando: v.criado_em } : null;
      })().catch(() => null)
    : Promise.resolve(null);
  // Materiais do cliente (só equipe): pasta de materiais do post no Drive + links de material do post.
  const materiaisP: Promise<Arquivo[]> = ehAdmin
    ? Promise.all([
        listarMateriaisDoPost({ cliente: (post as any).projetoNome ?? '', postTitulo: post.titulo, dataPostagem: post.data })
          .then((fs) => fs.map((f: any) => ({ id: f.id, name: f.name, mimeType: f.mimeType ?? '', webViewLink: f.webViewLink, criadoEm: f.criadoEm ?? null })))
          .catch(() => [] as Arquivo[]),
        Promise.all((post.materiaisLinks ?? []).map(arquivosDoLink)).then((l) => l.flat()).catch(() => [] as Arquivo[]),
      ]).then(([a, b]) => [...a, ...b].filter((x, i, arr) => arr.findIndex((y) => y.id === x.id) === i))
    : Promise.resolve([]);
  const [listas, historico, [brutas, colaboradores, comentarios], [projetoNome, hora], [info, copy], secoes, materiais] = await Promise.all([
    Promise.all(post.driveLinks.map(arquivosDoLink)),
    ehAdmin ? lerHistoricoComunicacao(post.id).catch(() => historicoVazio) : Promise.resolve(historicoVazio),
    extrasP,
    projetoP,
    briefingP,
    secoesP,
    materiaisP,
  ]);
  const arquivos: Arquivo[] = listas.flat();
  // Histórico resumido do popup: mesma montagem da página do post.
  const equipe = new Set([
    ...env.auth.adminEmails,
    ...colaboradores.map((c) => (c.email ?? '').trim().toLowerCase()).filter(Boolean),
  ]);
  const notas = ehAdmin ? notasDoPost({ comentarios, equipe, tarefas: brutas, envios: historico.envios }) : [];
  const tarefasCliente = ehAdmin ? tarefasClienteDoHistorico(brutas) : [];
  const tarefas = brutas.map((t) => ({
    ...t,
    aberta: t.aberta && !t.finalizada,
    pessoa: t.pessoaNome,
  }));
  // Responsável (Notion user) → página do colaborador.
  const colaboradorPorPessoa: Record<string, string> = {};
  for (const c of colaboradores) if (c.pessoaUserId) colaboradorPorPessoa[c.pessoaUserId] = c.id;

  // Nome do projeto e horário de postagem (sempre de Brasília) pra prévia.
  return {
    titulo: post.titulo,
    projetoNome: projetoNome ?? undefined,
    hora,
    legenda: post.legenda ?? '',
    formatoTipo: post.formatoTipo,
    dataPostagem: post.data,
    demanda: ehAdmin ? post.demanda ?? null : undefined,
    formato:
      post.formato.map((f) => f.name).join(', ') ||
      ({ post: 'Carrossel', reels: 'Reels', story: 'Stories', desconhecido: '' } as const)[post.formatoTipo],
    // Etapa como no Notion: primeira tarefa aberta na Ordem ("Alteração | Arte");
    // sem tarefa aberta, a fórmula Status Geral ou o Status do post.
    // Post cancelado mostra "Cancelado" (não vai mais ser postado), sem olhar as etapas.
    status:
      (post.status === 'Cancelado' ? 'Cancelado' : null) ??
      tarefas.filter((t) => t.aberta).sort((a, b) => compararNoFluxo(a as any, b as any))[0]?.titulo ??
      post.statusGeral ??
      post.status,
    arquivos,
    materiais,
    tarefas,
    colaboradores: colaboradorPorPessoa,
    historico: ehAdmin ? historico : null,
    notas,
    tarefasCliente,
    ideia: info?.ideia ?? null,
    briefing: info?.briefing ?? null,
    roteiro: copy?.voice ?? null,
    cards: copy?.carrossel ?? null,
    secoes,
    antes: await antesP,
  };
}
