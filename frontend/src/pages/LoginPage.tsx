import { Alert, Button, Card, PasswordInput, Stack, Text, TextInput, Title } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconAlertCircle } from '@tabler/icons-react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { BrandMark } from '../components/common/BrandMark';
import { useLogin } from '../hooks/useAuth';
import { useSession } from '../hooks/useSession';
import { errorMessage } from '../utils/errors';

interface LocationState {
  from?: string;
}

export function LoginPage() {
  const { status } = useSession();
  const login = useLogin();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as LocationState | null)?.from ?? '/';

  const form = useForm({
    initialValues: { email: '', password: '' },
    validate: {
      email: (value) => (/^\S+@\S+\.\S+$/.test(value.trim()) ? null : 'Saisissez une adresse e-mail valide.'),
      password: (value) => (value.length > 0 ? null : 'Saisissez votre mot de passe.'),
    },
  });

  if (status === 'authenticated') {
    return <Navigate to={from} replace />;
  }

  return (
    <div className="auth-background">
      <Card w="100%" maw={420} padding="xl" shadow="sm">
        <Stack gap="lg">
          <BrandMark size="lg" />
          <div>
            <Title order={2}>Connexion</Title>
            <Text c="dimmed" size="sm">
              Utilisez l'adresse e-mail personnelle associée à votre compte.
            </Text>
          </div>

          <form
            noValidate
            onSubmit={form.onSubmit((values) =>
              login.mutate(
                { email: values.email.trim().toLowerCase(), password: values.password },
                { onSuccess: () => navigate(from, { replace: true }) },
              ),
            )}
          >
            <Stack gap="md">
              {login.isError && (
                <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
                  {errorMessage(login.error)}
                </Alert>
              )}
              <TextInput
                label="Adresse e-mail"
                placeholder="prenom.nom@exemple.com"
                autoComplete="username"
                type="email"
                {...form.getInputProps('email')}
              />
              <PasswordInput
                label="Mot de passe"
                autoComplete="current-password"
                {...form.getInputProps('password')}
              />
              <Button type="submit" loading={login.isPending} fullWidth>
                Se connecter
              </Button>
            </Stack>
          </form>

          <Text size="xs" c="dimmed">
            Mot de passe oublié ? Contactez l'administration : elle vous enverra une nouvelle invitation par e-mail.
          </Text>
          <Text size="xs" c="dimmed">
            Les messages échangés par ce service sont enregistrés. L'administrateur du service peut les consulter ;
            chaque consultation est journalisée.
          </Text>
        </Stack>
      </Card>
    </div>
  );
}
