import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, registerSessionExpiredHandler } from '../lib/api';
import type { User } from '../types';

interface AuthContextValue {
  user: User | null;
  token: string | null;
  sessionExpiredNotice: boolean;
  clearSessionExpiredNotice: () => void;
  login: (email: string, password: string) => Promise<User>;
  register: (data: { email: string; password: string; fullName: string; phone: string }) => Promise<User>;
  logout: () => Promise<void>;
  updateProfile: (data: { fullName: string; phone: string }) => Promise<User>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Keep Bearer token strictly in React memory (no localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState(false);

  useEffect(() => {
    registerSessionExpiredHandler(() => {
      setToken(null);
      setUser(null);
      setSessionExpiredNotice(true);
    });
  }, []);

  const clearSessionExpiredNotice = useCallback(() => {
    setSessionExpiredNotice(false);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiRequest<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    setToken(res.token);
    setUser(res.user);
    setSessionExpiredNotice(false);
    return res.user;
  }, []);

  const register = useCallback(
    async (data: { email: string; password: string; fullName: string; phone: string }) => {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/register', {
        method: 'POST',
        body: data,
      });
      setToken(res.token);
      setUser(res.user);
      setSessionExpiredNotice(false);
      return res.user;
    },
    [],
  );

  const logout = useCallback(async () => {
    if (token) {
      try {
        await apiRequest('/api/auth/logout', { method: 'POST', token });
      } catch {
        // Proceed clearing local state regardless
      }
    }
    setToken(null);
    setUser(null);
  }, [token]);

  const updateProfile = useCallback(
    async (data: { fullName: string; phone: string }) => {
      const res = await apiRequest<{ user: User }>('/api/auth/me', {
        method: 'PATCH',
        token,
        body: data,
      });
      setUser(res.user);
      return res.user;
    },
    [token],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        sessionExpiredNotice,
        clearSessionExpiredNotice,
        login,
        register,
        logout,
        updateProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
