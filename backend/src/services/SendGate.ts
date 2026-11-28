import type { RoleCode } from '../domain/roles';

export interface SendActor {
  id: string;
  roles: readonly RoleCode[];
}

/**
 * Points d'accroche des contrôles d'envoi (bannissement, validation des élèves, quotas).
 *
 * Module 14 : `BanSendGate` applique le bannissement (RG32). Les quotas (RG26 à RG30, module 16) ne sont PAS
 * encore branchés : `beforeRelease` délègue à `AllowAllSendGate`, qui laisse tout passer. Tant que le module 16
 * n'est pas livré, aucun plafond journalier n'est appliqué.
 */
export interface SendGate {
  /** Appelé avant tout traitement : lève une erreur si l'expéditeur n'a pas le droit d'envoyer (banni). */
  assertCanSend(actor: SendActor): Promise<void>;
  /** Appelé une fois les destinataires connus : lève une erreur si le plafond du jour serait dépassé. */
  beforeRelease(actor: SendActor, recipientCount: number): Promise<void>;
}

export class AllowAllSendGate implements SendGate {
  async assertCanSend(): Promise<void> {
    // Provisoire : voir ci-dessus.
  }

  async beforeRelease(): Promise<void> {
    // Provisoire : voir ci-dessus.
  }
}

/** RG32 : un banni ne peut ni envoyer ni répondre. Le contrôle des quotas est délégué à `inner` (provisoire jusqu'au module 16). */
export class BanSendGate implements SendGate {
  constructor(
    private readonly bans: { assertNotBanned(userId: string): Promise<void> },
    private readonly inner: SendGate = new AllowAllSendGate(),
  ) {}

  async assertCanSend(actor: SendActor): Promise<void> {
    await this.bans.assertNotBanned(actor.id);
    await this.inner.assertCanSend(actor);
  }

  async beforeRelease(actor: SendActor, recipientCount: number): Promise<void> {
    await this.inner.beforeRelease(actor, recipientCount);
  }
}
