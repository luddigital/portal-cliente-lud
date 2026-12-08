/** Texto de uma seção do briefing: linhas "- " viram lista, linha em CAIXA ALTA vira subtítulo, link vira link. */
const URL_RE = /(https?:\/\/[^\s)]+)/g;

function ComLinks({ t }: { t: string }) {
  const partes = t.split(URL_RE);
  return (
    <>
      {partes.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="noreferrer" className="break-all font-semibold underline underline-offset-2">
            {p.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48)}
            {p.length > 56 ? '…' : ''}
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

export function TextoSecao({ texto }: { texto: string }) {
  const linhas = texto.split('\n');
  const blocos: React.ReactNode[] = [];
  let lista: string[] = [];
  const fechaLista = (k: number) => {
    if (!lista.length) return;
    blocos.push(
      <ul key={`l${k}`} className="flex list-disc flex-col gap-[3px] pl-[18px]">
        {lista.map((x, i) => (
          <li key={i}>
            <ComLinks t={x} />
          </li>
        ))}
      </ul>,
    );
    lista = [];
  };
  linhas.forEach((l, k) => {
    const x = l.trim();
    if (!x) {
      fechaLista(k);
      return;
    }
    const item = x.match(/^[-•]\s+(.*)$/);
    if (item) {
      lista.push(item[1]);
      return;
    }
    fechaLista(k);
    const letras = x.replace(/[^A-Za-zÀ-ú]/g, '');
    if (letras.length >= 3 && x.length <= 70 && letras === letras.toUpperCase()) {
      blocos.push(
        <span key={k} className="mt-1.5 block text-[10.5px] font-extrabold tracking-[0.08em] text-[#8A8A90]">
          {x}
        </span>,
      );
      return;
    }
    blocos.push(
      <p key={k}>
        <ComLinks t={x} />
      </p>,
    );
  });
  fechaLista(linhas.length);
  return <div className="flex flex-col gap-2 text-[13.5px] leading-[1.6] text-[#26262B]">{blocos}</div>;
}
