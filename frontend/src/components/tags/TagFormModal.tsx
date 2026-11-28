import { Alert, Button, Group, Modal, Select, Stack, TextInput, Textarea } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconAlertCircle } from '@tabler/icons-react';
import { useEffect } from 'react';
import { ROLE_CODES, type RoleCode, type TagDto } from '../../api/types';
import { useCreateTag, useUpdateTag } from '../../hooks/useTags';
import { errorMessage, fieldErrors } from '../../utils/errors';
import { notifySuccess } from '../../utils/notify';
import { ROLE_LABELS } from '../../utils/roles';

interface TagFormModalProps {
  opened: boolean;
  onClose: () => void;
  /** Absent = création ; présent = modification (le rôle ne change pas). */
  tag?: TagDto | null;
  defaultRole?: RoleCode;
}

export function TagFormModal({ opened, onClose, tag, defaultRole }: TagFormModalProps) {
  const create = useCreateTag();
  const update = useUpdateTag(tag?.id ?? '');
  const editing = Boolean(tag);
  const mutation = editing ? update : create;

  const form = useForm<{ name: string; description: string; roleCode: RoleCode | null }>({
    initialValues: { name: '', description: '', roleCode: defaultRole ?? null },
    validate: {
      name: (value) => (value.trim() ? null : "Le nom de l'étiquette est obligatoire."),
      roleCode: (value) => (value ? null : 'Choisissez un rôle.'),
    },
  });

  // Réinitialise le formulaire à chaque ouverture.
  useEffect(() => {
    if (opened) {
      form.setValues({
        name: tag?.name ?? '',
        description: tag?.description ?? '',
        roleCode: tag?.roleCode ?? defaultRole ?? null,
      });
      form.resetDirty();
      create.reset();
      update.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, tag?.id]);

  const submit = form.onSubmit((values) => {
    const description = values.description.trim() === '' ? null : values.description.trim();
    const handlers = {
      onSuccess: () => {
        notifySuccess(editing ? 'Étiquette modifiée.' : 'Étiquette créée.');
        onClose();
      },
      onError: (error: unknown) => form.setErrors(fieldErrors(error)),
    };
    if (editing) {
      update.mutate({ name: values.name.trim(), description }, handlers);
    } else if (values.roleCode) {
      create.mutate({ name: values.name.trim(), description, roleCode: values.roleCode }, handlers);
    }
  });

  return (
    <Modal opened={opened} onClose={onClose} title={editing ? "Modifier l'étiquette" : 'Nouvelle étiquette'}>
      <form noValidate onSubmit={submit}>
        <Stack gap="sm">
          {mutation.isError && Object.keys(fieldErrors(mutation.error)).length === 0 && (
            <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
              {errorMessage(mutation.error)}
            </Alert>
          )}
          <Select
            label="Rôle"
            description={editing ? "Le rôle d'une étiquette ne peut pas être modifié." : undefined}
            withAsterisk
            disabled={editing}
            data={ROLE_CODES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))}
            {...form.getInputProps('roleCode')}
          />
          <TextInput label="Nom" placeholder="Filière ASR" withAsterisk {...form.getInputProps('name')} />
          <Textarea label="Description" autosize minRows={2} maxRows={5} {...form.getInputProps('description')} />
          <Group justify="flex-end" mt="sm">
            <Button variant="default" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" loading={mutation.isPending}>
              {editing ? 'Enregistrer' : "Créer l'étiquette"}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
