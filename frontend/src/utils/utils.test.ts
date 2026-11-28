import { describe, expect, it } from 'vitest';
import { makeSessionUser } from '../test/render';
import { assignableRoles, canManageAccounts, canManageTarget, hasAnyRole, isAdmin } from './roles';

describe('utils/roles', () => {
  it('droits de gestion des comptes', () => {
    expect(canManageAccounts(makeSessionUser(['ADMIN']))).toBe(true);
    expect(canManageAccounts(makeSessionUser(['ADMINISTRATION']))).toBe(true);
    expect(canManageAccounts(makeSessionUser(['PROFESSEUR']))).toBe(false);
    expect(canManageAccounts(null)).toBe(false);
    expect(isAdmin(makeSessionUser(['ADMINISTRATION']))).toBe(false);
    expect(hasAnyRole(makeSessionUser(['ELEVE']), ['ADMIN', 'ELEVE'])).toBe(true);
  });

  it('rôles attribuables : ADMIN tous, ADMINISTRATION élève/professeur seulement', () => {
    expect(assignableRoles(makeSessionUser(['ADMIN']))).toHaveLength(4);
    expect(assignableRoles(makeSessionUser(['ADMINISTRATION']))).toEqual(['ELEVE', 'PROFESSEUR']);
    expect(assignableRoles(makeSessionUser(['ELEVE']))).toEqual([]);
  });

  it('l\'administration ne gère pas les comptes ADMIN ni ADMINISTRATION', () => {
    const administration = makeSessionUser(['ADMINISTRATION']);
    expect(canManageTarget(administration, ['ELEVE', 'PROFESSEUR'])).toBe(true);
    expect(canManageTarget(administration, ['ELEVE', 'ADMINISTRATION'])).toBe(false);
    expect(canManageTarget(administration, ['ADMIN'])).toBe(false);
    expect(canManageTarget(makeSessionUser(['ADMIN']), ['ADMIN'])).toBe(true);
  });
});

describe('utils/errors : bannissement (RG32)', () => {
  it("BANNED : le message contient la date de fin de la sanction, formatée pour l'utilisateur", async () => {
    const { ApiError } = await import('../api/client');
    const { errorMessage } = await import('./errors');
    const error = new ApiError(403, 'BANNED', 'Vous êtes temporairement banni', {
      code: 'BANNED',
      message: 'Vous êtes temporairement banni',
      details: { endsAt: '2026-11-26T08:00:00.000Z', kind: 'AUTO' },
    });
    const message = errorMessage(error);
    expect(message).toContain("Vous êtes banni jusqu'au");
    expect(message).toContain('2026');
    expect(message).toContain('lire, ranger et supprimer');
  });

  it('BANNED sans date : le message de l\'API est conservé', async () => {
    const { ApiError } = await import('../api/client');
    const { errorMessage } = await import('./errors');
    const error = new ApiError(403, 'BANNED', 'Message du serveur', { code: 'BANNED', message: 'Message du serveur', details: null });
    expect(errorMessage(error)).toBe('Message du serveur');
  });
});
