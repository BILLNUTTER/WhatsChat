
import { createContext, useContext, useEffect, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import type { DBUser } from "@/lib/database.types";
import {
  clearMongoToken,
  deleteUser,
  getMongoToken,
  mongoMe,
  mongoRequestAccountDeletionCode,
  mongoConfirmAccountDeletionCode,
  updateUser,
} from "@/lib/storage";

interface AuthContextType {
  session: Session | null;
  user: User | null;
  dbUser: DBUser | null;
  loading: boolean;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
  requestAccountDeletionCode: () => Promise<{
    error?: string;
    cooldownSeconds?: number;
  }>;
  confirmAccountDeletion: (code: string) => Promise<{
    error?: string;
  }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [dbUser, setDbUser] = useState<DBUser | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchDbUser = async () => {
    const token = getMongoToken();
    if (!token) return null;

    const data = await mongoMe(token);
    setDbUser(data ?? null);
    return data ?? null;
  };

  const refreshUser = async () => {
    if (user) await fetchDbUser();
  };

  useEffect(() => {
    // Safety valve — never stay on loading screen more than 6 s
    const safetyTimer = setTimeout(() => setLoading(false), 6000);

    const initialize = async () => {
      try {
        const token = getMongoToken();

        if (!token) {
          setSession(null);
          setUser(null);
          setDbUser(null);
          return;
        }

        try {
          const profile = await mongoMe(token);
          const mongoUser = profile as unknown as User;

          setSession({
            access_token: token,
            user: mongoUser,
          } as unknown as Session);

          setUser(mongoUser);
          setDbUser(profile);
        } catch {
          clearMongoToken();
          setSession(null);
          setUser(null);
          setDbUser(null);
        }
      } catch {
        setSession(null);
        setUser(null);
        setDbUser(null);
      } finally {
        clearTimeout(safetyTimer);
        setLoading(false);
      }
    };

    void initialize();

    return () => clearTimeout(safetyTimer);
  }, []);

  // Mark online/offline
  useEffect(() => {
    if (!user) return;

    void updateUser(user.id, {
      last_seen: new Date().toISOString(),
    });

    const handleUnload = () => {
      void updateUser(user.id, {
        last_seen: new Date().toISOString(),
      });
    };

    window.addEventListener("beforeunload", handleUnload);

    return () => window.removeEventListener("beforeunload", handleUnload);
  }, [user]);

  const signOut = async () => {
    clearMongoToken();
    setSession(null);
    setUser(null);
    setDbUser(null);
  };

  const requestAccountDeletionCode = async (): Promise<{
    error?: string;
    cooldownSeconds?: number;
  }> => {
    if (!user) return { error: "Not authenticated" };

    try {
      const result = await mongoRequestAccountDeletionCode();

      return {
        cooldownSeconds: result.cooldownSeconds,
      };
    } catch (error) {
      return {
        error: error instanceof Error
          ? error.message
          : "Could not send verification code.",
      };
    }
  };

  const confirmAccountDeletion = async (
    code: string,
  ): Promise<{ error?: string }> => {
    if (!user) return { error: "Not authenticated" };

    try {
      // Verify the email code first.
      await mongoConfirmAccountDeletionCode(code);

      // Only delete after the backend confirms the code.
      await deleteUser(user.id);

      clearMongoToken();
      setSession(null);
      setUser(null);
      setDbUser(null);

      return {};
    } catch (error) {
      return {
        error: error instanceof Error
          ? error.message
          : "Could not delete account.",
      };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        dbUser,
        loading,
        signOut,
        refreshUser,
        requestAccountDeletionCode,
        confirmAccountDeletion,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);

  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }

  return ctx;
}
