import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from "react";
import { User } from "firebase/auth";
import { doc, getDoc, collection, query, where, getDocs } from "firebase/firestore";
import { useQueryClient } from "@tanstack/react-query";
import { db, auth } from "../firebase/config";
import { authService } from "../services/authService";
import { userService, isUserStatusActive, runBestEffort } from "../services/user.service";
import { UserProfile } from "../types";
import { Loader2, AlertTriangle, RefreshCw, LogOut } from "lucide-react";
import { useToast } from "./ToastContext";
import { APP_CONFIG } from "../config/appConfig";
import { getCanonicalHomeroomBinding } from "../utils/homeroomCanonicalBindings";
import { findLinkedTeacherDocIdForActiveUser } from "../services/homeroom.service";

export const AUTH_VERIFY_TIMEOUT_MS = 20_000;
const TEACHER_ENRICH_TIMEOUT_MS = 5_000;

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string
): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}

const findActiveTeacherDataByEmail = async (email: string): Promise<any | null> => {
  const trimmedEmail = (email || "").trim();
  const lowerEmail = trimmedEmail.toLowerCase();
  if (!lowerEmail) return null;

  const teachersRef = collection(db, "teachers");
  const qExact = query(teachersRef, where("email", "==", trimmedEmail), where("isDeleted", "==", false));
  const exactSnap = await getDocs(qExact);
  if (!exactSnap.empty) {
    return exactSnap.docs[0].data();
  }

  if (lowerEmail !== trimmedEmail) {
    const qLower = query(teachersRef, where("email", "==", lowerEmail), where("isDeleted", "==", false));
    const lowerSnap = await getDocs(qLower);
    if (!lowerSnap.empty) {
      return lowerSnap.docs[0].data();
    }
  }

  const allSnap = await getDocs(teachersRef);
  for (const docSnap of allSnap.docs) {
    const d = docSnap.data();
    if (d.isDeleted === true) continue;
    const tEmail = typeof d.email === "string" ? d.email.trim().toLowerCase() : "";
    if (tEmail && tEmail === lowerEmail) {
      return d;
    }
  }

  return null;
};

const enrichTeacherDisplayInfo = async (dbUser: any): Promise<{ displayName?: string; gender?: "L" | "P" }> => {
  let teacherData: any = null;
  if (dbUser.teacherId) {
    const teacherDocRef = doc(db, "teachers", dbUser.teacherId);
    const docSnap = await getDoc(teacherDocRef);
    if (docSnap.exists()) {
      teacherData = docSnap.data();
    }
  }

  if (!teacherData && dbUser.email) {
    teacherData = await findActiveTeacherDataByEmail(dbUser.email);
  }

  if (!teacherData) {
    return {};
  }

  const front = teacherData.frontTitle ? teacherData.frontTitle.trim() + " " : "";
  const back = teacherData.backTitle ? ", " + teacherData.backTitle.trim() : "";
  const name = teacherData.name || "";

  return {
    displayName: name ? `${front}${name}${back}` : undefined,
    gender: teacherData.gender || undefined
  };
};

// Helper to construct fully formatted UserProfile with teacher full name, titles, and gender
export const buildProfile = async (dbUser: any): Promise<UserProfile> => {
  const rawRoles = Array.isArray(dbUser.roles)
    ? dbUser.roles.filter((r: unknown): r is string => typeof r === "string" && r.trim().length > 0)
    : [];
  const roles = rawRoles.length > 0 ? rawRoles : [dbUser.role || "guru"];
  let displayName = dbUser.name || (dbUser.email ? dbUser.email.split("@")[0] : "") || "User";
  let gender: "L" | "P" | undefined = undefined;

  const resolvedUid = dbUser.userId || dbUser.id;
  const canonicalBinding = isUserStatusActive(dbUser)
    ? getCanonicalHomeroomBinding({ uid: resolvedUid, userId: resolvedUid, status: dbUser.status })
    : null;
  let effectiveTeacherId =
    (typeof dbUser.teacherId === "string" && dbUser.teacherId.trim() !== ""
      ? dbUser.teacherId.trim()
      : canonicalBinding?.teacherDocId) || dbUser.teacherId;

  if (!effectiveTeacherId && isUserStatusActive(dbUser)) {
    try {
      const linkedTid = await withTimeout(
        findLinkedTeacherDocIdForActiveUser({
          uid: resolvedUid,
          userId: resolvedUid,
          email: dbUser.email,
          teacherId: dbUser.teacherId,
          status: dbUser.status,
          isDeleted: dbUser.isDeleted
        }),
        TEACHER_ENRICH_TIMEOUT_MS,
        "Timeout mencocokkan relasi guru"
      );
      if (linkedTid) {
        effectiveTeacherId = linkedTid;
      }
    } catch (e) {
      console.warn("Non-fatal: could not resolve linked teacherId in buildProfile:", e);
    }
  }

  try {
    const enriched = await withTimeout(
      enrichTeacherDisplayInfo({ ...dbUser, teacherId: effectiveTeacherId }),
      TEACHER_ENRICH_TIMEOUT_MS,
      "Timeout memuat detail nama guru"
    );
    if (enriched.displayName) {
      displayName = enriched.displayName;
    }
    if (enriched.gender) {
      gender = enriched.gender;
    }
  } catch (e) {
    console.warn("Non-fatal: could not enrich teacher name/gender in buildProfile:", e);
  }

  return {
    uid: resolvedUid,
    userId: resolvedUid,
    email: dbUser.email,
    username: dbUser.username || "",
    phoneNumber: dbUser.phoneNumber || "",
    displayName: displayName,
    name: dbUser.name,
    role: dbUser.role,
    roles: roles,
    status: dbUser.status,
    teacherId: effectiveTeacherId,
    teacherName: dbUser.teacherName,
    permissions: dbUser.permissions,
    lastLogin: dbUser.lastLogin,
    requirePasswordChange: dbUser.requirePasswordChange || false,
    createdAt: dbUser.createdAt,
    nuptk: dbUser.nuptk || "",
    niy: dbUser.niy || "",
    tempatLahir: dbUser.tempatLahir || "",
    tanggalLahir: dbUser.tanggalLahir || "",
    sertifikasi: dbUser.sertifikasi || "",
    gender: gender,
    haidStatus: dbUser.haidStatus || "Normal"
  };
};

export interface VerifySessionDeps {
  syncUserOnLogin: (firebaseUser: any) => Promise<any>;
  buildProfile: (dbUser: any) => Promise<UserProfile>;
  logLogin: (
    userId: string,
    email: string,
    name: string,
    status: "Sukses" | "Gagal",
    reason?: string
  ) => Promise<void>;
  logoutAuth: () => Promise<void>;
  clearQueryCache: () => Promise<void>;
  getStoredActiveRole: (uid: string) => string | null;
  toast: (message: string, type?: "success" | "error" | "info" | "warning") => void;
  resolveLinkedTeacherId?: (profile: any) => Promise<string | null>;
  isStillAuthenticated?: (expectedUid: string) => boolean;
  timeoutMs?: number;
}

export type VerifySessionResult =
  | { outcome: "authenticated"; user: UserProfile }
  | { outcome: "rejected"; reason: string }
  | { outcome: "unauthenticated" }
  | { outcome: "error"; message: string };

export function formatAuthVerificationErrorMessage(err: unknown): string {
  const rawMessage = err instanceof Error ? err.message : String(err || "");
  const lower = rawMessage.toLowerCase();

  if (lower.includes("batas waktu") || lower.includes("timeout") || lower.includes("deadline-exceeded")) {
    return "Autentikasi berhasil, tetapi verifikasi profil pengguna di Firestore melebihi batas waktu. Periksa koneksi internet atau konfigurasi database, lalu coba lagi.";
  }
  if (lower.includes("permission-denied") || lower.includes("missing or insufficient permissions")) {
    return "Autentikasi berhasil, tetapi akses membaca profil pengguna di Firestore ditolak (permission-denied). Hubungi Administrator atau coba lagi.";
  }
  if (lower.includes("unauthenticated")) {
    return "Autentikasi berhasil, tetapi sesi belum terotorisasi di Firestore (unauthenticated). Silakan coba lagi atau login ulang.";
  }
  if (
    lower.includes("unavailable") ||
    lower.includes("offline") ||
    lower.includes("network") ||
    lower.includes("not_found") ||
    lower.includes("failed to get document")
  ) {
    return "Autentikasi berhasil, tetapi profil pengguna belum dapat diverifikasi karena server Firestore tidak dapat dijangkau. Periksa koneksi internet atau konfigurasi database, lalu coba lagi.";
  }

  return "Autentikasi berhasil, tetapi profil pengguna belum dapat diverifikasi dari server. Silakan coba lagi tanpa membuat profil baru.";
}

export async function verifyAuthenticatedSession(
  firebaseUser: { uid?: string; email?: string | null; displayName?: string | null } | null,
  deps: VerifySessionDeps
): Promise<VerifySessionResult> {
  if (!firebaseUser || !firebaseUser.uid) {
    await deps.clearQueryCache();
    return { outcome: "unauthenticated" };
  }

  const timeoutMs = deps.timeoutMs ?? AUTH_VERIFY_TIMEOUT_MS;

  try {
    const profile = await withTimeout(
      deps.syncUserOnLogin(firebaseUser),
      timeoutMs,
      "Autentikasi berhasil, tetapi verifikasi profil pengguna di Firestore melebihi batas waktu. Periksa koneksi internet Anda lalu coba lagi."
    );

    if (!profile || !profile.userId) {
      const reason = "Profil pengguna tidak ditemukan di sistem. Silakan hubungi Administrator.";
      deps.toast(`Sesi ditolak: ${reason}`, "error");
      runBestEffort(
        deps.logLogin(
          firebaseUser.uid,
          firebaseUser.email || "",
          firebaseUser.displayName || firebaseUser.email || "",
          "Gagal",
          reason
        ),
        "Non-fatal error logging missing profile rejection"
      );
      await deps.clearQueryCache();
      await deps.logoutAuth();
      return { outcome: "rejected", reason };
    }

    // Enforce active status (aligned with firestore.rules isUserDocActive)
    if (!isUserStatusActive(profile)) {
      const statusLabel = profile.status || "Tidak Aktif";
      deps.toast(
        `Sesi ditolak: Status akun Anda adalah "${statusLabel}". Silakan hubungi Administrator.`,
        "error"
      );
      runBestEffort(
        deps.logLogin(
          profile.userId,
          profile.email || firebaseUser.email || "",
          profile.name || firebaseUser.email || "",
          "Gagal",
          `Status akun: ${statusLabel}`
        ),
        "Non-fatal error logging rejected status"
      );
      await deps.clearQueryCache();
      await deps.logoutAuth();
      return { outcome: "rejected", reason: `Status akun: ${statusLabel}` };
    }

    // Enforce: Guru must be linked to a teacherId (never fallback to empty teacherId)
    const roles = Array.isArray(profile.roles) && profile.roles.length > 0 ? profile.roles : [profile.role];
    let effectiveTeacherId =
      (typeof profile.teacherId === "string" && profile.teacherId.trim() !== ""
        ? profile.teacherId.trim()
        : getCanonicalHomeroomBinding({
            uid: profile.userId || profile.id || firebaseUser.uid,
            userId: profile.userId || profile.id || firebaseUser.uid,
            status: profile.status
          })?.teacherDocId) || "";

    if (!effectiveTeacherId && deps.resolveLinkedTeacherId) {
      try {
        const linkedTid = await withTimeout(
          deps.resolveLinkedTeacherId(profile),
          TEACHER_ENRICH_TIMEOUT_MS,
          "Timeout mencocokkan relasi guru"
        );
        if (linkedTid && linkedTid.trim() !== "") {
          effectiveTeacherId = linkedTid.trim();
        }
      } catch (linkErr) {
        console.warn("Non-fatal error resolving linked teacherId during verifyAuthenticatedSession:", linkErr);
      }
    }

    if (roles.some((r: string) => (r || "").toLowerCase().trim() === "guru") && !effectiveTeacherId) {
      deps.toast(
        "Sesi ditolak: Akun Guru harus dihubungkan dengan data Guru terlebih dahulu.",
        "error"
      );
      runBestEffort(
        deps.logLogin(
          profile.userId,
          profile.email || firebaseUser.email || "",
          profile.name || firebaseUser.email || "",
          "Gagal",
          "Akun Guru belum dihubungkan ke data Guru."
        ),
        "Non-fatal error logging unlinked guru"
      );
      await deps.clearQueryCache();
      await deps.logoutAuth();
      return { outcome: "rejected", reason: "Akun Guru belum dihubungkan ke data Guru." };
    }

    const effectiveProfile =
      effectiveTeacherId && effectiveTeacherId !== profile.teacherId
        ? { ...profile, teacherId: effectiveTeacherId }
        : profile;

    const mappedProfile = await deps.buildProfile(effectiveProfile);
    const storedActiveRole = deps.getStoredActiveRole(mappedProfile.uid);
    if (storedActiveRole) {
      const matchedStoredRole = mappedProfile.roles?.find(
        (r) => (r || "").toLowerCase().trim() === storedActiveRole.toLowerCase().trim()
      );
      if (matchedStoredRole) {
        mappedProfile.role = matchedStoredRole;
      }
    }

    if (deps.isStillAuthenticated && !deps.isStillAuthenticated(firebaseUser.uid)) {
      await deps.clearQueryCache();
      return { outcome: "unauthenticated" };
    }

    return { outcome: "authenticated", user: mappedProfile };
  } catch (err: any) {
    console.warn("Auth session verification warning:", err);
    await deps.clearQueryCache();

    if (deps.isStillAuthenticated && !deps.isStillAuthenticated(firebaseUser.uid)) {
      return { outcome: "unauthenticated" };
    }

    return { outcome: "error", message: formatAuthVerificationErrorMessage(err) };
  }
}

interface AuthContextType {
  user: UserProfile | null;
  activeRole: string | null;
  loading: boolean;
  authError: string | null;
  login: (identifier: string, password: string) => Promise<UserProfile>;
  loginWithGoogle: () => Promise<UserProfile>;
  register: (email: string, password: string, displayName: string, role: string) => Promise<UserProfile>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  retryVerification: () => Promise<void>;
  switchRole: (role: string) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const authEventSeqRef = useRef<number>(0);
  const isLoginFlowActiveRef = useRef<boolean>(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const clearQueryCache = useCallback(async () => {
    try {
      await queryClient.cancelQueries();
      queryClient.clear();
    } catch (err) {
      console.warn("Non-fatal error clearing query cache:", err);
    }
  }, [queryClient]);

  const buildVerifyDeps = useCallback(
    (): VerifySessionDeps => ({
      syncUserOnLogin: (fbUser) => userService.syncUserOnLogin(fbUser),
      buildProfile,
      logLogin: (userId, email, name, status, reason) =>
        userService.logLogin(userId, email, name, status, reason),
      logoutAuth: () => authService.logout(),
      clearQueryCache,
      getStoredActiveRole: (uid) => {
        try {
          return localStorage.getItem(`active_role_${uid}`);
        } catch {
          return null;
        }
      },
      toast,
      resolveLinkedTeacherId: (profile) =>
        findLinkedTeacherDocIdForActiveUser({
          uid: profile.userId || profile.id,
          userId: profile.userId || profile.id,
          email: profile.email,
          teacherId: profile.teacherId,
          status: profile.status,
          isDeleted: profile.isDeleted
        }),
      isStillAuthenticated: (expectedUid) => Boolean(auth?.currentUser && auth.currentUser.uid === expectedUid)
    }),
    [clearQueryCache, toast]
  );

  const runSessionVerification = useCallback(
    async (firebaseUser: User | null) => {
      const seq = ++authEventSeqRef.current;
      try {
        const result = await verifyAuthenticatedSession(firebaseUser, buildVerifyDeps());

        if (seq !== authEventSeqRef.current) {
          return;
        }

        if (result.outcome === "authenticated") {
          setAuthError(null);
          setUser(result.user);
        } else if (result.outcome === "error") {
          setUser(null);
          setAuthError(result.message);
        } else {
          setAuthError(null);
          setUser(null);
        }
      } catch (err) {
        if (seq !== authEventSeqRef.current) {
          return;
        }
        console.error("Auth state change processing error:", err);
        await clearQueryCache();
        setUser(null);
        setAuthError("Gagal memverifikasi data akun. Silakan coba lagi.");
      } finally {
        if (seq === authEventSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [buildVerifyDeps, clearQueryCache]
  );

  useEffect(() => {
    if (!auth) {
      setUser(null);
      setAuthError(null);
      setLoading(false);
      return;
    }

    const unsubscribe = authService.onAuthStateChange(async (firebaseUser: User | null) => {
      // Prevent duplicate concurrent verification while explicit login() is driving the sign-in flow
      if (isLoginFlowActiveRef.current && firebaseUser) {
        return;
      }
      await runSessionVerification(firebaseUser);
    });

    return () => unsubscribe();
  }, [runSessionVerification]);

  const retryVerification = async () => {
    setLoading(true);
    setAuthError(null);
    try {
      const currentFirebaseUser = auth?.currentUser || null;
      await runSessionVerification(currentFirebaseUser);
    } finally {
      setLoading(false);
    }
  };

  const login = async (identifier: string, password: string) => {
    isLoginFlowActiveRef.current = true;
    ++authEventSeqRef.current;
    setAuthError(null);
    try {
      let emailAddress = identifier.trim();
      if (!emailAddress.includes("@")) {
        let resolvedEmail: string | null = null;
        try {
          resolvedEmail = await withTimeout(
            userService.getEmailByUsername(emailAddress),
            AUTH_VERIFY_TIMEOUT_MS,
            "Pencarian username melebihi batas waktu. Periksa koneksi internet Anda."
          );
        } catch (lookupErr: any) {
          const rawMsg = lookupErr instanceof Error ? lookupErr.message : String(lookupErr || "");
          if (rawMsg.includes("batas waktu")) {
            throw new Error(rawMsg);
          }
          throw new Error("Gagal memeriksa username di server Firestore. Periksa koneksi atau konfigurasi database lalu coba lagi.");
        }
        if (!resolvedEmail) {
          throw new Error(`Username "${identifier}" tidak ditemukan.`);
        }
        emailAddress = resolvedEmail;
      }

      const firebaseUser = await withTimeout(
        authService.authenticate(emailAddress, password),
        AUTH_VERIFY_TIMEOUT_MS,
        "Proses autentikasi melebihi batas waktu. Periksa koneksi internet Anda lalu coba lagi."
      );

      const result = await verifyAuthenticatedSession(firebaseUser, buildVerifyDeps());

      if (result.outcome === "authenticated") {
        setAuthError(null);
        setUser(result.user);
        return result.user;
      }

      if (result.outcome === "rejected") {
        setUser(null);
        setAuthError(null);
        throw new Error(result.reason);
      }

      if (result.outcome === "error") {
        // Keep Firebase Auth session intact so user can click "Coba Lagi" without recreating profile
        setUser(null);
        setAuthError(result.message);
        throw new Error(result.message);
      }

      setUser(null);
      setAuthError(null);
      throw new Error("Sesi autentikasi berakhir sebelum verifikasi selesai.");
    } finally {
      isLoginFlowActiveRef.current = false;
    }
  };

  const loginWithGoogle = async () => {
    isLoginFlowActiveRef.current = true;
    ++authEventSeqRef.current;
    setAuthError(null);
    try {
      const firebaseUser = await authService.authenticateWithGoogle();
      const result = await verifyAuthenticatedSession(firebaseUser, buildVerifyDeps());

      if (result.outcome === "authenticated") {
        setAuthError(null);
        setUser(result.user);
        return result.user;
      }

      if (result.outcome === "rejected") {
        setUser(null);
        setAuthError(null);
        throw new Error(result.reason);
      }

      if (result.outcome === "error") {
        setUser(null);
        setAuthError(result.message);
        throw new Error(result.message);
      }

      setUser(null);
      setAuthError(null);
      throw new Error("Sesi autentikasi Google berakhir sebelum verifikasi selesai.");
    } finally {
      isLoginFlowActiveRef.current = false;
    }
  };

  const register = async (email: string, password: string, displayName: string, role: string) => {
    setLoading(true);
    try {
      const profile = await authService.register(email, password, displayName, role as any);
      setUser(profile);
      return profile;
    } finally {
      setLoading(false);
    }
  };

  const logout = async () => {
    setLoading(true);
    setAuthError(null);
    isLoginFlowActiveRef.current = false;
    authEventSeqRef.current += 1;
    try {
      if (user) {
        runBestEffort(
          userService.logActivity(
            user.uid,
            user.displayName,
            "LOGOUT_USER",
            user.uid,
            `User ${user.displayName} keluar dari sistem.`
          ),
          "Non-fatal error logging logout activity"
        );
      }
      await clearQueryCache();
      setUser(null);
      await authService.logout();
    } finally {
      setLoading(false);
    }
  };

  const refreshProfile = async () => {
    const targetUid = user?.uid || auth?.currentUser?.uid;
    if (!targetUid) return;

    try {
      const dbUser = await withTimeout(
        userService.getUser(targetUid),
        AUTH_VERIFY_TIMEOUT_MS,
        "Timeout menyegarkan profil akun"
      );
      if (!dbUser || !isUserStatusActive(dbUser)) {
        await clearQueryCache();
        setUser(null);
        await authService.logout().catch(() => {});
        return;
      }

      const roles = Array.isArray(dbUser.roles) && dbUser.roles.length > 0 ? dbUser.roles : [dbUser.role];
      let effectiveTeacherId =
        (typeof dbUser.teacherId === "string" && dbUser.teacherId.trim() !== ""
          ? dbUser.teacherId.trim()
          : getCanonicalHomeroomBinding({
              uid: dbUser.userId || dbUser.id || targetUid,
              userId: dbUser.userId || dbUser.id || targetUid,
              status: dbUser.status
            })?.teacherDocId) || "";

      if (!effectiveTeacherId) {
        try {
          const linkedTid = await withTimeout(
            findLinkedTeacherDocIdForActiveUser({
              uid: dbUser.userId || dbUser.id || targetUid,
              userId: dbUser.userId || dbUser.id || targetUid,
              email: dbUser.email,
              teacherId: dbUser.teacherId,
              status: dbUser.status,
              isDeleted: dbUser.isDeleted
            }),
            TEACHER_ENRICH_TIMEOUT_MS,
            "Timeout mencocokkan relasi guru"
          );
          if (linkedTid) {
            effectiveTeacherId = linkedTid;
          }
        } catch {
          // Non-fatal
        }
      }

      if (roles.some((r: string) => (r || "").toLowerCase().trim() === "guru") && !effectiveTeacherId) {
        await clearQueryCache();
        setUser(null);
        await authService.logout().catch(() => {});
        return;
      }

      const effectiveDbUser =
        effectiveTeacherId && effectiveTeacherId !== dbUser.teacherId
          ? { ...dbUser, teacherId: effectiveTeacherId }
          : dbUser;

      const mappedProfile = await buildProfile(effectiveDbUser);
      const storedActiveRole = localStorage.getItem(`active_role_${mappedProfile.uid}`);
      if (storedActiveRole) {
        const matchedStoredRole = mappedProfile.roles?.find(
          (r) => (r || "").toLowerCase().trim() === storedActiveRole.toLowerCase().trim()
        );
        if (matchedStoredRole) {
          mappedProfile.role = matchedStoredRole;
        }
      }
      setAuthError(null);
      setUser(mappedProfile);
    } catch (err) {
      console.warn("Could not refresh user profile document because of offline/network status:", err);
    }
  };

  const switchRole = (newRole: string) => {
    const matchedRole = user?.roles?.find(
      (r) => (r || "").toLowerCase().trim() === (newRole || "").toLowerCase().trim()
    );
    if (user && matchedRole) {
      setUser(prev => prev ? { ...prev, role: matchedRole } : null);
      localStorage.setItem(`active_role_${user.uid}`, matchedRole);
      toast(`Berhasil beralih ke peran: ${capitalizeRoleDisplay(matchedRole)}`, "success");
    }
  };

  const capitalizeRoleDisplay = (roleName: string) => {
    if (!roleName) return "";
    const normalized = roleName.replace(/_/g, " ").trim().toLowerCase();
    if (normalized === "musrif") return "Musrif";
    if (normalized === "guru halaqoh") return "Guru Halaqoh";
    return normalized.split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  };

  if (loading) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-gray-50 text-gray-900 dark:bg-zinc-950 dark:text-zinc-50 transition-colors duration-200">
        <div className="flex flex-col items-center space-y-4">
          <Loader2 className="h-10 w-10 animate-spin text-blue-600 dark:text-blue-400" />
          <div className="text-center">
            <h1 className="text-xl font-bold tracking-tight text-gray-900 dark:text-zinc-100">{APP_CONFIG.name} – {APP_CONFIG.schoolName}</h1>
            <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">Memuat data autentikasi...</p>
          </div>
        </div>
      </div>
    );
  }

  if (!user && authError) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-gray-50 px-4 text-gray-900 dark:bg-zinc-950 dark:text-zinc-50 transition-colors duration-200">
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center shadow-lg dark:border-red-900/40 dark:bg-zinc-900">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold text-gray-900 dark:text-zinc-100">
            Verifikasi Sesi Bermasalah
          </h1>
          <p className="mt-2 text-sm text-gray-600 dark:text-zinc-400">
            {authError}
          </p>
          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={retryVerification}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 transition-colors"
            >
              <RefreshCw className="h-4 w-4" />
              Coba Lagi
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700 transition-colors"
            >
              <LogOut className="h-4 w-4" />
              Kembali ke Halaman Login
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ user, activeRole: user?.role || null, loading, authError, login, loginWithGoogle, register, logout, refreshProfile, retryVerification, switchRole }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
