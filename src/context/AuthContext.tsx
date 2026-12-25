'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { UserSession } from '@/lib/auth';
import { mapRoleToDesignation } from '@/lib/roles';
import type { Profile } from '@/lib/ui-api';

interface AuthContextType {
  user: UserSession | null;
  profile: Profile | null;
  loading: boolean;
  demoMode: boolean;
  isAdmin: boolean;
  designation: string;
  login: (credentials: {
    identifier?: string;
    email?: string;
    phone?: string;
    role?: string;
    password?: string;
    signup?: boolean;
    full_name?: string;
    language?: string;
  }) => Promise<{ success: boolean; user?: UserSession; redirectUrl?: string; error?: string }>;
  switchRole: (role: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
  logout: () => void;
  unreadCount: number;
  refreshUnread: () => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  loading: true,
  demoMode: false,
  isAdmin: false,
  designation: 'citizen',
  login: async () => ({ success: false, error: 'Not initialized' }),
  switchRole: async () => {},
  refreshProfile: async () => {},
  signOut: async () => {},
  logout: () => {},
  unreadCount: 0,
  refreshUnread: () => {},
});

function toProfile(u: UserSession | null): Profile | null {
  if (!u) return null;
  const isStaff = u.role !== 'CITIZEN';
  return {
    id: u.id,
    user_id: u.id,
    email: u.email,
    full_name: u.name,
    phone: u.phone || '',
    ward_id: null,
    role: isStaff ? 'admin' : 'citizen',
    designation: mapRoleToDesignation(u.role),
    lang: 'en',
    created_at: new Date().toISOString(),
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [demoMode, setDemoMode] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const fetchSession = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me');
      if (res.ok) {
        const data = await res.json();
        setDemoMode(Boolean(data.demoMode));
        setUser(data.user || null);
      } else {
        setDemoMode(false);
        setUser(null);
      }
    } catch {
      setDemoMode(false);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshUnread = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch(`/api/notifications?user_id=${user.id}`);
      if (res.ok) {
        const data = await res.json();
        setUnreadCount(data.unreadCount || 0);
      }
    } catch {
      // ignore
    }
  }, [user]);

  useEffect(() => {
    fetchSession();
  }, [fetchSession]);

  useEffect(() => {
    if (user) {
      refreshUnread();
    }
  }, [user, refreshUnread]);

  const login = async (credentials: {
    identifier?: string;
    email?: string;
    phone?: string;
    role?: string;
    password?: string;
    signup?: boolean;
    full_name?: string;
    language?: string;
  }) => {
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(credentials),
      });
      const data = await res.json();
      if (!res.ok) {
        return { success: false, error: data.error || 'Authentication failed' };
      }
      setUser(data.user);
      return { success: true, user: data.user, redirectUrl: data.redirectUrl };
    } catch (e: any) {
      return { success: false, error: e.message || 'Network error' };
    } finally {
      setLoading(false);
    }
  };

  const switchRole = async (targetRole: string) => {
    if (!demoMode) return;
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: targetRole }),
      });
      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
      }
    } catch (e) {
      console.error('Role switch failed:', e);
    } finally {
      setLoading(false);
    }
  };

  const signOut = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {}
    setUser(null);
    if (typeof window !== 'undefined') {
      window.location.href = '/login';
    }
  };

  const logout = () => {
    void signOut();
  };

  const profile = toProfile(user);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        demoMode,
        isAdmin: profile?.role === 'admin',
        designation: profile?.designation || 'citizen',
        login,
        switchRole,
        refreshProfile: fetchSession,
        signOut,
        logout,
        unreadCount,
        refreshUnread,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
