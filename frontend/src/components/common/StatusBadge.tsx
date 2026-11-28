import { Badge } from '@mantine/core';
import type { UserStatus } from '../../api/types';
import { STATUS_COLORS, STATUS_LABELS } from '../../utils/roles';

export function StatusBadge({ status }: { status: UserStatus }) {
  return (
    <Badge color={STATUS_COLORS[status]} variant="dot">
      {STATUS_LABELS[status]}
    </Badge>
  );
}
