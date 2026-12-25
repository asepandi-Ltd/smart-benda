import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase.ts';
import {
  fetchProfileByUserId,
  getCurrentSession,
  signInWithEmail,
  signOutSession,
  signUpWithEmail,
} from '../services/authService.ts';
import {
  authenticateLocalAccount,
  getPreviewProfileById,
  getPreviewProfileByRole,
  registerLocalAccount,
  resolveLocalEmailByIdentifier,
} from '../services/previewStore.ts';
import type { Profile, UserRole } from '../types/smartbpp.ts';

interface AuthContextValue {
  configured: boolean;
  previewMode: boolean;
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  schemaMissing: boolean;
  authError: string | null;
  signIn: (
    email: string,
    password: string,
    bidangOverride?: string,
  ) => Promise<{ error: string | null }>;
  signUp: (params: {
    email: string;
    password: string;
    fullName: string;
    nip: string;
    bidang: string;
  }) => Promise<{ error: string | null; needsEmailConfirmation: boolean }>;
  enterPreviewAs: (role: UserRole, customBidang?: string) => void;
  enterPreviewAsProfile: (profileId: string, customBidang?: string) => void;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [previewMode, setPreviewMode] = useState<boolean>(false);
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [schemaMissing, setSchemaMissing] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const previewModeRef = useRef<boolean>(false);
  previewModeRef.current = previewMode;

  const loadProfile = useCallback(async (userId: string) => {
    if (!supabase) return;
    setAuthError(null);
    try {
      const res = await fetchProfileByUserId(userId);
      setSchemaMissing(res.schemaMissing);
      setProfile(res.profile);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal memuat profil pengguna.');
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    if (previewMode && profile) {
      const updated = getPreviewProfileById(profile.id);
      if (updated) setProfile(updated);
      return;
    }
    if (user) {
      await loadProfile(user.id);
    }
  }, [previewMode, profile, user, loadProfile]);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    getCurrentSession()
      .then(async (currentSession) => {
        if (!mounted) return;
        setSession(currentSession);
        setUser(currentSession?.user ?? null);
        if (currentSession?.user) {
          await loadProfile(currentSession.user.id);
        }
        if (mounted) setLoading(false);
      })
      .catch((err: unknown) => {
        if (!mounted) return;
        setAuthError(err instanceof Error ? err.message : 'Gagal memeriksa sesi Auth.');
        setLoading(false);
      });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user) {
        setPreviewMode(false);
        void loadProfile(nextSession.user.id);
      } else if (!previewModeRef.current) {
        setProfile(null);
        setSchemaMissing(false);
      }
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, [loadProfile]);

  useEffect(() => {
    const client = supabase;
    if (!client || !user || previewMode) return;
    const channel = client
      .channel(`profile-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles', filter: `id=eq.${user.id}` },
        () => {
          void loadProfile(user.id);
        },
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [user, previewMode, loadProfile]);

  const enterPreviewAs = (role: UserRole, customBidang?: string) => {
    setAuthError(null);
    setSchemaMissing(false);
    setPreviewMode(true);
    const base = getPreviewProfileByRole(role);
    setProfile(customBidang ? { ...base, bidang: customBidang } : base);
  };

  const enterPreviewAsProfile = (profileId: string, customBidang?: string) => {
    setAuthError(null);
    setSchemaMissing(false);
    const found = getPreviewProfileById(profileId);
    if (!found || !found.is_active) {
      setAuthError('Akun pratinjau tidak ditemukan atau sedang nonaktif.');
      return;
    }
    setPreviewMode(true);
    setProfile(customBidang ? { ...found, bidang: customBidang } : found);
  };

  const signIn = async (email: string, password: string, bidangOverride?: string) => {
    if (!isSupabaseConfigured) {
      try {
        const localProfile = authenticateLocalAccount(email, password);
        setAuthError(null);
        setSchemaMissing(false);
        setPreviewMode(true);
        setProfile(
          bidangOverride ? { ...localProfile, bidang: bidangOverride } : localProfile,
        );
        return { error: null };
      } catch (err) {
        return { error: err instanceof Error ? err.message : 'Gagal masuk ke sistem.' };
      }
    }

    const resolvedEmail = resolveLocalEmailByIdentifier(email);
    try {
      await signInWithEmail(resolvedEmail, password);
      setPreviewMode(false);
      return { error: null };
    } catch (supabaseErr) {
      // Fallback ke akun lokal apabila akun Supabase belum dikonfirmasi atau belum dimigrasi
      try {
        const localProfile = authenticateLocalAccount(email, password);
        setAuthError(null);
        setSchemaMissing(false);
        setPreviewMode(true);
        setProfile(
          bidangOverride ? { ...localProfile, bidang: bidangOverride } : localProfile,
        );
        return { error: null };
      } catch {
        return {
          error:
            supabaseErr instanceof Error ? supabaseErr.message : 'Gagal masuk ke sistem.',
        };
      }
    }
  };

  const signUp = async (params: {
    email: string;
    password: string;
    fullName: string;
    nip: string;
    bidang: string;
  }) => {
    if (!isSupabaseConfigured) {
      try {
        const localProfile = registerLocalAccount(params);
        setAuthError(null);
        setSchemaMissing(false);
        setPreviewMode(true);
        setProfile(localProfile);
        return { error: null, needsEmailConfirmation: false };
      } catch (err) {
        return {
          error: err instanceof Error ? err.message : 'Gagal mendaftarkan akun.',
          needsEmailConfirmation: false,
        };
      }
    }

    const normalizedEmail = params.email.trim().toLowerCase().includes('@')
      ? params.email.trim().toLowerCase()
      : `${params.email.trim().toLowerCase()}@dinkes.id`;

    try {
      const res = await signUpWithEmail({ ...params, email: normalizedEmail });
      return { error: null, needsEmailConfirmation: res.needsEmailConfirmation };
    } catch (err) {
      return {
        error: err instanceof Error ? err.message : 'Gagal mendaftarkan akun.',
        needsEmailConfirmation: false,
      };
    }
  };

  const signOut = async () => {
    if (previewMode) {
      setPreviewMode(false);
      setProfile(null);
      return;
    }
    await signOutSession();
    setProfile(null);
  };

  return (
    <AuthContext.Provider
      value={{
        configured: isSupabaseConfigured,
        previewMode,
        session,
        user,
        profile,
        loading,
        schemaMissing,
        authError,
        signIn,
        signUp,
        enterPreviewAs,
        enterPreviewAsProfile,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth harus digunakan di dalam AuthProvider.');
  }
  return ctx;
}
