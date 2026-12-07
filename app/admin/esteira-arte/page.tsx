import { redirect } from 'next/navigation';

/** A área de arte agora é a mesma da equipe de design (/equipe/arte). */
export default function EsteiraArtePage() {
  redirect('/equipe/arte?quem=todas');
}
