import { Badge, Button, Card, CloseButton, Group, Select, Stack, Text, Title } from '@mantine/core';
import { modals } from '@mantine/modals';
import { useState } from 'react';
import { ROLE_CODES, type RoleCode, type UserDto } from '../../api/types';
import { useSession } from '../../hooks/useSession';
import { useTags } from '../../hooks/useTags';
import { useAddRole, useAddUserTag, useRemoveRole, useRemoveUserTag } from '../../hooks/useUsers';
import { notifyError, notifySuccess } from '../../utils/notify';
import { ROLE_COLORS, ROLE_LABELS, isAdmin } from '../../utils/roles';
import { RoleBadges } from '../common/RoleBadges';

/** Lecture seule pour l'administration ; gestion complète réservée à l'ADMIN (le backend le garantit aussi). */
export function RolesTagsCard({ user }: { user: UserDto }) {
  const { user: actor } = useSession();
  const canEdit = isAdmin(actor);
  const isSelf = actor?.id === user.id;

  if (!canEdit) {
    return (
      <Card>
        <Stack gap="sm">
          <Title order={4}>Rôles et étiquettes</Title>
          <RoleBadges roles={user.roles} />
          <Group gap={4}>
            {user.tags.length === 0 && <Text size="sm" c="dimmed">Aucune étiquette.</Text>}
            {user.tags.map((tag) => (
              <Badge key={tag.id} variant="outline" color="gray">
                {tag.name}
              </Badge>
            ))}
          </Group>
        </Stack>
      </Card>
    );
  }

  return <RolesTagsEditor user={user} isSelf={isSelf} />;
}

function RolesTagsEditor({ user, isSelf }: { user: UserDto; isSelf: boolean }) {
  const tags = useTags();
  const addRole = useAddRole(user.id);
  const removeRole = useRemoveRole(user.id);
  const addTag = useAddUserTag(user.id);
  const removeTag = useRemoveUserTag(user.id);
  const [roleToAdd, setRoleToAdd] = useState<string | null>(null);
  const [tagToAdd, setTagToAdd] = useState<string | null>(null);

  const missingRoles = ROLE_CODES.filter((role) => !user.roles.includes(role));
  const assigned = new Set(user.tags.map((tag) => tag.id));
  const availableTags = (tags.data ?? []).filter((tag) => user.roles.includes(tag.roleCode) && !assigned.has(tag.id));

  const confirmRemoveRole = (role: RoleCode) =>
    modals.openConfirmModal({
      title: `Retirer le rôle « ${ROLE_LABELS[role]} » ?`,
      children: (
        <Text size="sm">Les étiquettes liées à ce rôle seront aussi retirées de ce compte.</Text>
      ),
      labels: { confirm: 'Retirer le rôle', cancel: 'Annuler' },
      confirmProps: { color: 'red' },
      onConfirm: () =>
        removeRole.mutate(role, {
          onSuccess: () => notifySuccess('Rôle retiré.'),
          onError: notifyError,
        }),
    });

  return (
    <Card>
      <Stack gap="md">
        <Title order={4}>Rôles et étiquettes</Title>

        <Stack gap="xs">
          <Text size="sm" fw={600}>
            Rôles
          </Text>
          <Group gap="xs">
            {user.roles.map((role) => (
              <Badge
                key={role}
                color={ROLE_COLORS[role]}
                variant="light"
                size="lg"
                rightSection={
                  !isSelf && user.roles.length > 1 ? (
                    <CloseButton
                      size="xs"
                      variant="transparent"
                      aria-label={`Retirer le rôle ${ROLE_LABELS[role]}`}
                      onClick={() => confirmRemoveRole(role)}
                    />
                  ) : undefined
                }
              >
                {ROLE_LABELS[role]}
              </Badge>
            ))}
          </Group>
          {isSelf ? (
            <Text size="xs" c="dimmed">
              Vous ne pouvez pas modifier vos propres rôles.
            </Text>
          ) : (
            missingRoles.length > 0 && (
              <Group align="flex-end" gap="xs">
                <Select
                  aria-label="Rôle à ajouter"
                  placeholder="Ajouter un rôle"
                  data={missingRoles.map((role) => ({ value: role, label: ROLE_LABELS[role] }))}
                  value={roleToAdd}
                  onChange={setRoleToAdd}
                  w={240}
                />
                <Button
                  variant="light"
                  disabled={!roleToAdd}
                  loading={addRole.isPending}
                  onClick={() =>
                    roleToAdd &&
                    addRole.mutate(roleToAdd as RoleCode, {
                      onSuccess: () => {
                        setRoleToAdd(null);
                        notifySuccess('Rôle ajouté.');
                      },
                      onError: notifyError,
                    })
                  }
                >
                  Ajouter
                </Button>
              </Group>
            )
          )}
        </Stack>

        <Stack gap="xs">
          <Text size="sm" fw={600}>
            Étiquettes
          </Text>
          <Group gap="xs">
            {user.tags.length === 0 && <Text size="sm" c="dimmed">Aucune étiquette.</Text>}
            {user.tags.map((tag) => (
              <Badge
                key={tag.id}
                variant="outline"
                color="gray"
                size="lg"
                rightSection={
                  <CloseButton
                    size="xs"
                    variant="transparent"
                    aria-label={`Retirer l'étiquette ${tag.name}`}
                    onClick={() => removeTag.mutate(tag.id, { onError: notifyError })}
                  />
                }
              >
                {tag.name}
              </Badge>
            ))}
          </Group>
          {availableTags.length > 0 && (
            <Group align="flex-end" gap="xs">
              <Select
                aria-label="Étiquette à ajouter"
                placeholder="Ajouter une étiquette"
                data={ROLE_CODES.filter((role) => user.roles.includes(role))
                  .map((role) => ({
                    group: ROLE_LABELS[role],
                    items: availableTags.filter((tag) => tag.roleCode === role).map((tag) => ({ value: tag.id, label: tag.name })),
                  }))
                  .filter((group) => group.items.length > 0)}
                value={tagToAdd}
                onChange={setTagToAdd}
                w={240}
              />
              <Button
                variant="light"
                disabled={!tagToAdd}
                loading={addTag.isPending}
                onClick={() =>
                  tagToAdd &&
                  addTag.mutate(tagToAdd, {
                    onSuccess: () => {
                      setTagToAdd(null);
                      notifySuccess('Étiquette ajoutée.');
                    },
                    onError: notifyError,
                  })
                }
              >
                Ajouter
              </Button>
            </Group>
          )}
          {tags.isSuccess && availableTags.length === 0 && (
            <Text size="xs" c="dimmed">
              Aucune autre étiquette disponible pour les rôles de ce compte.
            </Text>
          )}
        </Stack>
      </Stack>
    </Card>
  );
}
