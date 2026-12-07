import type { SessionPayload } from '@/lib/auth';
import { env } from '@/lib/env';

/** Admin da Lud. ou colaborador (Prestadores de Serviço): quem pode mexer nas tarefas internas. */
export function ehDaEquipe(session: SessionPayload | null): boolean {
  if (!session) return false;
  return env.auth.adminEmails.includes(session.email.trim().toLowerCase()) || !!session.colaboradorId;
}

/** Primeiro mês que já roda no portal pra equipe de arte. */
export const ARTE_NO_PORTAL_DESDE = '2027-01-01';
