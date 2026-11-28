import { Badge, Group } from '@mantine/core';
import type { RoleCode } from '../../api/types';
import { ROLE_COLORS, ROLE_LABELS } from '../../utils/roles';

export function RoleBadges({ roles }: { roles: readonly RoleCode[] }) {
  return (
    <Group gap={4}>
      {roles.map((role) => (
        <Badge key={role} color={ROLE_COLORS[role]} variant="light">
          {ROLE_LABELS[role]}
        </Badge>
      ))}
    </Group>
  );
}
