import { Prisma } from '@prisma/client';

/** Violation d'une contrainte d'unicité (code Prisma P2002). */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
