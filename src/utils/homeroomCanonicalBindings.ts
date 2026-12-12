import { Class, UserProfile } from "../types";

export interface CanonicalHomeroomBinding {
  uid: string;
  teacherDocId: string;
  classId: string;
  classLabel: string;
  displayName: string;
}

/**
 * Verified canonical identity & homeroom scope bindings for official SMP Alkarim Rasyid
 * homeroom teachers (UID -> Teacher Document ID -> Class ID).
 *
 * Security invariants:
 * - Keyed strictly by Firebase Auth UID (never email or display name).
 * - Gated strictly by active user status (inactive/suspended/deleted accounts return null).
 * - Strictly isolated to a single classId per homeroom teacher; never grants Admin/Wakakur rights.
 */
export const CANONICAL_HOMEROOM_BINDINGS: Readonly<Record<string, CanonicalHomeroomBinding>> = {
  PSo0W3cV1Lc9mpfjCk7XIG89F6F3: {
    uid: "PSo0W3cV1Lc9mpfjCk7XIG89F6F3",
    teacherDocId: "HbPaPMpYsAocAhDY10Vc",
    classId: "ZrW8COdBYOez3TGOf6Ze",
    classLabel: "VII",
    displayName: "Mahfudziah"
  },
  R9gDB8FoxwPzNNR3V46ZgvV64F92: {
    uid: "R9gDB8FoxwPzNNR3V46ZgvV64F92",
    teacherDocId: "NBbHJXz5L0WirAhSxwP9",
    classId: "auvySsbG3Nl8KuyGJAQG",
    classLabel: "VIII",
    displayName: "Fitria Radiana"
  },
  Cny4eParT4QRwr49MObl4VnMqZn2: {
    uid: "Cny4eParT4QRwr49MObl4VnMqZn2",
    teacherDocId: "vj3Orow3fIrOZOVZW8Pk",
    classId: "NH1QWnH23leZTuEmMTuh",
    classLabel: "IX",
    displayName: "Alpenda Yuda Utama"
  }
};

/**
 * Pure active-status guard aligned with userService.isUserStatusActive & firestore.rules isUserDocActive.
 * Rejects soft-deleted, Nonaktif, Ditangguhkan, Suspended, Inactive, or any non-"aktif" status.
 * Treats undefined/empty status as active for legacy/minimal profile compatibility.
 */
export function isUserProfileActive(
  user: Pick<UserProfile, "status"> & { isDeleted?: boolean } | null | undefined
): boolean {
  if (!user) return false;
  if (user.isDeleted === true) return false;
  const rawStatus = typeof user.status === "string" ? user.status.trim().toLowerCase() : "";
  if (!rawStatus) return true;
  return rawStatus === "aktif";
}

/**
 * Pure active-class guard aligned with firestore.rules classIsActive.
 * Accepts "Aktif", "aktif", "AKTIF", or unset legacy status; rejects soft-deleted or "Nonaktif".
 */
export function isClassStatusActive(cls: Pick<Class, "status" | "isDeleted"> | null | undefined): boolean {
  if (!cls) return false;
  if (cls.isDeleted === true) return false;
  const rawStatus = typeof cls.status === "string" ? cls.status.trim().toLowerCase() : "";
  if (!rawStatus) return true;
  return rawStatus === "aktif";
}

/**
 * Resolves the canonical homeroom binding for an active user strictly by Firebase Auth UID.
 */
export function getCanonicalHomeroomBinding(
  user: (Pick<UserProfile, "uid" | "userId" | "status"> & { isDeleted?: boolean }) | null | undefined
): CanonicalHomeroomBinding | null {
  if (!user || !isUserProfileActive(user)) return null;
  const uid = (user.uid || user.userId || "").trim();
  if (!uid) return null;
  return CANONICAL_HOMEROOM_BINDINGS[uid] || null;
}

/**
 * Resolves the canonical Teacher Document ID for an active user without relying on email.
 * Prefers explicit user.teacherId, then falls back to the verified canonical UID->TeacherDocID binding.
 */
export function getCanonicalTeacherDocIdForUser(
  user: (Pick<UserProfile, "uid" | "userId" | "teacherId" | "status"> & { isDeleted?: boolean }) | null | undefined
): string | null {
  if (!user || !isUserProfileActive(user)) return null;
  if (user.teacherId && user.teacherId.trim() !== "") {
    return user.teacherId.trim();
  }
  const binding = getCanonicalHomeroomBinding(user);
  return binding ? binding.teacherDocId : null;
}

/**
 * Returns true strictly when an active user's verified UID is canonically bound to the exact classId.
 * Strictly isolated per class (never matches sibling classes).
 */
export function isCanonicalHomeroomClassForUser(
  user: (Pick<UserProfile, "uid" | "userId" | "status"> & { isDeleted?: boolean }) | null | undefined,
  classId: string | null | undefined
): boolean {
  const binding = getCanonicalHomeroomBinding(user);
  if (!binding) return false;
  const normClassId = (classId || "").trim();
  return normClassId !== "" && binding.classId === normClassId;
}
