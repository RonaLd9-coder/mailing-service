import { Button, Card, Group, Stack, Text, Title } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconMailForward, IconUserCheck, IconUserOff } from '@tabler/icons-react';
import type { UserDto } from '../../api/types';
import { useSession } from '../../hooks/useSession';
import { useDisableUser, useEnableUser, useSendInvitation } from '../../hooks/useUsers';
import { formatDateTime, fullName } from '../../utils/format';
import { notifyError, notifySuccess } from '../../utils/notify';

export function AccountActionsCard({ user }: { user: UserDto }) {
  const { user: actor } = useSession();
  const disable = useDisableUser(user.id);
  const enable = useEnableUser(user.id);
  const invite = useSendInvitation(user.id);
  const isSelf = actor?.id === user.id;

  const confirmDisable = () =>
    modals.openConfirmModal({
      title: 'Désactiver ce compte ?',
      children: (
        <Text size="sm">
          {fullName(user)} ne pourra plus se connecter et ses sessions ouvertes seront fermées. Vous pourrez
          réactiver le compte à tout moment.
        </Text>
      ),
      labels: { confirm: 'Désactiver', cancel: 'Annuler' },
      confirmProps: { color: 'red' },
      onConfirm: () =>
        disable.mutate(undefined, {
          onSuccess: () => notifySuccess('Compte désactivé.'),
          onError: notifyError,
        }),
    });

  const confirmInvite = () =>
    modals.openConfirmModal({
      title: 'Envoyer une nouvelle invitation ?',
      children: (
        <Text size="sm">
          Un lien est envoyé à {user.email}. Le lien précédent cesse de fonctionner.
          {user.status === 'ACTIVE' &&
            ' Comme ce compte est déjà actif, le choix d\'un nouveau mot de passe remplacera l\'ancien et fermera ses sessions (cas du mot de passe oublié).'}
        </Text>
      ),
      labels: { confirm: 'Envoyer', cancel: 'Annuler' },
      onConfirm: () =>
        invite.mutate(undefined, {
          onSuccess: () => notifySuccess(`Invitation envoyée à ${user.email}.`),
          onError: notifyError,
        }),
    });

  return (
    <Card>
      <Stack gap="sm">
        <Title order={4}>Compte</Title>
        <Text size="sm" c="dimmed">
          Créé le {formatDateTime(user.createdAt)} · Dernière connexion : {formatDateTime(user.lastLoginAt)}
        </Text>
        <Group>
          {user.status !== 'DISABLED' && (
            <Button
              variant="light"
              leftSection={<IconMailForward size={16} />}
              loading={invite.isPending}
              onClick={confirmInvite}
            >
              {user.status === 'INVITED' ? "Renvoyer l'invitation" : 'Envoyer une nouvelle invitation'}
            </Button>
          )}
          {user.status === 'DISABLED' ? (
            <Button
              variant="light"
              color="green"
              leftSection={<IconUserCheck size={16} />}
              loading={enable.isPending}
              onClick={() =>
                enable.mutate(undefined, {
                  onSuccess: () => notifySuccess('Compte réactivé.'),
                  onError: notifyError,
                })
              }
            >
              Réactiver le compte
            </Button>
          ) : (
            !isSelf && (
              <Button
                variant="light"
                color="red"
                leftSection={<IconUserOff size={16} />}
                loading={disable.isPending}
                onClick={confirmDisable}
              >
                Désactiver le compte
              </Button>
            )
          )}
        </Group>
        {isSelf && (
          <Text size="xs" c="dimmed">
            Vous ne pouvez pas désactiver votre propre compte.
          </Text>
        )}
      </Stack>
    </Card>
  );
}
