import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth, HOME_BY_ROLE } from './lib/auth';
import { ProtectedRoute, Shell } from './components/Layout';
import { Landing } from './pages/auth/Landing';
import { Login } from './pages/auth/Login';
import { Register } from './pages/auth/Register';
import { RegisterOrg } from './pages/auth/RegisterOrg';
import { Forgot } from './pages/auth/Forgot';
import { PlayerHome } from './pages/player/PlayerHome';
import { PlayerWelcome } from './pages/player/PlayerWelcome';
import { PlayerProfile } from './pages/player/PlayerProfile';
import { PlayerGrounds } from './pages/player/PlayerGrounds';
import { PlayerBookings } from './pages/player/PlayerBookings';
import { PlayerTeams } from './pages/player/PlayerTeams';
import { PlayerChallenges } from './pages/player/PlayerChallenges';
import { PlayerMatches } from './pages/player/PlayerMatches';
import { MatchDetail } from './pages/player/MatchDetail';
import { PlayerRankings } from './pages/player/PlayerRankings';
import { PlayerFriends } from './pages/player/PlayerFriends';
import { NotificationsPage } from './pages/shared/NotificationsPage';
import { SettingsPage } from './pages/shared/SettingsPage';
import { FacultyHome } from './pages/faculty/FacultyHome';
import { FacultyMatches } from './pages/faculty/FacultyMatches';
import { FacultyMatchDetail } from './pages/faculty/FacultyMatchDetail';
import { FacultyProfile } from './pages/faculty/FacultyProfile';
import { OwnerHome } from './pages/owner/OwnerHome';
import { OwnerSection } from './pages/owner/OwnerSections';
import { AdminHome } from './pages/admin/AdminHome';
import { AdminSection } from './pages/admin/AdminSections';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 10_000 },
  },
});

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return <div className="p-10 text-sm text-slate-500">Loading...</div>;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={HOME_BY_ROLE[user.role]} replace />;
}

function NotFound() {
  return (
    <div className="p-10 text-center">
      <p className="text-2xl font-bold">Page not found</p>
      <p className="mt-2 text-sm text-slate-500">The link is wrong or the page moved.</p>
    </div>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/register/organisation" element={<RegisterOrg />} />
      <Route path="/forgot-password" element={<Forgot />} />
      <Route path="/home" element={<HomeRedirect />} />

      <Route
        element={
          <ProtectedRoute roles={['PLAYER']}>
            <Shell />
          </ProtectedRoute>
        }
      >
        <Route path="/player" element={<PlayerHome />} />
        <Route path="/player/welcome" element={<PlayerWelcome />} />
        <Route path="/player/profile" element={<PlayerProfile />} />
        <Route path="/player/grounds" element={<PlayerGrounds />} />
        <Route path="/player/bookings" element={<PlayerBookings />} />
        <Route path="/player/teams" element={<PlayerTeams />} />
        <Route path="/player/challenges" element={<PlayerChallenges />} />
        <Route path="/player/matches" element={<PlayerMatches />} />
        <Route path="/player/matches/:id" element={<MatchDetail />} />
        <Route path="/player/rankings" element={<PlayerRankings />} />
        <Route path="/player/friends" element={<PlayerFriends />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>

      <Route
        element={
          <ProtectedRoute roles={['FACULTY']}>
            <Shell />
          </ProtectedRoute>
        }
      >
        <Route path="/faculty" element={<FacultyHome />} />
        <Route path="/faculty/matches" element={<FacultyMatches />} />
        <Route path="/faculty/matches/:id" element={<FacultyMatchDetail />} />
        <Route path="/faculty/schedule" element={<FacultyMatches mode="schedule" />} />
        <Route path="/faculty/reports" element={<FacultyMatches mode="reports" />} />
        <Route path="/faculty/profile" element={<FacultyProfile />} />
        <Route path="/faculty/notifications" element={<NotificationsPage />} />
        <Route path="/faculty/settings" element={<SettingsPage />} />
      </Route>

      <Route
        element={
          <ProtectedRoute roles={['OWNER']}>
            <Shell />
          </ProtectedRoute>
        }
      >
        <Route path="/owner" element={<OwnerHome />} />
        <Route path="/owner/organisation" element={<OwnerSection section="organisation" />} />
        <Route path="/owner/grounds" element={<OwnerSection section="grounds" />} />
        <Route path="/owner/facilities" element={<OwnerSection section="facilities" />} />
        <Route path="/owner/courts" element={<OwnerSection section="courts" />} />
        <Route path="/owner/bookings" element={<OwnerSection section="bookings" />} />
        <Route path="/owner/slots" element={<OwnerSection section="slots" />} />
        <Route path="/owner/match-bookings" element={<OwnerSection section="match-bookings" />} />
        <Route path="/owner/earnings" element={<OwnerSection section="earnings" />} />
        <Route path="/owner/profile" element={<OwnerSection section="profile" />} />
        <Route path="/owner/notifications" element={<NotificationsPage />} />
        <Route path="/owner/settings" element={<SettingsPage />} />
      </Route>

      <Route
        element={
          <ProtectedRoute roles={['ADMIN']}>
            <Shell />
          </ProtectedRoute>
        }
      >
        <Route path="/admin" element={<AdminHome />} />
        <Route path="/admin/users" element={<AdminSection section="users" />} />
        <Route path="/admin/faculty" element={<AdminSection section="faculty" />} />
        <Route path="/admin/organisations" element={<AdminSection section="organisations" />} />
        <Route path="/admin/bookings" element={<AdminSection section="bookings" />} />
        <Route path="/admin/challenges" element={<AdminSection section="challenges" />} />
        <Route path="/admin/matches" element={<AdminSection section="matches" />} />
        <Route path="/admin/payments" element={<AdminSection section="payments" />} />
        <Route path="/admin/disputes" element={<AdminSection section="disputes" />} />
        <Route path="/admin/support" element={<AdminSection section="support" />} />
        <Route path="/admin/audit" element={<AdminSection section="audit" />} />
        <Route path="/admin/analytics" element={<AdminSection section="analytics" />} />
        <Route path="/admin/notifications" element={<NotificationsPage />} />
        <Route path="/admin/settings" element={<SettingsPage />} />
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
