import { Alert, Button, Card, Group, Stack, TextInput, Title } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconAlertCircle } from '@tabler/icons-react';
import type { UserDto } from '../../api/types';
import { useUpdateUser } from '../../hooks/useUsers';
import { errorMessage, fieldErrors } from '../../utils/errors';
import { notifySuccess } from '../../utils/notify';

export function ProfileCard({ user }: { user: UserDto }) {
  const update = useUpdateUser(user.id);
  const emailEditable = user.status === 'INVITED';

  const form = useForm({
    initialValues: { firstName: user.firstName, lastName: user.lastName, email: user.email },
    validate: {
      firstName: (value) => (value.trim() ? null : 'Le prénom est obligatoire.'),
      lastName: (value) => (value.trim() ? null : 'Le nom est obligatoire.'),
      email: (value) => (/^\S+@\S+\.\S+$/.test(value.trim()) ? null : 'Saisissez une adresse e-mail valide.'),
    },
  });

  const save = form.onSubmit((values) => {
    const changes: { firstName?: string; lastName?: string; email?: string } = {};
    if (values.firstName.trim() !== user.firstName) changes.firstName = values.firstName.trim();
    if (values.lastName.trim() !== user.lastName) changes.lastName = values.lastName.trim();
    if (emailEditable && values.email.trim().toLowerCase() !== user.email) {
      changes.email = values.email.trim().toLowerCase();
    }
    if (Object.keys(changes).length === 0) {
      return;
    }
    update.mutate(changes, {
      onSuccess: (result) => {
        form.resetDirty({
          firstName: result.user.firstName,
          lastName: result.user.lastName,
          email: result.user.email,
        });
        notifySuccess(
          result.invitationQueued
            ? `Profil mis à jour. Une nouvelle invitation a été envoyée à ${result.user.email}.`
            : 'Profil mis à jour.',
        );
      },
      onError: (error) => form.setErrors(fieldErrors(error)),
    });
  });

  return (
    <Card>
      <form noValidate onSubmit={save}>
        <Stack gap="sm">
          <Title order={4}>Profil</Title>
          {update.isError && Object.keys(fieldErrors(update.error)).length === 0 && (
            <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
              {errorMessage(update.error)}
            </Alert>
          )}
          <Group grow align="flex-start">
            <TextInput label="Prénom" {...form.getInputProps('firstName')} />
            <TextInput label="Nom" {...form.getInputProps('lastName')} />
          </Group>
          <TextInput
            label="Adresse e-mail"
            type="email"
            disabled={!emailEditable}
            description={
              emailEditable
                ? "Modifiable tant que le compte n'est pas activé : un lien d'invitation en attente sera annulé et renvoyé à la nouvelle adresse."
                : "L'adresse ne peut plus être modifiée une fois le compte activé."
            }
            {...form.getInputProps('email')}
          />
          <Group justify="flex-end">
            <Button type="submit" loading={update.isPending} disabled={!form.isDirty()}>
              Enregistrer
            </Button>
          </Group>
        </Stack>
      </form>
    </Card>
  );
}
