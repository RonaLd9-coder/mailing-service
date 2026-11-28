import { ApiError } from '../api/client';
import { formatDateTime } from './format';

interface FieldDetail {
  path?: string;
  message?: string;
}

/** Message lisible pour l'utilisateur : les messages de l'API sont déjà en français. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 429) {
      return 'Trop de tentatives. Réessayez dans quelques minutes.';
    }
    const details = (error.details as { details?: unknown } | null)?.details;
    if (error.code === 'VALIDATION_ERROR' && Array.isArray(details)) {
      const first = details[0] as FieldDetail | undefined;
      if (first?.message) {
        return first.message;
      }
    }
    // RG32 : l'API joint la date de fin du bannissement, affichée ici dans le fuseau de l'utilisateur.
    if (error.code === 'BANNED' && typeof (details as { endsAt?: unknown } | undefined)?.endsAt === 'string') {
      return `Vous êtes banni jusqu'au ${formatDateTime((details as { endsAt: string }).endsAt)} : l'envoi de messages est suspendu. Vous pouvez toujours lire, ranger et supprimer vos messages.`;
    }
    return error.message;
  }
  return "Le serveur ne répond pas. Vérifiez votre connexion et réessayez.";
}

/** Erreurs de validation par champ, pour les afficher sous les champs du formulaire. */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || error.code !== 'VALIDATION_ERROR') {
    return {};
  }
  const details = (error.details as { details?: unknown } | null)?.details;
  if (!Array.isArray(details)) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const item of details as FieldDetail[]) {
    if (item.path && item.message && !(item.path in result)) {
      result[item.path] = item.message;
    }
  }
  return result;
}
