import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../lib/api';
import { HOME_BY_ROLE, useAuth, type Role } from '../lib/auth';
import { Robot } from './Robot';
import { Avatar, Loading } from './ui';

interface NavItem {
  to: string;
  label: string;
  icon: string;
  end?: boolean;
}

const NAV: Record<Role, NavItem[]> = {
  PLAYER: [
    { to: '/player/welcome', label: 'Welcome', icon: '✓' },
    { to: '/player', label: 'Home', icon: '⌂', end: true },
    { to: '/player/profile', label: 'My profile', icon: '☺' },
    { to: '/player/grounds', label: 'Ground booking', icon: '⌖' },
    { to: '/player/bookings', label: 'Slot booking', icon: '▤' },
    { to: '/player/teams', label: 'Teams', icon: '⚑' },
    { to: '/player/challenges', label: 'Challenges', icon: '⚔' },
    { to: '/player/matches', label: 'My matches', icon: '◎' },
    { to: '/player/rankings', label: 'Rankings', icon: '★' },
    { to: '/player/friends', label: 'Find friends', icon: '＋' },
    { to: '/notifications', label: 'Notifications', icon: '◔' },
    { to: '/settings', label: 'Settings', icon: '⚙' },
  ],
  FACULTY: [
    { to: '/faculty', label: 'Home', icon: '⌂', end: true },
    { to: '/faculty/matches', label: 'Assigned matches', icon: '◎' },
    { to: '/faculty/schedule', label: 'Match schedule', icon: '▤' },
    { to: '/faculty/reports', label: 'Match reports', icon: '✎' },
    { to: '/notifications', label: 'Notifications', icon: '◔' },
    { to: '/faculty/profile', label: 'Profile', icon: '☺' },
    { to: '/settings', label: 'Settings', icon: '⚙' },
  ],
  OWNER: [
    { to: '/owner', label: 'Home', icon: '⌂', end: true },
    { to: '/owner/organisation', label: 'My organisation', icon: '⌂' },
    { to: '/owner/grounds', label: 'My grounds', icon: '⌖' },
    { to: '/owner/facilities', label: 'My facilities', icon: '▥' },
    { to: '/owner/courts', label: 'Manage courts', icon: '▦' },
    { to: '/owner/bookings', label: 'Booking requests', icon: '▤' },
    { to: '/owner/slots', label: 'Slot management', icon: '◷' },
    { to: '/owner/match-bookings', label: 'Match bookings', icon: '⚔' },
    { to: '/owner/earnings', label: 'Earnings', icon: '₹' },
    { to: '/notifications', label: 'Notifications', icon: '◔' },
    { to: '/owner/profile', label: 'Profile', icon: '☺' },
    { to: '/settings', label: 'Settings', icon: '⚙' },
  ],
  ADMIN: [
    { to: '/admin', label: 'Home', icon: '⌂', end: true },
    { to: '/admin/users', label: 'Users', icon: '☺' },
    { to: '/admin/faculty', label: 'Faculty', icon: '✎' },
    { to: '/admin/organisations', label: 'Organisations', icon: '⌂' },
    { to: '/admin/bookings', label: 'Bookings', icon: '▤' },
    { to: '/admin/challenges', label: 'Challenges', icon: '⚔' },
    { to: '/admin/matches', label: 'Matches', icon: '◎' },
    { to: '/admin/payments', label: 'Payments', icon: '₹' },
    { to: '/admin/disputes', label: 'Disputes', icon: '⚖' },
    { to: '/admin/support', label: 'Support', icon: '✉' },
    { to: '/admin/audit', label: 'Audit logs', icon: '▦' },
    { to: '/admin/analytics', label: 'Analytics', icon: '◫' },
  ],
};

const ROLE_LABEL: Record<Role, string> = {
  PLAYER: 'Player',
  FACULTY: 'Faculty',
  OWNER: 'Facility owner',
  ADMIN: 'Administrator',
};

export function ProtectedRoute({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center p-8">
        <Loading rows={2} />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!roles.includes(user.role)) return <Navigate to={HOME_BY_ROLE[user.role]} replace />;
  return <>{children}</>;
}

export function Shell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const role = user?.role ?? 'PLAYER';

  useEffect(() => {
    setOpen(false);
  }, [navigate]);

  const { data: unread } = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: () => apiGet<{ notifications: Array<{ id: string; readAt: string | null }> }>('/notifications?unread=1'),
    refetchInterval: 20_000,
    enabled: Boolean(user),
  });

  if (!user) return null;
  const items = NAV[role];
  const unreadCount = unread?.notifications.filter((item) => !item.readAt).length ?? 0;

  return (
    <div className="min-h-screen bg-slate-50">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2">
        Skip to content
      </a>

      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur lg:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <button type="button" className="btn-ghost px-3 py-1.5" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-controls="mobile-nav">
            ☰ Menu
          </button>
          <span className="text-base font-black tracking-tight text-ink">
            Arena<span className="text-pitch-600">X</span>
          </span>
          <Avatar name={user.fullName} url={user.avatarUrl} size={32} />
        </div>
        {open ? (
          <nav id="mobile-nav" className="max-h-[70vh] overflow-y-auto border-t border-slate-200 bg-white px-2 pb-3">
            {items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm ${isActive ? 'bg-pitch-50 font-semibold text-pitch-700' : 'text-slate-700'}`
                }
              >
                <span aria-hidden>{item.icon}</span>
                {item.label}
                {item.to === '/notifications' && unreadCount ? (
                  <span className="ml-auto rounded-full bg-flare px-2 text-xs font-bold text-white">{unreadCount}</span>
                ) : null}
              </NavLink>
            ))}
            <button
              type="button"
              className="mt-2 w-full rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-rose-600"
              onClick={() => {
                logout();
                navigate('/login');
              }}
            >
              Sign out
            </button>
          </nav>
        ) : null}
      </header>

      <div className="mx-auto flex max-w-[1500px]">
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
          <div className="px-5 py-5">
            <p className="text-xl font-black tracking-tight text-ink">
              Arena<span className="text-pitch-600">X</span>
            </p>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">{ROLE_LABEL[role]}</p>
          </div>
          <nav className="flex-1 space-y-1 overflow-y-auto px-2 pb-4">
            {items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition ${
                    isActive ? 'bg-pitch-50 font-semibold text-pitch-700' : 'text-slate-600 hover:bg-slate-50'
                  }`
                }
              >
                <span aria-hidden className="w-4 text-center">{item.icon}</span>
                <span className="flex-1">{item.label}</span>
                {item.to === '/notifications' && unreadCount ? (
                  <span className="rounded-full bg-flare px-1.5 text-[11px] font-bold text-white">{unreadCount}</span>
                ) : null}
              </NavLink>
            ))}
          </nav>
          <div className="border-t border-slate-200 p-3">
            <div className="flex items-center gap-2 px-1">
              <Avatar name={user.fullName} url={user.avatarUrl} size={34} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{user.fullName}</p>
                <p className="truncate text-[11px] text-slate-500">
                  {user.playerId ?? user.facultyId ?? user.orgCode ?? user.email ?? ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              className="mt-2 w-full rounded-xl px-3 py-2 text-left text-sm font-semibold text-slate-600 hover:bg-slate-50"
              onClick={() => {
                logout();
                navigate('/login');
              }}
            >
              Sign out
            </button>
          </div>
        </aside>

        <main id="main" className="min-w-0 flex-1 px-4 py-6 pb-28 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
      <Robot />
    </div>
  );
}
