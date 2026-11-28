import { Center, Loader, Stack, Text } from '@mantine/core';

export function FullPageLoader({ label = 'Chargement…' }: { label?: string }) {
  return (
    <Center mih="60vh">
      <Stack align="center" gap="xs">
        <Loader />
        <Text c="dimmed" size="sm">
          {label}
        </Text>
      </Stack>
    </Center>
  );
}
