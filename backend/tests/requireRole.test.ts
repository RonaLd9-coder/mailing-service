import type { Request, Response } from 'express';
import type { RoleCode } from '../src/domain/roles';
import { requireRole } from '../src/middlewares/requireRole';
import type { PublicUser } from '../src/services/AuthService';

function userWith(...roles: RoleCode[]): PublicUser {
  return { id: 'u1', email: 'u1@test.local', firstName: 'A', lastName: 'B', roles };
}

/** Exécute le middleware et renvoie ce qui a été passé à next() (undefined = accès accordé). */
function run(user: PublicUser | undefined, ...allowed: RoleCode[]): unknown {
  const next = jest.fn();
  requireRole(...allowed)({ user } as unknown as Request, {} as Response, next);
  expect(next).toHaveBeenCalledTimes(1);
  return next.mock.calls[0]?.[0];
}

describe('requireRole', () => {
  it('accorde l\'accès si l\'utilisateur possède le rôle', () => {
    expect(run(userWith('ADMIN'), 'ADMIN')).toBeUndefined();
  });

  it('accorde l\'accès si l\'un des rôles de l\'utilisateur est autorisé (multi-rôles, RG07)', () => {
    expect(run(userWith('ELEVE', 'PROFESSEUR'), 'PROFESSEUR', 'ADMIN')).toBeUndefined();
  });

  it('refuse avec 403 un rôle non autorisé', () => {
    expect(run(userWith('ELEVE'), 'ADMIN')).toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
  });

  it('ne considère pas ADMIN comme ADMINISTRATION : les deux rôles sont distincts', () => {
    expect(run(userWith('ADMIN'), 'ADMINISTRATION')).toMatchObject({ statusCode: 403 });
    expect(run(userWith('ADMINISTRATION'), 'ADMIN')).toMatchObject({ statusCode: 403 });
  });

  it('refuse avec 401 quand aucun utilisateur n\'est authentifié', () => {
    expect(run(undefined, 'ADMIN')).toMatchObject({ statusCode: 401, code: 'UNAUTHENTICATED' });
  });
});
