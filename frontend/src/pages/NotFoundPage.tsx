import { Button, Center, Stack, Text, Title } from '@mantine/core';
import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <Center mih="60vh" p="md">
      <Stack align="center" gap="xs">
        <Title order={1}>404</Title>
        <Text c="dimmed">Cette page n'existe pas.</Text>
        <Button component={Link} to="/" variant="light" mt="sm">
          Retour à l'accueil
        </Button>
      </Stack>
    </Center>
  );
}
