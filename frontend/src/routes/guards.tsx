import { Navigate, Outlet, useLocation } from 'react-router-dom';
import type { RoleCode } from '../api/types';
import { FullPageLoader } from '../components/common/FullPageLoader';
import { useSession } from '../hooks/useSession';
import { ForbiddenPage } from '../pages/ForbiddenPage';
import { hasAnyRole } from '../utils/roles';

/** Exige une session ; sinon renvoie vers la connexion en mémorisant la page demandée. */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const location = useLocation();

  if (status === 'loading') {
    return <FullPageLoader label="Ouverture de votre session…" />;
  }
  if (status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  return <>{children}</>;
}

/**
 * Exige l'un des rôles listés. Ce contrôle ne remplace pas celui du backend : il évite seulement
 * d'afficher des pages interdites.
 */
export function RequireRole({ roles }: { roles: readonly RoleCode[] }) {
  const { user } = useSession();
  if (!hasAnyRole(user, roles)) {
    return <ForbiddenPage />;
  }
  return <Outlet />;
}
