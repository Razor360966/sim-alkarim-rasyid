import { 
  collection, 
  doc, 
  getDocs, 
  getDoc,
  setDoc, 
  updateDoc, 
  query, 
  where,
  serverTimestamp,
  addDoc,
  orderBy,
  limit
} from "firebase/firestore";
import { initializeApp, getApp, getApps } from "firebase/app";
import { getAuth, createUserWithEmailAndPassword } from "firebase/auth";
import { db, handleFirestoreError, OperationType, auth, firebaseConfig } from "../firebase/config";
import { UserSystem } from "../types";

const COLLECTION_NAME = "users";
const IP_FETCH_TIMEOUT_MS = 2500;
const LOGIN_AUDIT_COOLDOWN_MS = 60_000;
const recentLoginAuditMap = new Map<string, number>();

export function resetLoginAuditCooldownForTests(): void {
  recentLoginAuditMap.clear();
}

function shouldDispatchLoginAudit(uid: string): boolean {
  const now = Date.now();
  const lastRun = recentLoginAuditMap.get(uid);
  if (lastRun !== undefined && now - lastRun < LOGIN_AUDIT_COOLDOWN_MS) {
    return false;
  }
  recentLoginAuditMap.set(uid, now);
  return true;
}

export function runBestEffort(taskPromise: Promise<unknown>, label: string): void {
  Promise.resolve(taskPromise).catch((err) => {
    console.warn(`[BestEffort] ${label}:`, err);
  });
}

export const ROLE_PRIORITIES = [
  "ketua yayasan",
  "kepala sekolah",
  "wakil kepala sekolah",
  "wakasis",
  "guru",
  "guru halaqoh",
  "musrif",
  "tata usaha",
  "operator",
  "admin"
];

const TEACHER_ROLE_ALIAS_SET = new Set([
  "guru",
  "guru mapel",
  "guru_mapel",
  "guru-mapel",
  "guru mata pelajaran",
  "guru_mata_pelajaran",
  "guru umum",
  "guru_umum",
  "guru agama",
  "guru_agama",
  "guru diniyah",
  "guru_diniyah",
  "guru pondok",
  "guru_pondok",
  "guru-pondok",
  "guru kepesantrenan",
  "guru_kepesantrenan",
  "guru tahfidz",
  "guru_tahfidz",
  "guru tahsin",
  "guru_tahsin",
  "guru quran",
  "guru al-quran",
  "guru al quran",
  "guru kelas",
  "guru_kelas",
  "guru bk",
  "guru_bk",
  "ustadz",
  "ustadzah",
  "asatidz",
  "pengajar",
  "pendidik",
  "wali kelas",
  "wali_kelas",
  "wali-kelas",
  "walikelas"
]);

const ROLE_PRIORITY_ALIASES: Record<string, string[]> = {
  "ketua yayasan": ["ketua yayasan", "ketua_yayasan", "yayasan"],
  "kepala sekolah": ["kepala sekolah", "kepala_sekolah"],
  "wakil kepala sekolah": [
    "wakil kepala sekolah",
    "wakil_kepala_sekolah",
    "wakakur",
    "waka kurikulum",
    "waka_kurikulum",
    "wakakurikulum",
    "kurikulum"
  ],
  "wakasis": ["wakasis", "waka kesiswaan", "wakil kesiswaan", "kesiswaan", "wakasarpras", "waka sarpras"],
  "guru": Array.from(TEACHER_ROLE_ALIAS_SET),
  "guru halaqoh": ["guru halaqoh", "guru_halaqoh", "guru-halaqoh"],
  "musrif": ["musrif", "musyrif"],
  "tata usaha": ["tata usaha", "tata_usaha"],
  "operator": ["operator", "operator sekolah", "operator simak"],
  "admin": ["admin", "superadmin", "super admin", "admin sekolah", "admin simak"]
};

export function getPrimaryRole(roles: string[]): string {
  const cleanRoles = Array.isArray(roles)
    ? roles.filter((r): r is string => typeof r === "string" && r.trim().length > 0)
    : [];
  if (cleanRoles.length === 0) return "operator";

  const normalizedMap = cleanRoles.map((raw) => ({
    raw,
    norm: raw.toLowerCase().trim(),
    spaced: raw.toLowerCase().trim().replace(/[-_]+/g, " ").replace(/\s+/g, " ")
  }));

  for (const priority of ROLE_PRIORITIES) {
    const exactMatch = normalizedMap.find((entry) => entry.norm === priority || entry.spaced === priority);
    if (exactMatch) {
      return exactMatch.norm;
    }
    const aliases = ROLE_PRIORITY_ALIASES[priority] || [];
    const aliasMatch = normalizedMap.find(
      (entry) => aliases.includes(entry.norm) || aliases.includes(entry.spaced)
    );
    if (aliasMatch) {
      return aliasMatch.norm;
    }
  }
  return normalizedMap[0].norm; // fallback
}

/**
 * Mirrors firestore.rules `isUserDocActive()`:
 * - Rejects deleted docs (`isDeleted === true`)
 * - Allows `"Aktif"` / `"aktif"` / `"AKTIF"` (trimmed) and legacy accounts with omitted (`undefined`) status
 * - Rejects `""`, `null`, `"Nonaktif"`, `"Menunggu Aktivasi"`, `"Ditangguhkan"`, `"Suspended"`, etc.
 */
export function isUserStatusActive(user?: { status?: unknown; isDeleted?: boolean } | null): boolean {
  if (!user || user.isDeleted === true) return false;
  if (user.status === undefined) return true;
  if (typeof user.status !== "string") return false;
  return user.status.trim().toLowerCase() === "aktif";
}

export function getBrowserAndOS() {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
  let browser = "Unknown Browser";
  let os = "Unknown OS";

  if (ua.includes("Firefox")) browser = "Firefox";
  else if (ua.includes("SamsungBrowser")) browser = "Samsung Browser";
  else if (ua.includes("Opera") || ua.includes("OPR")) browser = "Opera";
  else if (ua.includes("Trident")) browser = "Internet Explorer";
  else if (ua.includes("Edge") || ua.includes("Edg")) browser = "Microsoft Edge";
  else if (ua.includes("Chrome")) browser = "Google Chrome";
  else if (ua.includes("Safari")) browser = "Apple Safari";

  if (ua.includes("Windows NT 10.0")) os = "Windows 10/11";
  else if (ua.includes("Windows NT 6.2")) os = "Windows 8";
  else if (ua.includes("Windows NT 6.1")) os = "Windows 7";
  else if (ua.includes("Macintosh")) os = "macOS";
  else if (ua.includes("Android")) os = "Android";
  else if (ua.includes("iPhone") || ua.includes("iPad")) os = "iOS";
  else if (ua.includes("Linux")) os = "Linux";

  return { browser, os };
}

// Helper function to log activities to "activity_logs" collection
export async function logActivity(
  userId: string, 
  userName: string, 
  action: string, 
  docId: string, 
  description: string
) {
  try {
    const logsRef = collection(db, "activity_logs");
    await addDoc(logsRef, {
      userId,
      userName,
      action,
      collection: COLLECTION_NAME,
      documentId: docId,
      description,
      createdAt: serverTimestamp()
    });
  } catch (error) {
    console.error("Failed to write activity log:", error);
  }
}

export const userService = {
  logActivity,
  // Get all users (excluding soft-deleted)
  async getUsers(): Promise<UserSystem[]> {
    const colRef = collection(db, COLLECTION_NAME);
    try {
      const querySnapshot = await getDocs(colRef);
      const items: UserSystem[] = [];
      querySnapshot.forEach((doc) => {
        const data = doc.data();
        if (data.isDeleted !== true) {
          const rawRoles = Array.isArray(data.roles)
            ? data.roles.filter((r): r is string => typeof r === "string" && r.trim().length > 0)
            : [];
          const roles = rawRoles.length > 0 ? rawRoles : (data.role ? [String(data.role)] : ["operator"]);
          items.push({
            ...data,
            id: doc.id,
            userId: doc.id,
            roles,
            role: getPrimaryRole(roles),
            createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : data.createdAt,
            updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : data.updatedAt,
            lastLogin: data.lastLogin?.toDate ? data.lastLogin.toDate().toISOString() : data.lastLogin || null,
          } as UserSystem);
        }
      });
      return items;
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      const isOffline = errMsg.toLowerCase().includes("offline") || 
                        isOfflineCheck(errMsg);
      if (isOffline) {
        console.warn("Firestore is offline, returning empty users list fallback.");
        return [];
      }
      return handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
    }
  },

  // Get user profile by UID
  async getUser(uid: string): Promise<UserSystem | null> {
    if (!uid || uid === "undefined") {
      console.warn("userService.getUser called with invalid uid:", uid);
      return null;
    }
    try {
      const docRef = doc(db, COLLECTION_NAME, uid);
      const docSnap = await getDoc(docRef);
      if (docSnap.exists() && docSnap.data().isDeleted !== true) {
        const data = docSnap.data();
        const rawRoles = Array.isArray(data.roles)
          ? data.roles.filter((r): r is string => typeof r === "string" && r.trim().length > 0)
          : [];
        const roles = rawRoles.length > 0 ? rawRoles : (data.role ? [String(data.role)] : ["guru"]);
        return {
          ...data,
          id: docSnap.id,
          userId: docSnap.id,
          roles,
          role: getPrimaryRole(roles),
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : data.createdAt,
          updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : data.updatedAt,
          lastLogin: data.lastLogin?.toDate ? data.lastLogin.toDate().toISOString() : data.lastLogin || null,
        } as UserSystem;
      }
      return null;
    } catch (error) {
      return handleFirestoreError(error, OperationType.GET, `${COLLECTION_NAME}/${uid}`);
    }
  },

  // Find teacher by email (supports case-insensitive fallback)
  async findTeacherByEmail(email: string): Promise<{ id: string; name: string } | null> {
    try {
      const teachersRef = collection(db, "teachers");
      const trimmedEmail = (email || "").trim();
      const lowerEmail = trimmedEmail.toLowerCase();
      if (!lowerEmail) return null;

      const q = query(teachersRef, where("email", "==", trimmedEmail), where("isDeleted", "==", false));
      const querySnapshot = await getDocs(q);
      if (!querySnapshot.empty) {
        const teacherDoc = querySnapshot.docs[0];
        return {
          id: teacherDoc.id,
          name: teacherDoc.data().name || "Guru"
        };
      }

      if (lowerEmail !== trimmedEmail) {
        const qLower = query(teachersRef, where("email", "==", lowerEmail), where("isDeleted", "==", false));
        const lowerSnap = await getDocs(qLower);
        if (!lowerSnap.empty) {
          const teacherDoc = lowerSnap.docs[0];
          return {
            id: teacherDoc.id,
            name: teacherDoc.data().name || "Guru"
          };
        }
      }

      const allTeachersSnap = await getDocs(teachersRef);
      for (const docSnap of allTeachersSnap.docs) {
        const data = docSnap.data();
        if (data.isDeleted === true) continue;
        const tEmail = typeof data.email === "string" ? data.email.trim().toLowerCase() : "";
        if (tEmail && tEmail === lowerEmail) {
          return {
            id: docSnap.id,
            name: data.name || "Guru"
          };
        }
      }

      return null;
    } catch (error) {
      console.error("Error finding teacher by email:", error);
      throw error;
    }
  },

  // Get email from username for login
  async getEmailByUsername(username: string): Promise<string | null> {
    try {
      const colRef = collection(db, COLLECTION_NAME);
      const q = query(colRef, where("username", "==", username.toLowerCase().trim()), where("isDeleted", "==", false));
      const querySnapshot = await getDocs(q);
      if (!querySnapshot.empty) {
        const userDoc = querySnapshot.docs[0];
        return userDoc.data().email || null;
      }
      return null;
    } catch (error) {
      console.error("Error resolving username to email:", error);
      throw error;
    }
  },

  // Sync or Create user on login
  async syncUserOnLogin(
    firebaseUser: any,
    _deps?: {
      getUser?: (uid: string) => Promise<UserSystem | null>;
      findTeacherByEmail?: (email: string) => Promise<{ id: string; name: string } | null>;
      updateLastLogin?: (uid: string) => Promise<unknown>;
      createUserDoc?: (uid: string, payload: Record<string, any>) => Promise<unknown>;
      logLogin?: (userId: string, email: string, name: string, status: "Sukses" | "Gagal", reason?: string) => Promise<void>;
      logRegisterActivity?: (uid: string, name: string, email: string, defaultRole: string) => Promise<unknown>;
    }
  ): Promise<UserSystem | null> {
    if (!firebaseUser || !firebaseUser.uid) {
      throw new Error("Identitas Firebase Auth tidak valid.");
    }
    const uid = firebaseUser.uid;
    const email = firebaseUser.email || "";
    const isSuperAdminEmail = email.toLowerCase().trim() === "razor6155@gmail.com";
    const name = firebaseUser.displayName || email.split("@")[0] || "User";

    try {
      const existingUser = _deps?.getUser
        ? await _deps.getUser(uid)
        : await this.getUser(uid);

      if (existingUser) {
        const rawRoles = Array.isArray(existingUser.roles)
          ? existingUser.roles.filter((r): r is string => typeof r === "string" && r.trim().length > 0)
          : [];
        const roles = rawRoles.length > 0 ? rawRoles : [existingUser.role || "guru"];
        const primaryRole = getPrimaryRole(roles);

        existingUser.roles = roles;
        existingUser.role = primaryRole;

        const isGuruWithoutTeacher =
          roles.some((r) => (r || "").toLowerCase().trim() === "guru") && !existingUser.teacherId;
        if (isUserStatusActive(existingUser) && !isGuruWithoutTeacher && shouldDispatchLoginAudit(uid)) {
          // Non-essential audit/metadata writes run best-effort in background without blocking auth bootstrap
          const updatePromise = _deps?.updateLastLogin
            ? _deps.updateLastLogin(uid)
            : updateDoc(doc(db, COLLECTION_NAME, uid), {
                lastLogin: serverTimestamp(),
                updatedAt: serverTimestamp()
              });
          runBestEffort(updatePromise, "Non-fatal error updating lastLogin on login sync");

          const loginLogPromise = _deps?.logLogin
            ? _deps.logLogin(uid, email, existingUser.name || name, "Sukses")
            : this.logLogin(uid, email, existingUser.name || name, "Sukses");
          runBestEffort(loginLogPromise, "Non-fatal error logging login history");
          existingUser.lastLogin = new Date().toISOString();
        }

        return existingUser;
      }

      // Only reach here when getUser(uid) succeeded and confirmed no user doc exists in Firestore.
      // Never auto-create an unlinked default "guru" profile for unmatched accounts.
      const matchedTeacher = isSuperAdminEmail
        ? null
        : _deps?.findTeacherByEmail
          ? await _deps.findTeacherByEmail(email)
          : await this.findTeacherByEmail(email);

      if (!isSuperAdminEmail && !matchedTeacher) {
        return null;
      }

      const defaultRole = isSuperAdminEmail ? "admin" : "guru";
      const defaultRoles = [defaultRole];

      const newUserData: Omit<UserSystem, "id"> = {
        userId: uid,
        teacherId: matchedTeacher ? matchedTeacher.id : null,
        teacherName: matchedTeacher ? matchedTeacher.name : null,
        name,
        email,
        role: defaultRole,
        roles: defaultRoles,
        status: "Aktif",
        permissions: [],
        lastLogin: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: "system",
        isDeleted: false,
        deletedAt: null,
        deletedBy: null
      };

      if (_deps?.createUserDoc) {
        await _deps.createUserDoc(uid, newUserData);
      } else {
        const docRef = doc(db, COLLECTION_NAME, uid);
        await setDoc(docRef, {
          ...newUserData,
          lastLogin: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      }

      // Non-essential activity and login history writes run best-effort without blocking login bootstrap
      const registerLogPromise = _deps?.logRegisterActivity
        ? _deps.logRegisterActivity(uid, name, email, defaultRole)
        : logActivity(
            uid,
            name,
            "REGISTER_USER",
            uid,
            `User ${name} (${email}) login pertama kali. Otomatis dibuat dengan role ${defaultRole}.`
          );
      runBestEffort(registerLogPromise, "Non-fatal error writing REGISTER_USER activity log");

      if (shouldDispatchLoginAudit(uid)) {
        const loginLogPromise = _deps?.logLogin
          ? _deps.logLogin(uid, email, name, "Sukses")
          : this.logLogin(uid, email, name, "Sukses");
        runBestEffort(loginLogPromise, "Non-fatal error logging initial login history");
      }

      return {
        id: uid,
        ...newUserData
      } as UserSystem;
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      const isOffline = isOfflineCheck(errMsg);

      if (isOffline) {
        console.warn("Failed to verify/sync user profile on login (offline/network):", error);
      } else {
        console.error("Failed to verify/sync user profile on login:", error);
      }
      throw error;
    }
  },

  // Update user roles array and primary role
  async updateUserRoles(
    targetUserId: string,
    newRoles: string[],
    operatorId: string,
    operatorName: string
  ): Promise<void> {
    try {
      const docRef = doc(db, COLLECTION_NAME, targetUserId);
      const userSnap = await getDoc(docRef);
      const userName = userSnap.exists() ? userSnap.data().name : targetUserId;
      const primaryRole = getPrimaryRole(newRoles);

      await updateDoc(docRef, {
        roles: newRoles,
        role: primaryRole,
        updatedAt: serverTimestamp(),
        updatedBy: operatorId
      });

      await logActivity(
        operatorId,
        operatorName,
        "UPDATE_ROLE",
        targetUserId,
        `Mengubah peran user ${userName} menjadi [${newRoles.join(", ")}].`
      );
    } catch (error) {
      return handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_NAME}/${targetUserId}`);
    }
  },

  // Update single legacy user role (for backwards compatibility if hooks use it)
  async updateUserRole(
    targetUserId: string,
    newRole: string,
    operatorId: string,
    operatorName: string
  ): Promise<void> {
    return this.updateUserRoles(targetUserId, [newRole], operatorId, operatorName);
  },

  // Link / Unlink teacher
  async linkUserToTeacher(
    targetUserId: string,
    teacherId: string | null,
    teacherName: string | null,
    operatorId: string,
    operatorName: string
  ): Promise<void> {
    try {
      const docRef = doc(db, COLLECTION_NAME, targetUserId);
      const userSnap = await getDoc(docRef);
      const userName = userSnap.exists() ? userSnap.data().name : targetUserId;

      await updateDoc(docRef, {
        teacherId,
        teacherName,
        updatedAt: serverTimestamp(),
        updatedBy: operatorId
      });

      // Safely sync teachers/{teacherId}.userId for this single linked record if empty or already matching
      if (teacherId && teacherId.trim() !== "") {
        try {
          const teacherDocRef = doc(db, "teachers", teacherId.trim());
          const teacherSnap = await getDoc(teacherDocRef);
          if (teacherSnap.exists()) {
            const existingTeacherUid =
              typeof teacherSnap.data().userId === "string" ? teacherSnap.data().userId.trim() : "";
            if (!existingTeacherUid || existingTeacherUid === targetUserId) {
              await updateDoc(teacherDocRef, {
                userId: targetUserId,
                updatedAt: serverTimestamp(),
                updatedBy: operatorId
              });
            }
          }
        } catch (syncErr) {
          console.warn("Could not sync userId on teacher document during link:", syncErr);
        }
      }

      const actionText = teacherId ? `menghubungkan dengan guru ${teacherName}` : "memutuskan hubungan guru";
      await logActivity(
        operatorId,
        operatorName,
        "LINK_TEACHER",
        targetUserId,
        `User ${userName} ${actionText}.`
      );
    } catch (error) {
      return handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_NAME}/${targetUserId}`);
    }
  },

  // Update user status (Aktif / Nonaktif / Menunggu Aktivasi / Ditangguhkan)
  async updateUserStatus(
    targetUserId: string,
    status: "Aktif" | "Nonaktif" | "Menunggu Aktivasi" | "Ditangguhkan",
    operatorId: string,
    operatorName: string
  ): Promise<void> {
    try {
      const docRef = doc(db, COLLECTION_NAME, targetUserId);
      const userSnap = await getDoc(docRef);
      const userName = userSnap.exists() ? userSnap.data().name : targetUserId;

      await updateDoc(docRef, {
        status,
        updatedAt: serverTimestamp(),
        updatedBy: operatorId
      });

      await logActivity(
        operatorId,
        operatorName,
        "UPDATE_STATUS",
        targetUserId,
        `Mengubah status user ${userName} menjadi "${status}".`
      );
    } catch (error) {
      return handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_NAME}/${targetUserId}`);
    }
  },

  // Update female user haid status (Normal / Haid)
  async updateUserHaidStatus(
    targetUserId: string,
    haidStatus: "Normal" | "Haid",
    operatorId: string,
    operatorName: string
  ): Promise<void> {
    try {
      const docRef = doc(db, COLLECTION_NAME, targetUserId);
      await updateDoc(docRef, {
        haidStatus,
        updatedAt: serverTimestamp(),
        updatedBy: operatorId
      });

      await logActivity(
        operatorId,
        operatorName,
        "UPDATE_HAID_STATUS",
        targetUserId,
        `Mengubah status haid menjadi "${haidStatus}".`
      );
    } catch (error) {
      return handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_NAME}/${targetUserId}`);
    }
  },

  // Create account with a temporary password (Admin Action) using a Secondary Auth App
  async createNewAccount(
    email: string,
    passwordTemp: string,
    name: string,
    roles: string[],
    teacherId: string | null,
    teacherName: string | null,
    operatorId: string,
    operatorName: string,
    username?: string,
    phoneNumber?: string
  ): Promise<void> {
    try {
      // Initialize secondary firebase auth application to register new account
      let secondaryApp;
      const appName = `SecondaryCreate_${Date.now()}`;
      try {
        secondaryApp = initializeApp(firebaseConfig, appName);
      } catch (e) {
        secondaryApp = getApp(appName);
      }
      const secondaryAuth = getAuth(secondaryApp);

      // Create authentication in Firebase Auth
      const credential = await createUserWithEmailAndPassword(secondaryAuth, email, passwordTemp);
      const uid = credential.user.uid;

      // Create corresponding document in users collection
      const primaryRole = getPrimaryRole(roles);
      const docRef = doc(db, COLLECTION_NAME, uid);
      const newUserData = {
        userId: uid,
        name,
        email,
        username: username || "",
        phoneNumber: phoneNumber || "",
        role: primaryRole,
        roles,
        status: "Aktif",
        teacherId,
        teacherName,
        permissions: [],
        lastLogin: null,
        requirePasswordChange: true, // Wajib ganti password pada login pertama!
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: operatorId,
        isDeleted: false,
        deletedAt: null,
        deletedBy: null
      };

      await setDoc(docRef, newUserData);

      // Safely sync teachers/{teacherId}.userId for this newly created linked teacher record
      if (teacherId && teacherId.trim() !== "") {
        try {
          const teacherDocRef = doc(db, "teachers", teacherId.trim());
          const teacherSnap = await getDoc(teacherDocRef);
          if (teacherSnap.exists()) {
            const existingTeacherUid =
              typeof teacherSnap.data().userId === "string" ? teacherSnap.data().userId.trim() : "";
            if (!existingTeacherUid || existingTeacherUid === uid) {
              await updateDoc(teacherDocRef, {
                userId: uid,
                updatedAt: serverTimestamp(),
                updatedBy: operatorId
              });
            }
          }
        } catch (syncErr) {
          console.warn("Could not sync userId on teacher document during createNewAccount:", syncErr);
        }
      }

      // Log activity
      await logActivity(
        operatorId,
        operatorName,
        "CREATE_USER",
        uid,
        `Membuat akun pengguna baru: ${name} (${email}) dengan peran [${roles.join(", ")}].`
      );
    } catch (error) {
      return handleFirestoreError(error, OperationType.CREATE, COLLECTION_NAME);
    }
  },

  // Reset user password via Admin backend endpoint (no insecure client fallback)
  async resetUserPassword(params: {
    targetUid: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<{ message: string; auditLogged: boolean }> {
    const currentUser = auth?.currentUser;
    if (!currentUser) {
      throw new Error("Sesi login tidak ditemukan. Silakan login ulang sebagai Admin.");
    }

    const idToken = await currentUser.getIdToken();
    const response = await fetch("/api/users/reset-password", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Authorization": `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        targetUid: params.targetUid,
        newPassword: params.newPassword,
        confirmPassword: params.confirmPassword,
      }),
    });

    const responseText = await response.text();
    let data: any = null;

    if (responseText && responseText.trim().length > 0) {
      try {
        data = JSON.parse(responseText);
      } catch {
        // Ignore parse errors for non-JSON error responses
      }
    }

    if (!response.ok || !data?.success) {
      throw new Error(
        data?.message || `Gagal mereset password pengguna (HTTP ${response.status}).`
      );
    }

    return {
      message: data.message || "Password pengguna berhasil diperbarui.",
      auditLogged: data.auditLogged !== false,
    };
  },

  // Delete user (soft-delete)
  async deleteAccount(
    targetUserId: string,
    operatorId: string,
    operatorName: string
  ): Promise<void> {
    try {
      const docRef = doc(db, COLLECTION_NAME, targetUserId);
      const userSnap = await getDoc(docRef);
      const userName = userSnap.exists() ? userSnap.data().name : targetUserId;

      await updateDoc(docRef, {
        isDeleted: true,
        deletedAt: serverTimestamp(),
        deletedBy: operatorId,
        updatedAt: serverTimestamp()
      });

      await logActivity(
        operatorId,
        operatorName,
        "DELETE_USER",
        targetUserId,
        `Menghapus (soft-delete) akun pengguna ${userName}.`
      );
    } catch (error) {
      return handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_NAME}/${targetUserId}`);
    }
  },

  // Update user profile fields (NUPTK, NIY, TTL, Sertifikasi)
  async updateProfile(
    uid: string,
    data: {
      nuptk: string;
      niy: string;
      tempatLahir: string;
      tanggalLahir: string;
      sertifikasi: "Sudah" | "Belum" | "";
      name?: string;
      phoneNumber?: string;
    }
  ): Promise<void> {
    try {
      const docRef = doc(db, COLLECTION_NAME, uid);
      await updateDoc(docRef, {
        nuptk: data.nuptk,
        niy: data.niy,
        tempatLahir: data.tempatLahir,
        tanggalLahir: data.tanggalLahir,
        sertifikasi: data.sertifikasi,
        ...(data.name ? { name: data.name } : {}),
        ...(data.phoneNumber ? { phoneNumber: data.phoneNumber } : {}),
        updatedAt: serverTimestamp()
      });

      await logActivity(
        uid,
        data.name || "User",
        "UPDATE_PROFILE",
        uid,
        `Memperbarui profil: NUPTK=${data.nuptk}, NIY=${data.niy}, TTL=${data.tempatLahir}, ${data.tanggalLahir}, Sertifikasi=${data.sertifikasi}`
      );
    } catch (error) {
      return handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_NAME}/${uid}`);
    }
  },

  // Log Login details to login_history
  async logLogin(
    userId: string,
    email: string,
    name: string,
    status: "Sukses" | "Gagal",
    reason?: string,
    _deps?: {
      fetchFn?: typeof fetch;
      ipTimeoutMs?: number;
      writeHistoryDoc?: (payload: Record<string, any>) => Promise<unknown>;
    }
  ) {
    try {
      let ip = "127.0.0.1";
      const fetchFn = _deps?.fetchFn || fetch;
      const ipTimeoutMs = _deps?.ipTimeoutMs ?? IP_FETCH_TIMEOUT_MS;
      const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timeoutId = controller
        ? setTimeout(() => {
            controller.abort();
          }, ipTimeoutMs)
        : null;

      try {
        const res = await fetchFn(
          "https://api.ipify.org?format=json",
          controller ? { signal: controller.signal } : undefined
        );
        if (res.ok) {
          const data = await res.json();
          ip = data.ip || ip;
        }
      } catch (err) {
        console.warn("Could not retrieve client IP (fallback to 127.0.0.1):", err);
      } finally {
        if (timeoutId !== null) {
          clearTimeout(timeoutId);
        }
      }

      const { browser, os } = getBrowserAndOS();
      const payload = {
        userId,
        email,
        name,
        browser,
        os,
        ip,
        status,
        reason: reason || "",
        timestamp: serverTimestamp()
      };

      if (_deps?.writeHistoryDoc) {
        await _deps.writeHistoryDoc(payload);
      } else {
        const historyRef = collection(db, "login_history");
        await addDoc(historyRef, payload);
      }
    } catch (err) {
      console.error("Failed to log login:", err);
    }
  },

  // Get login history
  async getLoginHistory(): Promise<any[]> {
    try {
      const colRef = collection(db, "login_history");
      const q = query(colRef, orderBy("timestamp", "desc"), limit(200));
      const querySnapshot = await getDocs(q);
      const logs: any[] = [];
      querySnapshot.forEach((doc) => {
        const d = doc.data();
        logs.push({
          id: doc.id,
          ...d,
          timestamp: d.timestamp?.toDate ? d.timestamp.toDate().toISOString() : d.timestamp
        });
      });
      return logs;
    } catch (err) {
      console.error("Failed to fetch login history:", err);
      return [];
    }
  },

  // Get login history for specific user
  async getMyLoginHistory(userId: string): Promise<any[]> {
    try {
      const colRef = collection(db, "login_history");
      const q = query(colRef, where("userId", "==", userId), limit(50));
      const querySnapshot = await getDocs(q);
      const logs: any[] = [];
      querySnapshot.forEach((doc) => {
        const d = doc.data();
        logs.push({
          id: doc.id,
          ...d,
          timestamp: d.timestamp?.toDate ? d.timestamp.toDate().toISOString() : d.timestamp
        });
      });
      // Sort in memory to avoid needing custom indexes
      return logs.sort((a, b) => {
        const tA = a.timestamp ? new Date(a.timestamp).getTime() : 0;
        const tB = b.timestamp ? new Date(b.timestamp).getTime() : 0;
        return tB - tA;
      });
    } catch (err) {
      console.error("Failed to fetch user login history:", err);
      return [];
    }
  },

  // Get audit logs
  async getAuditLogs(): Promise<any[]> {
    try {
      const colRef = collection(db, "activity_logs");
      const q = query(colRef, orderBy("createdAt", "desc"), limit(250));
      const querySnapshot = await getDocs(q);
      const logs: any[] = [];
      querySnapshot.forEach((doc) => {
        const d = doc.data();
        logs.push({
          id: doc.id,
          ...d,
          createdAt: d.createdAt?.toDate ? d.createdAt.toDate().toISOString() : d.createdAt
        });
      });
      return logs;
    } catch (err) {
      console.error("Failed to fetch audit logs:", err);
      return [];
    }
  }
};

function isOfflineCheck(msg: string): boolean {
  return msg.toLowerCase().includes("offline") || 
         msg.toLowerCase().includes("unavailable") || 
         msg.toLowerCase().includes("network") ||
         msg.toLowerCase().includes("failed to get document") ||
         msg.toLowerCase().includes("timeout");
}
