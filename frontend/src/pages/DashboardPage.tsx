import { Alert, Badge, Card, Group, SimpleGrid, Stack, Text, ThemeIcon, Title, UnstyledButton } from '@mantine/core';
import { IconInfoCircle, IconTags, IconUsers, type Icon } from '@tabler/icons-react';
import { Link } from 'react-router-dom';
import type { ComponentState } from '../api/health';
import { PageHeader } from '../components/common/PageHeader';
import { RoleBadges } from '../components/common/RoleBadges';
import { useHealth } from '../hooks/useHealth';
import { useSession } from '../hooks/useSession';
import { canManageAccounts, isAdmin } from '../utils/roles';

function Shortcut({ to, title, text, icon: IconComponent }: { to: string; title: string; text: string; icon: Icon }) {
  return (
    <UnstyledButton component={Link} to={to}>
      <Card h="100%">
        <Group wrap="nowrap" align="flex-start">
          <ThemeIcon size="lg" variant="light">
            <IconComponent size={20} />
          </ThemeIcon>
          <div>
            <Text fw={600}>{title}</Text>
            <Text size="sm" c="dimmed">
              {text}
            </Text>
          </div>
        </Group>
      </Card>
    </UnstyledButton>
  );
}

function StatusRow({ label, state }: { label: string; state: ComponentState }) {
  const isUp = state === 'up';
  return (
    <Group justify="space-between">
      <Text size="sm">{label}</Text>
      <Badge color={isUp ? 'green' : 'red'} variant="light">
        {isUp ? 'Opérationnel' : 'Indisponible'}
      </Badge>
    </Group>
  );
}

function SystemStatusCard() {
  const { data, isLoading, isError } = useHealth();
  return (
    <Card>
      <Stack gap="xs">
        <Title order={4}>État du système</Title>
        {isLoading && <Text size="sm" c="dimmed">Vérification en cours…</Text>}
        {isError && <Text size="sm" c="red">API injoignable.</Text>}
        {data && (
          <>
            <StatusRow label="Base de données" state={data.checks.database} />
            <StatusRow label="File d'attente (Redis)" state={data.checks.redis} />
          </>
        )}
      </Stack>
    </Card>
  );
}

export function DashboardPage() {
  const { user } = useSession();
  if (!user) {
    return null;
  }

  return (
    <>
      <PageHeader title={`Bonjour ${user.firstName}`} description="Bienvenue sur le service d'e-mailing de l'université." />
      <Stack gap="lg">
        <RoleBadges roles={user.roles} />

        {/* <Alert color="blue" variant="light" icon={<IconInfoCircle size={18} />} title="Messagerie à venir">
          La messagerie (boîte de réception, rédaction, validation) n'est pas encore disponible : elle sera ajoutée dans
          les prochaines étapes du projet.
        </Alert> */}

        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
          {canManageAccounts(user) && (
            <Shortcut to="/comptes" title="Comptes" text="Créer, importer et gérer les comptes." icon={IconUsers} />
          )}
          {isAdmin(user) && (
            <Shortcut to="/etiquettes" title="Étiquettes" text="Gérer les groupes d'élèves, professeurs et services." icon={IconTags} />
          )}
          {isAdmin(user) && <SystemStatusCard />}
        </SimpleGrid>
      </Stack>
    </>
  );
}
