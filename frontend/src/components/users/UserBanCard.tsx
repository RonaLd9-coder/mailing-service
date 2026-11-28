import { Alert, Button, Card, Group, Stack, Text, Title } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconBan, IconLockOpen } from '@tabler/icons-react';
import { useState } from 'react';
import type { UserDto } from '../../api/types';
import { useBans, useLiftBan } from '../../hooks/useBans';
import { useSession } from '../../hooks/useSession';
import { BAN_KIND_LABELS } from '../../utils/bans';
import { formatDateTime, fullName } from '../../utils/format';
import { isAdmin } from '../../utils/roles';
import { notifyError, notifySuccess } from '../../utils/notify';
import { BanFormModal } from '../bans/BanFormModal';

/** RG31 : seul l'ADMIN bannit. La carte n'apparaît donc que pour lui (le serveur refuse de toute façon les autres). */
export function UserBanCard({ user }: { user: UserDto }) {
  const { user: actor } = useSession();
  const admin = isAdmin(actor);
  const query = useBans({ state: 'active', userId: user.id, page: 1, pageSize: 1 }, admin);
  const lift = useLiftBan();
  const [formOpen, setFormOpen] = useState(false);

  if (!admin) {
    return null;
  }
  const ban = query.data?.items[0] ?? null;
  const isSelf = actor?.id === user.id;

  const confirmLift = () =>
    ban &&
    modals.openConfirmModal({
      title: 'Lever ce bannissement ?',
      children: <Text size="sm">{fullName(user)} pourra de nouveau envoyer des messages immédiatement.</Text>,
      labels: { confirm: 'Lever le bannissement', cancel: 'Annuler' },
      onConfirm: () =>
        lift.mutate(ban.id, { onSuccess: () => notifySuccess('Bannissement levé.'), onError: notifyError }),
    });

  return (
    <Card>
      <Stack gap="sm">
        <Title order={4}>Bannissement</Title>
        {query.isPending && (
          <Text size="sm" c="dimmed">
            Vérification en cours…
          </Text>
        )}
        {query.isError && (
          <Text size="sm" c="dimmed">
            L’état du bannissement n’a pas pu être chargé.
          </Text>
        )}
        {ban && (
          <Alert color="red" icon={<IconBan size={18} />} title={`Banni jusqu'au ${formatDateTime(ban.endsAt)}`}>
            <Text size="sm">
              Bannissement {BAN_KIND_LABELS[ban.kind].toLowerCase()}
              {ban.reason ? ` · Motif : ${ban.reason}` : ''}
            </Text>
          </Alert>
        )}
        {query.data && !ban && (
          <Text size="sm" c="dimmed">
            Ce compte n’est pas banni.
          </Text>
        )}
        <Group>
          {ban ? (
            <Button variant="light" leftSection={<IconLockOpen size={16} />} loading={lift.isPending} onClick={confirmLift}>
              Lever le bannissement
            </Button>
          ) : (
            <Button
              variant="light"
              color="red"
              leftSection={<IconBan size={16} />}
              disabled={isSelf || user.status === 'DISABLED'}
              onClick={() => setFormOpen(true)}
            >
              Bannir ce compte
            </Button>
          )}
        </Group>
        {isSelf && (
          <Text size="xs" c="dimmed">
            Vous ne pouvez pas vous bannir vous-même.
          </Text>
        )}
      </Stack>
      <BanFormModal opened={formOpen} onClose={() => setFormOpen(false)} target={user} />
    </Card>
  );
}
