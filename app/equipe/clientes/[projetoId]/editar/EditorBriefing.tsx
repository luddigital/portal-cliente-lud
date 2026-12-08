'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

type Secao = { titulo: string; texto: string };
type LinkC = { nome: string; url: string };

const campo = 'w-full rounded-[12px] border border-[#E2E2E5] bg-white px-3 py-2 text-[13.5px] outline-none focus:border-[#111113]';

function Secoes({ titulo, lista, mudar }: { titulo: string; lista: Secao[]; mudar: (l: Secao[]) => void }) {
  const set = (i: number, k: keyof Secao, v: string) => mudar(lista.map((s, j) => (j === i ? { ...s, [k]: v } : s)));
  const mover = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= lista.length) return;
    const l = [...lista];
    [l[i], l[j]] = [l[j], l[i]];
    mudar(l);
  };
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-[18px] font-extrabold">{titulo}</h2>
      {lista.map((s, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-[18px] border border-[#E9E9EB] bg-white p-4">
          <div className="flex items-center gap-2">
            <input aria-label="Título da seção" className={`${campo} font-bold`} value={s.titulo} onChange={(e) => set(i, 'titulo', e.target.value)} />
            <button type="button" aria-label="Subir" onClick={() => mover(i, -1)} className="rounded-full border border-[#E2E2E5] px-2.5 py-1 text-[12px]">↑</button>
            <button type="button" aria-label="Descer" onClick={() => mover(i, 1)} className="rounded-full border border-[#E2E2E5] px-2.5 py-1 text-[12px]">↓</button>
            <button type="button" onClick={() => mudar(lista.filter((_, j) => j !== i))} className="rounded-full border border-[#E2E2E5] px-3 py-1 text-[12px] text-[#7E211C]">Tirar</button>
          </div>
          <textarea aria-label="Texto da seção" className={`${campo} min-h-[140px] leading-[1.55]`} value={s.texto} onChange={(e) => set(i, 'texto', e.target.value)} />
        </div>
      ))}
      <button type="button" onClick={() => mudar([...lista, { titulo: 'Nova seção', texto: '' }])} className="self-start rounded-full border border-dashed border-[#C9C9CE] px-4 py-1.5 text-[12.5px] font-semibold text-[#46464B]">
        + Seção
      </button>
    </section>
  );
}

export function EditorBriefing({ projetoId, handle, inicial }: { projetoId: string; handle: string; inicial: { briefing: Secao[]; identidade: Secao[]; links: LinkC[]; pastaIdentidadeUrl: string } }) {
  const router = useRouter();
  const [briefing, setBriefing] = useState(inicial.briefing);
  const [identidade, setIdentidade] = useState(inicial.identidade);
  const [links, setLinks] = useState(inicial.links);
  const [pasta, setPasta] = useState(inicial.pastaIdentidadeUrl);
  const [msg, setMsg] = useState('');
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    setSalvando(true);
    setMsg('');
    const r = await fetch(`/api/clientes/${projetoId}/briefing`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ briefing, identidade, links, pastaIdentidadeUrl: pasta }),
    }).catch(() => null);
    setSalvando(false);
    if (r?.ok) router.push(`/equipe/clientes/${projetoId}`);
    else setMsg('Não salvou. Tente de novo.');
  }

  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-5 pb-24">
      <header className="flex items-end justify-between gap-4">
        <div>
          <p className="text-[12.5px] font-bold text-[#46464B]">Editar · {handle}</p>
          <h1 className="text-[30px] font-extrabold leading-[1.15] tracking-[-0.02em]">Briefing e identidade</h1>
        </div>
        <div className="flex items-center gap-2">
          <Link href={`/equipe/clientes/${projetoId}`} className="rounded-full border border-[#D6D6D9] bg-white px-3.5 py-[7px] text-[12.5px] font-bold">
            Cancelar
          </Link>
          <button type="button" disabled={salvando} onClick={salvar} className="rounded-full bg-[#2E7D4F] px-4 py-[7px] text-[12.5px] font-bold text-white disabled:opacity-50">
            {salvando ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </header>
      {msg && <p className="text-[13px] text-[#B42318]">{msg}</p>}

      <section className="flex flex-col gap-2 rounded-[18px] border border-[#E9E9EB] bg-white p-4">
        <label className="flex flex-col gap-1.5 text-[10.5px] font-extrabold tracking-[0.08em] text-[#8A8A90]">
          PASTA DA IDENTIDADE NO DRIVE
          <input className={campo} placeholder="Cole o link da pasta" value={pasta} onChange={(e) => setPasta(e.target.value)} />
        </label>
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Secoes titulo="Briefing" lista={briefing} mudar={setBriefing} />
        <div className="flex flex-col gap-5">
          <section className="flex flex-col gap-2">
            <h2 className="text-[18px] font-extrabold">Atalhos</h2>
            {links.map((l, i) => (
              <div key={i} className="flex gap-2">
                <input aria-label="Nome do atalho" className={campo} value={l.nome} onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, nome: e.target.value } : x)))} />
                <input aria-label="Link" className={campo} value={l.url} onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
                <button type="button" onClick={() => setLinks(links.filter((_, j) => j !== i))} className="rounded-full border border-[#E2E2E5] px-3 text-[12px] text-[#7E211C]">
                  Tirar
                </button>
              </div>
            ))}
            <button type="button" onClick={() => setLinks([...links, { nome: '', url: '' }])} className="self-start rounded-full border border-dashed border-[#C9C9CE] px-4 py-1.5 text-[12.5px] font-semibold text-[#46464B]">
              + Atalho
            </button>
          </section>
          <Secoes titulo="Identidade visual" lista={identidade} mudar={setIdentidade} />
        </div>
      </div>
    </div>
  );
}
