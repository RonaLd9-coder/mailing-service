import { Button, Card, Center, Group, Pagination, Select, Stack, Text, TextInput } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { IconFileImport, IconPlus, IconSearch } from '@tabler/icons-react';
import { useState } from 'react';
import { ROLE_CODES, USER_STATUSES, type RoleCode, type UserStatus } from '../api/types';
import { ErrorState } from '../components/common/ErrorState';
import { FullPageLoader } from '../components/common/FullPageLoader';
import { PageHeader } from '../components/common/PageHeader';
import { CreateUserModal } from '../components/users/CreateUserModal';
import { ImportUsersModal } from '../components/users/ImportUsersModal';
import { UsersTable } from '../components/users/UsersTable';
import { useSession } from '../hooks/useSession';
import { useUsers } from '../hooks/useUsers';
import { ROLE_LABELS, STATUS_LABELS, assignableRoles } from '../utils/roles';

const PAGE_SIZE = 20;

export function UsersPage() {
  const { user } = useSession();
  const [search, setSearch] = useState('');
  const [debouncedSearch] = useDebouncedValue(search.trim(), 300);
  const [status, setStatus] = useState<UserStatus | null>(null);
  const [role, setRole] = useState<RoleCode | null>(null);
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const query = useUsers({
    q: debouncedSearch || undefined,
    status: status ?? undefined,
    role: role ?? undefined,
    page,
    pageSize: PAGE_SIZE,
  });

  const canCreate = assignableRoles(user).length > 0;
  const totalPages = query.data ? Math.max(1, Math.ceil(query.data.total / query.data.pageSize)) : 1;

  return (
    <>
      <PageHeader
        title="Comptes"
        description="Créez, importez et gérez les comptes des élèves, professeurs et services."
        actions={
          canCreate && (
            <>
              <Button variant="default" leftSection={<IconFileImport size={16} />} onClick={() => setImportOpen(true)}>
                Importer un CSV
              </Button>
              <Button leftSection={<IconPlus size={16} />} onClick={() => setCreateOpen(true)}>
                Créer un compte
              </Button>
            </>
          )
        }
      />

      <Card>
        <Stack gap="md">
          <Group align="flex-end" wrap="wrap">
            <TextInput
              label="Rechercher"
              placeholder="Nom, prénom ou e-mail"
              leftSection={<IconSearch size={16} />}
              value={search}
              onChange={(event) => {
                setSearch(event.currentTarget.value);
                setPage(1);
              }}
              style={{ flex: '1 1 240px' }}
            />
            <Select
              label="Statut"
              placeholder="Tous"
              clearable
              data={USER_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] }))}
              value={status}
              onChange={(value) => {
                setStatus(value as UserStatus | null);
                setPage(1);
              }}
              w={160}
            />
            <Select
              label="Rôle"
              placeholder="Tous"
              clearable
              data={ROLE_CODES.map((value) => ({ value, label: ROLE_LABELS[value] }))}
              value={role}
              onChange={(value) => {
                setRole(value as RoleCode | null);
                setPage(1);
              }}
              w={220}
            />
          </Group>

          {query.isPending && <FullPageLoader label="Chargement des comptes…" />}
          {query.isError && <ErrorState error={query.error} onRetry={() => void query.refetch()} />}

          {query.data && query.data.items.length === 0 && (
            <Center py="xl">
              <Text c="dimmed">Aucun compte ne correspond à votre recherche.</Text>
            </Center>
          )}
          {query.data && query.data.items.length > 0 && <UsersTable users={query.data.items} />}

          {query.data && query.data.total > 0 && (
            <Group justify="space-between">
              <Text size="sm" c="dimmed">
                {query.data.total} compte(s)
              </Text>
              {totalPages > 1 && <Pagination value={page} onChange={setPage} total={totalPages} />}
            </Group>
          )}
        </Stack>
      </Card>

      <CreateUserModal opened={createOpen} onClose={() => setCreateOpen(false)} />
      <ImportUsersModal opened={importOpen} onClose={() => setImportOpen(false)} />
    </>
  );
}
