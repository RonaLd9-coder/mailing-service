import { Alert, Button } from '@mantine/core';
import { IconAlertCircle } from '@tabler/icons-react';
import { errorMessage } from '../../utils/errors';

interface ErrorStateProps {
  error: unknown;
  title?: string;
  onRetry?: () => void;
}

export function ErrorState({ error, title = 'Une erreur est survenue', onRetry }: ErrorStateProps) {
  return (
    <Alert color="red" title={title} icon={<IconAlertCircle size={18} />} role="alert">
      {errorMessage(error)}
      {onRetry && (
        <Button mt="sm" size="xs" variant="light" color="red" onClick={onRetry}>
          Réessayer
        </Button>
      )}
    </Alert>
  );
}
