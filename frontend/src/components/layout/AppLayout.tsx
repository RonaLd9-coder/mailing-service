import { AppShell, Burger, Group, NavLink } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useSession } from '../../hooks/useSession';
import { BanBanner } from '../bans/BanBanner';
import { BrandMark } from '../common/BrandMark';
import { visibleNavItems } from './navigation';
import { UserMenu } from './UserMenu';
import { NotificationBell } from './NotificationBell';

/** Coquille de l'application : barre supérieure, barre latérale adaptée au rôle, zone de contenu. */
export function AppLayout() {
  const { user } = useSession();
  const [opened, { toggle, close }] = useDisclosure(false);
  const location = useLocation();

  if (!user) {
    return null;
  }

  const isActive = (to: string) => (to === '/' ? location.pathname === '/' : location.pathname.startsWith(to));

  return (
    <AppShell
      header={{ height: 60 }}
      navbar={{ width: 250, breakpoint: 'sm', collapsed: { mobile: !opened } }}
      padding="lg"
    >
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Group wrap="nowrap">
            <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" aria-label="Ouvrir le menu" />
            <BrandMark />
          </Group>
          <Group gap="xs" wrap="nowrap"><NotificationBell /><UserMenu user={user} /></Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="md" aria-label="Navigation principale">
        {visibleNavItems(user).map((item) => (
          <NavLink
            key={item.to}
            component={Link}
            to={item.to}
            label={item.label}
            leftSection={<item.icon size={18} />}
            active={isActive(item.to)}
            onClick={close}
            variant="light"
            style={{ borderRadius: 'var(--mantine-radius-md)' }}
          />
        ))}
      </AppShell.Navbar>

      <AppShell.Main className="app-main">
        <BanBanner />
        <Outlet />
      </AppShell.Main>
    </AppShell>
  );
}
