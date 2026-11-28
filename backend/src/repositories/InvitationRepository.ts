import type { Prisma } from '@prisma/client';
import type { InvitationStore, InvitationWithUser } from './contracts';
import { prisma } from './prismaClient';

const withUser = {
  user: {
    select: { id: true, email: true, firstName: true, lastName: true, status: true, emailVerifiedAt: true },
  },
} satisfies Prisma.InvitationInclude;

type InvitationRow = Prisma.InvitationGetPayload<{ include: typeof withUser }>;

function toRecord(row: InvitationRow): InvitationWithUser {
  return {
    id: row.id,
    tokenHash: row.tokenHash,
    userId: row.userId,
    expiresAt: row.expiresAt,
    usedAt: row.usedAt,
    user: {
      id: row.user.id,
      email: row.user.email,
      firstName: row.user.firstName,
      lastName: row.user.lastName,
      status: row.user.status,
    },
  };
}

export class InvitationRepository implements InvitationStore {
  async replacePending(args: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    createdById: string | null;
    now: Date;
  }): Promise<{ id: string }> {
    return prisma.$transaction(async (tx) => {
      await tx.invitation.updateMany({
        where: { userId: args.userId, usedAt: null, expiresAt: { gt: args.now } },
        data: { expiresAt: args.now },
      });
      return tx.invitation.create({
        data: {
          userId: args.userId,
          tokenHash: args.tokenHash,
          expiresAt: args.expiresAt,
          createdById: args.createdById,
        },
        select: { id: true },
      });
    });
  }

  async findByTokenHash(tokenHash: string): Promise<InvitationWithUser | null> {
    const row = await prisma.invitation.findUnique({ where: { tokenHash }, include: withUser });
    return row ? toRecord(row) : null;
  }

  async findById(id: string): Promise<InvitationWithUser | null> {
    const row = await prisma.invitation.findUnique({ where: { id }, include: withUser });
    return row ? toRecord(row) : null;
  }

  async consume(args: {
    tokenHash: string;
    now: Date;
    passwordHash: string;
  }): Promise<{ userId: string } | null> {
    return prisma.$transaction(async (tx) => {
      const invitation = await tx.invitation.findUnique({
        where: { tokenHash: args.tokenHash },
        include: withUser,
      });
      if (!invitation || invitation.user.status === 'DISABLED') {
        return null;
      }

      // « Premier arrivé, premier servi » : deux activations simultanées du même lien ne peuvent pas réussir toutes les deux.
      const claimed = await tx.invitation.updateMany({
        where: { id: invitation.id, usedAt: null, expiresAt: { gt: args.now } },
        data: { usedAt: args.now },
      });
      if (claimed.count !== 1) {
        return null;
      }

      await tx.user.update({
        where: { id: invitation.userId },
        data: {
          passwordHash: args.passwordHash,
          status: 'ACTIVE',
          emailVerifiedAt: invitation.user.emailVerifiedAt ?? args.now,
        },
      });
      // Un nouveau mot de passe (activation, ou oubli réglé par une nouvelle invitation) ferme les anciennes sessions.
      await tx.refreshToken.updateMany({
        where: { userId: invitation.userId, revokedAt: null },
        data: { revokedAt: args.now },
      });
      return { userId: invitation.userId };
    });
  }
}
