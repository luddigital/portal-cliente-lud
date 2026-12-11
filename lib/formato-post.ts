/**
 * Trocar o formato do post e o que precisamos do cliente, ajustando as tarefas.
 *
 * - Formato: relação "Formato" do post (Reels / Carrossel / Simples) + `conteudo_posts.formato`.
 * - "O que precisamos de você ": select do post.
 * - Precisa de material e o post não tem a etapa: cria "Materiais para Produção" e
 *   "Aprovação | Materiais para Produção" antes da Arte (copiando as ligações das mesmas
 *   tarefas do post mais recente do projeto) e empurra a Ordem da Arte em diante.
 * - Não precisa mais de material: as tarefas de material ainda abertas viram "Excluída".
 *
 * Grava pelo `notionCliente`: com o Notion desligado vai direto pra cópia do portal.
 */
import { notionCliente, invalidarCachesAposMudanca } from './notion';
import { supabaseAdmin } from './supabase';
import { prazoPelaRegua } from './espelho-escrita';
import { env } from './env';

export const FORMATOS = {
  Reels: '182d04d2-3b4a-80f2-955b-fde5c08dffae',
  Carrossel: '182d04d2-3b4a-805a-b410-ecd5b89e24ae',
  Simples: '182d04d2-3b4a-8040-af07-dae6684ffe1d',
} as const;
export type Formato = keyof typeof FORMATOS;
export const PRECISAMOS = ['Nada.', 'Informação', 'Produção Material', 'Informação & Produção de Material'] as const;
export type Precisamos = (typeof PRECISAMOS)[number];

const FORMATO_PORTAL: Record<Formato, string> = { Reels: 'Reel', Carrossel: 'Carrossel', Simples: 'Foto' };
const MATERIAIS = 'Materiais para Produção';
const APROV_MATERIAIS = 'Aprovação | Materiais para Produção';
const FECHADOS = ['Concluído', 'Cancelado', 'Reprovado', 'Excluída'];

const comTracos = (id: string) => {
  const s = id.replace(/-/g, '');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
};
const hojeSp = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const ordemDe = (pg: any) => Number(pg?.properties?.['Ordem']?.select?.name ?? 0);
const doisDig = (n: number) => String(n).padStart(2, '0');
const tituloDe = (pg: any) => ((pg?.properties?.['Tarefa']?.title ?? []) as any[]).map((r) => r.plain_text ?? r.text?.content ?? '').join('').trim();
const precisaMaterial = (p: string | null | undefined) => /material/i.test(p ?? '');

export type ResultadoFormato = { criadas: { id: string; titulo: string; prazo: string | null }[]; excluidas: string[]; ordensMovidas: number; reabertas: string[]; jaTinha?: boolean };

export async function ajustarFormatoEMateriais(
  postIdBruto: string,
  { formato, precisamos }: { formato?: Formato | null; precisamos?: Precisamos | null },
): Promise<ResultadoFormato> {
  const postId = comTracos(postIdBruto);
  const res: ResultadoFormato = { criadas: [], excluidas: [], ordensMovidas: 0, reabertas: [] };

  // 1) Propriedades do post.
  const props: Record<string, any> = {};
  if (formato) props['Formato'] = { relation: [{ id: FORMATOS[formato] }] };
  if (precisamos) props[env.notion.postProps.demanda] = { select: { name: precisamos } };
  if (Object.keys(props).length) await notionCliente.pages.update({ page_id: postId, properties: props } as any);

  const sb = await supabaseAdmin();
  if (formato) {
    await sb
      .from('conteudo_posts')
      .update({ formato: FORMATO_PORTAL[formato], atualizado_em: new Date().toISOString(), atualizado_por: 'portal' })
      .eq('id', `lud_${postId.replace(/-/g, '')}`);
  }

  // 2) Tarefas de material.
  if (precisamos) {
    const { data: linhas } = await sb.from('notion_espelho').select('id,pagina,status').eq('base', 'tarefas').eq('rel_post', postId).eq('arquivado', false);
    const tarefas = (linhas ?? []).map((l: any) => l.pagina).filter(Boolean);
    const de = (titulo: string) => tarefas.filter((t: any) => tituloDe(t) === titulo);

    if (precisaMaterial(precisamos)) {
      const vivas = de(MATERIAIS).filter((t: any) => !['Cancelado', 'Excluída'].includes(t.properties?.Status?.status?.name));
      const abertas = vivas.filter((t: any) => !FECHADOS.includes(t.properties?.Status?.status?.name));
      if (abertas.length) res.jaTinha = true;
      else if (vivas.length) {
        // Já teve material e foi concluído: precisa de material de novo → reabre as duas tarefas
        // (mesmo lugar na ordem, antes da Arte) com prazo novo pela régua.
        const { data: post } = await sb.from('notion_espelho').select('data_principal').eq('id', postId).maybeSingle();
        const D = String(post?.data_principal ?? '').slice(0, 10);
        const hoje = hojeSp();
        for (const t of [...vivas, ...de(APROV_MATERIAIS).filter((x: any) => !['Cancelado', 'Excluída'].includes(x.properties?.Status?.status?.name))]) {
          let prazo = D ? prazoPelaRegua(tituloDe(t), D) : null;
          if (prazo && prazo < hoje) prazo = hoje;
          await notionCliente.pages.update({
            page_id: t.id,
            properties: {
              [env.notion.taskProps.status]: { status: { name: 'Iniciar' } },
              ...(prazo ? { 'Data Entrega': { date: { start: prazo } }, 'Data Inicial': { date: { start: prazo } } } : {}),
            },
          } as any);
          res.reabertas.push(tituloDe(t));
        }
      } else {
        const arte = tarefas
          .filter((t: any) => tituloDe(t) === 'Arte' && t.properties?.['Ordem (1)']?.select?.name === '01')
          .sort((a: any, b: any) => ordemDe(a) - ordemDe(b))[0];
        if (!arte) throw new Error('Esse post ainda não tem a tarefa de Arte (a produção não foi iniciada).');
        const N = ordemDe(arte);

        // Modelo: as mesmas tarefas no post mais recente do projeto.
        const { data: post } = await sb.from('notion_espelho').select('rel_projeto,data_principal').eq('id', postId).maybeSingle();
        const modelo = async (titulo: string) => {
          const { data } = await sb
            .from('notion_espelho')
            .select('id')
            .eq('base', 'tarefas')
            .eq('rel_projeto', post?.rel_projeto)
            .eq('titulo', titulo)
            .eq('arquivado', false)
            .neq('rel_post', postId)
            .order('data_principal', { ascending: false })
            .limit(1);
          const id = data?.[0]?.id;
          return id ? ((await notionCliente.pages.retrieve({ page_id: id })) as any) : null;
        };
        const [mMat, mAprov] = await Promise.all([modelo(MATERIAIS), modelo(APROV_MATERIAIS)]);
        const modeloBase = mMat ?? arte;

        // Abre espaço: Arte e o que vem depois andam duas posições.
        for (const t of tarefas) {
          const o = ordemDe(t);
          if (o >= N && t.properties?.['Ordem']?.select) {
            await notionCliente.pages.update({ page_id: t.id, properties: { Ordem: { select: { name: doisDig(o + 2) } } } } as any);
            res.ordensMovidas++;
          }
        }

        const D = String(post?.data_principal ?? '').slice(0, 10);
        const hoje = hojeSp();
        const prazoDe = (titulo: string) => {
          let p = D ? prazoPelaRegua(titulo, D) : null;
          if (p && p < hoje) p = hoje;
          return p;
        };
        const maeArte = arte.properties?.['Mãe']?.relation?.[0]?.id ?? null;
        const criar = async (titulo: string, m: any, ordem: number, mae: string | null) => {
          const prazo = prazoDe(titulo);
          const p: Record<string, any> = {
            Tarefa: { title: [{ type: 'text', text: { content: titulo } }] },
            [env.notion.taskProps.status]: { status: { name: 'Iniciar' } },
            [env.notion.taskProps.post]: { relation: [{ id: postId }] },
            Ordem: { select: { name: doisDig(ordem) } },
            'Ordem (1)': { select: { name: '01' } },
            Mãe: { relation: mae ? [{ id: mae }] : [] },
            'Data Inicial': { date: prazo ? { start: prazo } : null },
            'Data Entrega': { date: prazo ? { start: prazo } : null },
          };
          // Ligações do projeto vêm da Arte deste post; entrega e pessoa, do modelo da etapa.
          for (const k of ['Projeto', 'Empresa', 'Serviço', 'Área', 'Time', 'CRM']) {
            const rel = arte.properties?.[k]?.relation;
            if (rel?.length) p[k] = { relation: rel.map((r: any) => ({ id: r.id })) };
          }
          const ent = m?.properties?.['Entregas']?.relation;
          if (ent?.length) p['Entregas'] = { relation: ent.map((r: any) => ({ id: r.id })) };
          const gente = m?.properties?.['Pessoa']?.people;
          if (gente?.length) p['Pessoa'] = { people: gente.map((u: any) => ({ id: u.id })) };
          const tipo = m?.properties?.['tipo original']?.select?.name;
          if (tipo) p['tipo original'] = { select: { name: tipo } };
          const pg: any = await notionCliente.pages.create({ parent: { database_id: (modeloBase.parent?.database_id ?? arte.parent?.database_id) }, properties: p } as any);
          res.criadas.push({ id: pg.id, titulo, prazo });
          return pg.id as string;
        };
        const idMat = await criar(MATERIAIS, mMat, N, maeArte);
        await criar(APROV_MATERIAIS, mAprov, N + 1, idMat);
      }
    } else {
      for (const t of [...de(MATERIAIS), ...de(APROV_MATERIAIS)]) {
        const st = t.properties?.Status?.status?.name;
        if (FECHADOS.includes(st)) continue;
        await notionCliente.pages.update({ page_id: t.id, properties: { [env.notion.taskProps.status]: { status: { name: 'Excluída' } } } } as any);
        res.excluidas.push(t.id);
      }
    }
  }

  try {
    invalidarCachesAposMudanca();
  } catch {}
  return res;
}
