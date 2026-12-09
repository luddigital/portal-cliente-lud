/**
 * Compara dois textos palavra por palavra e marca o que é novo no atual
 * (pra destacar na copy só o que foi alterado).
 */
export type Trecho = { t: string; novo: boolean };

export function diffPalavras(anterior: string, atual: string): Trecho[] {
  const a = anterior.split(/(\s+)/).filter((x) => x !== '');
  const b = atual.split(/(\s+)/).filter((x) => x !== '');
  // Textos grandes demais: não compara (evita travar).
  if (a.length * b.length > 4_000_000) return [{ t: atual, novo: false }];
  const n = a.length;
  const m = b.length;
  const L: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: Trecho[] = [];
  const push = (t: string, novo: boolean) => {
    // Espaço entre dois trechos novos fica novo também (destaque contínuo).
    const ult = out[out.length - 1];
    if (ult && ult.novo === novo) ult.t += t;
    else out.push({ t, novo });
  };
  let i = 0;
  let j = 0;
  while (j < m) {
    if (i < n && a[i] === b[j]) {
      push(b[j], false);
      i++;
      j++;
    } else if (i < n && L[i + 1][j] >= L[i][j + 1]) i++;
    else {
      push(b[j], !/^\s+$/.test(b[j]));
      j++;
    }
  }
  return out;
}

/** O texto mudou? (ignora diferenças só de espaços). */
export const mudou = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() !== b.replace(/\s+/g, ' ').trim();
