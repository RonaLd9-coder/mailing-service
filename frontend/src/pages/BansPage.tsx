import { Badge, Button, Card, Center, Group, Pagination, SegmentedControl, Stack, Table, Text, Tooltip } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconBan, IconLockOpen } from '@tabler/icons-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { BanDto } from '../api/types';
import type { BanListState } from '../api/bans';
import { BanFormModal } from '../components/bans/BanFormModal';
import { ErrorState } from '../components/common/ErrorState';
import { FullPageLoader } from '../components/common/FullPageLoader';
import { PageHeader } from '../components/common/PageHeader';
import { useBans, useLiftBan } from '../hooks/useBans';
import { BAN_KIND_LABELS, BAN_STATE_COLORS, BAN_STATE_LABELS } from '../utils/bans';
import { formatDateTime, fullName } from '../utils/format';
import { notifyError, notifySuccess } from '../utils/notify';

const PAGE_SIZE = 20;

export function BansPage() {
  const [state, setState] = useState<Extract<BanListState, 'active' | 'history'>>('active');
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const query = useBans({ state, page, pageSize: PAGE_SIZE });
  const lift = useLiftBan();

  const confirmLift = (ban: BanDto) =>
    modals.openConfirmModal({
      title: 'Lever ce bannissement ?',
      children: (
        <Text size="sm">
          {fullName(ban.user)} pourra de nouveau envoyer des messages immédiatement, sans attendre le {formatDateTime(ban.endsAt)}.
        </Text>
      ),
      labels: { confirm: 'Lever le bannissement', cancel: 'Annuler' },
      onConfirm: () =>
        lift.mutate(ban.id, {
          onSuccess: () => notifySuccess('Bannissement levé.'),
          onError: notifyError,
        }),
    });

  const totalPages = query.data ? Math.max(1, Math.ceil(query.data.total / query.data.pageSize)) : 1;

  return (
    <>
      <PageHeader
        title="Bannissements"
        description="Un utilisateur banni ne peut plus envoyer ni répondre, mais peut lire, ranger et supprimer ses messages."
        actions={
          <Button color="red" leftSection={<IconBan size={16} />} onClick={() => setFormOpen(true)}>
            Bannir un utilisateur
          </Button>
        }
      />

      <Card>
        <Stack gap="md">
          <SegmentedControl
            aria-label="Filtrer les bannissements"
            w="fit-content"
            value={state}
            onChange={(value) => {
              setState(value as typeof state);
              setPage(1);
            }}
            data={[
              { value: 'active', label: 'En cours' },
              { value: 'history', label: 'Historique' },
            ]}
          />

          {query.isPending && <FullPageLoader label="Chargement des bannissements…" />}
          {query.isError && <ErrorState error={query.error} onRetry={() => void query.refetch()} />}

          {query.data && query.data.items.length === 0 && (
            <Text c="dimmed" ta="center" py="lg">
              {state === 'active' ? 'Aucun utilisateur n’est banni actuellement.' : 'Aucun bannissement dans l’historique.'}
            </Text>
          )}

          {query.data && query.data.items.length > 0 && (
            <Table.ScrollContainer minWidth={760}>
              <Table verticalSpacing="sm" highlightOnHover>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Utilisateur</Table.Th>
                    <Table.Th>Type</Table.Th>
                    <Table.Th>Motif</Table.Th>
                    <Table.Th>Début</Table.Th>
                    <Table.Th>{state === 'active' ? 'Fin prévue' : 'Fin'}</Table.Th>
                    <Table.Th>Statut</Table.Th>
                    <Table.Th w={60} />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {query.data.items.map((ban) => (
                    <Table.Tr key={ban.id}>
                      <Table.Td>
                        <Text component={Link} to={`/comptes/${ban.user.id}`} fw={600} size="sm" td="none" c="inherit">
                          {fullName(ban.user)}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {ban.user.email}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Badge variant="light" color={ban.kind === 'AUTO' ? 'orange' : 'gray'}>
                          {BAN_KIND_LABELS[ban.kind]}
                        </Badge>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm" c={ban.reason ? undefined : 'dimmed'}>
                          {ban.reason ?? '—'}
                        </Text>
                      </Table.Td>
                      <Table.Td>{formatDateTime(ban.startsAt)}</Table.Td>
                      <Table.Td>{formatDateTime(ban.state === 'LIFTED' ? ban.liftedAt : ban.endsAt)}</Table.Td>
                      <Table.Td>
                        <Badge color={BAN_STATE_COLORS[ban.state]} variant="dot">
                          {BAN_STATE_LABELS[ban.state]}
                        </Badge>
                      </Table.Td>
                      <Table.Td>
                        {ban.state === 'ACTIVE' && (
                          <Tooltip label="Lever le bannissement">
                            <Button
                              size="compact-sm"
                              variant="subtle"
                              aria-label={`Lever le bannissement de ${fullName(ban.user)}`}
                              loading={lift.isPending && lift.variables === ban.id}
                              onClick={() => confirmLift(ban)}
                            >
                              <IconLockOpen size={16} />
                            </Button>
                          </Tooltip>
                        )}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )}

          {totalPages > 1 && (
            <Center>
              <Pagination total={totalPages} value={page} onChange={setPage} />
            </Center>
          )}
          {query.data && (
            <Group justify="flex-end">
              <Text size="xs" c="dimmed">
                {query.data.total} bannissement(s)
              </Text>
            </Group>
          )}
        </Stack>
      </Card>

      <BanFormModal opened={formOpen} onClose={() => setFormOpen(false)} />
    </>
  );
}
