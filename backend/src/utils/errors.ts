export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Ressource introuvable') {
    super(404, 'NOT_FOUND', message);
  }
}

/** 401 : l'utilisateur n'est pas (ou plus) authentifié. */
export class AuthError extends AppError {
  constructor(code = 'UNAUTHENTICATED', message = 'Authentification requise.') {
    super(401, code, message);
  }
}

/** 403 : authentifié, mais sans le droit d'effectuer l'action. */
export class ForbiddenError extends AppError {
  constructor(code = 'FORBIDDEN', message = "Vous n'avez pas les droits nécessaires.") {
    super(403, code, message);
  }
}

/** 400 : les données envoyées ne respectent pas le format attendu (Zod). */
export class ValidationError extends AppError {
  constructor(details: unknown, message = 'Les données envoyées sont invalides.') {
    super(400, 'VALIDATION_ERROR', message, details);
  }
}

/** 409 : l'action est impossible dans l'état actuel de la ressource. */
export class ConflictError extends AppError {
  constructor(code = 'CONFLICT', message = "L'action est impossible dans l'état actuel.") {
    super(409, code, message);
  }
}

/** 410 : invitation absente, expirée ou déjà utilisée (un seul message : on ne révèle pas lequel). */
export class InvitationError extends AppError {
  constructor() {
    super(410, 'INVITATION_INVALID', 'Cette invitation est invalide ou a expiré.');
  }
}

/** 429 : limitation de débit atteinte. */
export class TooManyRequestsError extends AppError {
  constructor(message = 'Trop de tentatives. Réessayez dans quelques minutes.') {
    super(429, 'TOO_MANY_REQUESTS', message);
  }
}

/** 422 : la requête est bien formée mais viole une règle de gestion (ou un fichier est inexploitable). */
export class UnprocessableError extends AppError {
  constructor(code: string, message: string, details?: unknown) {
    super(422, code, message, details);
  }
}

/** 422 : un destinataire ou un groupe choisi n'est pas autorisé (RG09 à RG12). */
export class RecipientError extends AppError {
  constructor(code: string, message: string, details?: unknown) {
    super(422, code, message, details);
  }
}

/** 403 BANNED : l'expéditeur est banni (RG32). `details.endsAt` permet à l'interface d'afficher la date de fin. */
export class BannedError extends AppError {
  constructor(details: { endsAt: Date; kind: 'MANUAL' | 'AUTO' }) {
    super(
      403,
      'BANNED',
      "Vous êtes temporairement banni : l'envoi de messages est suspendu. Vous pouvez toujours lire, ranger et supprimer vos messages.",
      { endsAt: details.endsAt.toISOString(), kind: details.kind },
    );
  }
}
