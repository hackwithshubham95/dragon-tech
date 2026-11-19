'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { UserSession, DEMO_ACCOUNTS } from '@/lib/auth';

interface AuthContextType {
  user: UserSession | null;
  loading: boolean;
  switchRole: (role: string) => Promise<void>;
  logout: () => void;
  unreadCount: number;
  refreshUnread: () => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  switchRole: async () => {},
  logout: () => {},
  unreadCount: 0,
  refreshUnread: () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [unreadCount, setUnreadCount] = useState(0);

  const fetchSession = async () => {
    try {
      const res = await fetch('/api/auth/me');
      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
      } else {
        // Fallback to Citizen Demo
        setUser(DEMO_ACCOUNTS[0]);
      }
    } catch (e) {
      setUser(DEMO_ACCOUNTS[0]);
    } finally {
      setLoading(false);
    }
  };

  const refreshUnread = async () => {
    if (!user) return;
    try {
      const res = await fetch(`/api/notifications?user_id=${user.id}`);
      if (res.ok) {
        const data = await res.json();
        setUnreadCount(data.unreadCount || 0);
      }
    } catch (e) {
      // ignore
    }
  };

  useEffect(() => {
    fetchSession();
  }, []);

  useEffect(() => {
    if (user) {
      refreshUnread();
    }
  }, [user]);

  const switchRole = async (targetRole: string) => {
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
        window.location.reload();
      }
    } catch (e) {
      console.error('Role switch failed:', e);
    } finally {
      setLoading(false);
    }
  };

  const logout = () => {
    switchRole('CITIZEN');
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        switchRole,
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

