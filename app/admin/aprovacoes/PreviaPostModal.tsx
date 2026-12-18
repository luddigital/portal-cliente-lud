'use client';
import { CampoData } from '@/app/_ui/CampoData';
import { avisarPostMudou } from '../_ui/postMudou';
import { FormatoEditavel } from './FormatoEditavel';
import { ArrobaProjeto } from '../_ui/Avatares';
import { ComentariosLud } from '@/app/post/[id]/ComentariosLud';

import { useEffect, useRef, useState, useTransition } from 'react';
import { diffPalavras } from '@/lib/diffPalavras';
import { TrocarResponsavel } from '@/app/admin/_ui/TrocarResponsavel';
import { useRouter } from 'next/navigation';
import { compararNoFluxo } from '@/lib/etapas-projeto';
import type { TarefaDoPost } from '@/lib/notion';
import { TodasTarefasCard } from '@/app/post/[id]/PostSidebarLud';
import { ehTarefaDoCliente } from '@/lib/etapas-projeto';
import { BotaoLembreteWpp } from './BotaoLembreteWpp';
import { nomeCurtoDoProjeto } from '@/lib/rotas';
import { AvatarProjeto } from '@/app/admin/_ui/Avatares';
import type { EnvioHistorico, NotaHistorico, TarefaClienteHistorico } from '@/lib/historico-post';
import { CaixaProgramacao, ReguaCompacta } from '@/app/post/[id]/NovoLud';
import { horaCurta } from '@/app/post/[id]/horaCurta';
import { avisarConcluida } from '@/app/_ui/DesfazerConcluir';
import { emojiDoFormato } from '@/app/admin/esteira-copy/EsteiraNova';
import { AjustarCopyClaude } from '@/app/post/[id]/AjustarCopyClaude';
import { SolicitarAlteracao } from '@/app/post/[id]/SolicitarAlteracao';
import { semParametrosDePopup, trocarParametrosNaUrl, useEstadoNaUrl } from '@/lib/estado-na-url';

/** Quantos popups de prévia estão abertos agora (o PreviaDaUrl só reabre se for 0). */
let previasAbertas = 0;
export function haPreviaAberta() {
  return previasAbertas > 0;
}

type Arquivo = {
  id: string;
  name: string;
  mimeType: string;
  webViewLink: string;
  /** Quando chegou no Drive. */
  criadoEm?: string | null;
};
type Tarefa = TarefaDoPost & { pessoa: string | null };
type Preview = {
  titulo: string;
  projetoNome?: string;
  hora?: string | null;
  legenda: string;
  formatoTipo: string;
  dataPostagem: string | null;
  formato: string;
  /** "O que precisamos de você" (só equipe). */
  demanda?: string | null;
  status: string | null;
  arquivos: Arquivo[];
  /** Materiais do cliente: pasta de materiais do post no Drive + links de material (só equipe). */
  materiais?: Arquivo[];
  tarefas: Tarefa[];
  colaboradores?: Record<string, string>;
  /** Só pro admin: últimas atualizações do post. */
  historico?: { visualizacoes: { email: string; vistoEm: string }[]; envios: EnvioHistorico[] } | null;
  notas?: NotaHistorico[];
  tarefasCliente?: TarefaClienteHistorico[];
  ideia?: string | null;
  briefing?: string | null;
  roteiro?: string | null;
  cards?: string | null;
  /** Seções da página do Notion (ideia, briefing, referências, informações, materiais, voice over, roteiro…). */
  /** Copy antes da última mudança (até 10 dias): o que mudou aparece em laranja. */
  antes?: { copy: string; legenda: string; quando: string } | null;
  secoes?: { titulo: string; linhas: { tipo: 'p' | 'li' | 'ol' | 'arq'; texto: string; destaque?: boolean; negrito?: boolean; url?: string; arq?: 'imagem' | 'video' | 'audio' | 'link' | 'outro' }[] }[];
};

type Secao = NonNullable<Preview['secoes']>[number];
/** Linhas "Rótulo: valor" do Briefing do Post que viram etiquetas no topo do popup. */
const ROTULOS_TOPO: [RegExp, string][] = [
  [/^objetivo$/i, '🎯'],
  [/^funil$/i, '🔻'],
  [/^o que precisamos de voc[êe]$/i, '🎥'],
];
const separarRotulo = (t: string) => {
  const m = t.match(/^([^:]{2,40}):\s*(.*)$/);
  return m ? { rotulo: m[1].trim(), resto: m[2].trim() } : null;
};
const ehRotuloDoTopo = (t: string) => {
  const r = separarRotulo(t);
  return !!r && (/^formato$/i.test(r.rotulo) || ROTULOS_TOPO.some(([rx]) => rx.test(r.rotulo)));
};
function emojiDaSecao(t: string): string {
  if (/^arte$/i.test(t.trim())) return '🖼';
  if (/ideia/i.test(t)) return '💡';
  if (/briefing/i.test(t)) return '📋';
  if (/refer/i.test(t)) return '🔗';
  if (/informa/i.test(t)) return '❓';
  if (/materia/i.test(t)) return '🎥';
  if (/voice|voz|grava/i.test(t)) return '🎙️';
  if (/roteiro|take/i.test(t)) return '🎬';
  if (/card|carrossel|copy/i.test(t)) return '🗂️';
  return '📄';
}

/** Links do texto viram um link curto (só o site), em vez da URL inteira estourando o card. */
const RX_URL = /(https?:\/\/[^\s)]+)/g;
/** Linha que termina num link ("Link enviado pelo cliente: https://…"): rótulo + link. Linha com texto depois do link continua texto. */
function linkNoFim(texto: string): { rotulo: string; url: string; site: string } | null {
  const m = texto.trim().match(/^(.*?)(https?:\/\/\S+)$/);
  if (!m || /https?:\/\//.test(m[1])) return null;
  let site = m[2];
  try {
    site = new URL(m[2]).hostname.replace(/^www\./, '');
  } catch {}
  return { rotulo: m[1].replace(/[\s:→-]+$/, '').trim() || 'Link', url: m[2], site };
}

function comLinks(texto: string): React.ReactNode {
  if (!RX_URL.test(texto)) return texto;
  return texto.split(RX_URL).map((parte, k) => {
    if (!/^https?:\/\//.test(parte)) return parte.replace(/:\s*$/, ': ');
    let site = parte;
    try {
      site = new URL(parte).hostname.replace(/^www\./, '');
    } catch {}
    return (
      <a key={k} href={parte} target="_blank" rel="noreferrer" title={parte} className="font-semibold text-[#24466B] underline decoration-[#B9D3EC] underline-offset-2 hover:decoration-[#24466B]">
        {site} ↗
      </a>
    );
  });
}

/** Linhas que não entram na prévia: rótulos que já estão no topo, notas de atualização, subtítulo que repete a seção. */
function linhasVisiveis(s: Secao): Secao['linhas'] {
  return s.linhas.filter((l) => {
    if (/briefing do post/i.test(s.titulo) && ehRotuloDoTopo(l.texto)) return false;
    if (/^atualiza[çc][ãa]o\b/i.test(l.texto.trim())) return false;
    const t = l.texto.trim().replace(/:$/, '').toLowerCase();
    if (/briefing/i.test(s.titulo) && /^briefing (para|pra) (a )?equipe$/.test(t)) return false;
    return true;
  });
}

/** Seção do Notion sem moldura (a prévia é uma leitura só, separada por linhas finas). */
/** Data do post no topo do popup: clica e escolhe o dia novo (mantém o horário). */
function DataEditavel({ postId, data, aoSalvar }: { postId: string; data: string; aoSalvar: (nova: string) => void }) {
  const [editando, setEditando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState(false);
  async function salvar(dia: string) {
    if (!dia || dia === data.slice(0, 10)) return setEditando(false);
    const nova = `${dia}${data.slice(10)}`;
    setSalvando(true);
    setErro(false);
    try {
      const r = await fetch(`/api/pauta/${postId}/props`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: nova }) });
      if (!r.ok) throw new Error();
      aoSalvar(nova);
      setEditando(false);
    } catch {
      setErro(true);
    } finally {
      setSalvando(false);
    }
  }
  if (editando)
    return (
      <CampoData
        autoFocus
        disabled={salvando}
        defaultValue={data.slice(0, 10)}
        onBlur={(e) => !salvando && salvar(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') salvar(e.currentTarget.value);
          if (e.key === 'Escape') setEditando(false);
        }}
        className="rounded-[8px] border border-[#D6D6D9] bg-white px-1.5 py-0.5 text-[12.5px] font-semibold text-[#111113]"
      />
    );
  return (
    <button
      type="button"
      onClick={() => setEditando(true)}
      title="Mudar a data do post"
      className={`whitespace-nowrap rounded-[8px] px-1.5 py-0.5 text-[12.5px] font-semibold hover:bg-[#F4F4F5] hover:text-[#111113] ${erro ? 'text-[#B42318]' : 'text-[#636369]'}`}
    >
      📅 {dataPostagemTexto(data)}
      {erro && ' · não salvou'}
    </button>
  );
}

/** Título do post: clica pra editar, Enter salva, Esc cancela. */
function TituloEditavel({ postId, titulo, className, aoSalvar }: { postId: string; titulo: string; className: string; aoSalvar: (t: string) => void }) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState(titulo);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    if (!editando) setValor(titulo);
  }, [titulo, editando]);
  async function salvar() {
    const t = valor.trim();
    if (!t || t === titulo) return setEditando(false);
    setSalvando(true);
    try {
      const r = await fetch(`/api/admin/post/${postId}/texto`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ campo: 'titulo', texto: t }) });
      if (r.ok) aoSalvar(t);
    } finally {
      setSalvando(false);
      setEditando(false);
    }
  }
  if (editando)
    return (
      <input
        value={valor}
        autoFocus
        disabled={salvando}
        onChange={(e) => setValor(e.target.value)}
        onBlur={salvar}
        onKeyDown={(e) => {
          if (e.key === 'Enter') salvar();
          if (e.key === 'Escape') setEditando(false);
        }}
        className={`${className} min-w-[280px] rounded-[8px] border border-[#D6D6D9] bg-white px-2 py-0.5 outline-none focus:border-[#111113]`}
      />
    );
  return (
    <button type="button" onClick={() => setEditando(true)} title="Clique pra editar o título" className={`${className} rounded-[8px] px-1 -mx-1 text-left hover:bg-[#F4F4F5]`}>
      {titulo}
    </button>
  );
}
/** Qual campo da página é essa seção (pra editar pelo popup). */
function campoDaSecao(titulo: string): string | null {
  const t = titulo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  if (/^ideia do post/.test(t)) return 'ideia';
  if (/^por que acreditamos/.test(t)) return 'porque';
  if (/^briefing do post/.test(t)) return 'briefing';
  if (/^informacoes que/.test(t)) return 'info';
  if (/^materiais que/.test(t)) return 'mat';
  if (/^referencias/.test(t)) return 'refs';
  if (/^texto (para|pra) grava/.test(t)) return 'voice';
  if (/^legenda$/.test(t)) return 'legenda';
  if (/^(roteiro do reel|roteiro|copy para (o )?carrossel|copy do carrossel|copy)$/.test(t)) return 'copy';
  return null;
}
/** Texto da seção pra caixa de edição (listas viram "- item"). */
function textoDaSecao(s: Secao): string {
  let n = 0;
  return s.linhas
    .map((l) => {
      if (l.tipo === 'ol') return `${++n}. ${l.texto}`;
      n = 0;
      if (l.tipo === 'li') return `- ${l.texto}`;
      if (l.tipo === 'arq') return l.url ?? l.texto;
      return l.texto;
    })
    .join('\n');
}
/** Texto da seção antes da última mudança da copy (só Copy/Roteiro e Legenda). */
function antesDaSecao(titulo: string, antes: Preview['antes']): string | undefined {
  if (!antes) return undefined;
  const campo = campoDaSecao(titulo);
  if (campo === 'copy') return antes.copy || undefined;
  if (campo === 'legenda') return antes.legenda || undefined;
  return undefined;
}
const soEspaco = (t: string) => t.replace(/\s+/g, ' ').trim();
/** A linha é nova ou mudou em relação ao texto anterior? */
const linhaMudou = (antes: string | undefined, t: string) => !!antes && !!soEspaco(t) && !soEspaco(antes).includes(soEspaco(t));
/** Linha com o que mudou em laranja (igual à página da arte). */
function ComRealce({ antes, texto }: { antes?: string; texto: string }) {
  if (!linhaMudou(antes, texto)) return <>{comLinks(texto)}</>;
  return (
    <>
      {diffPalavras(antes!, texto).map((p, z) =>
        p.novo ? (
          <mark key={z} className="rounded-[3px] bg-[#FFC48A] px-[1px] text-inherit">
            {p.t}
          </mark>
        ) : (
          <span key={z}>{p.t}</span>
        ),
      )}
    </>
  );
}

/** Material do post pela Visão Lud.: subir arquivos (direto pro Drive, sem limite de tamanho da Vercel) ou colar um link. */
function AdicionarMaterial({ postId }: { postId: string }) {
  const [aberto, setAberto] = useState(false);
  const [link, setLink] = useState('');
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const chamar = async (corpo: object) => {
    const r = await fetch(`/api/admin/post/${postId}/material`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error ?? `Erro ${r.status}`);
    return j;
  };
  const avisar = (msg: string) => {
    setOk(msg);
    setAberto(false);
    setLink('');
    window.dispatchEvent(new CustomEvent('lud:dados-mudaram', { detail: { postId } }));
    avisarPostMudou(postId);
  };
  async function subir(arquivos: FileList | null) {
    if (!arquivos?.length) return;
    setErro(null);
    setOk(null);
    let pasta: string | null = null;
    try {
      const lista = Array.from(arquivos);
      for (let i = 0; i < lista.length; i++) {
        const f = lista[i];
        setProgresso(`Enviando ${i + 1} de ${lista.length}: ${f.name}`);
        const ini = await chamar({ acao: 'init', nome: f.name, mimeType: f.type, tamanho: f.size });
        pasta = ini.driveLink;
        const put = await fetch(ini.uploadUrl, { method: 'PUT', headers: { 'content-type': f.type || 'application/octet-stream' }, body: f });
        if (!put.ok) throw new Error(`O Drive recusou ${f.name} (${put.status}).`);
      }
      if (pasta) await chamar({ acao: 'registrar', link: pasta, arquivos: lista.length });
      avisar(`${lista.length} arquivo${lista.length > 1 ? 's' : ''} na pasta do post.`);
    } catch (e: any) {
      setErro(e?.message === 'Failed to fetch' || e?.message === 'Load failed' ? 'A conexão caiu no envio. Tente de novo.' : e?.message ?? 'Não consegui enviar.');
    } finally {
      setProgresso(null);
    }
  }
  async function salvarLink() {
    setErro(null);
    try {
      await chamar({ acao: 'registrar', link });
      avisar('Link salvo no post.');
    } catch (e: any) {
      setErro(e?.message ?? 'Não consegui salvar.');
    }
  }
  return (
    <div className="-mt-3 mb-5 flex flex-col gap-2">
      {!aberto ? (
        <button type="button" onClick={() => setAberto(true)} className="w-fit rounded-full border border-[#D6D6D9] bg-white px-3.5 py-1.5 text-[12.5px] font-semibold text-[#111113] hover:bg-[#F4F4F5]">
          + Adicionar material
        </button>
      ) : (
        <div className="flex flex-col gap-2 rounded-[12px] border border-[#E2E2E5] bg-[#FAFAFA] p-3">
          <label className={`w-fit cursor-pointer rounded-full bg-[#111113] px-3.5 py-1.5 text-[12.5px] font-bold text-white ${progresso ? 'pointer-events-none opacity-60' : ''}`}>
            {progresso ? 'Enviando…' : '↑ Escolher arquivos'}
            <input type="file" multiple className="hidden" onChange={(e) => subir(e.target.files)} />
          </label>
          {progresso && <span className="text-[12px] text-[#636369]">{progresso}</span>}
          <div className="flex gap-2">
            <input
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="ou cole um link (Drive, WeTransfer…)"
              className="min-w-0 flex-1 rounded-full border border-[#D6D6D9] bg-white px-3 py-1.5 text-[12.5px] outline-none focus:border-[#111113]"
            />
            <button type="button" disabled={!link.trim()} onClick={salvarLink} className="rounded-full border border-[#D6D6D9] bg-white px-3 py-1.5 text-[12.5px] font-semibold disabled:opacity-40">
              Salvar link
            </button>
            <button type="button" onClick={() => setAberto(false)} className="px-2 text-[12px] text-[#636369]">
              Fechar
            </button>
          </div>
        </div>
      )}
      {erro && <span className="text-[12px] text-[#B42318]">{erro}</span>}
      {ok && <span className="text-[12px] text-[#2E5520]">✓ {ok}</span>}
    </div>
  );
}

function SecaoPlana({ s, id, postId, antes }: { s: Secao; id: string; postId?: string; antes?: string }) {
  const campo = campoDaSecao(s.titulo);
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const ehMaterial = /^materia(l|is)$/.test(s.titulo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[:.]+$/, ''));
  if (!postId) return <SecaoPlanaLeitura s={s} id={id} antes={antes} />;
  async function salvar() {
    setSalvando(true);
    setErro(null);
    try {
      const r = await fetch(`/api/admin/post/${postId}/texto`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(campo ? { campo, texto } : { secao: s.titulo, texto }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error ?? 'Não consegui salvar.');
      setEditando(false);
      window.dispatchEvent(new CustomEvent('lud:dados-mudaram', { detail: { postId } }));
      avisarPostMudou(postId!);
    } catch (e: any) {
      setErro(e?.message ?? 'Não consegui salvar.');
    } finally {
      setSalvando(false);
    }
  }
  if (editando)
    return (
      <section id={id} className="flex scroll-mt-4 flex-col gap-2.5 border-t border-[#F0F0F2] py-6 first:border-0 first:pt-0">
        <TituloSecao titulo={s.titulo} />
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          autoFocus
          rows={Math.min(24, Math.max(5, texto.split('\n').length + 2))}
          className="w-full rounded-[12px] border border-[#D6D6D9] bg-white px-3.5 py-3 text-[13.5px] leading-[1.55] text-[#111113] outline-none focus:border-[#111113]"
        />
        <div className="flex items-center justify-end gap-2">
          {erro && <span className="mr-auto text-[12px] text-[#B42318]">{erro}</span>}
          <button type="button" onClick={() => setEditando(false)} className="rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold text-[#636369] hover:bg-[#F4F4F5]">
            Cancelar
          </button>
          <button type="button" disabled={salvando} onClick={salvar} className="rounded-full bg-[#111113] px-4 py-1.5 text-[12.5px] font-bold text-white disabled:opacity-50">
            {salvando ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </section>
    );
  return (
    <div className="group/sec relative">
      <button
        type="button"
        onClick={() => {
          setTexto(textoDaSecao(s));
          setEditando(true);
        }}
        className="absolute right-0 top-5 z-[1] rounded-full border border-[#E2E2E5] bg-white px-2.5 py-1 text-[11.5px] font-semibold text-[#636369] opacity-70 transition hover:bg-[#F4F4F5] hover:text-[#111113] hover:opacity-100 focus:opacity-100 group-hover/sec:opacity-100 group-first/sec:top-0"
      >
        ✎ Editar
      </button>
      <SecaoPlanaLeitura s={s} id={id} antes={antes} />
      {ehMaterial && <AdicionarMaterial postId={postId} />}
    </div>
  );
}
function SecaoPlanaLeitura({ s, id, antes }: { s: Secao; id: string; antes?: string }) {
  const linhas = linhasVisiveis(s);
  const mudou = !!antes && linhas.some((l) => l.tipo !== 'arq' && linhaMudou(antes, l.texto));
  if (!linhas.length)
    return (
      <section id={id} className="flex scroll-mt-4 flex-col gap-3 border-t border-[#F0F0F2] py-6 first:border-0 first:pt-0">
        <TituloSecao titulo={s.titulo} />
        <div className="rounded-[12px] border border-dashed border-[#E2E2E5] px-4 py-4 text-[13px] text-[#8A8A90]">Ainda não preenchido.</div>
      </section>
    );
  // Informações: cada pergunta num cartão numerado.
  if (/informa/i.test(s.titulo) && linhas.every((l) => l.tipo === 'li' || l.tipo === 'ol' || /\?$/.test(l.texto.trim()))) {
    return (
      <section id={id} className="flex scroll-mt-4 flex-col gap-3 border-t border-[#F0F0F2] py-6 first:border-0 first:pt-0">
        <TituloSecao titulo={s.titulo} />
        <div className="grid gap-2.5 sm:grid-cols-2">
          {linhas.map((l, k) => (
            <div key={k} className="flex gap-2.5 rounded-[12px] border border-[#EDEDEF] px-3 py-2.5">
              <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-[#F0F0F1] text-[11px] font-extrabold">{k + 1}</span>
              <span className="text-[13px] font-semibold leading-[1.45] text-[#111113]">{comLinks(l.texto)}</span>
            </div>
          ))}
        </div>
      </section>
    );
  }
  const blocos: React.ReactNode[] = [];
  for (let k = 0; k < linhas.length; k++) {
    const l = linhas[k];
    if (l.tipo === 'arq') {
      blocos.push(
        <a key={k} href={l.url} target="_blank" rel="noreferrer" className="inline-flex w-fit items-center gap-1.5 rounded-full border border-[#E2E2E5] px-2.5 py-1 text-[12.5px] font-semibold text-[#24466B] hover:bg-[#F4F4F5]">
          {l.arq === 'imagem' ? '🖼' : l.arq === 'video' ? '🎬' : l.arq === 'audio' ? '🎙' : l.arq === 'link' ? '🔗' : '📎'} <span className="max-w-[320px] truncate">{l.texto}</span> ↗
        </a>,
      );
      continue;
    }
    if (l.tipo === 'li' || l.tipo === 'ol') {
      const grupo = [l];
      while (k + 1 < linhas.length && linhas[k + 1].tipo === l.tipo) grupo.push(linhas[++k]);
      const Tag = l.tipo === 'ol' ? 'ol' : 'ul';
      blocos.push(
        <Tag key={k} className={`flex flex-col gap-1 pl-5 text-[13px] leading-[1.5] text-[#2C2C30] ${l.tipo === 'ol' ? 'list-decimal' : 'list-disc'}`}>
          {grupo.map((g, j) => (
            <li key={j}>
              <ComRealce antes={antes} texto={g.texto} />
            </li>
          ))}
        </Tag>,
      );
      continue;
    }
    if (l.destaque && !ehRoteiro(s.titulo)) {
      blocos.push(
        <p key={k} className="rounded-[8px] bg-[#FBEFF4] px-2.5 py-1.5 text-[12.5px] leading-[1.45] text-[#A8476B]">
          {comLinks(l.texto)}
        </p>,
      );
      continue;
    }
    const r = separarRotulo(l.texto);
    if ((l.negrito && !r?.resto) || (r && !r.resto)) {
      blocos.push(
        <span key={k} className="mt-1 text-[13px] font-extrabold text-[#111113]">
          <ComRealce antes={antes} texto={(r?.rotulo ?? l.texto).replace(/:$/, '')} />
        </span>,
      );
      continue;
    }
    // "Ideia do post:" dentro do Briefing repete o título da seção de cima: mostra só o texto.
    const repete = r && /ideia do post/i.test(r.rotulo) && !/ideia/i.test(s.titulo);
    blocos.push(
      <p key={k} className="text-[13.5px] leading-[1.55] text-[#2C2C30]">
        {r && r.rotulo.length <= 28 && !repete ? (
          <>
            <b className="font-bold text-[#111113]">{r.rotulo}:</b> <ComRealce antes={antes} texto={r.resto} />
          </>
        ) : (
          <ComRealce antes={antes} texto={repete ? r!.resto : l.texto} />
        )}
      </p>,
    );
  }
  return (
    <section id={id} className="flex min-w-0 scroll-mt-4 flex-col gap-2.5 break-words border-t border-[#F0F0F2] py-6 [overflow-wrap:anywhere] first:border-0 first:pt-0">
      <TituloSecao
        titulo={s.titulo}
        direita={mudou ? <span className="rounded-full bg-[#FFE0C2] px-2 py-px text-[10px] text-[#8A3B00]">MUDOU · em laranja</span> : undefined}
      />
      {blocos}
    </section>
  );
}
function TituloSecao({ titulo, direita }: { titulo: string; direita?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 text-[16px] font-extrabold tracking-[-0.01em] text-[#111113]">
      <span className="w-5 text-center">{emojiDaSecao(titulo)}</span>
      {titulo}
      {direita && <span className="text-[12px] font-bold">{direita}</span>}
    </div>
  );
}
/** Materiais: os arquivos que estão no Notion viram galeria; sem arquivo, aparece como não recebido. */
/** "hoje 17:06", "ontem 09:10", "21/11 14:02" (horário de São Paulo). */
function quandoCurto(iso: string): string {
  const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', ...o }).format(d);
  const d = new Date(iso);
  const dia = fmt(d, { year: 'numeric', month: '2-digit', day: '2-digit' });
  const hora = fmt(d, { hour: '2-digit', minute: '2-digit' });
  const hoje = fmt(new Date(), { year: 'numeric', month: '2-digit', day: '2-digit' });
  const ontem = fmt(new Date(Date.now() - 86_400_000), { year: 'numeric', month: '2-digit', day: '2-digit' });
  return dia === hoje ? `hoje ${hora}` : dia === ontem ? `ontem ${hora}` : `${dia.slice(0, 5)} ${hora}`;
}

/** Envios de arquivo do cliente: arquivos que chegaram com menos de 2h de diferença viram um envio só. */
function enviosDeArquivos(arquivos: Arquivo[]): { quando: string; arquivos: Arquivo[] }[] {
  const comData = arquivos.filter((a) => a.criadoEm).sort((a, b) => Date.parse(b.criadoEm!) - Date.parse(a.criadoEm!));
  const lotes: { quando: string; arquivos: Arquivo[] }[] = [];
  for (const a of comData) {
    const ult = lotes[lotes.length - 1];
    const ultimoDoLote = ult ? Date.parse(ult.arquivos[ult.arquivos.length - 1].criadoEm!) : 0;
    if (ult && ultimoDoLote - Date.parse(a.criadoEm!) < 2 * 3_600_000) ult.arquivos.push(a);
    else lotes.push({ quando: a.criadoEm!, arquivos: [a] });
  }
  const semData = arquivos.filter((a) => !a.criadoEm);
  if (semData.length) lotes.push({ quando: '', arquivos: semData });
  return lotes;
}

/** A última coisa que aconteceu no post (o que o Notion mostra lá embaixo nos comentários). */
function ultimoUpdate(p: Preview): { quando: string; texto: string } | null {
  const ev: { quando: string; texto: string }[] = [];
  const lote = enviosDeArquivos(p.materiais ?? []).find((l) => l.quando);
  if (lote) ev.push({ quando: lote.quando, texto: `Chegaram ${lote.arquivos.length} ${lote.arquivos.length === 1 ? 'arquivo' : 'arquivos'} de material` });
  for (const n of p.notas ?? []) if (n.quando) ev.push({ quando: n.quando, texto: n.titulo || 'Comentário' });
  for (const t of p.tarefas ?? []) if (t.finalizadaEm) ev.push({ quando: t.finalizadaEm, texto: `${t.titulo} concluída` });
  for (const e of p.historico?.envios ?? []) ev.push({ quando: e.enviadoEm, texto: 'Mensagem no grupo do cliente' });
  for (const v of p.historico?.visualizacoes ?? []) ev.push({ quando: v.vistoEm, texto: 'Cliente abriu o post' });
  const ok = ev.filter((e) => !Number.isNaN(Date.parse(e.quando)));
  return ok.sort((a, b) => Date.parse(b.quando) - Date.parse(a.quando))[0] ?? null;
}

/** Aprovação dos materiais: o que chegou, do envio mais novo pro mais antigo. */
function MateriaisParaAprovar({ arquivos }: { arquivos: Arquivo[] }) {
  const lotes = enviosDeArquivos(arquivos);
  return (
    <section className="flex flex-col gap-4 border-b border-[#F0F0F2] pb-6">
      <div className="flex items-baseline justify-between gap-3">
        <b className="text-[16px] font-bold tracking-[-0.01em] text-[#111113]">Materiais pra aprovar</b>
        <span className="text-[12.5px] text-[#636369]">{arquivos.length ? `${arquivos.length} ${arquivos.length === 1 ? 'arquivo' : 'arquivos'} · mais novo primeiro` : ''}</span>
      </div>
      {lotes.length === 0 && (
        <div className="rounded-[14px] border border-dashed border-[#D6D6D9] px-4 py-5 text-center text-[13px] text-[#636369]">Nenhum material chegou na pasta do post.</div>
      )}
      {lotes.map((l, k) => (
        <div key={k} className="flex flex-col gap-2.5">
          <span className="text-[13.5px] font-extrabold text-[#111113]">
            {l.quando ? `Enviado ${quandoCurto(l.quando)}` : 'Sem data'}
            <span className="ml-2 text-[12px] font-medium text-[#8A8A90]">{l.arquivos.length} {l.arquivos.length === 1 ? 'arquivo' : 'arquivos'}</span>
            {k === 0 && l.quando && <span className="ml-2 rounded-full bg-[#D8EDCF] px-2 py-0.5 text-[11px] font-extrabold text-[#2E5520]">mais recente</span>}
          </span>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {l.arquivos.map((a) => {
              const t = tipoArquivo(a.mimeType, a.name);
              return (
                <a key={a.id} href={a.webViewLink} target="_blank" rel="noreferrer" title={a.name} className="overflow-hidden rounded-[12px] border border-[#EDEDEF] bg-white hover:border-[#B4B4B9]">
                  <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-[#F4F4F5] text-[24px]">
                    {t === 'imagem' ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={`/api/drive/preview/${a.id}`} alt="" className="h-full w-full object-cover" />
                    ) : t === 'video' ? (
                      <video src={`/api/drive/preview/${a.id}`} preload="metadata" muted className="h-full w-full object-cover" />
                    ) : t === 'audio' ? (
                      '🎙'
                    ) : (
                      '📎'
                    )}
                    {t === 'video' && <span className="absolute flex h-8 w-8 items-center justify-center rounded-full bg-[#111113]/70 text-[12px] text-white">▶</span>}
                  </div>
                  <div className="truncate px-2.5 py-2 text-[12px] font-semibold text-[#111113]">{a.name}</div>
                </a>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}

function SecaoMateriais({ s, id, tarefaId, drive, idsDoPost = [] }: { s: Secao; id: string; tarefaId: string | null; drive: Arquivo[]; idsDoPost?: string[] }) {
  // Arquivos do Drive (pasta de materiais) + arquivos colados na seção do Notion: tudo vira item da galeria.
  const arquivos = [
    ...drive.map((a) => {
      const t = tipoArquivo(a.mimeType, a.name);
      return { tipo: 'arq' as const, texto: a.name, url: a.webViewLink, arq: (t === 'imagem' ? 'imagem' : t === 'video' ? 'video' : t === 'audio' ? 'audio' : 'outro') as 'imagem' | 'video' | 'audio' | 'outro', thumb: t === 'imagem' ? `/api/drive/preview/${a.id}` : null, driveId: a.id };
    }),
    ...s.linhas.filter((l) => l.tipo === 'arq' && l.url).map((l) => ({ ...l, thumb: l.arq === 'imagem' ? l.url! : null, driveId: null as string | null })),
  ];
  const arquivosVazios = !s.linhas.some((l) => l.tipo === 'arq') && drive.length === 0;
  // Com arquivo na galeria, o aviso "já enviado" não precisa aparecer.
  const textosTodos = linhasVisiveis(s).filter((l) => l.tipo !== 'arq' && (arquivosVazios || !/j[áa] envi|aba post/i.test(l.texto)));
  // "Link enviado pelo cliente: https://…" (link no fim da linha) vira um quadradinho de link na galeria.
  const links = textosTodos.map((l) => linkNoFim(l.texto));
  const textos = textosTodos.filter((_, k) => !links[k]);
  // Link pro mesmo arquivo que já é a arte/vídeo do post não vira material.
  const quadrosDeLink = links.filter((x): x is NonNullable<typeof x> => !!x && !idsDoPost.includes(x.url.match(/\/d\/([\w-]+)/)?.[1] ?? ''));
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function anexar(files: FileList | null) {
    if (!files?.length || !tarefaId) return;
    setEnviando(true);
    setMsg(null);
    try {
      const fd = new FormData();
      Array.from(files).forEach((f) => fd.append('arquivos', f));
      const r = await fetch(`/api/admin/tarefas/${tarefaId}/anexar`, { method: 'POST', body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Erro ${r.status}`);
      setMsg(`${files.length} ${files.length === 1 ? 'arquivo enviado' : 'arquivos enviados'} pro Drive`);
    } catch (e: any) {
      setMsg(e?.message ?? 'Não consegui enviar.');
    } finally {
      setEnviando(false);
    }
  }
  const icone = (a: string | undefined) => (a === 'video' ? '🎬' : a === 'audio' ? '🎙' : a === 'link' ? '🔗' : '📎');
  return (
    <section id={id} className="flex scroll-mt-4 flex-col gap-3 border-t border-[#F0F0F2] py-6 first:border-0 first:pt-0">
      <TituloSecao
        titulo={s.titulo}
        direita={
          arquivos.length + quadrosDeLink.length ? (
            <span className="rounded-full bg-[#D8EDCF] px-2 py-0.5 text-[#2E5520]">{arquivos.length + quadrosDeLink.length} {arquivos.length + quadrosDeLink.length === 1 ? 'recebido' : 'recebidos'}</span>
          ) : textos.length ? null : (
            <span className="rounded-full bg-[#FBE3E0] px-2 py-0.5 text-[#B42318]">nada recebido ainda</span>
          )
        }
      />
      {textos.map((l, k) => (
        <p key={k} className="text-[13.5px] leading-[1.55] text-[#2C2C30]">
          {comLinks(l.texto)}
        </p>
      ))}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {quadrosDeLink.map((l, k) => (
          <a key={`link-${k}`} href={l.url} target="_blank" rel="noreferrer" title={l.url} className="group flex flex-col overflow-hidden rounded-[12px] border border-[#D5E3F0] bg-white hover:border-[#24466B]">
            <div className="flex aspect-[4/3] flex-col items-center justify-center gap-1.5 bg-[#F1F6FB] px-2 text-center">
              <span className="text-[24px]">🔗</span>
              <span className="max-w-full truncate text-[12.5px] font-bold text-[#24466B] underline decoration-[#B9D3EC] underline-offset-2 group-hover:decoration-[#24466B]">{l.site} ↗</span>
            </div>
            <div className="truncate px-2.5 py-2 text-[12px] font-semibold text-[#111113]">{l.rotulo}</div>
          </a>
        ))}
        {arquivos.map((l, k) => (
          <a key={k} href={l.url} target="_blank" rel="noreferrer" title={l.texto} className="group overflow-hidden rounded-[12px] border border-[#EDEDEF] bg-white hover:border-[#B4B4B9]">
            <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-[#F4F4F5] text-[24px]">
              {l.thumb ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={l.thumb} alt="" className="h-full w-full object-cover" />
              ) : l.arq === 'video' ? (
                <video src={l.driveId ? `/api/drive/preview/${l.driveId}` : l.url} preload="metadata" muted className="h-full w-full object-cover" />
              ) : (
                icone(l.arq)
              )}
              {l.arq === 'video' && <span className="absolute flex h-8 w-8 items-center justify-center rounded-full bg-[#111113]/70 text-[12px] text-white">▶</span>}
            </div>
            <div className="truncate px-2.5 py-2 text-[12px] font-semibold text-[#111113]">{l.texto}</div>
          </a>
        ))}
        {tarefaId && (
          <label className="flex cursor-pointer flex-col overflow-hidden rounded-[12px] border-[1.5px] border-dashed border-[#B9B9BE] bg-[#FAFAFB] hover:bg-[#F4F4F5]">
            <input type="file" multiple className="hidden" onChange={(e) => anexar(e.target.files)} disabled={enviando} />
            <span className="flex aspect-[4/3] items-center justify-center">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#111113] text-[20px] font-bold text-white">{enviando ? '…' : '+'}</span>
            </span>
            <span className="px-2.5 pt-2 text-[12.5px] font-bold text-[#111113]">Adicionar material</span>
            <span className="px-2.5 pb-2.5 text-[11.5px] text-[#8A8A90]">{msg ?? 'vai pro Drive do post'}</span>
          </label>
        )}
      </div>
    </section>
  );
}

/** Ordem fixa do índice: ideia, briefing, referências, roteiro (copy/cards/voice), materiais; o resto depois. */
function pesoDaSecao(t: string): number {
  if (/ideia/i.test(t)) return 0;
  if (/briefing/i.test(t)) return 1;
  if (/refer/i.test(t)) return 2;
  if (/roteiro|copy|card|carrossel|voice|take|grava/i.test(t)) return 3;
  if (/materia/i.test(t)) return 4;
  if (/informa/i.test(t)) return 5;
  return 6;
}
const ehRoteiro = (t: string) => pesoDaSecao(t) === 3;

/** Etapas de materiais: Materiais (o que chegou) → o que pedimos → texto do voice over → informações → o resto. */
function pesoNaEtapaDeMateriais(t: string): number {
  if (/^materiais$/i.test(t.trim())) return 0;
  if (/materia.*precisa/i.test(t)) return 1;
  if (/voice|grava/i.test(t)) return 2;
  if (/informa/i.test(t)) return 3;
  return 10 + pesoDaSecao(t);
}

/** Atividade do post, do mais novo pro mais antigo: etapas concluídas, envios do cliente, mensagens no grupo e aberturas. */
function AtividadeDoPost({ preview }: { preview: Preview }) {
  type Ev = { quando: string; quem: 'Cliente' | 'Equipe'; texto: string; detalhe?: string };
  const ev: Ev[] = [];
  for (const t of preview.tarefas ?? []) if (t.finalizadaEm) ev.push({ quando: t.finalizadaEm, quem: ehTarefaDoCliente(t.titulo) ? 'Cliente' : 'Equipe', texto: `${t.titulo} concluída` });
  for (const n of preview.notas ?? []) {
    if (TIPOS_COMENTARIO.has(n.tipo) || n.tipo === 'interna' || !n.quando) continue;
    ev.push({ quando: n.quando, quem: n.tipo.startsWith('cliente') ? 'Cliente' : 'Equipe', texto: (n.titulo || 'Atualização').replace(/^cliente\s+(\S)/i, (_, c: string) => c.toUpperCase()), detalhe: n.corpo || undefined });
  }
  for (const e of preview.historico?.envios ?? []) ev.push({ quando: e.enviadoEm, quem: 'Equipe', texto: 'Mensagem no grupo do cliente' });
  const vistas = (preview.historico?.visualizacoes ?? []).map((v) => v.vistoEm).filter((q) => !Number.isNaN(Date.parse(q))).sort().reverse();
  if (vistas.length) ev.push({ quando: vistas[0], quem: 'Cliente', texto: vistas.length === 1 ? 'Abriu o post' : `Abriu o post (${vistas.length}x, última aqui)` });
  const lista = ev.filter((e) => !Number.isNaN(Date.parse(e.quando))).sort((a, b) => Date.parse(b.quando) - Date.parse(a.quando));
  return (
    <section className="rounded-[18px] border border-[#E9E9EB] p-4">
      <div className="mb-2 flex items-baseline justify-between">
        <b className="text-[14px]">Atividade</b>
        <span className="text-[12px] text-[#636369]">Mais novo em cima</span>
      </div>
      {lista.length === 0 ? (
        <p className="text-[13px] text-[#636369]">Nada por aqui ainda.</p>
      ) : (
        <ul className="flex flex-col">
          {lista.map((e, k) => (
            <li key={k} className="grid grid-cols-[96px_10px_minmax(0,1fr)] gap-3 border-t border-[#F4F4F5] py-2.5 first:border-t-0">
              <span className="text-[12px] font-bold text-[#636369]">{quandoCurto(e.quando)}</span>
              <span className={`mt-[5px] h-2.5 w-2.5 rounded-full ${e.quem === 'Cliente' ? 'bg-[var(--cal-agendado)]' : 'bg-[#B4B4B9]'}`} />
              <div className="min-w-0">
                <div className="text-[13px] text-[#111113]">
                  <b>{e.quem}</b> · {e.texto}
                </div>
                {e.detalhe && <p className="mt-1.5 whitespace-pre-line rounded-[12px] bg-[#F4F4F5] px-3 py-2 text-[12.5px] leading-[1.5] text-[#2C2C30]">{comLinks(e.detalhe)}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Campo pra colar o link do Drive da arte/vídeo (vai pro "Link do Google Drive" do post no Notion). */
function CampoLinkDrive({ postId, aoSalvar, temArte }: { postId: string; aoSalvar: () => void; temArte: boolean }) {
  const [aberto, setAberto] = useState(!temArte);
  const [url, setUrl] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  async function salvar() {
    setSalvando(true);
    setErro(null);
    try {
      const r = await fetch(`/api/admin/post/${postId}/link-drive`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Erro ${r.status}`);
      setUrl('');
      setAberto(false);
      aoSalvar();
    } catch (e: any) {
      setErro(e?.message ?? 'Não consegui salvar.');
    } finally {
      setSalvando(false);
    }
  }
  if (!aberto)
    return (
      <button type="button" onClick={() => setAberto(true)} className="inline-flex items-center justify-center gap-1.5 rounded-[12px] border border-dashed border-[#B9B9BE] bg-white px-3 py-2 text-[12.5px] font-bold text-[#46464B] hover:bg-[#F4F4F5]">
        🔗 Adicionar link do Drive
      </button>
    );
  return (
    <div className="flex flex-col gap-2 rounded-[14px] border border-[#E9E9EB] bg-white p-3">
      <span className="text-[12.5px] font-bold text-[#111113]">🔗 Link do Drive da arte</span>
      <div className="flex gap-1.5">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && url.trim() && salvar()}
          placeholder="https://drive.google.com/…"
          className="min-w-0 flex-1 rounded-[10px] border border-[#E2E2E5] px-2.5 py-1.5 text-[12.5px] outline-none focus:border-[#111113]"
          disabled={salvando}
        />
        <button type="button" onClick={salvar} disabled={!url.trim() || salvando} className="rounded-[10px] bg-[#111113] px-3 text-[12px] font-extrabold text-white disabled:opacity-40">
          {salvando ? '…' : 'Salvar'}
        </button>
      </div>
      {erro && <span className="text-[11.5px] text-[#B42318]">{erro}</span>}
      <span className="text-[11px] text-[#8A8A90]">Fica no campo "Link do Google Drive" do post no Notion.</span>
    </div>
  );
}

/** Lê o "Briefing do Post": objetivo, funil e o que precisamos do cliente (vão pro topo). */
function categoriasDoBriefing(secoes: Secao[]) {
  const b = secoes.find((x) => /briefing do post/i.test(x.titulo));
  const valor = (rx: RegExp) => {
    const l = b?.linhas.find((x) => {
      const r = separarRotulo(x.texto);
      return r && rx.test(r.rotulo) && r.resto;
    });
    return l ? separarRotulo(l.texto)!.resto : null;
  };
  const curto = (t: string | null) => (t ? t.replace(/\s*\(.*\)\s*$/, '').trim() : null);
  const funil = curto(valor(/^funil$/i))?.split(/[,;·]/)[0].trim() ?? null;
  const prec = valor(/^o que precisamos de voc[êe]$/i);
  // "Nada" / "nenhum" não é pedido: não mostra.
  return { objetivo: curto(valor(/^objetivo$/i)), funil, precisamos: prec && !/^(nada|nenhum|n[ãa]o precisa)/i.test(prec.trim()) ? prec : null };
}
/** "Informações + materiais" → "Info + material" (o texto inteiro fica no title). */
const precisamosCurto = (t: string) =>
  t
    .replace(/informa[çc](ões|ão)/gi, 'Info')
    .replace(/materiais/gi, 'material')
    .replace(/\s*\(.*\)\s*$/, '')
    .trim()
    .slice(0, 28);

const DIA_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/** Cores do status iguais às do calendário da Hoje. */
function corDoStatus(texto: string): [string, string] {
  const t = texto.toLowerCase();
  if (/cancelad/.test(t)) return ['#E9E9EB', '#4A4A52'];
  if (/postad|publicad|conclu/.test(t)) return ['#D8EDCF', '#2E5520'];
  if (/altera/.test(t)) return ['#F6CFCB', '#7E211C'];
  if (/aprova/.test(t)) return ['#F2D0EA', '#6A2B5F'];
  if (/programar/.test(t)) return ['#F5CBA7', '#6E2E0A'];
  if (/programa|agenda|conferir/.test(t)) return ['#D3E2F3', '#24466B'];
  if (/material|envio|informa|direcionamento/.test(t)) return ['#F8D5E5', '#7A1F4C'];
  return ['#E2DDFA', '#3D3478'];
}

function dataPostagemTexto(iso: string): string {
  const [, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}


function prazoCurto(iso: string | null): { texto: string; atrasada: boolean } {
  if (!iso) return { texto: 'sem prazo', atrasada: false };
  const [y, m, d] = iso.split('T')[0].split('-').map(Number);
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const dias = Math.round((new Date(y, m - 1, d).getTime() - hoje.getTime()) / 86_400_000);
  const data = `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
  if (dias === 0) return { texto: `${data} · hoje`, atrasada: false };
  if (dias === 1) return { texto: `${data} · amanhã`, atrasada: false };
  if (dias < 0) return { texto: data, atrasada: true };
  return { texto: data, atrasada: false };
}

function TarefasResumo({ tarefas: iniciais }: { tarefas: Tarefa[] }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [tarefas, setTarefas] = useState(iniciais);
  // Concluídas aqui no popup: guardam o status anterior pro "desfazer".
  const [agora, setAgora] = useState<Record<string, string | null>>({});
  const [salvando, setSalvando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  // Marca que houve alteração — o refresh da página de trás acontece no
  // CLEANUP (quando o modal fecha). Se fizesse startTransition(() => router.refresh()) no concluir,
  // o Suspense pai poderia remontar e fechar o modal no meio do fluxo.
  const houveMutacao = useRef(false);

  useEffect(() => setTarefas(iniciais), [iniciais]);

  useEffect(() => {
    return () => {
      // startTransition evita o Suspense pai disparar fallback (tela branca):
      // o UI atual fica visível enquanto o novo payload chega em background.
      if (houveMutacao.current) startTransition(() => router.refresh());
    };
  }, [router]);

  if (tarefas.length === 0) return null;
  const abertas = tarefas
    .filter((t) => t.aberta || t.tarefaId in agora)
    .sort((a, b) => compararNoFluxo(a as any, b as any));
  const concluidas = tarefas.filter((t) => !t.aberta).length;
  const pct = Math.round((concluidas / tarefas.length) * 100);
  const visiveis = abertas.slice(0, 6);

  async function concluir(t: Tarefa) {
    setSalvando(t.tarefaId);
    setErro(null);
    try {
      const res = await fetch(`/api/tarefas/${t.tarefaId}/concluir`, { method: 'POST' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `Erro ${res.status}`);
      setTarefas((ts) => ts.map((x) => (x.tarefaId === t.tarefaId ? { ...x, aberta: false } : x)));
      avisarConcluida(t.tarefaId, t.titulo);
      setAgora((a) => ({ ...a, [t.tarefaId]: t.status }));
      // router.refresh() foi movido pro cleanup — a página de trás atualiza
      // quando o modal fecha, pra não desmontar o modal no meio do fluxo.
      houveMutacao.current = true;
    } catch (e: any) {
      setErro(e?.message ?? 'Não consegui concluir.');
    } finally {
      setSalvando(null);
    }
  }

  async function desfazer(t: Tarefa) {
    setSalvando(t.tarefaId);
    setErro(null);
    try {
      const res = await fetch(`/api/tarefas/${t.tarefaId}/reabrir`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: agora[t.tarefaId] }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `Erro ${res.status}`);
      setTarefas((ts) => ts.map((x) => (x.tarefaId === t.tarefaId ? { ...x, aberta: true } : x)));
      houveMutacao.current = true; // refresh roda quando o modal fecha
      setAgora((a) => {
        const n = { ...a };
        delete n[t.tarefaId];
        return n;
      });
    } catch (e: any) {
      setErro(e?.message ?? 'Não consegui desfazer.');
    } finally {
      setSalvando(null);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between">
        <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-t3">Tarefas</div>
        <span className="font-mono text-[10.5px] text-t3">
          {concluidas}/{tarefas.length}
        </span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-bgSoft">
        <div className="h-full rounded-full bg-ink transition-all" style={{ width: `${pct}%` }} />
      </div>
      {visiveis.length > 0 ? (
        <ul className="space-y-0.5">
          {visiveis.map((t) => {
            const p = prazoCurto(t.prazo);
            const feita = !t.aberta;
            const ocupada = salvando === t.tarefaId;
            return (
              <li key={t.tarefaId} className="flex items-baseline gap-2 text-[12px]">
                <button
                  type="button"
                  onClick={() => (feita ? desfazer(t) : concluir(t))}
                  disabled={ocupada}
                  title={feita ? 'Desfazer' : 'Concluir tarefa'}
                  aria-label={feita ? `Desfazer conclusão de ${t.titulo}` : `Concluir ${t.titulo}`}
                  className={`group shrink-0 leading-none transition ${feita ? 'text-ink' : 'text-t3 hover:text-ink'} disabled:opacity-40`}
                >
                  {ocupada ? '…' : feita ? '✓' : (
                    <>
                      <span className="group-hover:hidden">○</span>
                      <span className="hidden group-hover:inline">✓</span>
                    </>
                  )}
                </button>
                <span
                  className={`min-w-0 flex-1 truncate ${feita ? 'text-t3 line-through' : 'text-ink'}`}
                  title={t.titulo}
                >
                  {t.titulo}
                </span>
                {feita ? (
                  <button
                    type="button"
                    onClick={() => desfazer(t)}
                    disabled={ocupada}
                    className="shrink-0 text-[11px] text-t3 underline hover:text-ink"
                  >
                    desfazer
                  </button>
                ) : (
                  <>
                    <TrocarResponsavel tarefaId={t.tarefaId} nome={t.pessoa ?? null} className="shrink-0">
                      {t.pessoa ? <span className="shrink-0 text-[11px] text-t3">{t.pessoa.split(' ')[0]}</span> : undefined}
                    </TrocarResponsavel>
                    <span
                      className={`shrink-0 font-mono text-[10.5px] ${
                        p.atrasada ? 'font-semibold text-[var(--prazo-atrasado)]' : 'text-t2'
                      }`}
                    >
                      {p.atrasada ? `atrasada · ${p.texto}` : p.texto}
                    </span>
                  </>
                )}
              </li>
            );
          })}
          {abertas.length > visiveis.length && (
            <li className="text-[11px] text-t3">+{abertas.length - visiveis.length} em aberto</li>
          )}
        </ul>
      ) : (
        <p className="text-[12px] text-t2">Tudo concluído ✓</p>
      )}
      {erro && <p className="text-[11px] font-semibold text-ink">{erro}</p>}
      {concluidas > 0 && visiveis.length > 0 && (
        <p className="text-[11px] text-t3">
          ✓ {concluidas} {concluidas === 1 ? 'concluída' : 'concluídas'}
        </p>
      )}
    </div>
  );
}

function tipoArquivo(mime: string, nome: string): 'imagem' | 'video' | 'audio' | 'outro' {
  const m = mime.toLowerCase();
  const n = nome.toLowerCase();
  if (m.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic|heif|avif)$/i.test(n)) return 'imagem';
  if (m.startsWith('video/') || /\.(mp4|mov|webm|m4v|avi|mkv)$/i.test(n)) return 'video';
  if (m.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|aac|flac)$/i.test(n)) return 'audio';
  return 'outro';
}

function hojeSP(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
function somaDiasIso(iso: string, n: number): string {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "hoje, qua 21/10" / "amanhã, qui 22/10" / "seg 20/10". */
function prazoLongo(iso: string, hoje: string): string {
  const d = iso.slice(0, 10);
  const [y, m, dd] = d.split('-').map(Number);
  const sem = DIA_SEMANA[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()];
  const base = `${sem} ${String(dd).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
  if (d === hoje) return `hoje, ${base}`;
  if (d === somaDiasIso(hoje, 1)) return `amanhã, ${base}`;
  if (d === somaDiasIso(hoje, -1)) return `ontem, ${base}`;
  return base;
}

/** Rótulo curto da etapa na régua ("Aprovação | Arte" vira "Aprov. arte"). */
function rotuloRegua(titulo: string): string {
  const t = titulo.trim();
  const m = /^(aprovação|alteração)\s*\|\s*(.+)$/i.exec(t);
  if (m) {
    const resto = m[2].trim().toLowerCase();
    if (/^post$/.test(resto)) return m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
    return `${m[1].slice(0, 5)}. ${resto}`.replace(/^./, (c) => c.toUpperCase());
  }
  return t.length > 16 ? t.slice(0, 15) + '…' : t;
}

/** Linha discreta "Prazo desta etapa: X · mudar" (muda a Data Entrega no Notion). */
function PrazoDaEtapa({ tarefaId, prazo, hoje, onMudou }: { tarefaId: string; prazo: string | null; hoje: string; onMudou: (novo: string) => void }) {
  const [aberto, setAberto] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const dow = new Date(hoje + 'T12:00:00Z').getUTCDay();
  const proxSeg = somaDiasIso(hoje, ((8 - dow) % 7) || 7);
  async function salvar(novo: string) {
    if (!novo) return;
    setSalvando(true);
    setErro(null);
    try {
      const r = await fetch(`/api/admin/tarefas/${tarefaId}/prazo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prazo: novo }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'erro');
      onMudou(novo);
      setAberto(false);
    } catch (e: any) {
      setErro(e?.message ?? 'erro');
    } finally {
      setSalvando(false);
    }
  }
  const dia = prazo?.slice(0, 10) ?? null;
  const dif = dia ? Math.round((Date.parse(dia + 'T12:00:00Z') - Date.parse(hoje + 'T12:00:00Z')) / 86_400_000) : null;
  const sem = (d: string) => new Intl.DateTimeFormat('pt-BR', { weekday: 'short', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z')).replace('.', '');
  const diaMes = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  // Cores do design system: atrasada vermelho, hoje rosa, em dia roxo, sem prazo neutro.
  const tom =
    dif === null
      ? null
      : dif < 0
        ? { top: '#B42318', bg: '#F6CFCB', fg: '#7E211C', bd: '#EFB9B3', fundo: '#FDF1EF' }
        : dif === 0
          ? { top: '#C2417E', bg: '#F8D5E5', fg: '#7A1F4C', bd: '#F2C6DA', fundo: '#FDF2F7' }
          : { top: '#7462D6', bg: '#E2DDFA', fg: '#3D3478', bd: '#EDEDEF', fundo: '#FAFAFA' };
  const titulo = salvando ? 'Salvando…' : dif === null ? 'Sem prazo' : dif < 0 ? `Atrasada ${-dif} ${dif === -1 ? 'dia' : 'dias'}` : dif === 0 ? 'Vence hoje' : dif === 1 ? 'Amanhã' : `Em ${dif} dias`;
  const sub = !dia ? 'definir' : dif! < 0 ? `prazo era ${sem(dia)} ${diaMes(dia)}` : `prazo · ${sem(dia)} ${diaMes(dia)}`;
  return (
    <span className="relative">
      <button
        type="button"
        onClick={() => setAberto(!aberto)}
        title="Mudar o prazo desta etapa"
        className="flex h-[54px] items-center gap-2.5 rounded-[12px] border pl-2.5 pr-3.5 text-left hover:border-[#B4B4B9]"
        style={{ background: tom?.fundo ?? '#FAFAFA', borderColor: tom?.bd ?? '#EDEDEF' }}
      >
        {tom && dia ? (
          <span className="flex w-[30px] flex-col overflow-hidden rounded-[8px] border text-center" style={{ borderColor: tom.bd }}>
            <span className="py-px text-[8px] font-extrabold uppercase tracking-[0.06em] text-white" style={{ background: tom.top }}>{sem(dia)}</span>
            <span className="text-[13px] font-extrabold leading-[1.3]" style={{ background: tom.bg, color: tom.fg }}>{dia.slice(8, 10)}</span>
          </span>
        ) : (
          <span className="flex h-[30px] w-[30px] items-center justify-center rounded-[8px] border-[1.5px] border-dashed border-[#D6D6D9] font-extrabold text-[#B4B4B9]">?</span>
        )}
        <span className="flex flex-col">
          <b className="text-[13px]" style={{ color: tom && dif! <= 0 ? tom.fg : '#111113' }}>{titulo}</b>
          <span className="text-[11px] text-[#8A8A90]">{sub}</span>
        </span>
      </button>
      {aberto && (
        <span className="absolute left-0 top-[calc(100%+6px)] z-20 flex w-[230px] flex-col gap-1.5 rounded-[14px] border border-[#E9E9EB] bg-white p-2.5 shadow-[0_8px_24px_rgba(17,17,19,0.12)]">
          <span className="grid grid-cols-2 gap-1.5">
            {[
              ['Hoje', hoje],
              ['Amanhã', somaDiasIso(hoje, 1)],
              ['Segunda', proxSeg],
              ['+1 semana', somaDiasIso(hoje, 7)],
            ].map(([l, d]) => (
              <button key={l} type="button" disabled={salvando} onClick={() => salvar(d)} className="rounded-[9px] border border-[#E9E9EB] px-2 py-1.5 text-[12px] font-bold hover:border-[#111113] disabled:opacity-50">
                {l}
              </button>
            ))}
          </span>
          <CampoData defaultValue={prazo?.slice(0, 10) ?? hoje} onChange={(e) => salvar(e.target.value)} className="rounded-[9px] border border-[#D6D6D9] px-2 py-1.5 text-[12.5px] outline-none focus:border-[#111113]" />
          {erro && <span className="px-1 text-[11.5px] text-[#7E211C]">Não salvou: {erro}</span>}
          <button type="button" onClick={() => setAberto(false)} className="text-[11.5px] text-[#636369] hover:text-[#111113]">
            Fechar
          </button>
        </span>
      )}
    </span>
  );
}

/** Régua das etapas do post: feito claro, agora destacado, depois com contorno. */
function Regua({ tarefas, agoraId }: { tarefas: Tarefa[]; agoraId: string | null }) {
  if (tarefas.length === 0) return null;
  const idxAgora = tarefas.findIndex((t) => t.tarefaId === agoraId);
  return (
    <div className="overflow-x-auto min-h-fit pb-1">
      <ol className="flex min-w-max items-start">
        {tarefas.map((t, i) => {
          const agora = t.tarefaId === agoraId;
          const feito = !t.aberta;
          const depois = !feito && !agora;
          return (
            <li key={t.tarefaId} className="relative flex w-[92px] flex-col items-center gap-1.5" title={t.titulo}>
              {i > 0 && <span className={`absolute right-1/2 top-[9px] h-[2px] w-full ${idxAgora >= 0 && i <= idxAgora ? 'bg-[#D6D6D9]' : depois ? 'bg-[#46464B]' : 'bg-[#E9E9EB]'}`} />}
              <span
                className={`relative z-10 flex items-center justify-center rounded-full ${
                  agora ? 'h-[20px] w-[20px] border-[3px] border-[#B42318] bg-[#B42318] ring-4 ring-[#F6CFCB]' : feito ? 'h-[18px] w-[18px] bg-[#E9E9EB] text-[9px] text-[#8A8A90]' : 'h-[18px] w-[18px] border-2 border-[#46464B] bg-white'
                }`}
              >
                {feito ? '✓' : ''}
              </span>
              {agora ? (
                <span className="whitespace-nowrap rounded-full bg-[#F6CFCB] px-1.5 py-px text-[11px] font-extrabold text-[#7E211C]">{rotuloRegua(t.titulo)}</span>
              ) : (
                <span className={`max-w-[88px] truncate text-center text-[11px] ${feito ? 'text-[#8A8A90]' : 'font-extrabold text-[#111113]'}`}>{rotuloRegua(t.titulo)}</span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const TIPOS_COMENTARIO = new Set<NotaHistorico['tipo']>(['cliente_comentou', 'cliente_alteracao', 'equipe']);

function quandoNota(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
  const hora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).format(d).replace(':', 'h');
  const hoje = hojeSP();
  if (dia === hoje) return `hoje ${hora}`;
  if (dia === somaDiasIso(hoje, -1)) return `ontem ${hora}`;
  return `${dia.slice(8)}/${dia.slice(5, 7)} ${hora}`;
}

/* Cache da prévia no navegador: abrir de novo é na hora, e passar o mouse no post já começa a buscar. */
const cachePrevia = new Map<string, { em: number; p: Promise<any>; dado?: any }>();
function buscarPrevia(postId: string, forcar = false): Promise<any> {
  const c = cachePrevia.get(postId);
  if (!forcar && c && Date.now() - c.em < 20_000) return c.p;
  const p = fetch(`/api/post/${postId}/preview`, { cache: 'no-store' }).then(async (res) => {
    const j = await res.json();
    if (!res.ok) throw new Error(j.error ?? `Erro ${res.status}`);
    const atual = cachePrevia.get(postId);
    if (atual) atual.dado = j;
    return j;
  });
  cachePrevia.set(postId, { em: Date.now(), p, dado: c?.dado });
  p.catch(() => cachePrevia.delete(postId));
  return p;
}
/** Chame no onMouseEnter/onFocus de quem abre o popup: a prévia já vem pronta no clique. */
export function prefetchPrevia(postId: string | null | undefined) {
  if (postId) buscarPrevia(postId).catch(() => {});
}

export function PreviaPostModal({
  postId,
  tarefaId,
  fechar = () => {},
  pagina = false,
}: {
  postId: string;
  tarefaId?: string | null;
  fechar?: () => void;
  /** Visão inteira do post (/post/[id], Visão Lud.): o mesmo conteúdo do popup, maior e sem a moldura. */
  pagina?: boolean;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  // Se já tem a prévia no cache (aberta antes ou buscada no hover), mostra na hora e atualiza por trás.
  const [preview, setPreview] = useState<Preview | null>(() => (cachePrevia.get(postId)?.dado as Preview) ?? null);
  const previewRef = useRef<Preview | null>(preview);
  previewRef.current = preview;
  // Página completa volta pra onde o popup foi aberto (projeto, aprovações…).
  const hrefCompleto = (() => {
    const q = new URLSearchParams();
    if (tarefaId) q.set('tarefa', tarefaId);
    if (typeof window !== 'undefined') q.set('voltar', semParametrosDePopup(window.location.pathname + window.location.search));
    const qs = q.toString();
    return `/post/${postId}${qs ? `?${qs}` : ''}`;
  })();
  const [erro, setErro] = useState<string | null>(null);
  const [ativo, setAtivo] = useState(0);
  const [concluindo, setConcluindo] = useState(false);
  const [erroEtapa, setErroEtapa] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  // Edição manual da legenda (null = lendo).
  const [legEdit, setLegEdit] = useState<string | null>(null);
  const [legSalvando, setLegSalvando] = useState(false);
  const [legErro, setLegErro] = useState<string | null>(null);
  async function salvarLegenda() {
    if (legEdit === null) return;
    setLegSalvando(true);
    setLegErro(null);
    try {
      const r = await fetch(`/api/admin/post/${postId}/texto`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ campo: 'legenda', texto: legEdit }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error ?? 'Não consegui salvar.');
      setLegEdit(null);
      houveMutacao.current = true;
      carregar();
    } catch (e: any) {
      setLegErro(e?.message ?? 'Não consegui salvar.');
    } finally {
      setLegSalvando(false);
    }
  }
  const [aba, setAba] = useEstadoNaUrl('previaAba', 'post', ['post', 'tarefas', 'comentarios'] as const);
  const [verEtapas, setVerEtapas] = useState(false);
  const houveMutacao = useRef(false);

  // Popup aberto fica na URL (?previa=…): recarregar a página reabre o mesmo post.
  useEffect(() => {
    previasAbertas++;
    trocarParametrosNaUrl({ previa: postId, previaTarefa: tarefaId ?? null });
    return () => {
      previasAbertas--;
      trocarParametrosNaUrl({ previa: null, previaTarefa: null, previaAba: null });
    };
  }, [postId, tarefaId]);
  const hoje = hojeSP();
  const [altAberto, setAltAberto] = useState(false);

  async function carregar() {
    return (await buscarPrevia(postId, true)) as Preview;
  }

  useEffect(() => {
    let cancelado = false;
    (buscarPrevia(postId) as Promise<Preview>)
      .then((j) => !cancelado && setPreview(j))
      .catch((e: any) => !cancelado && setErro(e?.message ?? 'erro'));
    return () => {
      cancelado = true;
    };
  }, [postId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Concluiu uma tarefa pela aba Tarefas (ou em qualquer lugar): o status/etapa do topo muda na hora
  // e, uns segundos depois, a prévia é relida do servidor pra trazer o resto (prazo novo, etc.).
  useEffect(() => {
    function onConcluida(e: Event) {
      const id = String((e as CustomEvent<{ tarefaId?: string }>).detail?.tarefaId ?? '').replace(/-/g, '');
      if (!id) return;
      if (!previewRef.current?.tarefas.some((t) => t.tarefaId.replace(/-/g, '') === id)) return;
      setPreview((p) =>
        p ? { ...p, tarefas: p.tarefas.map((t) => (t.tarefaId.replace(/-/g, '') === id ? { ...t, aberta: false, finalizadaEm: new Date().toISOString() } : t)) } : p,
      );
      houveMutacao.current = true;
      setTimeout(() => {
        buscarPrevia(postId, true)
          .then((j) => setPreview(j))
          .catch(() => {});
      }, 3500);
    }
    // Pedido de alteração / copy nova neste post: relê a prévia (tarefas novas, etapa nova).
    function onMudou(e: Event) {
      const d = (e as CustomEvent<{ postId?: string; criadas?: { id: string; titulo: string; pessoa: string | null; prazo?: string | null }[]; fechadas?: string[]; fecharTitulos?: string[] }>).detail ?? {};
      const pid = String(d.postId ?? '').replace(/-/g, '');
      if (pid && pid !== postId.replace(/-/g, '')) return;
      houveMutacao.current = true;
      const sem = (s: string) => s.replace(/-/g, '');
      const criadas = d.criadas ?? [];
      const fechadas = new Set((d.fechadas ?? []).map(sem));
      const fecharTit = new Set(d.fecharTitulos ?? []);
      const idsNovos = new Set(criadas.map((c) => sem(c.id)));
      const agora = new Date().toISOString();
      // Aplica o pedido em cima de uma prévia (a de agora ou a que o servidor devolver depois).
      const aplicar = (p: any) => {
        if (!p || (!criadas.length && !fechadas.size)) return p;
        const ordemDe = (titulo: string) => {
          const base = titulo.replace(/^(Alteração|Aprovação) \| /, '');
          return p.tarefas.find((t: any) => t.titulo.trim() === `Aprovação | ${base}`)?.ordem ?? null;
        };
        const tarefas = p.tarefas.map((t: any) => {
          if (idsNovos.has(sem(t.tarefaId))) return t;
          if (fechadas.has(sem(t.tarefaId))) return { ...t, aberta: false, finalizada: t.finalizada ?? agora.slice(0, 10), finalizadaEm: t.finalizadaEm ?? agora };
          if (fecharTit.has(t.titulo.trim()) && t.aberta) return { ...t, aberta: false, status: 'Reprovado' };
          return t;
        });
        for (const c of criadas) {
          if (tarefas.some((t: any) => sem(t.tarefaId) === sem(c.id))) continue;
          const alt = c.titulo.startsWith('Alteração');
          tarefas.push({ tarefaId: c.id, titulo: c.titulo, status: 'Iniciar', prazo: c.prazo ?? null, finalizada: null, finalizadaEm: null, pessoaNome: c.pessoa, pessoa: c.pessoa, pessoaAvatar: null, pessoaId: null, ordem: ordemDe(c.titulo), ordemUm: alt ? '02' : '03', categoria: alt ? 'alteracao' : 'aprovacao', aberta: true });
        }
        const primeira = criadas.find((c) => c.titulo.startsWith('Alteração'))?.titulo;
        return { ...p, tarefas, status: primeira ?? p.status };
      };
      setPreview((p) => aplicar(p));
      // Relê do servidor; enquanto o Notion não devolve as tarefas novas, mantém o que já apareceu.
      for (const ms of [2500, 7000, 15000]) {
        setTimeout(() => {
          buscarPrevia(postId, true)
            .then((j) => {
              const chegou = !idsNovos.size || [...idsNovos].every((id) => j?.tarefas?.some((t: any) => sem(t.tarefaId) === id));
              setPreview(chegou ? j : aplicar(j));
            })
            .catch(() => {});
        }, ms);
      }
    }
    window.addEventListener('lud:tarefa-concluida', onConcluida);
    window.addEventListener('lud:dados-mudaram', onMudou);
    return () => {
      window.removeEventListener('lud:tarefa-concluida', onConcluida);
      window.removeEventListener('lud:dados-mudaram', onMudou);
    };
  }, [postId]);

  // A tela de trás atualiza quando o popup fecha (não no meio do fluxo).
  useEffect(() => {
    return () => {
      if (houveMutacao.current) {
        startTransition(() => router.refresh());
        avisarPostMudou(postId); // calendários e listas que guardam os posts recarregam
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  // ESC fecha; setas trocam a arte.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !pagina) fechar();
      if (preview && preview.arquivos.length > 1) {
        if (e.key === 'ArrowLeft') setAtivo((i) => Math.max(0, i - 1));
        if (e.key === 'ArrowRight') setAtivo((i) => Math.min(preview.arquivos.length - 1, i + 1));
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fechar, preview]);

  const arquivoAtivo = preview?.arquivos[ativo] ?? null;
  const semArte = !!preview && preview.arquivos.length === 0;
  const tipo = arquivoAtivo ? tipoArquivo(arquivoAtivo.mimeType, arquivoAtivo.name) : null;

  // Etapas do post na ordem do Notion (Ordem → Ordem (1)); agora = primeira aberta.
  const fluxo = (preview?.tarefas ?? [])
    .filter((t) => t.status !== 'Cancelado' && t.status !== 'Excluída')
    .slice()
    .sort((a, b) => compararNoFluxo(a as any, b as any));
  const agora = fluxo.find((t) => t.aberta) ?? null;
  const handle = preview?.projetoNome ? nomeCurtoDoProjeto(preview.projetoNome) : null;
  const iniciais = (handle ?? '?').replace(/^@/, '').slice(0, 2).toUpperCase();
  const hashtags = (preview?.legenda.match(/#[\p{L}0-9_]+/gu) ?? []) as string[];

  function mudarPrazoLocal(novo: string) {
    if (!agora) return;
    houveMutacao.current = true;
    setPreview((p) => (p ? { ...p, tarefas: p.tarefas.map((t) => (t.tarefaId === agora.tarefaId ? { ...t, prazo: novo } : t)) } : p));
  }

  async function concluirEtapa() {
    if (!agora) return;
    setConcluindo(true);
    setErroEtapa(null);
    try {
      const res = await fetch(`/api/tarefas/${agora.tarefaId}/concluir`, { method: 'POST' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `Erro ${res.status}`);
      avisarConcluida(agora.tarefaId);
      houveMutacao.current = true;
      setPreview((p) => (p ? { ...p, tarefas: p.tarefas.map((t) => (t.tarefaId === agora.tarefaId ? { ...t, aberta: false } : t)) } : p));
    } catch (e: any) {
      setErroEtapa(e?.message ?? 'Não consegui concluir.');
    } finally {
      setConcluindo(false);
    }
  }

  async function copiarLegenda() {
    try {
      await navigator.clipboard.writeText(preview?.legenda ?? '');
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1500);
    } catch {
      /* sem permissão */
    }
  }

  /** Pedir alteração de arte e/ou copy (o mesmo da página completa): no popover do topo e na aba Tarefas. */
  function blocoAlteracao(limpo = false) {
    if (!preview) return null;
    const pedido = preview.tarefas.find((t) => t.titulo.trim() === 'Alteração | Post' && t.aberta && !t.finalizada);
    const resp = (titulo: string) => preview.tarefas.filter((t) => t.titulo.trim() === titulo).find((t) => t.pessoaNome)?.pessoaNome ?? null;
    const comentarios = (preview.notas ?? [])
      .filter((n) => n.tipo === 'cliente_comentou' || n.tipo === 'cliente_alteracao')
      .map((n) => ({
        quando: n.quando,
        tipo: (n.tipo === 'cliente_alteracao' ? 'alteracao' : 'comentou') as 'alteracao' | 'comentou',
        autor: n.autor ?? null,
        trecho: n.corpo || n.titulo,
      }));
    return (
      <div onClickCapture={() => (houveMutacao.current = true)}>
        <SolicitarAlteracao
          key={postId}
          postId={postId}
          pedido={pedido ? { tarefaId: pedido.tarefaId, prazo: pedido.prazo } : null}
          comentarios={comentarios}
          responsaveis={{ arte: resp('Arte'), copy: resp('Briefing & Copy') }}
          claude={{ handle: handle ?? '', titulo: preview.titulo, aoUsar: () => { houveMutacao.current = true; carregar(); } }}
          limpo={limpo}
        />
      </div>
    );
  }

  return (
    <div className={pagina ? 'mx-auto w-full max-w-[1560px] px-4 py-6 sm:px-6' : 'fixed inset-0 z-50 flex items-center justify-center bg-[#111113]/60 p-4'} onClick={pagina ? undefined : fechar}>
      <div
        className={pagina ? 'relative flex w-full flex-col rounded-[24px] border border-[#E9E9EB] bg-white' : 'relative flex max-h-[92vh] w-full max-w-[1320px] flex-col overflow-hidden rounded-[24px] bg-white shadow-2xl'}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E9E9EB] px-4 py-4 sm:flex-nowrap sm:px-6">
          {/* Celular: título na linha de cima, botões embaixo (senão o título some). */}
          <div className="flex w-full min-w-0 items-center gap-3 sm:w-auto sm:flex-1">
            <span
              className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-[#F4F4F5] text-[22px] sm:flex"
              title={preview?.formato || 'Formato'}
            >
              {preview ? emojiDoFormato(preview.formato) ?? '📝' : ''}
            </span>
            <div className="min-w-0">
              {/* @ do projeto com avatar */}
              {preview?.projetoNome && (
                <div className="flex min-w-0 items-center gap-1.5 text-[12px] font-semibold text-[#46464B]">
                  {handle && handle !== 'Projeto' && <AvatarProjeto handle={handle} nome={preview.projetoNome} tamanho={20} />}
                  {handle && handle !== 'Projeto' ? <ArrobaProjeto handle={handle} className="truncate" /> : <span className="truncate">{preview.projetoNome}</span>}
                </div>
              )}
              {/* Título com a etapa do lado */}
              <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 sm:flex-nowrap">
                {preview && preview.demanda !== undefined ? (
                  <TituloEditavel
                    postId={postId}
                    titulo={preview.titulo}
                    className={`line-clamp-2 font-extrabold tracking-[-0.01em] text-[#111113] sm:truncate ${pagina ? 'text-[24px]' : 'text-[19px]'}`}
                    aoSalvar={(t) => {
                      houveMutacao.current = true;
                      setPreview((p) => (p ? { ...p, titulo: t } : p));
                      avisarPostMudou(postId);
                    }}
                  />
                ) : (
                  <div className={`line-clamp-2 font-extrabold tracking-[-0.01em] text-[#111113] sm:truncate ${pagina ? 'text-[24px]' : 'text-[19px]'}`}>{preview?.titulo ?? 'Carregando…'}</div>
                )}
                {preview &&
                  (() => {
                    // Status do post (o mesmo do calendário): a etapa aberta agora; sem etapa aberta, o status do Notion.
                    const titulos = new Set(preview.tarefas.map((t) => t.titulo));
                    const texto = agora?.titulo ?? (preview.status && !titulos.has(preview.status) ? preview.status : 'Etapas concluídas');
                    const [fundo, cor] = corDoStatus(texto);
                    return (
                      <span className="shrink-0 whitespace-nowrap rounded-[8px] px-2.5 py-1 text-[13px] font-extrabold" style={{ background: fundo, color: cor }} title="Status do post">
                        {texto}
                      </span>
                    );
                  })()}
              </div>
              {/* Data e formato */}
              {preview && (
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                  {preview.dataPostagem &&
                    (preview.demanda !== undefined ? (
                      <DataEditavel
                        postId={postId}
                        data={preview.dataPostagem}
                        aoSalvar={(nova) => {
                          houveMutacao.current = true;
                          setPreview((p) => (p ? { ...p, dataPostagem: nova } : p));
                          avisarPostMudou(postId);
                          window.dispatchEvent(new CustomEvent('lud:dados-mudaram', { detail: { postId } }));
                        }}
                      />
                    ) : (
                      <span className="whitespace-nowrap text-[12.5px] font-semibold text-[#636369]">📅 {dataPostagemTexto(preview.dataPostagem)}</span>
                    ))}
                  {preview.demanda === undefined ? (
                    preview.formato && <span className="whitespace-nowrap text-[12.5px] font-semibold text-[#636369]">{emojiDoFormato(preview.formato) ?? '📝'} {preview.formato}</span>
                  ) : (
                    <FormatoEditavel
                      postId={postId}
                      formato={preview.formato}
                      demanda={preview.demanda ?? null}
                      aoSalvar={(r) => {
                        houveMutacao.current = true;
                        window.dispatchEvent(new CustomEvent('lud:dados-mudaram', { detail: { postId, criadas: r.criadas.map((c) => ({ ...c, pessoa: null })), fechadas: r.excluidas } }));
                        buscarPrevia(postId, true).then((j) => setPreview(j)).catch(() => {});
                      }}
                    />
                  )}
                </div>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {preview && (
              <span className="relative">
                <button
                  type="button"
                  onClick={() => setAltAberto((v) => !v)}
                  aria-expanded={altAberto}
                  className={`inline-flex h-10 items-center gap-1.5 rounded-[12px] border px-3.5 text-[13px] font-extrabold text-[#111113] hover:bg-[#F4F4F5] ${altAberto ? 'border-[#111113] bg-[#F4F4F5]' : 'border-[#D6D6D9] bg-white'}`}
                >
                  ✏️ <span className="hidden sm:inline">Pedir alteração</span> <span className="text-[10px] opacity-60">▾</span>
                </button>
                {altAberto && (
                  <div className="absolute right-0 top-[calc(100%+8px)] z-30 max-h-[min(72vh,680px)] w-[400px] overflow-y-auto overscroll-contain rounded-[16px] border border-[#E9E9EB] bg-white p-4 shadow-[0_14px_36px_rgba(17,17,19,0.16)]">
                    <b className="mb-2 flex items-center gap-2 text-[14px]">✏️ Pedir alteração</b>
                    {blocoAlteracao()}
                  </div>
                )}
              </span>
            )}
            {preview && preview.demanda !== undefined && (
              <a
                href={`https://claude.ai/artifact/GicKER7PEe8jnu9MaBbXo9#cli=${encodeURIComponent((handle ?? '').replace(/^@/, ''))}&post=${postId.replace(/-/g, '')}`}
                target="_blank"
                rel="noreferrer"
                title="Abre este post na Produção de pauta"
                className="inline-flex h-10 items-center gap-1.5 rounded-[12px] border border-[#D6D6D9] bg-white px-3.5 text-[13px] font-extrabold text-[#111113] hover:bg-[#F4F4F5]"
              >
                ✍️ <span className="hidden sm:inline">Produção</span>
              </a>
            )}
            {!pagina && (
              <>
                <a href={hrefCompleto} data-completo className="inline-flex h-10 items-center gap-1.5 rounded-[12px] border border-[#D6D6D9] bg-white px-3.5 text-[13px] font-extrabold text-[#111113] hover:bg-[#F4F4F5]">
                  ↗ <span className="hidden sm:inline">Abrir completo</span>
                </a>
                <button type="button" onClick={fechar} aria-label="Fechar" className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#F4F4F5] text-[18px] text-[#46464B] hover:bg-[#E9E9EB]">
                  ×
                </button>
              </>
            )}
          </div>
        </div>

        {/* Corpo */}
        <div className={pagina ? '' : 'flex-1 overflow-y-auto'}>
          {erro && <div className="m-6 rounded-[12px] bg-[#F6CFCB] p-4 text-[13px] text-[#7E211C]">{erro}</div>}
          {!preview && !erro && (
            <div className="space-y-4 p-6">
              <div className="h-[120px] animate-pulse rounded-[18px] bg-[#F1F1F2]" />
              <div className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
                <div className="h-[420px] animate-pulse rounded-[18px] bg-[#F1F1F2]" />
                <div className="h-[420px] animate-pulse rounded-[18px] bg-[#F1F1F2]" />
              </div>
            </div>
          )}
          {preview && (
            <div className="flex flex-col gap-5 p-6">
              {/* Onde o post está: uma linha só, etapas recolhidas */}
              {fluxo.length > 0 && (
                <section className="flex flex-wrap items-center gap-3 rounded-[16px] border border-[#EDEDEF] px-4 py-3.5">
                  <div className="contents">
                    <span className="order-1 flex min-w-[160px] flex-1 flex-col gap-0.5">
                      <span className="text-[10.5px] font-extrabold uppercase tracking-[0.08em] text-[#8A8A90]">Etapa</span>
                      {agora ? <b className="text-[16px] leading-[1.3] text-[#111113]">{agora.titulo}</b> : <b className="text-[16px] text-[#2E5520]">✓ Todas as etapas concluídas</b>}
                    </span>
                    {agora && (
                      <span className="order-3 flex items-center gap-2">
                        {ehTarefaDoCliente(agora.titulo) && <BotaoLembreteWpp tarefaId={agora.tarefaId} clienteNome={preview.projetoNome ?? 'cliente'} rotulo="Lembrar no grupo" compacto />}
                        <button
                          type="button"
                          onClick={concluirEtapa}
                          disabled={concluindo}
                          className="inline-flex h-9 items-center rounded-full border border-[#2E7D4F] bg-[#2E7D4F] px-4 text-[13px] font-extrabold text-white hover:bg-[#256A42] disabled:opacity-50"
                        >
                          {concluindo ? 'Concluindo…' : '✓ Concluir'}
                        </button>
                      </span>
                    )}
                  </div>
                  {erroEtapa && <span className="order-5 basis-full text-[12px] font-bold text-[#7E211C]">{erroEtapa}</span>}
                  {(() => {
                    const feitas = fluxo.filter((t) => !t.aberta);
                    // Última etapa concluída: a de "Finalizada em" mais recente (sem data, a última feita na ordem).
                    const ultima =
                      [...feitas].filter((t) => t.finalizadaEm).sort((x, y) => Date.parse(y.finalizadaEm!) - Date.parse(x.finalizadaEm!))[0] ?? feitas[feitas.length - 1] ?? null;
                    const pct = Math.round((feitas.length / fluxo.length) * 100);
                    const quadro = 'flex h-[54px] items-center gap-2.5 rounded-[12px] border border-[#EDEDEF] bg-[#FAFAFA] pl-2.5 pr-3.5';
                    return (
                      <div className="contents">
                        <div className="order-2 flex flex-wrap gap-2.5">
                          {ultima && (
                            <span className={`${quadro} opacity-50`} title="Última etapa concluída">
                              <span className="flex h-[30px] w-[30px] items-center justify-center rounded-full bg-[#2E5520] text-[14px] font-extrabold text-white">✓</span>
                              <span className="flex flex-col">
                                <b className="text-[13px] text-[#111113]">{ultima.titulo}</b>
                                <span className="text-[11px] text-[#8A8A90]">última etapa{ultima.finalizadaEm ? ` · ${quandoCurto(ultima.finalizadaEm)}` : ''}</span>
                              </span>
                            </span>
                          )}
                          {agora && (
                            <TrocarResponsavel tarefaId={agora.tarefaId} nome={agora.pessoa ?? null}>
                            <span className={quadro} title={agora.pessoa ? `Com ${agora.pessoa} · clique pra trocar` : 'Escolher responsável'}>
                              <span className="flex h-[30px] w-[30px] items-center justify-center rounded-full bg-[#E2DDFA] text-[13px] font-extrabold text-[#3D3478]">{(agora.pessoa ?? '?').trim().charAt(0).toUpperCase()}</span>
                              <span className="flex flex-col">
                                <b className="text-[13px] text-[#111113]">{agora.pessoa ? agora.pessoa.split(' ')[0] : 'Ninguém'}</b>
                                <span className="text-[11px] text-[#8A8A90]">com quem</span>
                              </span>
                            </span>
                            </TrocarResponsavel>
                          )}
                          {agora && (
                            <PrazoDaEtapa key={agora.tarefaId} tarefaId={agora.tarefaId} prazo={agora.prazo} hoje={hoje} onMudou={mudarPrazoLocal} />
                          )}
                          <button type="button" onClick={() => setVerEtapas((v) => !v)} className={`${quadro} text-left hover:border-[#B4B4B9]`} title="Ver todas as etapas">
                            <span className="flex h-[34px] w-[34px] items-center justify-center rounded-full" style={{ background: `conic-gradient(#2E5520 0 ${pct}%, #E4E4E7 ${pct}% 100%)` }}>
                              <span className="flex h-[26px] w-[26px] items-center justify-center rounded-full bg-white text-[8px] font-extrabold">
                                {feitas.length}/{fluxo.length}
                              </span>
                            </span>
                            <span className="flex flex-col">
                              <b className="text-[13px] text-[#111113]">
                                {feitas.length} de {fluxo.length}
                              </b>
                              <span className="text-[11px] text-[#8A8A90]">
                                etapas <span className={`inline-block transition-transform ${verEtapas ? 'rotate-90' : ''}`}>›</span>
                              </span>
                            </span>
                          </button>
                        </div>
                        {verEtapas && (
                          <div className="order-4 basis-full">
                            <ReguaCompacta
                              etapas={fluxo.map((t) => ({ id: t.tarefaId, titulo: rotuloRegua(t.titulo), feito: !t.aberta, prazo: t.prazo }))}
                              agoraId={agora?.tarefaId ?? null}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </section>
              )}

              {/* Abas: abaixo do box da etapa */}
              <nav aria-label="Abas da prévia" className="flex w-fit max-w-full gap-0.5 overflow-x-auto min-h-fit rounded-[12px] bg-[#F4F4F5] p-[3px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {(
                  [
                    ['post', 'Post', null],
                    ['tarefas', 'Tarefas', preview.tarefas.filter((t) => t.aberta).length],
                    ['comentarios', 'Comentários e atividade', (preview.notas ?? []).filter((n) => TIPOS_COMENTARIO.has(n.tipo) || n.tipo === 'interna').length],
                  ] as const
                ).map(([id, rot, n]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setAba(id)}
                    className={`whitespace-nowrap rounded-[10px] px-3.5 py-1.5 text-[13px] ${aba === id ? 'bg-white font-extrabold text-[#111113] shadow-[0_1px_2px_rgba(17,17,19,0.08)]' : 'font-bold text-[#636369] hover:text-[#111113]'}`}
                  >
                    {rot}
                    {n !== null && n > 0 && <b className={id === 'tarefas' ? 'text-[#7E211C]' : ''}> · {n}</b>}
                  </button>
                ))}
              </nav>

              {aba === 'tarefas' && (
                <div id="pedir-alteracao" className="order-last rounded-[18px] border border-[#E9E9EB] p-4">
                  <b className="mb-2 flex items-center gap-2 text-[14px]">
                    <span>✏️</span>Pedir alteração
                  </b>
                  {blocoAlteracao()}
                </div>
              )}

              {aba === 'tarefas' && (
                <div className="rounded-[18px] border border-[#E9E9EB] p-4">
                  <TodasTarefasCard tarefas={preview.tarefas} colaboradores={preview.colaboradores ?? {}} podeEditarPrazo semMoldura linkAdmin compacto />
                </div>
              )}
              {aba === 'comentarios' && (
                <>
                  <ComentariosLud postId={postId} notas={preview.notas ?? []} />
                  <AtividadeDoPost preview={preview} />
                </>
              )}
              {aba === 'post' &&
                (() => {
                  // Nas etapas de materiais, o que importa vem primeiro: o que chegou, o que pedimos, o texto pra gravar.
                  const emMateriais = !!agora && /materia/i.test(agora.titulo);
                  const aprovandoMateriais = !!agora && /aprova.*materia/i.test(agora.titulo);
                  const aprovandoArte = !!agora && /aprova[çc][ãa]o\s*\|\s*arte/i.test(agora.titulo);
                  const peso = (t: string) => (emMateriais ? pesoNaEtapaDeMateriais(t) : pesoDaSecao(t));
                  // Post sem a aba Lud no Notion: mostra as seções de sempre, vazias, pra o menu e os espaços aparecerem.
                  const semNada = !(preview.secoes ?? []).length && !(preview.ideia || preview.briefing || preview.roteiro || preview.cards);
                  const secoesBase: Secao[] = semNada ? ['Ideia do Post', 'Briefing do Post', 'Referências para o post', 'Materiais'].map((titulo) => ({ titulo, linhas: [] })) : (preview.secoes ?? []);
                  // Seção repetida na página (mesmo título e mesmo texto) aparece uma vez só.
                  const vistas = new Set<string>();
                  const secoes = secoesBase.filter((x) => {
                    const chave = `${x.titulo.trim().toLowerCase()}|${x.linhas.map((l) => l.texto).join('\n').trim()}`;
                    if (vistas.has(chave)) return false;
                    vistas.add(chave);
                    return true;
                  }).filter((x) => !/link.*insta|insta.*link/i.test(x.titulo)).map((sec, ordem) => ({ sec, ordem })).sort((a, b) => peso(a.sec.titulo) - peso(b.sec.titulo) || a.ordem - b.ordem).map((x) => x.sec);
                  const temArquivoDeMaterial = (preview.materiais ?? []).length > 0;
                  const idSec = (k: number) => `secao-${k}`;
                  const materiaisTarefa = fluxo.find((t) => /materia/i.test(t.titulo) && !/aprova/i.test(t.titulo)) ?? null;
                  // Seção "Link Instagram" do Notion: vira o cartão do Instagram na direita (não repete no meio).
                  const linkIg =
                    (preview.secoes ?? [])
                      .filter((x) => /link.*insta|insta.*link/i.test(x.titulo))
                      .flatMap((x) => x.linhas.map((l) => l.url ?? l.texto.replace(/^https?:\s+\/\//i, (m) => m.replace(/\s+/g, ''))))
                      .map((t) => t.match(/https?:\/\/\S*instagram\.com\/\S+/i)?.[0])
                      .find(Boolean) ?? null;
                  // Menu sempre na mesma ordem, em qualquer etapa (o meio pode trazer algo pra cima, o menu não muda).
                  const indice = secoes
                    .map((sec, k) => ({ id: idSec(k), titulo: sec.titulo, o: secoesBase.indexOf(sec) }))
                    .sort((a, b) => pesoDaSecao(a.titulo) - pesoDaSecao(b.titulo) || a.o - b.o);
                  // A arte tem o seu lugar no menu, sempre em primeiro.
                  indice.unshift({ id: 'secao-arte', titulo: 'Arte', o: -1 });
                  const ir = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  const colunaArte = (
                    <>
                  {semArte ? (
                    <div className="flex aspect-[9/12] max-h-[420px] w-full flex-col items-center justify-center gap-1 rounded-[18px] bg-[#F7F7F8] text-center">
                      <span className="text-[28px]">{emojiDoFormato(preview.formato) ?? '📝'}</span>
                      <span className="text-[13px] font-bold text-[#46464B]">Arte ainda não anexada</span>
                      <span className="text-[12px] text-[#8A8A90]">Cole o link do Drive aqui embaixo.</span>
                    </div>
                  ) : (
                    <>
                      <div className="relative overflow-hidden rounded-[18px] bg-[#111113]">
                        <div className={`relative w-full aspect-[4/5] ${tipo === 'video' ? 'max-h-[560px]' : 'lg:max-h-[58vh]'}`}>
                          {arquivoAtivo && tipo === 'imagem' && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={`/api/drive/preview/${arquivoAtivo.id}`} alt={arquivoAtivo.name} className="absolute inset-0 h-full w-full object-contain" />
                          )}
                          {arquivoAtivo && tipo === 'video' && <video src={`/api/drive/preview/${arquivoAtivo.id}`} controls playsInline preload="metadata" className="absolute inset-0 h-full w-full" />}
                          {arquivoAtivo && tipo === 'audio' && (
                            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[#2C2C30] px-6">
                              <span className="text-[13px] font-bold text-white/80">Áudio</span>
                              <audio src={`/api/drive/preview/${arquivoAtivo.id}`} controls preload="metadata" className="w-full max-w-md" />
                            </div>
                          )}
                          {arquivoAtivo && tipo === 'outro' && (
                            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white/70">
                              <span className="text-[12px]">{arquivoAtivo.name}</span>
                            </div>
                          )}
                        </div>
                        {preview.arquivos.length > 1 && (
                          <>
                            <button type="button" onClick={() => setAtivo((i) => Math.max(0, i - 1))} disabled={ativo === 0} className="absolute left-3 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[18px] font-bold text-[#111113] shadow disabled:opacity-30" aria-label="Anterior">
                              ‹
                            </button>
                            <button type="button" onClick={() => setAtivo((i) => Math.min(preview.arquivos.length - 1, i + 1))} disabled={ativo === preview.arquivos.length - 1} className="absolute right-3 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[18px] font-bold text-[#111113] shadow disabled:opacity-30" aria-label="Próximo">
                              ›
                            </button>
                            <div className="absolute right-3 top-3 rounded-full bg-[#111113]/80 px-2.5 py-0.5 text-[11px] font-extrabold text-white">
                              {ativo + 1} / {preview.arquivos.length}
                            </div>
                          </>
                        )}
                      </div>
                      {preview.arquivos.length > 1 && (
                        <div className="flex gap-1.5 overflow-x-auto min-h-fit">
                          {preview.arquivos.map((a, i) => {
                            const t = tipoArquivo(a.mimeType, a.name);
                            return (
                              <button key={a.id} type="button" onClick={() => setAtivo(i)} className={`relative h-[52px] w-[52px] shrink-0 overflow-hidden rounded-[10px] border-2 ${i === ativo ? 'border-[#111113]' : 'border-transparent opacity-60 hover:opacity-100'}`}>
                                {t === 'imagem' ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img src={`/api/drive/preview/${a.id}`} alt="" className="h-full w-full object-cover" />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center bg-[#F4F4F5] text-[14px]">{t === 'video' ? '▶' : '·'}</div>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}
                        <section className="flex flex-col gap-2.5 rounded-[16px] border border-[#E9E9EB] p-4">
                          <div className="flex items-center gap-2.5 text-[14.5px] font-extrabold">
                            <span className="w-5 text-center">✍️</span>Legenda
                            {preview.legenda && preview.antes?.legenda && preview.legenda.split('\n').some((l) => linhaMudou(preview.antes!.legenda, l)) && (
                              <span className="rounded-full bg-[#FFE0C2] px-2 py-px text-[10px] text-[#8A3B00]">MUDOU</span>
                            )}
                            {preview.demanda !== undefined && legEdit === null && (
                              <button type="button" onClick={() => setLegEdit(preview.legenda ?? '')} className={`${preview.legenda ? '' : 'ml-auto '}text-[12.5px] font-extrabold text-[#636369] hover:text-[#111113] hover:underline`}>
                                ✎ Editar
                              </button>
                            )}
                            {preview.legenda && (
                              <span className="ml-auto flex items-center gap-3">
                                <AjustarCopyClaude
                                  postId={postId}
                                  handle={handle ?? ''}
                                  titulo={preview.titulo}
                                  pedido={null}
                                  alteracaoPostId={null}
                                  campoInicial="legenda"
                                  rotulo="✨ Ajustar com o Claude"
                                  classe="whitespace-nowrap rounded-full border border-[#D6D6D9] bg-white px-2.5 py-1 text-[12px] font-extrabold hover:bg-[#F4F4F5]"
                                  aoUsar={() => { houveMutacao.current = true; carregar(); }}
                                />
                                <button type="button" onClick={copiarLegenda} className="text-[12.5px] font-extrabold hover:underline">
                                  {copiado ? 'Copiada' : 'Copiar'}
                                </button>
                              </span>
                            )}
                          </div>
                          {legEdit !== null ? (
                            <div className="flex flex-col gap-2">
                              <textarea
                                value={legEdit}
                                onChange={(e) => setLegEdit(e.target.value)}
                                autoFocus
                                rows={Math.min(20, Math.max(6, legEdit.split('\n').length + 2))}
                                className="w-full rounded-[12px] border border-[#D6D6D9] bg-white px-3 py-2.5 text-[13px] leading-[1.55] outline-none focus:border-[#111113]"
                              />
                              <div className="flex items-center justify-end gap-2">
                                {legErro && <span className="mr-auto text-[12px] text-[#B42318]">{legErro}</span>}
                                <button type="button" onClick={() => setLegEdit(null)} className="rounded-full px-3 py-1.5 text-[12.5px] font-semibold text-[#636369] hover:bg-[#F4F4F5]">
                                  Cancelar
                                </button>
                                <button type="button" disabled={legSalvando} onClick={salvarLegenda} className="rounded-full bg-[#111113] px-4 py-1.5 text-[12.5px] font-bold text-white disabled:opacity-50">
                                  {legSalvando ? 'Salvando…' : 'Salvar'}
                                </button>
                              </div>
                            </div>
                          ) : preview.legenda ? (
                            <>
                              <p className="whitespace-pre-line text-[13.5px] leading-[1.55] text-[#111113]">
                                {preview.legenda
                                  .replace(/(\s*#[\p{L}0-9_]+)+\s*$/u, '')
                                  .split('\n')
                                  .map((linha, z, todas) => (
                                    <span key={z}>
                                      <ComRealce antes={preview.antes?.legenda || undefined} texto={linha} />
                                      {z < todas.length - 1 ? '\n' : ''}
                                    </span>
                                  ))}
                              </p>
                              {hashtags.length > 0 && (
                                <span className="flex flex-wrap gap-1.5">
                                  {hashtags.map((h) => (
                                    <span key={h} className="rounded-full bg-[#E4EBDF] px-2 py-0.5 text-[11.5px] font-bold text-[#2E5520]">
                                      {h}
                                    </span>
                                  ))}
                                </span>
                              )}
                            </>
                          ) : (
                            <p className="text-[12.5px] text-[#636369]">Sem legenda definida.</p>
                          )}
                        </section>
                        {/* Drive depois da legenda: a legenda aparece logo abaixo da arte */}
                      {!semArte && arquivoAtivo && (
                        <div className="flex flex-wrap gap-2">
                          <a href={arquivoAtivo.webViewLink} target="_blank" rel="noreferrer" className="rounded-[12px] border border-[#D6D6D9] bg-white px-4 py-2 text-[13px] font-extrabold hover:bg-[#F4F4F5]">
                            Abrir no Drive
                          </a>
                          <a href={`/api/drive/preview/${arquivoAtivo.id}`} download={arquivoAtivo.name} className="rounded-[12px] border border-[#D6D6D9] bg-white px-4 py-2 text-[13px] font-extrabold hover:bg-[#F4F4F5]">
                            Baixar arte
                          </a>
                        </div>
                      )}
                        <CampoLinkDrive postId={postId} temArte={!semArte} aoSalvar={() => { houveMutacao.current = true; carregar(); }} />
                        {(linkIg || (handle && handle !== 'Projeto')) && (
                          <a
                            href={linkIg ?? `https://www.instagram.com/${(handle ?? '').replace(/^@/, '')}/`}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center gap-3 rounded-[16px] border border-[#E9E9EB] p-3 hover:bg-[#FAFAFB]"
                          >
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] text-[18px] text-white" style={{ background: 'linear-gradient(45deg,#F9CE34,#EE2A7B 55%,#6228D7)' }}>
                              ◎
                            </span>
                            <span className="flex min-w-0 flex-col">
                              <b className="truncate text-[13.5px] text-[#111113]">{linkIg ? 'Ver o post no Instagram' : handle}</b>
                              <span className="truncate text-[12px] text-[#8A8A90]">{linkIg ? `${handle ?? ''} · ${/\/reel\//.test(linkIg) ? 'reel' : 'post'}` : 'ver o perfil no Instagram'}</span>
                            </span>
                            <span className="ml-auto text-[13px] font-extrabold text-[#111113]">↗</span>
                          </a>
                        )}
                  <CaixaProgramacao
                    postId={postId}
                    data={preview.dataPostagem}
                    hora={horaCurta(preview?.hora)}
                    formato={preview.formato || null}
                    situacao={/postad|publicad/i.test(preview.status ?? '') ? 'postado' : /agendad|programad/i.test(preview.status ?? '') ? 'programado' : 'nao'}
                    feed={[]}
                  />
                    </>
                  );
                  return (
                    <div className={`grid gap-6 ${pagina ? 'lg:grid-cols-[200px_minmax(0,1fr)_460px] gap-8' : 'lg:grid-cols-[170px_minmax(0,1fr)_380px]'}`}>
                      {/* Índice: clicar rola até a seção */}
                      <nav className={`hidden flex-col gap-0.5 lg:sticky lg:flex lg:self-start ${pagina ? 'lg:top-[72px]' : 'lg:top-0'}`}>
                        <span className="px-3 pb-2 text-[10.5px] font-extrabold uppercase tracking-[0.08em] text-[#8A8A90]">Neste post</span>
                        {indice.map((it) => (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => ir(it.id)}
                            className={`flex items-center gap-2.5 rounded-[10px] px-3 py-2 text-left text-[13.5px] hover:bg-[#F4F4F5] hover:text-[#111113] ${(emMateriais && /^materiais$/i.test(it.titulo.trim())) || (aprovandoArte && it.id === 'secao-arte') ? 'bg-[#F4F4F5] font-bold text-[#111113]' : 'font-medium text-[#46464B]'}`}
                          >
                            <span className="w-[18px] text-center">{emojiDaSecao(it.titulo)}</span>
                            <span className="truncate">{it.titulo}</span>
                          </button>
                        ))}
                      </nav>

                      {/* Meio: tudo do Notion numa leitura só */}
                      <div className="flex min-w-0 flex-col">
                        {aprovandoArte && (
                          <div id="secao-arte" className="mx-auto mb-6 flex w-full max-w-[560px] scroll-mt-4 flex-col gap-3 border-b border-[#F0F0F2] pb-6">
                            {colunaArte}
                          </div>
                        )}
                        {aprovandoMateriais && temArquivoDeMaterial && <MateriaisParaAprovar arquivos={preview.materiais ?? []} />}
                        {secoes.length === 0 && (preview.ideia || preview.briefing || preview.roteiro || preview.cards) && (
                          <section className="flex flex-col gap-3 pb-6">
                            {(
                              [
                                ['💡 Ideia do post', preview.ideia],
                                ['📋 Briefing', preview.briefing],
                                ['🎙️ Roteiro', preview.roteiro],
                                ['🗂️ Cards', preview.cards],
                              ] as const
                            )
                              .filter(([, t]) => !!t)
                              .map(([rot, t]) => (
                                <div key={rot} className="flex flex-col gap-1">
                                  <b className="text-[15px]">{rot}</b>
                                  <p className="whitespace-pre-line text-[13.5px] leading-[1.55] text-[#2C2C30]">{t}</p>
                                </div>
                              ))}
                          </section>
                        )}
                        {secoes.map((sec, k) =>
                          /^materiais$/i.test(sec.titulo.trim()) ? (
                            <SecaoMateriais
                              key={k}
                              s={sec}
                              id={idSec(k)}
                              tarefaId={materiaisTarefa?.tarefaId ?? agora?.tarefaId ?? null}
                              idsDoPost={(preview.arquivos ?? []).map((a) => a.id)}
                              // "já enviado (aba Post)": o material é o arquivo do próprio post.
                              // Aprovando materiais com arquivo: a galeria já está no topo, aqui fica só o texto (links do cliente).
                              drive={aprovandoMateriais && temArquivoDeMaterial ? [] : temArquivoDeMaterial ? preview.materiais! : sec.linhas.some((l) => /aba post|j[áa] envi/i.test(l.texto)) ? preview.arquivos : []}
                            />
                          ) : (
                            <SecaoPlana key={k} s={sec} id={idSec(k)} postId={preview.demanda !== undefined ? postId : undefined} antes={antesDaSecao(sec.titulo, preview.antes)} />
                          ),
                        )}
                      </div>

                      {/* Direita: arte e programação; na Aprovação | Arte, os comentários (a arte vai pro meio) */}
                      <div className={`flex min-w-0 flex-col gap-3 lg:sticky lg:self-start lg:overflow-y-auto lg:pb-4 ${pagina ? 'lg:top-[72px] lg:max-h-[calc(100vh-88px)]' : 'lg:top-0 lg:max-h-[calc(100vh-140px)]'}`}>
                        {aprovandoArte ? (
                          <>
                            {(() => {
                              // O que o designer escreveu (entrega da alteração, comentários): as notas internas mais recentes.
                              const doTime = (preview.notas ?? [])
                                .filter((n) => n.tipo === 'interna' && !/^🛠/.test((n.corpo ?? '').trim()))
                                .sort((a, b) => String(b.quando).localeCompare(String(a.quando)))
                                .slice(0, 3);
                              if (!doTime.length) return null;
                              return (
                                <div className="flex flex-col gap-2 rounded-[18px] border border-[#E9E9EB] bg-white p-4">
                                  <b className="text-[15px] font-extrabold">Do designer</b>
                                  {doTime.map((n) => (
                                    <div key={n.id} className="rounded-[12px] bg-[#FAFAFA] px-3 py-2.5">
                                      <p className="text-[11.5px] font-semibold text-[#8A8A90]">{quandoNota(n.quando)}</p>
                                      <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-[1.55] text-[#26262B]">{n.corpo}</p>
                                    </div>
                                  ))}
                                </div>
                              );
                            })()}
                            <div className="flex flex-col gap-3 rounded-[18px] border border-[#E9E9EB] bg-white p-4">
                              <b className="text-[15px] font-extrabold">Pedir alteração</b>
                              {blocoAlteracao(true)}
                            </div>
                          </>
                        ) : (
                          <div id="secao-arte" className="flex scroll-mt-4 flex-col gap-3">
                            {colunaArte}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
