'use client';

import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { login as apiLogin, loginTwoFactor as apiLoginTwoFactor, loginTenant as apiLoginTenant, register as apiRegister, logout as apiLogout, logoutAll as apiLogoutAll, getCurrentUser, subscribeMfaSetupRequired, LoginResponse, MfaRequired, TenantSelectionRequired } from '@/lib/api';
import { PermissionsContext, resolvePermissions } from './permissions';

interface AuthContextType {
  user: LoginResponse | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (username: string, password: string) => Promise<MfaRequired | TenantSelectionRequired | void>;
  loginTwoFactor: (mfaToken: string, code: string) => Promise<TenantSelectionRequired | void>;
  loginTenant: (selectionToken: string, tenantId: string) => Promise<void>;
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

  // The team can start to require 2FA during a session; the backend then rejects requests with 403.
  const userRef = useRef(user);
  useEffect(() => { userRef.current = user; }, [user]);
  useEffect(() => {
    let reloading = false;
    return subscribeMfaSetupRequired(() => {
      const current = userRef.current;
      if (reloading || !current || current.mfaSetupRequired) return;
      reloading = true;
      getCurrentUser()
        .then((me) => {
          // Only a changed requirement replaces the user: a new object reloads the license and
          // the pages, which would repeat the rejected request in a loop.
          if (me?.mfaSetupRequired && userRef.current === current) setUser(me);
        })
        .catch(() => { /* The next rejected request tries again. */ })
        .finally(() => { reloading = false; });
    });
  }, []);

  const acceptLogin = async (response: LoginResponse) => {
    // Only /auth/me carries the full profile (Managed Hosting answers the login with little more
    // than the token). Load it before the first render of the account, so a read-only user never
    // sees controls for changes.
    const me = await getCurrentUser().catch(() => null);
    // Client navigation keeps providers alive across sessions. Drop private
    // cached data before rendering the newly authenticated account.
    queryClient.clear();
    // The session is the HttpOnly cookie; the token from the body is intentionally dropped.
    const { token: _token, ...profile } = me ?? response;
    setUser(profile);
  };

  const login = async (username: string, password: string) => {
    const response = await apiLogin(username, password);
    if ('mfaRequired' in response || 'requiresTenantSelection' in response) return response;
    await acceptLogin(response);
  };

  const loginTwoFactor = async (mfaToken: string, code: string) => {
    const response = await apiLoginTwoFactor(mfaToken, code);
    if ('requiresTenantSelection' in response) return response;
    await acceptLogin(response);
  };

  const loginTenant = async (selectionToken: string, tenantId: string) => {
    await acceptLogin(await apiLoginTenant(selectionToken, tenantId));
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
        loginTwoFactor,
        loginTenant,
        register,
        logout,
        logoutAll,
      }}
    >
      <PermissionsContext.Provider value={resolvePermissions(user?.permissions)}>
        {children}
      </PermissionsContext.Provider>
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

