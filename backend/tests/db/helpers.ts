import { PrismaClient } from '@prisma/client';

/**
 * Les tests vident les tables : on refuse de tourner contre autre chose que la base jetable db-test.
 */
export function createTestPrisma(): PrismaClient {
  const url = process.env.DATABASE_URL ?? '';
  if (!url.includes('localhost:55432')) {
    throw new Error(
      'Les tests de base doivent cibler la base jetable db-test (localhost:55432). Voir les commandes du module 1.',
    );
  }
  return new PrismaClient();
}

export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "AuditLog","Notification","Ban","QuotaUsage","QuotaPolicy","FilterRule",' +
      '"ValidationRequest","Attachment","Folder","MailboxEntry","MessageRecipient","Message",' +
      '"Conversation","Invitation","RefreshToken","UserTag","Tag","SendRule","UserRole","User",' +
      '"Role","SystemSetting" RESTART IDENTITY CASCADE',
  );
}