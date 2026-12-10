import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type AuthUser, type UserRole } from "../api/client";

type AuthContextValue = {
  user: AuthUser | null;
  isLoading: boolean;
  previewRole: UserRole;
  canManage: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setPreviewRole: (role: UserRole) => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);
const PREVIEW_ROLE_KEY = "spec2backlog.preview-role";

function storedPreviewRole(): UserRole {
  if (typeof sessionStorage === "undefined") return "product_owner";
  return sessionStorage.getItem(PREVIEW_ROLE_KEY) === "developer" ? "developer" : "product_owner";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [previewRole, setPreviewRoleState] = useState<UserRole>(storedPreviewRole);
  const authQuery = useQuery({
    queryKey: ["auth"],
    queryFn: api.currentUser,
    retry: false,
    staleTime: Infinity,
  });
  const user = authQuery.data ?? null;

  const login = useCallback(
    async (email: string, password: string) => {
      const signedInUser = await api.login(email, password);
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== "auth" });
      queryClient.setQueryData(["auth"], signedInUser);
      const signedInRole: UserRole =
        signedInUser.role === "developer" ? "developer" : "product_owner";
      setPreviewRoleState(signedInRole);
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.setItem(PREVIEW_ROLE_KEY, signedInRole);
      }
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    await api.logout();
    queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== "auth" });
    queryClient.setQueryData<AuthUser | null>(["auth"], null);
    setPreviewRoleState("product_owner");
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(PREVIEW_ROLE_KEY);
  }, [queryClient]);

  const setPreviewRole = useCallback(
    (role: UserRole) => {
      if (user?.role !== "product_owner") return;
      setPreviewRoleState(role);
      if (typeof sessionStorage !== "undefined") sessionStorage.setItem(PREVIEW_ROLE_KEY, role);
    },
    [user?.role],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading: authQuery.isLoading,
      previewRole:
        user?.role === "developer"
          ? "developer"
          : user?.role === "admin"
            ? "product_owner"
            : previewRole,
      canManage: user?.role === "product_owner" && previewRole === "product_owner",
      login,
      logout,
      setPreviewRole,
    }),
    [user, authQuery.isLoading, previewRole, login, logout, setPreviewRole],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used within AuthProvider");
  return value;
}
