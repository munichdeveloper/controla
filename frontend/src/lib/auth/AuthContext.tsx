'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { login as apiLogin, register as apiRegister, logout as apiLogout, logoutAll as apiLogoutAll, getCurrentUser, LoginResponse } from '@/lib/api';

interface AuthContextType {
  user: LoginResponse | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string, email: string) => Promise<void>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [user, setUser] = useState<LoginResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // One-time cleanup of a login token that an older version stored in JavaScript-readable storage.
    try { localStorage.removeItem('token'); } catch { /* storage unavailable */ }

    // The session lives in an HttpOnly cookie; ask the backend who we are.
    getCurrentUser()
      .then((userData) => {
        setUser(userData);
      })
      .catch(() => {
        setUser(null);
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, []);

  const login = async (username: string, password: string) => {
    const response = await apiLogin(username, password);
    // Client navigation keeps providers alive across sessions. Drop private
    // cached data before rendering the newly authenticated account.
    queryClient.clear();
    // The session is the HttpOnly cookie; the token from the body is intentionally dropped.
    setUser({ username: response.username, email: response.email, role: response.role });
  };

  const register = async (username: string, password: string, email: string) => {
    await apiRegister(username, password, email);
  };

  const logout = async () => {
    try {
      await apiLogout();
    } catch {
      // Reset the local state even if the request failed.
    }
    queryClient.clear();
    setUser(null);
    router.replace('/login');
  };

  const logoutAll = async () => {
    // Keep the current session and show the error if server-side revocation fails.
    await apiLogoutAll();
    queryClient.clear();
    setUser(null);
    router.replace('/login');
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isLoading,
        login,
        register,
        logout,
        logoutAll,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

