import type { NewRefreshToken, RefreshTokenStore } from './contracts';
import { prisma } from './prismaClient';

export class RefreshTokenRepository implements RefreshTokenStore {
  async create(data: NewRefreshToken & { userId: string }): Promise<void> {
    await prisma.refreshToken.create({ data });
  }

  async findActiveByHash(tokenHash: string, now: Date): Promise<{ id: string; userId: string } | null> {
    return prisma.refreshToken.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: now } },
      select: { id: true, userId: true },
    });
  }

  async rotate(args: { oldHash: string; now: Date; userId: string; next: NewRefreshToken }): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      // La condition revokedAt = null fait de cette mise à jour un « premier arrivé, premier servi » :
      // deux rafraîchissements simultanés avec le même jeton ne peuvent pas réussir tous les deux.
      const revoked = await tx.refreshToken.updateMany({
        where: { tokenHash: args.oldHash, revokedAt: null, expiresAt: { gt: args.now } },
        data: { revokedAt: args.now },
      });
      if (revoked.count !== 1) {
        return false;
      }
      await tx.refreshToken.create({ data: { userId: args.userId, ...args.next } });
      return true;
    });
  }

  async revokeByHash(tokenHash: string, now: Date): Promise<void> {
    await prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: now },
    });
  }
}
