import { ActionIcon, Button, Card, Group, Stack, Table, Text, Title, Tooltip } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconEdit, IconPlus, IconTrash } from '@tabler/icons-react';
import { useState } from 'react';
import { ROLE_CODES, type TagDto } from '../api/types';
import { ErrorState } from '../components/common/ErrorState';
import { FullPageLoader } from '../components/common/FullPageLoader';
import { PageHeader } from '../components/common/PageHeader';
import { TagFormModal } from '../components/tags/TagFormModal';
import { useDeleteTag, useTags } from '../hooks/useTags';
import { notifyError, notifySuccess } from '../utils/notify';
import { ROLE_LABELS } from '../utils/roles';

export function TagsPage() {
  const query = useTags();
  const deleteTag = useDeleteTag();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TagDto | null>(null);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (tag: TagDto) => {
    setEditing(tag);
    setFormOpen(true);
  };

  const confirmDelete = (tag: TagDto) =>
    modals.openConfirmModal({
      title: `Supprimer l'étiquette « ${tag.name} » ?`,
      children: (
        <Text size="sm">
          {tag.memberCount > 0
            ? `${tag.memberCount} compte(s) portent cette étiquette : elle leur sera retirée. `
            : ''}
          Cette action est définitive.
        </Text>
      ),
      labels: { confirm: 'Supprimer', cancel: 'Annuler' },
      confirmProps: { color: 'red' },
      onConfirm: () =>
        deleteTag.mutate(tag.id, {
          onSuccess: () => notifySuccess('Étiquette supprimée.'),
          onError: notifyError,
        }),
    });

  return (
    <>
      <PageHeader
        title="Étiquettes"
        description="Les étiquettes classent les comptes par rôle (filière, groupe, service…) et servent de groupes de diffusion."
        actions={
          <Button leftSection={<IconPlus size={16} />} onClick={openCreate}>
            Nouvelle étiquette
          </Button>
        }
      />

      {query.isPending && <FullPageLoader label="Chargement des étiquettes…" />}
      {query.isError && <ErrorState error={query.error} onRetry={() => void query.refetch()} />}

      {query.data && (
        <Stack gap="lg">
          {ROLE_CODES.map((role) => {
            const tags = query.data.filter((tag) => tag.roleCode === role);
            return (
              <Card key={role}>
                <Stack gap="sm">
                  <Group justify="space-between">
                    <Title order={4}>{ROLE_LABELS[role]}</Title>
                    <Text size="sm" c="dimmed">
                      {tags.length} étiquette(s)
                    </Text>
                  </Group>
                  {tags.length === 0 ? (
                    <Text size="sm" c="dimmed">
                      Aucune étiquette pour ce rôle.
                    </Text>
                  ) : (
                    <Table.ScrollContainer minWidth={520}>
                      <Table verticalSpacing="xs">
                        <Table.Thead>
                          <Table.Tr>
                            <Table.Th>Nom</Table.Th>
                            <Table.Th>Description</Table.Th>
                            <Table.Th ta="right">Membres</Table.Th>
                            <Table.Th w={90} />
                          </Table.Tr>
                        </Table.Thead>
                        <Table.Tbody>
                          {tags.map((tag) => (
                            <Table.Tr key={tag.id}>
                              <Table.Td fw={600}>{tag.name}</Table.Td>
                              <Table.Td>
                                <Text size="sm" c="dimmed">
                                  {tag.description ?? '—'}
                                </Text>
                              </Table.Td>
                              <Table.Td ta="right">{tag.memberCount}</Table.Td>
                              <Table.Td>
                                <Group gap={4} justify="flex-end" wrap="nowrap">
                                  <Tooltip label="Modifier">
                                    <ActionIcon variant="subtle" aria-label={`Modifier ${tag.name}`} onClick={() => openEdit(tag)}>
                                      <IconEdit size={16} />
                                    </ActionIcon>
                                  </Tooltip>
                                  <Tooltip label="Supprimer">
                                    <ActionIcon
                                      variant="subtle"
                                      color="red"
                                      aria-label={`Supprimer ${tag.name}`}
                                      onClick={() => confirmDelete(tag)}
                                    >
                                      <IconTrash size={16} />
                                    </ActionIcon>
                                  </Tooltip>
                                </Group>
                              </Table.Td>
                            </Table.Tr>
                          ))}
                        </Table.Tbody>
                      </Table>
                    </Table.ScrollContainer>
                  )}
                </Stack>
              </Card>
            );
          })}
        </Stack>
      )}

      <TagFormModal opened={formOpen} onClose={() => setFormOpen(false)} tag={editing} />
    </>
  );
}
