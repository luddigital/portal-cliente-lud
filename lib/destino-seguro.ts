/**
 * Confere um caminho de "voltar pra cá depois do login" (?next=). Só aceita
 * caminho interno do portal: nada de outro site, nada de /login ou /api.
 */
export function destinoSeguro(next: unknown): string | null {
  if (typeof next !== 'string') return null;
  const v = next.trim();
  if (!v.startsWith('/') || v.startsWith('//') || v.startsWith('/\\')) return null;
  if (v.length > 600) return null;
  if (/^\/(login|api|_next)(\/|\?|$)/.test(v)) return null;
  return v;
}
