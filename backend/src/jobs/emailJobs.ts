import { z } from 'zod';

export const EMAIL_QUEUE_NAME = 'email';
export const INVITATION_JOB = 'invitation';
export const MESSAGE_JOB = 'message';
export const NOTIFICATION_JOB = 'notification';

/**
 * Le jeton d'invitation n'existe qu'en clair ici (la base n'en garde que l'empreinte) : il doit
 * accompagner le job pour figurer dans le lien de l'e-mail. Redis n'est pas exposé hors de Docker.
 */
export const invitationJobSchema = z.object({
  invitationId: z.string().uuid(),
  token: z.string().min(1).max(200),
});

export type InvitationJobPayload = z.infer<typeof invitationJobSchema>;

/** Copies e-mail d'un message envoyé : le job ne contient que l'identifiant, le worker relit le message en base. */
export const messageJobSchema = z.object({ messageId: z.string().uuid() });

export type MessageJobPayload = z.infer<typeof messageJobSchema>;

export const notificationJobSchema = z.object({ notificationId: z.string().uuid(), to: z.string().email(), title: z.string().min(1).max(200), body: z.string().max(2000) });
export type NotificationJobPayload = z.infer<typeof notificationJobSchema>;

/** Ce que les services savent de la file : ils ne connaissent ni BullMQ ni Redis. */
export interface EmailJobPublisher {
  enqueueInvitation(payload: InvitationJobPayload): Promise<void>;
  enqueueMessage(payload: MessageJobPayload): Promise<void>;
  enqueueNotification?(payload: NotificationJobPayload): Promise<void>;
}

export const DEFAULT_BACKOFF_DELAY_MS = 30_000;

/** 3 tentatives avec un délai croissant (30 s puis 60 s) ; les jobs réussis disparaissent, les échecs restent 24 h. */
export function emailJobOptions(backoffDelayMs: number = DEFAULT_BACKOFF_DELAY_MS) {
  return {
    attempts: 3,
    backoff: { type: 'exponential' as const, delay: backoffDelayMs },
    removeOnComplete: true,
    removeOnFail: { age: 24 * 60 * 60 },
  };
}
