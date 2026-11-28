import { Group, Text } from '@mantine/core';
import { IconMailFast } from '@tabler/icons-react';

export function BrandMark({ size = 'md' }: { size?: 'md' | 'lg' }) {
  return (
    <Group gap="xs" wrap="nowrap">
      <span className="brand-mark" aria-hidden>
        <IconMailFast size={20} />
      </span>
      <Text fw={700} size={size === 'lg' ? 'xl' : 'md'}>
        Mailing Université
      </Text>
    </Group>
  );
}
