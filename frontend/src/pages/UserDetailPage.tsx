import { Anchor, Group, SimpleGrid, Stack, Text } from '@mantine/core';
import { IconArrowLeft } from '@tabler/icons-react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '../api/client';
import { ErrorState } from '../components/common/ErrorState';
import { FullPageLoader } from '../components/common/FullPageLoader';
import { PageHeader } from '../components/common/PageHeader';
import { StatusBadge } from '../components/common/StatusBadge';
import { AccountActionsCard } from '../components/users/AccountActionsCard';
import { ProfileCard } from '../components/users/ProfileCard';
import { RolesTagsCard } from '../components/users/RolesTagsCard';
import { UserBanCard } from '../components/users/UserBanCard';
import { useUser } from '../hooks/useUsers';
import { fullName } from '../utils/format';

export function UserDetailPage() {
  const { id = '' } = useParams();
  const query = useUser(id);

  const back = (
    <Anchor component={Link} to="/comptes" size="sm" mb="sm" display="inline-block">
      <Group gap={4}>
        <IconArrowLeft size={14} /> Retour aux comptes
      </Group>
    </Anchor>
  );

  if (query.isPending) {
    return <FullPageLoader label="Chargement du compte…" />;
  }
  if (query.isError) {
    const forbidden = query.error instanceof ApiError && query.error.status === 403;
    return (
      <>
        {back}
        <ErrorState
          error={forbidden ? new ApiError(403, 'FORBIDDEN', "Vous n'avez pas accès à ce compte.") : query.error}
          title={forbidden ? 'Accès refusé' : 'Compte introuvable'}
        />
      </>
    );
  }

  const user = query.data;
  return (
    <>
      {back}
      <PageHeader
        title={fullName(user)}
        description={user.email}
        actions={<StatusBadge status={user.status} />}
      />
      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg" style={{ alignItems: 'start' }}>
        <Stack gap="lg">
          {/* La clé force la réinitialisation du formulaire quand le compte est rechargé avec d'autres valeurs. */}
          <ProfileCard key={`${user.id}-${user.firstName}-${user.lastName}-${user.email}`} user={user} />
          <AccountActionsCard user={user} />
          <UserBanCard user={user} />
        </Stack>
        <RolesTagsCard user={user} />
      </SimpleGrid>
      <Text size="xs" c="dimmed" mt="lg">
        Identifiant : {user.id}
      </Text>
    </>
  );
}
