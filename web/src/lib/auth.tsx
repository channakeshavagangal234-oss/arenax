import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, apiPost, getToken, setToken } from './api';

export type Role = 'PLAYER' | 'FACULTY' | 'OWNER' | 'ADMIN';

export interface SessionUser {
  id: string;
  role: Role;
  fullName: string;
  email?: string | null;
  mobile?: string | null;
  playerId?: string | null;
  facultyId?: string | null;
  organisationId?: string | null;
  organisationName?: string | null;
  orgCode?: string | null;
  avatarUrl?: string | null;
  status?: string;
  dateOfBirth?: string | null;
}

interface AuthState {
  user: SessionUser | null;
  loading: boolean;
  login: (payload: { identifier: string; password: string; role?: Role; facultyId?: string; orgCode?: string }) => Promise<SessionUser>;
  setSession: (token: string, user: SessionUser) => void;
  logout: () => void;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const data = await api<{ user: SessionUser }>('/auth/me');
      setUser(data.user);
    } catch {
      setToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(
    async (payload: { identifier: string; password: string; role?: Role; facultyId?: string; orgCode?: string }) => {
      const data = await apiPost<{ token: string; user: SessionUser }>('/auth/login', payload);
      setToken(data.token);
      setUser(data.user);
      return data.user;
    },
    [],
  );

  const setSession = useCallback((token: string, nextUser: SessionUser) => {
    setToken(token);
    setUser(nextUser);
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, loading, login, setSession, logout, refresh }),
    [user, loading, login, setSession, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}

export const HOME_BY_ROLE: Record<Role, string> = {
  PLAYER: '/player',
  FACULTY: '/faculty',
  OWNER: '/owner',
  ADMIN: '/admin',
};
