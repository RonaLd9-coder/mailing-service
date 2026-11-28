import { notifications } from '@mantine/notifications';
import { errorMessage } from './errors';

export function notifySuccess(message: string): void {
  notifications.show({ color: 'green', title: 'Succès', message });
}

export function notifyError(error: unknown): void {
  notifications.show({ color: 'red', title: 'Erreur', message: errorMessage(error) });
}
