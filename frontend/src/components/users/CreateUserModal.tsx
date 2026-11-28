import { Alert, Button, Checkbox, Group, Modal, MultiSelect, Stack, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconAlertCircle } from '@tabler/icons-react';
import type { RoleCode } from '../../api/types';
import { useCreateUser } from '../../hooks/useUsers';
import { useSession } from '../../hooks/useSession';
import { errorMessage, fieldErrors } from '../../utils/errors';
import { notifySuccess } from '../../utils/notify';
import { ROLE_LABELS, assignableRoles } from '../../utils/roles';

interface CreateUserModalProps {
  opened: boolean;
  onClose: () => void;
}

export function CreateUserModal({ opened, onClose }: CreateUserModalProps) {
  const { user } = useSession();
  const create = useCreateUser();
  const roles = assignableRoles(user);

  const form = useForm<{ email: string; firstName: string; lastName: string; roles: RoleCode[]; sendInvitation: boolean }>({
    initialValues: { email: '', firstName: '', lastName: '', roles: [], sendInvitation: true },
    validate: {
      email: (value) => (/^\S+@\S+\.\S+$/.test(value.trim()) ? null : 'Saisissez une adresse e-mail valide.'),
      firstName: (value) => (value.trim() ? null : 'Le prénom est obligatoire.'),
      lastName: (value) => (value.trim() ? null : 'Le nom est obligatoire.'),
      roles: (value) => (value.length > 0 ? null : 'Choisissez au moins un rôle.'),
    },
  });

  const close = () => {
    form.reset();
    create.reset();
    onClose();
  };

  return (
    <Modal opened={opened} onClose={close} title="Créer un compte">
      <form
        noValidate
        onSubmit={form.onSubmit((values) =>
          create.mutate(
            { ...values, email: values.email.trim().toLowerCase(), firstName: values.firstName.trim(), lastName: values.lastName.trim() },
            {
              onSuccess: (result) => {
                notifySuccess(
                  result.invitationQueued
                    ? `Compte créé. Une invitation a été envoyée à ${result.user.email}.`
                    : values.sendInvitation
                      ? "Compte créé, mais l'invitation n'a pas pu être mise en file : renvoyez-la depuis la fiche du compte."
                      : 'Compte créé. Aucune invitation envoyée.',
                );
                close();
              },
              onError: (error) => form.setErrors(fieldErrors(error)),
            },
          ),
        )}
      >
        <Stack gap="sm">
          {create.isError && Object.keys(fieldErrors(create.error)).length === 0 && (
            <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
              {errorMessage(create.error)}
            </Alert>
          )}
          <TextInput label="Adresse e-mail" type="email" withAsterisk {...form.getInputProps('email')} />
          <Group grow align="flex-start">
            <TextInput label="Prénom" withAsterisk {...form.getInputProps('firstName')} />
            <TextInput label="Nom" withAsterisk {...form.getInputProps('lastName')} />
          </Group>
          <MultiSelect
            label="Rôles"
            placeholder="Choisir un ou plusieurs rôles"
            withAsterisk
            data={roles.map((role) => ({ value: role, label: ROLE_LABELS[role] }))}
            {...form.getInputProps('roles')}
          />
          <Checkbox
            label="Envoyer l'invitation par e-mail maintenant"
            {...form.getInputProps('sendInvitation', { type: 'checkbox' })}
          />
          <Group justify="flex-end" mt="sm">
            <Button variant="default" onClick={close}>
              Annuler
            </Button>
            <Button type="submit" loading={create.isPending}>
              Créer le compte
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
