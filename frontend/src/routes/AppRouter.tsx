import { Route, Routes } from 'react-router-dom';
import { AppLayout } from '../components/layout/AppLayout';
import { ActivatePage } from '../pages/ActivatePage';
import { BansPage } from '../pages/BansPage';
import { DashboardPage } from '../pages/DashboardPage';
import { ComposeMessagePage } from '../pages/ComposeMessagePage';
import { LoginPage } from '../pages/LoginPage';
import { MailboxPage } from '../pages/MailboxPage';
import { MessagePage } from '../pages/MessagePage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { TagsPage } from '../pages/TagsPage';
import { UserDetailPage } from '../pages/UserDetailPage';
import { UsersPage } from '../pages/UsersPage';
import { ValidationsPage } from '../pages/ValidationsPage';
import { QuotasPage } from '../pages/QuotasPage';
import { FilterRulesPage } from '../pages/FilterRulesPage';
import { StatisticsPage } from '../pages/StatisticsPage';
import { AuditPage } from '../pages/AuditPage';
import { SettingsPage } from '../pages/SettingsPage';
import { AdminMessagesPage } from '../pages/AdminMessagesPage';
import { AnnouncementsPage } from '../pages/AnnouncementsPage';
import { ProfilePage } from '../pages/ProfilePage';
import { RequireAuth, RequireRole } from './guards';

export function AppRouter() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/activate/:token" element={<ActivatePage />} />
      <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/messages" element={<MailboxPage />} />
        <Route path="/messages/nouveau" element={<ComposeMessagePage />} />
        <Route path="/messages/:id" element={<MessagePage />} />
        <Route path="/profil" element={<ProfilePage />} />
        <Route element={<RequireRole roles={['ADMIN', 'ADMINISTRATION']} />}><Route path="/statistiques" element={<StatisticsPage />} /></Route>
        <Route element={<RequireRole roles={['ADMINISTRATION']} />}><Route path="/annonces" element={<AnnouncementsPage />} /></Route>
        <Route element={<RequireRole roles={['ADMIN', 'ADMINISTRATION']} />}>
          <Route path="/comptes" element={<UsersPage />} />
          <Route path="/comptes/:id" element={<UserDetailPage />} />
        </Route>
        <Route element={<RequireRole roles={['ADMIN']} />}>
          <Route path="/etiquettes" element={<TagsPage />} />
          <Route path="/bannissements" element={<BansPage />} />
          <Route path="/validations" element={<ValidationsPage />} />
          <Route path="/quotas" element={<QuotasPage />} />
          <Route path="/filtres" element={<FilterRulesPage />} />
          <Route path="/audit" element={<AuditPage />} />
          <Route path="/parametres" element={<SettingsPage />} />
          <Route path="/messages-administration" element={<AdminMessagesPage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
