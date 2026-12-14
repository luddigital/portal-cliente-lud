'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { LegendaEditavel } from './LegendaEditavel';

export type PreviewArquivo = {
  id: string;
  name: string;
  mimeType: string;
  webViewLink: string;
  thumbnailLink: string | null;
  isFolder: boolean;
};

type Modo = 'idle' | 'aprovando' | 'pedindoAlteracao' | 'comentando' | 'cancelando';

function isImage(mime: string, name: string): boolean {
  if (mime.startsWith('image/')) return true;
  return /\.(jpe?g|png|webp|gif|heic|heif|avif)$/i.test(name);
}

function isVideo(mime: string, name: string): boolean {
  if (mime.startsWith('video/')) return true;
  return /\.(mp4|mov|webm|m4v)$/i.test(name);
}

function isAudio(mime: string, name: string): boolean {
  if (mime.startsWith('audio/')) return true;
  return /\.(mp3|m4a|wav|ogg|aac|flac)$/i.test(name);
}

function fmtTime(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) secs = 0;
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}


export type FormatoTipo = 'post' | 'reels' | 'story' | 'desconhecido';

const FORMATO_INFO: Record<
  FormatoTipo,
  { label: string; cardLabel: string; aspect: string; bg: string; accent: string }
> = {
  post: {
    label: 'Carrossel',
    cardLabel: 'card',
    aspect: 'aspect-square',
    bg: 'bg-bgSoft',
    accent: 'var(--cal-agendado)',
  },
  reels: {
    label: 'Reels',
    cardLabel: 'momento',
    aspect: 'aspect-[9/16]',
    bg: 'bg-black',
    accent: 'var(--cal-alteracao)',
  },
  story: {
    label: 'Stories',
    cardLabel: 'tela',
    aspect: 'aspect-[9/16]',
    bg: 'bg-bgSoft',
    accent: 'var(--cal-aprovacao)',
  },
  desconhecido: {
    label: 'Post',
    cardLabel: 'card',
    aspect: 'aspect-square',
    bg: 'bg-bgSoft',
    accent: 'var(--cal-rascunho)',
  },
};

export function PostPreview({
  arquivos,
  formatoTipo,
  postId,
  tarefaId,
  tarefaTitulo,
  legenda,
  voltarPara = '/',
  aprovacaoColaborativa = false,
  ladoALado = false,
}: {
  arquivos: PreviewArquivo[];
  formatoTipo: FormatoTipo;
  postId: string;
  tarefaId: string | null;
  tarefaTitulo: string;
  legenda?: string | null;
  voltarPara?: string;
  aprovacaoColaborativa?: boolean;
  /** Visão Lud.: imagem e legenda lado a lado (como no popup). */
  ladoALado?: boolean;
}) {
  const info = FORMATO_INFO[formatoTipo] ?? FORMATO_INFO.desconhecido;
  const router = useRouter();
  const [ativo, setAtivo] = useState(0);

  const [comentarioGeral, setComentarioGeral] = useState('');

  // Anexos que o cliente quer trocar (novas fotos/vídeos pra equipe usar
  // no lugar de alguma do post). Só entram no submit de "Pedir alteração".
  const [anexos, setAnexos] = useState<File[]>([]);
  const anexoInputRef = useRef<HTMLInputElement | null>(null);

  // Carrossel: marcação por card (t = índice). Reels/vídeo: por timestamp em s.
  const isCarrossel = formatoTipo === 'post' && arquivos.length > 1;
  const [marcacoes, setMarcacoes] = useState<{ t: number; texto: string }[]>([]);
  const [pausadoEm, setPausadoEm] = useState<number | null>(null);
  const [textoPausa, setTextoPausa] = useState('');

  // Comentário do card ATIVO (só carrossel): o campo escreve direto na
  // marcação do card — uma fonte só. Antes tinha um texto à parte + um
  // auto-save atrasado que, depois do "+ adicionar" (que limpava o campo),
  // apagava o comentário do card. Os pedidos por card sumiam antes do envio.
  const textoCardAtivo = marcacoes.find((m) => m.t === ativo)?.texto ?? '';
  function escreverNoCardAtivo(valor: string) {
    setMarcacoes((m) => {
      const outros = m.filter((x) => x.t !== ativo);
      if (!valor.trim()) return outros;
      return [...outros, { t: ativo, texto: valor }].sort((a, b) => a.t - b.t);
    });
  }

  const [loading, setLoading] = useState(false);
  const [modo, setModo] = useState<Modo>('idle');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<'aprovado' | 'alteracao' | 'cancelado' | null>(null);
  // Cancelar o post (não vai mais ser postado): pede confirmação antes.
  const [confirmandoCancelar, setConfirmandoCancelar] = useState(false);
  const [motivoCancelar, setMotivoCancelar] = useState('');

  // Status do rascunho: 'limpo' | 'salvando' | 'salvo' | 'erro'
  const [statusRascunho, setStatusRascunho] = useState<
    'limpo' | 'salvando' | 'salvo' | 'erro'
  >('limpo');
  const [ultimoSalvo, setUltimoSalvo] = useState<string | null>(null);

  const ativoArq = arquivos[ativo];

  // Persistência do rascunho — Supabase (cross-device). Se falhar, cai pro
  // localStorage como fallback do mesmo device (offline etc).
  const storageKey = tarefaId ? `lud:coment:${tarefaId}` : null;
  const rascunhoCarregado = useRef(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load inicial: tenta Supabase, cai pra localStorage se der erro/vazio
  useEffect(() => {
    if (!tarefaId) {
      rascunhoCarregado.current = true;
      return;
    }
    let ativo = true;
    (async () => {
      try {
        const r = await fetch(
          `/api/rascunho/aprovacao?tarefaId=${encodeURIComponent(tarefaId)}`,
        );
        if (!ativo) return;
        if (r.ok) {
          const j = await r.json();
          const temSupabase =
            (typeof j.comentarioGeral === 'string' && j.comentarioGeral.length > 0) ||
            (Array.isArray(j.marcacoes) && j.marcacoes.length > 0);
          if (temSupabase) {
            setComentarioGeral(j.comentarioGeral ?? '');
            setMarcacoes(Array.isArray(j.marcacoes) ? j.marcacoes : []);
            if (j.atualizadoEm) setUltimoSalvo(j.atualizadoEm);
            rascunhoCarregado.current = true;
            return;
          }
        }
      } catch {
        /* Supabase indisponível — segue pro fallback */
      }
      // Fallback: localStorage
      if (storageKey) {
        try {
          const raw = window.localStorage.getItem(storageKey);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (typeof parsed.comentarioGeral === 'string') {
              setComentarioGeral(parsed.comentarioGeral);
            }
            if (Array.isArray(parsed.marcacoes)) {
              setMarcacoes(parsed.marcacoes);
            }
          }
        } catch {
          /* ignora rascunho corrompido */
        }
      }
      rascunhoCarregado.current = true;
    })();
    return () => {
      ativo = false;
    };
  }, [tarefaId, storageKey]);

  // Auto-save debounced no Supabase + espelho local
  useEffect(() => {
    if (!tarefaId || !rascunhoCarregado.current) return;
    // Sempre espelha no localStorage (rápido, offline-friendly)
    if (storageKey) {
      try {
        if (comentarioGeral.trim() === '' && marcacoes.length === 0) {
          window.localStorage.removeItem(storageKey);
        } else {
          window.localStorage.setItem(
            storageKey,
            JSON.stringify({ comentarioGeral, marcacoes }),
          );
        }
      } catch {
        /* localStorage indisponível */
      }
    }
    // Debounce 800ms pro Supabase
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setStatusRascunho('limpo');
    debounceRef.current = setTimeout(async () => {
      setStatusRascunho('salvando');
      try {
        const r = await fetch('/api/rascunho/aprovacao', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ tarefaId, comentarioGeral, marcacoes }),
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        setStatusRascunho('salvo');
        setUltimoSalvo(new Date().toISOString());
      } catch {
        setStatusRascunho('erro');
      }
    }, 800);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [tarefaId, storageKey, comentarioGeral, marcacoes]);

  function limparRascunho() {
    if (storageKey) {
      try {
        window.localStorage.removeItem(storageKey);
      } catch {
        /* ok */
      }
    }
    if (tarefaId) {
      fetch(`/api/rascunho/aprovacao?tarefaId=${encodeURIComponent(tarefaId)}`, {
        method: 'DELETE',
      }).catch(() => {
        /* silencioso */
      });
    }
  }

  // Limpa estado de pausa ao trocar de slide (o campo do card já mostra o
  // comentário daquele card, direto das marcações).
  useEffect(() => {
    setPausadoEm(null);
    setTextoPausa('');
  }, [ativo, isCarrossel]);

  function adicionarMarcacao() {
    if (pausadoEm === null) return;
    const texto = textoPausa.trim();
    if (!texto) return;
    setMarcacoes((m) => [...m, { t: pausadoEm, texto }].sort((a, b) => a.t - b.t));
    setTextoPausa('');
  }

  function removerMarcacao(idx: number) {
    setMarcacoes((m) => m.filter((_, i) => i !== idx));
  }

  // Consolida o que vai pro Notion: marcações + comentário geral. Formato
  // depende do tipo: carrossel usa "Card N:", vídeo usa "[MM:SS]".
  const comentarioFinal = (() => {
    const partes: string[] = [];
    if (marcacoes.length > 0) {
      partes.push(
        marcacoes
          .map((m) =>
            isCarrossel
              ? `Card ${m.t + 1}: ${m.texto.trim()}`
              : `[${fmtTime(m.t)}] ${m.texto.trim()}`,
          )
          .join('\n'),
      );
    }
    const geral = comentarioGeral.trim();
    if (geral) partes.push(isCarrossel && marcacoes.length > 0 ? `Geral: ${geral}` : geral);
    return partes.join('\n\n').trim();
  })();

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLElement) {
        const tag = e.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      }
      if (e.key === 'ArrowLeft') setAtivo((a) => Math.max(0, a - 1));
      if (e.key === 'ArrowRight') setAtivo((a) => Math.min(arquivos.length - 1, a + 1));
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [arquivos.length]);

  async function aprovar() {
    if (!tarefaId) return;
    setLoading(true);
    setError(null);
    setModo('aprovando');
    try {
      const res = await fetch(`/api/tarefas/${tarefaId}/aprovar`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ comentario: comentarioFinal || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
      limparRascunho();
      setDone('aprovado');
      setTimeout(() => router.push(voltarPara), 1800);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
      setModo('idle');
    }
  }

  async function cancelarPost() {
    if (!tarefaId) return;
    setLoading(true);
    setError(null);
    setModo('cancelando');
    try {
      const res = await fetch(`/api/tarefas/${tarefaId}/cancelar`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ motivo: motivoCancelar.trim() || comentarioFinal || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
      limparRascunho();
      setConfirmandoCancelar(false);
      setDone('cancelado');
      setTimeout(() => router.push(voltarPara), 1800);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
      setModo('idle');
    }
  }

  async function pedirAlteracao() {
    if (!tarefaId) return;
    if (comentarioFinal.length < 3) {
      setError('Conta o que precisa ajustar antes de pedir alteração.');
      return;
    }
    setLoading(true);
    setError(null);
    setModo('pedindoAlteracao');
    try {
      // Sobe cada anexo DIRETO pro Google Drive via sessão resumable
      // (evita o limite de 4.5 MB do Vercel — arquivo não passa pelo serverless).
      // A tarefa NÃO fecha se algum falhar, cliente retenta sem perder comentário.
      let driveLink: string | null = null;
      const anexosEnviados: number[] = [];
      for (let i = 0; i < anexos.length; i++) {
        const arquivo = anexos[i];
        // 1) Pega URL de sessão resumable
        const initRes = await fetch(
          `/api/tarefas/${tarefaId}/upload-init`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              nome: arquivo.name,
              mimeType: arquivo.type || 'application/octet-stream',
              tamanho: arquivo.size,
            }),
          },
        );
        const initData = await initRes.json().catch(() => ({}));
        if (!initRes.ok) {
          setAnexos((prev) =>
            prev.filter((_, idx) => !anexosEnviados.includes(idx)),
          );
          throw new Error(
            `Falhou preparar upload de ${arquivo.name} (${(arquivo.size / 1024 / 1024).toFixed(1)}MB). ${
              initData.error ?? ''
            } Já enviei ${anexosEnviados.length}/${anexos.length}.`,
          );
        }
        // 2) PUT direto no Google Drive
        const upRes = await fetch(initData.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': arquivo.type || 'application/octet-stream' },
          body: arquivo,
        });
        const upData = { folderId: initData.folderId, driveLink: initData.driveLink };
        if (!upRes.ok) {
          setAnexos((prev) =>
            prev.filter((_, idx) => !anexosEnviados.includes(idx)),
          );
          throw new Error(
            `Falhou enviar ${arquivo.name} (${(arquivo.size / 1024 / 1024).toFixed(
              1,
            )}MB). Upload pro Google retornou ${upRes.status}. Já enviei ${anexosEnviados.length}/${anexos.length} arquivo${
              anexos.length > 1 ? 's' : ''
            }. Tente de novo com os que faltam.`,
          );
        }
        if (upData.driveLink) driveLink = upData.driveLink as string;
        anexosEnviados.push(i);
      }

      // Agora sim registra a alteração (JSON — comentário + contagem).
      const res = await fetch(`/api/tarefas/${tarefaId}/alterar`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          comentario: comentarioFinal,
          arquivosCount: anexosEnviados.length,
          driveLink,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
      limparRascunho();
      setAnexos([]);
      setDone('alteracao');
      setTimeout(() => router.push(voltarPara), 1800);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
      setModo('idle');
    }
  }

  async function comentarSemEncerrar() {
    if (!tarefaId) return;
    if (comentarioFinal.length < 2) {
      setError('Escreve algo antes de comentar.');
      return;
    }
    setLoading(true);
    setError(null);
    setModo('comentando');
    try {
      const res = await fetch(`/api/tarefas/${tarefaId}/comentar`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ comentario: comentarioFinal }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
      limparRascunho();
      setComentarioGeral('');
      setMarcacoes([]);
      // Não navega — fica na página pra outros opinarem
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
      setModo('idle');
    }
  }

  if (arquivos.length === 0) {
    return (
      <div className="card p-6 text-center text-[13px] text-mauve">
        Nenhum arquivo de pré-visualização anexado ainda.
      </div>
    );
  }

  return (
    <div
      className={
        tarefaId
          ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_clamp(380px,40%,560px)] lg:gap-6 lg:items-start'
          : ladoALado && legenda
            ? 'lg:grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-6 lg:items-start'
            : ''
      }
    >
      <div className="space-y-6">
      <Carousel
        arquivos={arquivos}
        ativo={ativo}
        setAtivo={setAtivo}
        aspect={info.aspect}
        bg={info.bg}
        onVideoPause={(t) => setPausadoEm(t)}
        onVideoPlay={() => setPausadoEm(null)}
      />

      {legenda && !(ladoALado && !tarefaId) && (
        <LegendaEditavel postId={postId} legendaInicial={legenda} />
      )}

      {ativoArq && (
        <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-t3">
          <span className="truncate">{ativoArq.name}</span>
          <a
            href={ativoArq.webViewLink}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 text-mauve transition hover:text-ink"
          >
            abrir no Drive ↗
          </a>
        </div>
      )}
      </div>

      {legenda && ladoALado && !tarefaId && (
        <div className="mt-6 lg:sticky lg:top-6 lg:mt-0">
          <LegendaEditavel postId={postId} legendaInicial={legenda} />
        </div>
      )}

      {tarefaId && (
        <div className="mt-6 lg:mt-0">
        <div className="card sticky bottom-2 sm:bottom-6 lg:bottom-auto lg:top-6 z-20 space-y-3 border border-[rgba(21,21,33,0.08)] bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(21,21,33,0.06)]">
          {(comentarioGeral || marcacoes.length > 0) && !done && (
            <div className="flex items-center justify-between gap-2 border-b border-[rgba(21,21,33,0.06)] pb-2 text-[10px] text-t3">
              <span
                style={{
                  color:
                    statusRascunho === 'salvando'
                      ? 'var(--prazo-chegando)'
                      : 'var(--t3)',
                }}
              >
                {statusRascunho === 'salvando'
                  ? '💾 Salvando…'
                  : statusRascunho === 'erro'
                    ? '✓ Salvo neste dispositivo'
                    : statusRascunho === 'salvo'
                      ? '✓ Rascunho salvo'
                      : ultimoSalvo
                        ? `Rascunho de ${new Date(ultimoSalvo).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
                        : '💾 Rascunho automático'}
              </span>
              <span className="text-t3">Volte quando quiser</span>
            </div>
          )}

          {marcacoes.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {marcacoes.map((m, i) => (
                <li
                  key={i}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] text-ink ${
                    isCarrossel && m.t === ativo
                      ? 'bg-[var(--cal-aprovacao-soft)]'
                      : 'bg-bgSoft'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => isCarrossel && setAtivo(m.t)}
                    className="font-mono text-[10px] font-semibold text-mauve transition hover:text-ink"
                    title={isCarrossel ? 'Ir pra esse card' : undefined}
                  >
                    {isCarrossel ? `Card ${m.t + 1}` : fmtTime(m.t)}
                  </button>
                  <span className="max-w-[200px] truncate">{m.texto}</span>
                  <button
                    type="button"
                    onClick={() => removerMarcacao(i)}
                    className="text-t3 transition hover:text-hubRed"
                    aria-label="Remover marcação"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}

          {isCarrossel && (
            <div className="rounded-xl border border-[rgba(21,21,33,0.1)] bg-bgSoft/60 p-2.5 space-y-2">
              <div className="flex items-center gap-2 text-[11px]">
                <span className="rounded bg-ink px-2 py-0.5 font-mono text-[10px] font-semibold text-white">
                  Card {ativo + 1} de {arquivos.length}
                </span>
                <span className="text-t2">
                  {marcacoes.some((m) => m.t === ativo)
                    ? 'Editando comentário desse card'
                    : 'Comentar nesse card'}
                </span>
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={textoCardAtivo}
                  onChange={(e) => escreverNoCardAtivo(e.target.value)}
                  placeholder="O que ajustar nesse card?"
                  className="input flex-1 text-[12px]"
                  onKeyDown={(e) => {
                    // Enter: já está anotado; vai pro próximo card.
                    if (e.key === 'Enter' && textoCardAtivo.trim()) {
                      e.preventDefault();
                      setAtivo((a) => Math.min(arquivos.length - 1, a + 1));
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => setAtivo((a) => Math.min(arquivos.length - 1, a + 1))}
                  disabled={!textoCardAtivo.trim() || ativo >= arquivos.length - 1}
                  className="btn-ghost shrink-0 text-[12px] disabled:opacity-40"
                  title="O comentário já fica salvo nesse card"
                >
                  {textoCardAtivo.trim() ? (ativo < arquivos.length - 1 ? '✓ anotado · próximo card' : '✓ anotado') : '+ adicionar'}
                </button>
              </div>
            </div>
          )}

          {pausadoEm !== null && (
            <div className="rounded-xl border border-navy/30 bg-bgSoft p-2.5 space-y-2">
              <div className="flex items-center gap-2 text-[11px]">
                <span className="rounded bg-ink px-2 py-0.5 font-mono text-[10px] font-semibold text-white">
                  📍 {fmtTime(pausadoEm)}
                </span>
                <span className="text-t2">Comentar nesse momento</span>
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={textoPausa}
                  onChange={(e) => setTextoPausa(e.target.value)}
                  placeholder="O que ajustar nesse trecho?"
                  className="input flex-1 text-[12px]"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && textoPausa.trim()) {
                      e.preventDefault();
                      adicionarMarcacao();
                    }
                  }}
                  autoFocus
                />
                <button
                  type="button"
                  onClick={adicionarMarcacao}
                  disabled={!textoPausa.trim()}
                  className="btn-ghost shrink-0 text-[12px] disabled:opacity-40"
                >
                  + adicionar
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="label">
              {aprovacaoColaborativa ? 'Comentário da equipe' : 'Comentário geral (opcional)'}
            </label>
            <textarea
              rows={aprovacaoColaborativa ? 8 : 5}
              value={comentarioGeral}
              onChange={(e) => setComentarioGeral(e.target.value)}
              placeholder={
                aprovacaoColaborativa
                  ? 'Escreve seu feedback. Vários da equipe podem opinar — só Aprovar/Reprovar fecham o post.'
                  : 'Algum recado pra equipe?'
              }
              className="input min-h-[120px] resize-y text-[13px]"
              disabled={loading || !!done}
            />
          </div>

          {/* Anexar fotos/vídeos pra "Pedir alteração" — cliente pode
              mandar novas mídias que quer trocar. Aparece sempre discreto;
              só é enviado se ele clicar em Pedir alteração. */}
          {!done && (
            <div className="rounded-xl border border-dashed border-[rgba(21,21,33,0.15)] bg-bgSoft/40 p-3">
              <input
                ref={anexoInputRef}
                type="file"
                accept="image/*,video/*"
                multiple
                onChange={(e) => {
                  const arr = Array.from(e.target.files ?? []);
                  setAnexos((prev) => [...prev, ...arr]);
                  if (e.target) e.target.value = '';
                }}
                className="hidden"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-t3">
                    Anexar fotos ou vídeos (opcional)
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-t3">
                    Envie novas mídias caso queira trocar alguma foto/vídeo.
                    Só entra na alteração — Aprovar ignora anexos.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => anexoInputRef.current?.click()}
                  disabled={loading}
                  className="btn-ghost shrink-0 text-[12px]"
                >
                  + escolher arquivos
                </button>
              </div>
              {anexos.length > 0 && (
                <>
                  <ul className="mt-2 space-y-1 text-[12px] text-t2">
                    {anexos.map((f, i) => {
                      const grande = f.size > 4 * 1024 * 1024;
                      return (
                        <li
                          key={i}
                          className={`flex items-center justify-between gap-2 rounded-md px-2 py-1.5 ${
                            grande
                              ? 'border border-hubRed/40 bg-hubRed/5'
                              : 'bg-white'
                          }`}
                        >
                          <span className="min-w-0 flex-1 truncate font-mono text-[11px]">
                            {f.name}
                          </span>
                          <span
                            className={`shrink-0 text-[10px] ${
                              grande ? 'font-semibold text-hubRed' : 'text-t3'
                            }`}
                          >
                            {(f.size / 1024 / 1024).toFixed(1)} MB
                            {grande && ' • acima do limite'}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setAnexos((prev) =>
                                prev.filter((_, j) => j !== i),
                              )
                            }
                            className="shrink-0 text-t3 transition hover:text-hubRed"
                            aria-label="Remover anexo"
                          >
                            ×
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  {anexos.some((f) => f.size > 4 * 1024 * 1024) && (
                    <p className="mt-1.5 text-[11px] leading-snug text-hubRed">
                      Cada arquivo precisa ficar abaixo de 4MB. Comprima
                      (ou tire foto em qualidade menor) antes de enviar.
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          {error && <p className="text-[12px] font-medium text-hubRed">{error}</p>}

          {done ? (
            <div className="text-center">
              <div className="text-[14px] font-semibold text-ink">
                {done === 'aprovado'
                  ? '✅ Aprovado pelo cliente'
                  : done === 'cancelado'
                    ? '🚫 Post cancelado'
                    : '🔁 Alteração solicitada'}
              </div>
              <p className="mt-1 text-[12px] text-mauve">
                {done === 'aprovado'
                  ? 'A gente segue daqui.'
                  : done === 'cancelado'
                    ? 'Ele não vai mais ser postado.'
                    : 'A gente vai ajustar e te avisa quando estiver pronto.'}
              </p>
              <p className="mt-2 text-[11px] text-t3">
                {voltarPara === '/' ? 'Voltando pro dashboard…' : 'Voltando pra etapa…'}
              </p>
            </div>
          ) : (
            (() => {
              const temComentario =
                marcacoes.length > 0 || comentarioGeral.trim() !== '';
              const totalMarcs = marcacoes.length;
              const blocoCancelar = confirmandoCancelar ? (
                <div
                  className="mt-3 space-y-2 rounded-lg border px-3 py-3"
                  style={{ borderColor: 'var(--prazo-atrasado)', background: 'var(--prazo-atrasado-soft)' }}
                >
                  <p className="text-[12px] font-semibold" style={{ color: 'var(--prazo-atrasado)' }}>
                    Cancelar este post? Ele não vai mais ser postado.
                  </p>
                  <textarea
                    value={motivoCancelar}
                    onChange={(e) => setMotivoCancelar(e.target.value)}
                    rows={2}
                    placeholder="Quer contar o motivo? (opcional)"
                    className="w-full rounded-md border border-[rgba(21,21,33,0.12)] bg-white px-2.5 py-2 text-[13px] outline-none"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmandoCancelar(false)}
                      disabled={loading}
                      className="btn-ghost w-full justify-center"
                    >
                      Voltar
                    </button>
                    <button
                      type="button"
                      onClick={cancelarPost}
                      disabled={loading}
                      className="btn-primary w-full justify-center"
                      style={{ background: 'var(--prazo-atrasado)' }}
                    >
                      {modo === 'cancelando' ? 'Cancelando…' : 'Sim, cancelar post'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-2 text-center">
                  <button
                    type="button"
                    onClick={() => setConfirmandoCancelar(true)}
                    disabled={loading}
                    className="text-[12px] font-medium text-t3 underline-offset-2 hover:underline"
                  >
                    Não quero mais esse post · cancelar
                  </button>
                </div>
              );
              if (aprovacaoColaborativa) {
                // Modo TKRA: vários da equipe podem opinar; só Aprovar/Reprovar fecham.
                return (
                  <div className="space-y-5">
                    {/* Bloco 1: comentar */}
                    <button
                      type="button"
                      onClick={comentarSemEncerrar}
                      disabled={loading || !temComentario}
                      className="btn-primary w-full justify-center whitespace-nowrap"
                    >
                      {modo === 'comentando' ? 'Enviando…' : '💬 Enviar comentário'}
                    </button>

                    {/* Separador com rótulo */}
                    <div className="relative pt-1">
                      <div className="absolute inset-x-0 top-1/2 h-px bg-[rgba(21,21,33,0.08)]" />
                      <div className="relative mx-auto inline-flex w-full justify-center">
                        <span className="bg-white px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-t3">
                          Quando o feedback estiver final
                        </span>
                      </div>
                    </div>

                    {/* Bloco 2: encerrar */}
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={aprovar}
                        disabled={loading}
                        className="inline-flex items-center justify-center gap-2 rounded-[10px] px-4 py-3 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
                        style={{ background: 'var(--prazo-em-dia)' }}
                      >
                        {modo === 'aprovando' ? 'Aprovando…' : '✓ Aprovar'}
                      </button>
                      <button
                        type="button"
                        onClick={pedirAlteracao}
                        disabled={loading || !temComentario}
                        className="inline-flex items-center justify-center gap-2 rounded-[10px] border px-4 py-3 text-sm font-semibold transition hover:opacity-90 disabled:opacity-50"
                        style={{
                          background: 'var(--prazo-hoje-soft)',
                          color: 'var(--prazo-hoje)',
                          borderColor: 'var(--prazo-hoje)',
                        }}
                      >
                        {modo === 'pedindoAlteracao' ? 'Enviando…' : '✏️ Reprovar'}
                      </button>
                    </div>
                    {blocoCancelar}
                  </div>
                );
              }
              return (
                <div className="space-y-2.5">
                  <div
                    className="rounded-lg px-3 py-2 text-[12px] leading-snug"
                    style={{
                      background: temComentario
                        ? 'var(--prazo-hoje-soft)'
                        : 'var(--prazo-em-dia-soft)',
                      color: temComentario
                        ? 'var(--prazo-hoje)'
                        : 'var(--prazo-em-dia)',
                    }}
                  >
                    {temComentario ? (
                      <>
                        Você adicionou{' '}
                        <b>
                          {totalMarcs > 0
                            ? `${totalMarcs} marcação${totalMarcs === 1 ? '' : 'ões'}`
                            : ''}
                          {totalMarcs > 0 && comentarioGeral.trim() ? ' + ' : ''}
                          {comentarioGeral.trim() ? 'um comentário' : ''}
                        </b>
                        . Clique em <b>Enviar pedido de alteração</b> pra mandar
                        pra equipe ajustar.
                      </>
                    ) : (
                      <>Tudo certo com o material? Clique em <b>Aprovar</b> pra liberar a postagem.</>
                    )}
                  </div>

                  <div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={aprovar}
                        disabled={loading}
                        className={`${temComentario ? 'btn-ghost' : 'btn-primary'} w-full justify-center whitespace-nowrap`}
                        style={
                          temComentario
                            ? undefined
                            : { background: 'var(--prazo-em-dia)' }
                        }
                      >
                        {modo === 'aprovando' ? 'Aprovando…' : '✓ Aprovar'}
                      </button>
                      <button
                        type="button"
                        onClick={pedirAlteracao}
                        disabled={loading}
                        className={`${temComentario ? 'btn-primary' : 'btn-ghost'} w-full justify-center whitespace-nowrap`}
                        style={
                          temComentario
                            ? { background: 'var(--prazo-hoje)' }
                            : undefined
                        }
                      >
                        {modo === 'pedindoAlteracao'
                          ? 'Enviando…'
                          : temComentario
                            ? '✏️ Enviar alteração'
                            : 'Pedir alteração'}
                      </button>
                    </div>
                    {blocoCancelar}
                  </div>
                </div>
              );
            })()
          )}
        </div>
        </div>
      )}
    </div>
  );
}

function Carousel({
  arquivos,
  ativo,
  setAtivo,
  aspect,
  bg,
  onVideoPause,
  onVideoPlay,
}: {
  arquivos: PreviewArquivo[];
  ativo: number;
  setAtivo: (n: number) => void;
  aspect: string;
  bg: string;
  onVideoPause?: (currentTime: number) => void;
  onVideoPlay?: () => void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const totalIndicadoresVisiveis = Math.min(arquivos.length, 12);

  // Arrastar com o MOUSE pra passar de arte (overflow nativo só deixa arrastar
  // no touch/trackpad; no desktop com mouse não dá — aqui habilitamos isso).
  const arrasto = useRef({ ativo: false, startX: 0, startScroll: 0, moveu: false });

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== 'mouse') return; // touch/trackpad já rolam nativo
    const el = trackRef.current;
    if (!el) return;
    const alvo = e.target as HTMLElement;
    // Não sequestra o clique dos controles (vídeo, áudio, botões, links, iframe).
    if (alvo.closest('video,audio,iframe,button,a,input,textarea')) return;
    arrasto.current = {
      ativo: true,
      startX: e.clientX,
      startScroll: el.scrollLeft,
      moveu: false,
    };
    el.style.scrollBehavior = 'auto'; // sem smooth enquanto arrasta
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!arrasto.current.ativo) return;
    const el = trackRef.current;
    if (!el) return;
    const dx = e.clientX - arrasto.current.startX;
    if (Math.abs(dx) > 3) arrasto.current.moveu = true;
    el.scrollLeft = arrasto.current.startScroll - dx;
  }

  function finalizarArrasto() {
    const el = trackRef.current;
    if (!arrasto.current.ativo || !el) return;
    arrasto.current.ativo = false;
    el.style.scrollBehavior = '';
    const w = el.clientWidth;
    if (w > 0) {
      const idx = Math.round(el.scrollLeft / w);
      setAtivo(Math.max(0, Math.min(arquivos.length - 1, idx)));
    }
  }

  // Mantém o slide ativo sincronizado com o scroll horizontal (drag/swipe).
  // Só atualiza quando o deslize PARA (antes, no meio do deslize do celular, o card
  // mudava e o efeito de baixo puxava o carrossel de volta: o cliente não conseguia passar).
  const ativoRef = useRef(ativo);
  ativoRef.current = ativo;
  const veioDoDeslize = useRef(false);
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    function onScroll() {
      if (!el) return;
      clearTimeout(t);
      t = setTimeout(() => {
        if (!el) return;
        const w = el.clientWidth;
        if (w === 0) return;
        const idx = Math.round(el.scrollLeft / w);
        if (idx !== ativoRef.current && idx >= 0 && idx < arquivos.length) {
          veioDoDeslize.current = true;
          setAtivo(idx);
        }
      }, 120);
    }
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      clearTimeout(t);
      el.removeEventListener('scroll', onScroll);
    };
  }, [arquivos.length, setAtivo]);

  // Quando ativo muda por seta/teclado, scrolla pro slide certo (não quando veio do próprio deslize).
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    if (veioDoDeslize.current) {
      veioDoDeslize.current = false;
      return;
    }
    const w = el.clientWidth;
    const target = w * ativo;
    if (Math.abs(el.scrollLeft - target) > 4) {
      el.scrollTo({ left: target, behavior: 'smooth' });
    }
  }, [ativo]);

  function ir(delta: number) {
    setAtivo(Math.max(0, Math.min(arquivos.length - 1, ativo + delta)));
  }

  return (
    // A mídia sempre cabe inteira na altura da tela (vertical 9:16 ou quadrado), em qualquer tamanho de tela.
    <div
      className={`mx-auto w-full space-y-3 ${
        aspect.includes('9/16') ? 'max-w-[calc((100svh-120px)*0.5625)]' : 'max-w-[min(calc(100svh-120px),720px)]'
      }`}
    >
      <div className="relative">
        <div
          ref={trackRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finalizarArrasto}
          onPointerLeave={finalizarArrasto}
          onDragStart={(e) => e.preventDefault()}
          className={`flex snap-x snap-mandatory overflow-x-auto min-h-fit rounded-2xl border border-[rgba(21,21,33,0.08)] ${bg} [scroll-behavior:smooth] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
            arquivos.length > 1 ? 'cursor-grab active:cursor-grabbing select-none' : ''
          }`}
        >
          {arquivos.map((a, idx) => (
            <div
              key={a.id}
              className={`shrink-0 basis-full snap-center ${aspect} relative ${bg}`}
            >
              <SlidePreview
                arquivo={a}
                prioridade={idx === ativo}
                isActive={idx === ativo}
                onVideoPause={onVideoPause}
                onVideoPlay={onVideoPlay}
              />
            </div>
          ))}
        </div>

        {arquivos.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => ir(-1)}
              disabled={ativo === 0}
              aria-label="Anterior"
              className="absolute left-2 top-1/2 z-20 -translate-y-1/2 rounded-full bg-white/90 px-3 py-1.5 text-[14px] shadow-sm transition hover:bg-white disabled:opacity-30"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={() => ir(1)}
              disabled={ativo === arquivos.length - 1}
              aria-label="Próximo"
              className="absolute right-2 top-1/2 z-20 -translate-y-1/2 rounded-full bg-white/90 px-3 py-1.5 text-[14px] shadow-sm transition hover:bg-white disabled:opacity-30"
            >
              ›
            </button>
            <div className="absolute right-3 top-3 rounded-full bg-black/50 px-2 py-0.5 text-[11px] font-semibold text-white">
              {ativo + 1} / {arquivos.length}
            </div>
          </>
        )}
      </div>

      {arquivos.length > 1 && (
        <div className="flex items-center justify-center gap-1.5">
          {Array.from({ length: totalIndicadoresVisiveis }).map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setAtivo(i)}
              aria-label={`Ir para o card ${i + 1}`}
              className={`h-1.5 rounded-full transition-all ${
                i === ativo ? 'w-5 bg-ink' : 'w-1.5 bg-[rgba(21,21,33,0.2)]'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Botão lupa — abre a imagem em overlay fullscreen com zoom.
 * Útil pros clientes verem detalhes sem precisar baixar.
 */
function AbrirFullscreen({ src, nome }: { src: string; nome: string }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setAberto(true);
        }}
        className="flex h-9 w-9 items-center justify-center rounded-full bg-white/90 backdrop-blur text-ink shadow-md hover:bg-white transition"
        title="Ver em tamanho real"
      >
        <span className="text-[16px]">🔍</span>
      </button>
      {aberto && (
        <div
          onClick={() => setAberto(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm cursor-zoom-out"
        >
          <img
            src={src}
            alt={nome}
            className="max-h-full max-w-full object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
          <button
            type="button"
            onClick={() => setAberto(false)}
            className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-ink shadow-md hover:bg-white transition"
            aria-label="Fechar"
          >
            ✕
          </button>
          <a
            href={src}
            download={nome}
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-4 right-4 inline-flex items-center gap-2 rounded-full bg-white/90 px-4 py-2 text-[13px] font-semibold text-ink shadow-md hover:bg-white transition"
          >
            ⬇ Baixar em alta
          </a>
        </div>
      )}
    </>
  );
}

function SlidePreview({
  arquivo,
  prioridade,
  isActive,
  onVideoPause,
  onVideoPlay,
}: {
  arquivo: PreviewArquivo;
  prioridade: boolean;
  isActive: boolean;
  onVideoPause?: (currentTime: number) => void;
  onVideoPlay?: () => void;
}) {
  const ehVideo = isVideo(arquivo.mimeType, arquivo.name);
  const ehImagem = isImage(arquivo.mimeType, arquivo.name);
  const ehAudio = isAudio(arquivo.mimeType, arquivo.name);
  const [imgFalhou, setImgFalhou] = useState(false);

  // URL servida pelo nosso proxy (autenticado server-side com a refresh token do Drive).
  // Funciona pro browser do cliente sem precisar de login Google.
  const proxySrc = `/api/drive/preview/${arquivo.id}`;

  if (ehVideo) {
    return (
      <video
        src={proxySrc}
        controls
        playsInline
        preload="metadata"
        className="absolute inset-0 h-full w-full bg-black object-contain"
        onPause={(e) => {
          // Ignora eventos de pause "naturais" no fim do vídeo
          const v = e.currentTarget;
          if (isActive && !v.ended && onVideoPause) {
            onVideoPause(v.currentTime);
          }
        }}
        onPlay={() => {
          if (isActive && onVideoPlay) onVideoPlay();
        }}
      />
    );
  }
  if (ehImagem) {
    if (imgFalhou) {
      return (
        <iframe
          src={`https://drive.google.com/file/d/${arquivo.id}/preview`}
          className="absolute inset-0 h-full w-full"
          allow="autoplay"
          allowFullScreen
        />
      );
    }
    return (
      <>
        <img
          src={proxySrc}
          alt={arquivo.name}
          className="absolute inset-0 h-full w-full object-contain"
          loading={prioridade ? 'eager' : 'lazy'}
          onError={() => setImgFalhou(true)}
        />
        {/* Controles no canto superior direito do slide:
            lupa (abre fullscreen) + download (baixa em alta pro Word) */}
        {isActive && (
          <div className="absolute right-2 top-2 flex gap-1 z-10">
            <AbrirFullscreen src={proxySrc} nome={arquivo.name} />
            <a
              href={proxySrc}
              download={arquivo.name}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/90 backdrop-blur text-ink shadow-md hover:bg-white transition"
              title="Baixar imagem em alta (pro Word, apresentação, etc)"
              onClick={(e) => e.stopPropagation()}
            >
              <span className="text-[16px]">⬇</span>
            </a>
          </div>
        )}
      </>
    );
  }
  if (ehAudio) {
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-mauve/10 px-6">
        <div className="flex flex-col items-center gap-2 text-mauve">
          <span className="text-[56px] leading-none">🎙</span>
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em]">
            áudio
          </span>
          <span className="max-w-full truncate text-[12px] text-t2" title={arquivo.name}>
            {arquivo.name}
          </span>
        </div>
        <audio
          src={proxySrc}
          controls
          preload="metadata"
          className="w-full max-w-md"
        />
      </div>
    );
  }
  return (
    <iframe
      src={`https://drive.google.com/file/d/${arquivo.id}/preview`}
      className="absolute inset-0 h-full w-full"
      allow="autoplay"
      allowFullScreen
    />
  );
}

