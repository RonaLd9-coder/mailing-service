import { Alert, Button, Card, Loader, PasswordInput, Stack, Text, TextInput, Title } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconAlertCircle } from '@tabler/icons-react';
import { useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '../api/client';
import { BrandMark } from '../components/common/BrandMark';
import { useActivate, useInvitation } from '../hooks/useAuth';
import { errorMessage, fieldErrors } from '../utils/errors';
import { PASSWORD_MIN_LENGTH, validatePassword } from '../utils/password';

export function ActivatePage() {
  const { token = '' } = useParams();
  const invitation = useInvitation(token);
  const activate = useActivate();
  const navigate = useNavigate();

  const form = useForm({
    initialValues: { password: '', confirm: '' },
    validate: {
      password: (value) => validatePassword(value, invitation.data?.email),
      confirm: (value, values) => (value === values.password ? null : 'Les deux mots de passe ne correspondent pas.'),
    },
  });

  return (
    <div className="auth-background">
      <Card w="100%" maw={440} padding="xl" shadow="sm">
        <Stack gap="lg">
          <BrandMark size="lg" />

          {invitation.isPending && (
            <Stack align="center" gap="xs" py="lg">
              <Loader />
              <Text c="dimmed" size="sm">
                Vérification de votre invitation…
              </Text>
            </Stack>
          )}

          {invitation.isError && (
            <Stack gap="md">
              <Title order={2}>Invitation indisponible</Title>
              <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
                {invitation.error instanceof ApiError && invitation.error.status === 410
                  ? "Cette invitation est invalide ou a expiré. Demandez à l'administration de vous en envoyer une nouvelle."
                  : errorMessage(invitation.error)}
              </Alert>
              <Button variant="light" onClick={() => navigate('/login')}>
                Aller à la connexion
              </Button>
            </Stack>
          )}

          {invitation.isSuccess && (
            <form
              noValidate
              onSubmit={form.onSubmit((values) =>
                activate.mutate(
                  { token, password: values.password },
                  {
                    onSuccess: () => navigate('/', { replace: true }),
                    onError: (error) => {
                      const errors = fieldErrors(error);
                      if (errors.password) {
                        form.setFieldError('password', errors.password);
                      }
                    },
                  },
                ),
              )}
            >
              <Stack gap="md">
                <div>
                  <Title order={2}>Bienvenue, {invitation.data.firstName}</Title>
                  <Text c="dimmed" size="sm">
                    Choisissez votre mot de passe pour activer votre compte.
                  </Text>
                </div>
                {activate.isError && !fieldErrors(activate.error).password && (
                  <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
                    {activate.error instanceof ApiError && activate.error.status === 410
                      ? "Cette invitation n'est plus valable. Demandez-en une nouvelle à l'administration."
                      : errorMessage(activate.error)}
                  </Alert>
                )}
                <TextInput label="Adresse e-mail" value={invitation.data.email} readOnly autoComplete="username" />
                <PasswordInput
                  label="Mot de passe"
                  description={`Au moins ${PASSWORD_MIN_LENGTH} caractères.`}
                  autoComplete="new-password"
                  {...form.getInputProps('password')}
                />
                <PasswordInput
                  label="Confirmer le mot de passe"
                  autoComplete="new-password"
                  {...form.getInputProps('confirm')}
                />
                <Button type="submit" loading={activate.isPending} fullWidth>
                  Activer mon compte
                </Button>
              </Stack>
            </form>
          )}
        </Stack>
      </Card>
    </div>
  );
}
