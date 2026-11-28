import { Button, Center, Stack, Text, Title } from '@mantine/core';
import { IconLock } from '@tabler/icons-react';
import { Link } from 'react-router-dom';

export function ForbiddenPage() {
  return (
    <Center mih="50vh">
      <Stack align="center" gap="xs">
        <IconLock size={40} />
        <Title order={2}>Accès refusé</Title>
        <Text c="dimmed" ta="center">
          Vous n'avez pas les droits nécessaires pour consulter cette page.
        </Text>
        <Button component={Link} to="/" variant="light" mt="sm">
          Retour au tableau de bord
        </Button>
      </Stack>
    </Center>
  );
}
