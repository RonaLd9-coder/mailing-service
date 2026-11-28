import { allowedTargetRoles, canReach, canSendToGroups, hasIndividualRecipientCap } from '../src/domain/sending';
import { visibleRecipients } from '../src/domain/visibility';
import { DEFAULT_SEND_RULES } from './helpers/directoryFakes';

describe('matrice d\'envoi (RG10)', () => {
  it('un élève écrit aux élèves, professeurs et à l\'administration, jamais à l\'ADMIN (H2)', () => {
    const allowed = allowedTargetRoles(DEFAULT_SEND_RULES, ['ELEVE']);
    expect([...allowed].sort()).toEqual(['ADMINISTRATION', 'ELEVE', 'PROFESSEUR']);
    expect(allowed.has('ADMIN')).toBe(false);
  });

  it.each(['PROFESSEUR', 'ADMINISTRATION', 'ADMIN'] as const)('%s écrit à tous les rôles', (role) => {
    expect(allowedTargetRoles(DEFAULT_SEND_RULES, [role]).size).toBe(4);
  });

  it('multi-rôles : union des droits de chaque rôle', () => {
    const allowed = allowedTargetRoles(DEFAULT_SEND_RULES, ['ELEVE', 'PROFESSEUR']);
    expect(allowed.has('ADMIN')).toBe(true);
  });

  it('un destinataire est joignable si un de ses rôles est autorisé', () => {
    const allowed = allowedTargetRoles(DEFAULT_SEND_RULES, ['ELEVE']);
    expect(canReach(allowed, ['ADMIN'])).toBe(false);
    expect(canReach(allowed, ['ADMIN', 'PROFESSEUR'])).toBe(true);
    expect(canReach(allowed, [])).toBe(false);
  });
});

describe('groupes et plafond individuel (RG11, RG12)', () => {
  it('seuls PROFESSEUR, ADMINISTRATION et ADMIN écrivent aux groupes', () => {
    expect(canSendToGroups(['ELEVE'])).toBe(false);
    expect(canSendToGroups(['PROFESSEUR'])).toBe(true);
    expect(canSendToGroups(['ELEVE', 'ADMINISTRATION'])).toBe(true);
  });

  it('le plafond individuel ne s\'applique qu\'aux comptes sans droit de groupe', () => {
    expect(hasIndividualRecipientCap(['ELEVE'])).toBe(true);
    expect(hasIndividualRecipientCap(['ELEVE', 'PROFESSEUR'])).toBe(false);
  });
});

describe('visibilité des destinataires (RG17)', () => {
  const recipients = [
    { recipientId: 'a', type: 'TO' as const },
    { recipientId: 'b', type: 'CC' as const },
    { recipientId: 'c', type: 'BCC' as const },
    { recipientId: 'd', type: 'BCC' as const },
  ];

  it('l\'expéditeur voit tout', () => {
    expect(visibleRecipients({ id: 's', roles: ['ELEVE'] }, 's', recipients)).toHaveLength(4);
  });

  it('l\'ADMIN voit tout', () => {
    expect(visibleRecipients({ id: 'x', roles: ['ADMIN'] }, 's', recipients)).toHaveLength(4);
  });

  it('un destinataire BCC ne se voit que lui-même parmi les BCC', () => {
    const seen = visibleRecipients({ id: 'c', roles: ['ELEVE'] }, 's', recipients).map((r) => r.recipientId);
    expect(seen).toEqual(['a', 'b', 'c']);
  });

  it('un destinataire TO ne voit aucun BCC', () => {
    const seen = visibleRecipients({ id: 'a', roles: ['PROFESSEUR'] }, 's', recipients).map((r) => r.recipientId);
    expect(seen).toEqual(['a', 'b']);
  });

  it('l\'ADMINISTRATION n\'a pas le privilège de l\'ADMIN', () => {
    expect(visibleRecipients({ id: 'x', roles: ['ADMINISTRATION'] }, 's', recipients)).toHaveLength(2);
  });
});
