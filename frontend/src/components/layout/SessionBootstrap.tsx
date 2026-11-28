import { useEffect } from 'react';
import { refreshSession } from '../../api/client';
import { useSession } from '../../hooks/useSession';

/**
 * Au chargement de la page, retrouve la session grâce au cookie de rafraîchissement.
 * Le jeton d'accès n'est jamais stocké dans le navigateur : il est reconstruit à chaque ouverture.
 */
export function SessionBootstrap({ children }: { children: React.ReactNode }) {
  const { status } = useSession();

  useEffect(() => {
    if (status === 'loading') {
      void refreshSession();
    }
  }, [status]);

  return <>{children}</>;
}
