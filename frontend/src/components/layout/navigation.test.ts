import { describe, expect, it } from 'vitest';
import { makeSessionUser } from '../../test/render';
import { visibleNavItems } from './navigation';

const labels = (roles: Parameters<typeof makeSessionUser>[0]) => visibleNavItems(makeSessionUser(roles)).map((item) => item.label);

describe('visibleNavItems', () => {
  it('ADMIN voit les comptes, les étiquettes, les bannissements et les validations', () => {
    expect(labels(['ADMIN'])).toEqual([
      'Tableau de bord',
      'Messagerie',
      'Comptes',
      'Étiquettes',
      'Bannissements',
      'Validations',
      'Quotas',
      'Filtres automatiques',
      'Statistiques',
      'Journal d’audit',
      'Paramètres système',
      'Tous les messages',
      'Mon profil',
    ]);
  });
  it('ADMINISTRATION voit les comptes mais ni les étiquettes ni les bannissements', () => {
    expect(labels(['ADMINISTRATION'])).toEqual(['Tableau de bord', 'Messagerie', 'Comptes', 'Annonces officielles', 'Statistiques', 'Mon profil']);
  });
  it('PROFESSEUR et ELEVE voient la messagerie', () => {
    expect(labels(['PROFESSEUR'])).toEqual(['Tableau de bord', 'Messagerie', 'Mon profil']);
    expect(labels(['ELEVE'])).toEqual(['Tableau de bord', 'Messagerie', 'Mon profil']);
  });
  it('un compte multi-rôles cumule les entrées', () => {
    expect(labels(['ELEVE', 'ADMINISTRATION'])).toEqual(['Tableau de bord', 'Messagerie', 'Comptes', 'Annonces officielles', 'Statistiques', 'Mon profil']);
  });
  it('personne non connecté : seulement les entrées sans restriction', () => {
    expect(visibleNavItems(null).map((item) => item.label)).toEqual(['Tableau de bord', 'Messagerie', 'Mon profil']);
  });
});
