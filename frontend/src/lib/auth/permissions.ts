import { createContext, useContext } from 'react';

/** What the role of the signed-in user allows (GET /api/auth/me, field `permissions`). */
export interface Permissions {
  /** Change anything. */
  write: boolean;
  /** Companion and its diagnostics. */
  diagnostics: boolean;
  billing: boolean;
  team: boolean;
}

/** Community Edition and older backends send no permissions: a missing value means allowed. */
export function resolvePermissions(permissions?: Partial<Permissions> | null): Permissions {
  return {
    write: permissions?.write !== false,
    diagnostics: permissions?.diagnostics !== false,
    billing: permissions?.billing !== false,
    team: permissions?.team !== false,
  };
}

/** Filled by AuthProvider. */
export const PermissionsContext = createContext<Permissions>(resolvePermissions());

export function usePermissions(): Permissions {
  return useContext(PermissionsContext);
}
