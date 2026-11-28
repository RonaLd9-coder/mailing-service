import { IconBan, IconDashboard, IconMail, IconTags, IconUsers, IconClipboardCheck, IconGauge, IconFilter, type Icon } from '@tabler/icons-react';
import type { RoleCode, SessionUser } from '../../api/types';
import { hasAnyRole } from '../../utils/roles';

export interface NavItem {
  to: string;
  label: string;
  icon: Icon;
  /** Rôles autorisés ; absent = tout utilisateur connecté. */
  roles?: readonly RoleCode[];
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Tableau de bord', icon: IconDashboard },
  { to: '/messages', label: 'Messagerie', icon: IconMail },
  { to: '/comptes', label: 'Comptes', icon: IconUsers, roles: ['ADMIN', 'ADMINISTRATION'] },
  { to: '/etiquettes', label: 'Étiquettes', icon: IconTags, roles: ['ADMIN'] },
  { to: '/bannissements', label: 'Bannissements', icon: IconBan, roles: ['ADMIN'] },
  { to: '/validations', label: 'Validations', icon: IconClipboardCheck, roles: ['ADMIN'] },
  { to: '/quotas', label: 'Quotas', icon: IconGauge, roles: ['ADMIN'] },
  { to: '/filtres', label: 'Filtres automatiques', icon: IconFilter, roles: ['ADMIN'] },
  { to: '/annonces', label: 'Annonces officielles', icon: IconMail, roles: ['ADMINISTRATION'] },
  { to: '/statistiques', label: 'Statistiques', icon: IconGauge, roles: ['ADMIN', 'ADMINISTRATION'] },
  { to: '/audit', label: 'Journal d’audit', icon: IconClipboardCheck, roles: ['ADMIN'] },
  { to: '/parametres', label: 'Paramètres système', icon: IconFilter, roles: ['ADMIN'] },
  { to: '/messages-administration', label: 'Tous les messages', icon: IconMail, roles: ['ADMIN'] },
  { to: '/profil', label: 'Mon profil', icon: IconUsers },
];

/** Ne renvoie que les entrées auxquelles l'utilisateur a droit. */
export function visibleNavItems(user: SessionUser | null): NavItem[] {
  return NAV_ITEMS.filter((item) => !item.roles || hasAnyRole(user, item.roles));
}
