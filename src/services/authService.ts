import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  User
} from "firebase/auth";
import { doc, setDoc, getDoc, serverTimestamp } from "firebase/firestore";
import { auth, db } from "../firebase/config";
import { UserProfile } from "../types";

export class AuthServiceError extends Error {
  code: string;
  cause?: unknown;

  constructor(code: string, message: string, cause?: unknown) {
    super(message);
    this.name = "AuthServiceError";
    this.code = code;
    this.cause = cause;
  }
}

export interface AuthServiceFirestoreDocSnapshot {
  exists: () => boolean;
  data: () => Record<string, any> | undefined;
}

export interface AuthServiceDeps {
  signIn?: (email: string, password: string) => Promise<{ user: User }>;
  signInWithGoogle?: () => Promise<{ user: User }>;
  createAuthUser?: (email: string, password: string) => Promise<{ user: User }>;
  signOutFn?: () => Promise<void>;
  getUserDoc?: (uid: string) => Promise<AuthServiceFirestoreDocSnapshot>;
  writeUserDoc?: (uid: string, payload: Record<string, any>, options?: { merge?: boolean }) => Promise<void>;
  isOnline?: () => boolean;
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
}

function resolveStorage(deps?: AuthServiceDeps): Pick<Storage, "getItem" | "setItem"> | null {
  if (deps && "storage" in deps) {
    return deps.storage ?? null;
  }
  if (typeof localStorage !== "undefined") {
    return localStorage;
  }
  return null;
}

function checkIsOnline(deps?: AuthServiceDeps): boolean {
  if (deps?.isOnline) {
    return deps.isOnline();
  }
  if (typeof navigator !== "undefined" && typeof navigator.onLine === "boolean") {
    return navigator.onLine;
  }
  return true;
}

export function classifyFirestoreAuthError(error: unknown, fallbackMessage: string): AuthServiceError {
  if (error instanceof AuthServiceError) {
    return error;
  }

  const rawCode =
    typeof (error as any)?.code === "string" ? (error as any).code.trim().toLowerCase() : "";
  const rawMessage = error instanceof Error ? error.message : String(error || "");
  const lowerMsg = rawMessage.toLowerCase();

  let code = rawCode || "unknown";
  if (code.startsWith("firestore/")) {
    code = code.slice("firestore/".length);
  }

  if (code === "unavailable" || lowerMsg.includes("unavailable") || lowerMsg.includes("not_found")) {
    return new AuthServiceError(
      "unavailable",
      "Server Firestore tidak dapat dijangkau (unavailable). Periksa koneksi internet atau konfigurasi database Firestore.",
      error
    );
  }

  if (
    code === "permission-denied" ||
    lowerMsg.includes("permission-denied") ||
    lowerMsg.includes("missing or insufficient permissions")
  ) {
    return new AuthServiceError(
      "permission-denied",
      "Akses membaca atau menulis profil pengguna di Firestore ditolak (permission-denied).",
      error
    );
  }

  if (code === "unauthenticated" || lowerMsg.includes("unauthenticated")) {
    return new AuthServiceError(
      "unauthenticated",
      "Sesi autentikasi tidak valid atau kedaluwarsa saat mengakses Firestore (unauthenticated).",
      error
    );
  }

  if (code === "deadline-exceeded" || lowerMsg.includes("timeout") || lowerMsg.includes("batas waktu")) {
    return new AuthServiceError(
      "deadline-exceeded",
      "Permintaan ke Firestore melebihi batas waktu. Periksa koneksi internet Anda lalu coba lagi.",
      error
    );
  }

  if (
    code === "network-request-failed" ||
    lowerMsg.includes("offline") ||
    lowerMsg.includes("network") ||
    lowerMsg.includes("failed to get document")
  ) {
    return new AuthServiceError(
      "unavailable",
      "Koneksi jaringan atau Firestore bermasalah sehingga profil pengguna belum dapat diverifikasi.",
      error
    );
  }

  return new AuthServiceError(code, rawMessage || fallbackMessage, error);
}

export function classifyFirebaseSignInError(error: unknown, fallbackMessage = "Gagal melakukan autentikasi."): AuthServiceError {
  if (error instanceof AuthServiceError) {
    return error;
  }

  const rawCode =
    typeof (error as any)?.code === "string" ? (error as any).code.trim().toLowerCase() : "";
  const rawMessage = error instanceof Error ? error.message : String(error || "");
  const lowerMsg = rawMessage.toLowerCase();

  if (rawCode === "auth/operation-not-allowed" || lowerMsg.includes("operation-not-allowed")) {
    return new AuthServiceError(
      "auth/operation-not-allowed",
      "Login Email & Kata Sandi belum diaktifkan di Firebase Authentication Console. Silakan masuk dengan Google atau aktifkan provider Email/Password di Firebase Console (Authentication → Sign-in method).",
      error
    );
  }

  if (
    rawCode === "auth/invalid-credential" ||
    rawCode === "auth/user-not-found" ||
    rawCode === "auth/wrong-password"
  ) {
    return new AuthServiceError(rawCode, "Email/Username atau kata sandi salah.", error);
  }

  if (rawCode === "auth/too-many-requests") {
    return new AuthServiceError(
      rawCode,
      "Terlalu banyak percobaan login gagal. Silakan tunggu beberapa saat lalu coba lagi.",
      error
    );
  }

  if (rawCode === "auth/network-request-failed") {
    return new AuthServiceError(
      rawCode,
      "Koneksi internet bermasalah. Periksa jaringan Anda lalu coba lagi.",
      error
    );
  }

  if (rawCode === "auth/popup-closed-by-user") {
    return new AuthServiceError(rawCode, "Login Google dibatalkan sebelum selesai.", error);
  }

  if (rawCode === "auth/cancelled-popup-request") {
    return new AuthServiceError(
      rawCode,
      "Permintaan popup login sebelumnya dibatalkan. Silakan coba lagi.",
      error
    );
  }

  if (rawCode === "auth/popup-blocked") {
    return new AuthServiceError(
      rawCode,
      "Popup login Google diblokir oleh browser. Izinkan popup untuk situs ini lalu coba lagi.",
      error
    );
  }

  if (rawCode === "auth/unauthorized-domain") {
    return new AuthServiceError(
      rawCode,
      "Domain aplikasi belum terdaftar pada Authorized Domains di Firebase Authentication Console.",
      error
    );
  }

  if (rawCode === "auth/email-already-in-use") {
    return new AuthServiceError(
      rawCode,
      "Email ini sudah terdaftar di Firebase Authentication.",
      error
    );
  }

  return new AuthServiceError(rawCode || "auth/unknown", rawMessage || fallbackMessage, error);
}

function mapFirestoreProfileData(uid: string, rawData: Record<string, any>): UserProfile {
  const normalizedRoles =
    Array.isArray(rawData.roles) && rawData.roles.length > 0
      ? rawData.roles
      : rawData.role
        ? [rawData.role]
        : [];
  const primaryRole = rawData.role || normalizedRoles[0] || "";
  const email = typeof rawData.email === "string" ? rawData.email : "";
  const fallbackName = email.includes("@") ? email.split("@")[0] : "";

  return {
    ...(rawData as UserProfile),
    uid,
    userId: typeof rawData.userId === "string" && rawData.userId.trim() ? rawData.userId : uid,
    email,
    displayName: rawData.displayName || rawData.name || fallbackName || "User",
    role: primaryRole,
    roles: normalizedRoles.length > 0 ? normalizedRoles : primaryRole ? [primaryRole] : [],
    teacherId: rawData.teacherId ?? null,
    teacherName: rawData.teacherName ?? null,
    createdAt: rawData.createdAt?.toDate ? rawData.createdAt.toDate().toISOString() : rawData.createdAt,
  };
}

export const authService = {
  // Authenticate Firebase credentials only without modifying or auto-creating Firestore profile
  async authenticate(email: string, password: string, _deps?: AuthServiceDeps): Promise<User> {
    const signInFn =
      _deps?.signIn ?? ((targetEmail: string, targetPass: string) => signInWithEmailAndPassword(auth, targetEmail, targetPass));
    try {
      const userCredential = await signInFn(email, password);
      return userCredential.user;
    } catch (error) {
      throw classifyFirebaseSignInError(error);
    }
  },

  // Authenticate via Google popup without modifying or auto-creating Firestore profile directly
  async authenticateWithGoogle(_deps?: AuthServiceDeps): Promise<User> {
    const signInWithGoogleFn =
      _deps?.signInWithGoogle ??
      (() => {
        if (!auth) {
          throw new AuthServiceError(
            "auth/not-configured",
            "Layanan Firebase Authentication belum terkonfigurasi."
          );
        }
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        return signInWithPopup(auth, provider);
      });
    try {
      const userCredential = await signInWithGoogleFn();
      return userCredential.user;
    } catch (error) {
      throw classifyFirebaseSignInError(error, "Gagal masuk menggunakan akun Google.");
    }
  },

  // Login user and read verified profile from Firestore (never fabricates a profile on Firestore errors)
  async login(email: string, password: string, _deps?: AuthServiceDeps): Promise<UserProfile> {
    const user = await this.authenticate(email, password, _deps);
    const profile = await this.getUserProfile(user.uid, _deps);

    if (!profile) {
      throw new AuthServiceError(
        "profile-not-found",
        "Autentikasi berhasil, tetapi dokumen profil pengguna tidak ditemukan di Firestore."
      );
    }

    return profile;
  },

  // Register user
  async register(
    email: string,
    password: string,
    displayName: string,
    role: "admin" | "guru" | "pimpinan",
    _deps?: AuthServiceDeps
  ): Promise<UserProfile> {
    const createFn =
      _deps?.createAuthUser ??
      ((targetEmail: string, targetPass: string) => createUserWithEmailAndPassword(auth, targetEmail, targetPass));
    let userCredential;
    try {
      userCredential = await createFn(email, password);
    } catch (error) {
      throw classifyFirebaseSignInError(error, "Gagal mendaftarkan akun pengguna.");
    }
    const user = userCredential.user;

    const profile: UserProfile = {
      uid: user.uid,
      userId: user.uid,
      email: email,
      displayName: displayName,
      role: role,
      roles: [role],
      createdAt: new Date().toISOString()
    };

    await this.saveUserProfile(profile, _deps);
    return profile;
  },

  // Logout user
  async logout(_deps?: AuthServiceDeps): Promise<void> {
    if (_deps?.signOutFn) {
      await _deps.signOutFn();
      return;
    }
    if (auth) {
      await signOut(auth);
    }
  },

  // Get current authenticated user details from Firestore
  async getCurrentUserProfile(_deps?: AuthServiceDeps): Promise<UserProfile | null> {
    const currentUser = auth?.currentUser;
    if (!currentUser) return null;
    return this.getUserProfile(currentUser.uid, _deps);
  },

  // Listen to auth state changes
  onAuthStateChange(callback: (user: User | null) => void) {
    return onAuthStateChanged(auth, callback);
  },

  // Read user profile from Firestore.
  // Returns `null` ONLY when Firestore read succeeded and the document does not exist.
  // Propagates all connectivity, unavailable, permission-denied, unauthenticated, and timeout errors.
  async getUserProfile(uid: string, _deps?: AuthServiceDeps): Promise<UserProfile | null> {
    if (!uid || uid === "undefined") {
      throw new AuthServiceError("invalid-argument", "UID pengguna tidak valid untuk membaca profil.");
    }

    if (!checkIsOnline(_deps)) {
      throw new AuthServiceError(
        "unavailable",
        "Perangkat sedang offline. Profil pengguna belum dapat diverifikasi dari Firestore."
      );
    }

    try {
      const docSnap = _deps?.getUserDoc
        ? await _deps.getUserDoc(uid)
        : await getDoc(doc(db, "users", uid));

      if (!docSnap.exists()) {
        return null;
      }

      const rawData = docSnap.data() || {};
      if (rawData.isDeleted === true) {
        return null;
      }

      const profile = mapFirestoreProfileData(uid, rawData);

      const storage = resolveStorage(_deps);
      if (storage) {
        try {
          storage.setItem(`user_profile_${uid}`, JSON.stringify(profile));
        } catch (cacheErr) {
          console.warn("Failed to update user profile cache:", cacheErr);
        }
      }

      return profile;
    } catch (error) {
      const classified = classifyFirestoreAuthError(
        error,
        "Gagal membaca profil pengguna dari Firestore."
      );
      if (classified.code === "unavailable") {
        console.warn("Firestore unavailable while reading user profile:", classified.message);
      } else {
        console.error("Error fetching user profile from Firestore:", classified);
      }
      throw classified;
    }
  },

  // Save/update user profile in Firestore without swallowing write errors
  // and without overwriting existing role/roles/teacherId.
  async saveUserProfile(profile: UserProfile, _deps?: AuthServiceDeps): Promise<void> {
    if (!profile?.uid || profile.uid === "undefined") {
      throw new AuthServiceError("invalid-argument", "UID pengguna wajib diisi saat menyimpan profil.");
    }

    if (!checkIsOnline(_deps)) {
      throw new AuthServiceError(
        "unavailable",
        "Perangkat sedang offline. Perubahan profil gagal disimpan ke Firestore."
      );
    }

    try {
      let existingData: Record<string, any> | null = null;
      if (_deps?.getUserDoc) {
        const existingSnap = await _deps.getUserDoc(profile.uid);
        if (existingSnap.exists()) {
          existingData = existingSnap.data() || {};
        }
      } else if (!_deps?.writeUserDoc && db) {
        const existingSnap = await getDoc(doc(db, "users", profile.uid));
        if (existingSnap.exists()) {
          existingData = existingSnap.data() || {};
        }
      }

      const payload: Record<string, any> = {
        ...profile,
        userId: profile.userId || profile.uid,
        updatedAt: serverTimestamp()
      };

      // Preserve existing authoritative role, roles, and teacherId on existing user profiles
      if (existingData) {
        if (existingData.role !== undefined) {
          payload.role = existingData.role;
        }
        if (existingData.roles !== undefined) {
          payload.roles = existingData.roles;
        }
        if (existingData.teacherId !== undefined) {
          payload.teacherId = existingData.teacherId;
        }
      }

      if (_deps?.writeUserDoc) {
        await _deps.writeUserDoc(profile.uid, payload, { merge: true });
      } else {
        await setDoc(doc(db, "users", profile.uid), payload, { merge: true });
      }

      const storage = resolveStorage(_deps);
      if (storage) {
        try {
          const cachedPayload = existingData
            ? {
                ...profile,
                role: existingData.role ?? profile.role,
                roles: existingData.roles ?? profile.roles,
                teacherId: existingData.teacherId ?? profile.teacherId
              }
            : profile;
          storage.setItem(`user_profile_${profile.uid}`, JSON.stringify(cachedPayload));
        } catch (cacheErr) {
          console.warn("Failed to write user profile cache:", cacheErr);
        }
      }
    } catch (error) {
      const classified = classifyFirestoreAuthError(
        error,
        "Gagal menyimpan profil pengguna ke Firestore."
      );
      console.error("Error saving user profile to Firestore:", classified);
      throw classified;
    }
  }
};
