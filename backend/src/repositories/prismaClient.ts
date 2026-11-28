import { PrismaClient } from '@prisma/client';

/** Seule couche autorisée à importer le client Prisma : les repositories. */
export const prisma = new PrismaClient();

export async function disconnectPrisma(): Promise<void> {
  await prisma.$disconnect();
}