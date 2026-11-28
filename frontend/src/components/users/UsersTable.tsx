import { Anchor, Badge, Group, Table, Text } from '@mantine/core';
import { Link } from 'react-router-dom';
import type { UserDto } from '../../api/types';
import { RoleBadges } from '../common/RoleBadges';
import { StatusBadge } from '../common/StatusBadge';
import { formatDateTime, fullName } from '../../utils/format';

export function UsersTable({ users }: { users: UserDto[] }) {
  return (
    <Table.ScrollContainer minWidth={720}>
      <Table highlightOnHover verticalSpacing="sm">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Nom</Table.Th>
            <Table.Th>Rôles</Table.Th>
            <Table.Th>Étiquettes</Table.Th>
            <Table.Th>Statut</Table.Th>
            <Table.Th>Dernière connexion</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {users.map((user) => (
            <Table.Tr key={user.id}>
              <Table.Td>
                <Anchor component={Link} to={`/comptes/${user.id}`} fw={600}>
                  {fullName(user)}
                </Anchor>
                <Text size="xs" c="dimmed">
                  {user.email}
                </Text>
              </Table.Td>
              <Table.Td>
                <RoleBadges roles={user.roles} />
              </Table.Td>
              <Table.Td>
                <Group gap={4}>
                  {user.tags.length === 0 && <Text size="sm" c="dimmed">—</Text>}
                  {user.tags.map((tag) => (
                    <Badge key={tag.id} variant="outline" color="gray">
                      {tag.name}
                    </Badge>
                  ))}
                </Group>
              </Table.Td>
              <Table.Td>
                <StatusBadge status={user.status} />
              </Table.Td>
              <Table.Td>
                <Text size="sm">{formatDateTime(user.lastLoginAt)}</Text>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}
