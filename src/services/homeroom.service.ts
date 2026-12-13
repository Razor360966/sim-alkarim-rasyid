import { collection, query, where, getDocs, doc, getDoc } from "firebase/firestore";
import { db } from "../firebase/config";
import { classService } from "./classService";
import { academicYearService } from "./academicYear.service";
import { Class, AcademicYear, UserProfile } from "../types";
import { formatFirestoreErrorMessage } from "../utils/firestoreError";
import {
  getCanonicalHomeroomBinding,
  getCanonicalTeacherDocIdForUser,
  isCanonicalHomeroomClassForUser,
  isClassStatusActive,
  isUserProfileActive
} from "../utils/homeroomCanonicalBindings";

export interface HomeroomStatus {
  isHomeroomTeacher: boolean;
  assignedClasses: Class[];
  activeAcademicYear: AcademicYear | null;
  canonicalTeacherId: string | null;
  extraCandidateIds?: string[];
  isLoading?: boolean;
}

function normalizeAcademicYearToken(value: string | null | undefined): string {
  return (value || "")
    .trim()
    .toLowerCase()
    .replace(/^tahun\s+(pelajaran|ajaran)\s+/i, "")
    .replace(/\s*[-/]\s*/g, "/")
    .replace(/\s+/g, " ");
}

/**
 * Checks if a class matches the active academic year.
 * Compares academicYear (e.g., "2025/2026"), year name, and academicYearId (doc ID).
 * Explicitly rejects past academic years while handling separator/whitespace variants cleanly.
 */
export function isClassInActiveAcademicYear(
  cls: Class,
  activeYear: AcademicYear | null
): boolean {
  if (!activeYear) return true; // If no active year is set, allow active classes

  const yearTokens = new Set<string>(
    [
      normalizeAcademicYearToken(activeYear.year),
      normalizeAcademicYearToken(activeYear.name),
      (activeYear.id || "").trim().toLowerCase(),
      (activeYear.academicYearId || "").trim().toLowerCase()
    ].filter(Boolean)
  );

  const rawClassYear = (cls.academicYear || "").trim();
  const rawClassYearId = (cls.academicYearId || "").trim();

  // If class does not specify an academic year, consider it valid if class status is Aktif
  if (!rawClassYear && !rawClassYearId) return true;

  const normClassYear = normalizeAcademicYearToken(rawClassYear);
  const normClassYearId = rawClassYearId.toLowerCase();

  if (normClassYear && yearTokens.has(normClassYear)) return true;
  if (normClassYearId && yearTokens.has(normClassYearId)) return true;

  return false;
}

export async function resolveTeacherIdentityProfile(
  user: UserProfile | null
): Promise<{ canonicalTeacherId: string | null; extraCandidateIds: string[] }> {
  if (!user || !isUserProfileActive(user)) {
    return { canonicalTeacherId: null, extraCandidateIds: [] };
  }

  const extraIds = new Set<string>();
  const canonicalBinding = getCanonicalHomeroomBinding(user);
  let canonicalTeacherId: string | null = getCanonicalTeacherDocIdForUser(user);

  if (canonicalBinding?.teacherDocId) {
    extraIds.add(canonicalBinding.teacherDocId);
  }
  if (user.teacherId && user.teacherId.trim() !== "") {
    extraIds.add(user.teacherId.trim());
  }

  try {
    const teachersRef = collection(db, "teachers");
    const trimmedEmail = (user.email || "").trim();
    const lowerEmail = trimmedEmail.toLowerCase();

    if (canonicalTeacherId) {
      extraIds.add(canonicalTeacherId);
      const directSnap = await getDoc(doc(db, "teachers", canonicalTeacherId));
      if (directSnap.exists()) {
        const tData = directSnap.data();
        if (tData.isDeleted !== true) {
          extraIds.add(directSnap.id);
          if (typeof tData.teacherId === "string" && tData.teacherId.trim()) {
            extraIds.add(tData.teacherId.trim());
          }
          if (typeof tData.userId === "string" && tData.userId.trim()) {
            extraIds.add(tData.userId.trim());
          }
          return { canonicalTeacherId, extraCandidateIds: Array.from(extraIds) };
        }
      }
    }

    // Prefer UID/TeacherCode lookup over email so teachers docs with blank email/userId still match deterministically
    if (user.uid || canonicalTeacherId) {
      const allTeachersSnap = await getDocs(teachersRef);
      for (const docSnap of allTeachersSnap.docs) {
        const data = docSnap.data();
        if (data.isDeleted === true) continue;
        const tUserId = typeof data.userId === "string" ? data.userId.trim() : "";
        const tCode = typeof data.teacherId === "string" ? data.teacherId.trim() : "";

        const matchedByDocId = Boolean(canonicalTeacherId && docSnap.id === canonicalTeacherId);
        const matchedByTeacherCode = Boolean(canonicalTeacherId && tCode && tCode === canonicalTeacherId);
        const matchedByUserId = Boolean(user.uid && tUserId && tUserId === user.uid);

        if (matchedByDocId || matchedByTeacherCode || matchedByUserId) {
          canonicalTeacherId = canonicalTeacherId || docSnap.id;
          extraIds.add(docSnap.id);
          if (tCode) extraIds.add(tCode);
          if (tUserId) extraIds.add(tUserId);
          return { canonicalTeacherId, extraCandidateIds: Array.from(extraIds) };
        }
      }
    }

    // Legacy fallback for accounts without teacherId or teachers.userId linkage
    if (!canonicalTeacherId && lowerEmail) {
      const qLower = query(
        teachersRef,
        where("email", "==", lowerEmail),
        where("isDeleted", "==", false)
      );
      const snapLower = await getDocs(qLower);
      if (!snapLower.empty) {
        const d = snapLower.docs[0];
        const tData = d.data();
        canonicalTeacherId = d.id;
        extraIds.add(d.id);
        if (typeof tData.teacherId === "string" && tData.teacherId.trim()) {
          extraIds.add(tData.teacherId.trim());
        }
        return { canonicalTeacherId, extraCandidateIds: Array.from(extraIds) };
      }

      if (trimmedEmail !== lowerEmail) {
        const qExact = query(
          teachersRef,
          where("email", "==", trimmedEmail),
          where("isDeleted", "==", false)
        );
        const snapExact = await getDocs(qExact);
        if (!snapExact.empty) {
          const d = snapExact.docs[0];
          const tData = d.data();
          canonicalTeacherId = d.id;
          extraIds.add(d.id);
          if (typeof tData.teacherId === "string" && tData.teacherId.trim()) {
            extraIds.add(tData.teacherId.trim());
          }
          return { canonicalTeacherId, extraCandidateIds: Array.from(extraIds) };
        }
      }
    }
  } catch (err) {
    console.error("[homeroomService] Error resolving teacher identity profile:", err);
    if (!canonicalTeacherId) {
      throw new Error(
        formatFirestoreErrorMessage(
          err,
          "mencocokkan identitas guru",
          "Pastikan akun Anda aktif dan memiliki relasi teacherId yang valid."
        )
      );
    }
  }

  return { canonicalTeacherId, extraCandidateIds: Array.from(extraIds) };
}

/**
 * Resolves the canonical teacher ID from a UserProfile.
 * Prioritizes explicit user.teacherId and canonical UID->TeacherDocID binding before querying teachers.
 */
export async function resolveCanonicalTeacherId(
  user: UserProfile | null
): Promise<string | null> {
  if (!user || !isUserProfileActive(user)) return null;

  const directTid = getCanonicalTeacherDocIdForUser(user);
  if (directTid) {
    return directTid;
  }

  const profile = await resolveTeacherIdentityProfile(user);
  return profile.canonicalTeacherId;
}

/**
 * In-memory, read-only resolver for any active teacher account whose users/{uid}.teacherId
 * is missing/blank, matching deterministically by teachers.userId == uid first and
 * case-insensitive teachers.email as legacy fallback. Never writes to Firestore.
 */
export async function findLinkedTeacherDocIdForActiveUser(
  user: (Pick<UserProfile, "uid" | "userId" | "email" | "teacherId" | "status"> & { isDeleted?: boolean }) | null | undefined
): Promise<string | null> {
  if (!user || !isUserProfileActive(user)) return null;

  const directTid = getCanonicalTeacherDocIdForUser(user);
  if (directTid) {
    return directTid;
  }

  const targetUid = (user.uid || user.userId || "").trim();
  const lowerEmail = (user.email || "").trim().toLowerCase();
  if (!targetUid && !lowerEmail) return null;

  try {
    const teachersRef = collection(db, "teachers");
    if (targetUid) {
      const qByUid = query(teachersRef, where("userId", "==", targetUid));
      const snapByUid = await getDocs(qByUid);
      const activeMatch = snapByUid.docs.find((d) => d.data().isDeleted !== true);
      if (activeMatch) {
        return activeMatch.id;
      }
    }

    if (lowerEmail) {
      const allSnap = await getDocs(teachersRef);
      for (const d of allSnap.docs) {
        const data = d.data();
        if (data.isDeleted === true) continue;
        const tEmail = typeof data.email === "string" ? data.email.trim().toLowerCase() : "";
        if (tEmail && tEmail === lowerEmail) {
          return d.id;
        }
      }
    }
  } catch (err) {
    console.warn("[homeroomService] Non-fatal error finding linked teacher doc:", err);
  }

  return null;
}

/**
 * Collects all candidate identity keys for an active teacher/user to ensure robust canonical matching.
 * Never uses display names or emails as identity keys.
 */
export function getTeacherIdentityCandidates(
  user: UserProfile | null,
  canonicalTeacherId?: string | null,
  extraIds?: Iterable<string>
): Set<string> {
  const ids = new Set<string>();
  if (!user || !isUserProfileActive(user)) return ids;

  const canonicalBinding = getCanonicalHomeroomBinding(user);
  if (canonicalBinding?.teacherDocId) {
    ids.add(canonicalBinding.teacherDocId);
  }
  if (canonicalTeacherId && canonicalTeacherId.trim() !== "") {
    ids.add(canonicalTeacherId.trim());
  }
  if (user.teacherId && user.teacherId.trim() !== "") {
    ids.add(user.teacherId.trim());
  }
  if (user.uid && user.uid.trim() !== "") {
    ids.add(user.uid.trim());
  }
  if (user.userId && user.userId.trim() !== "") {
    ids.add(user.userId.trim());
  }
  if (extraIds) {
    for (const id of extraIds) {
      if (id && id.trim() !== "") {
        ids.add(id.trim());
      }
    }
  }

  return ids;
}

/**
 * Evaluates whether a given class assigns the user as homeroom teacher.
 * Validates canonical identity keys against homeroomTeacherId, waliKelasId, and verified UID->ClassID binding.
 * Does NOT rely on display names or email addresses.
 */
export function isAssignedHomeroomClass(
  cls: Class,
  candidateIds: Set<string>,
  user?: UserProfile | null
): boolean {
  if (user && !isUserProfileActive(user)) return false;

  const targetClassId = (cls.id || cls.classId || "").trim();
  if (user && targetClassId && isCanonicalHomeroomClassForUser(user, targetClassId)) {
    return true;
  }

  if (candidateIds.size === 0) return false;

  const hrId = cls.homeroomTeacherId?.trim();
  const wkId = cls.waliKelasId?.trim();

  if (hrId && candidateIds.has(hrId)) return true;
  if (wkId && candidateIds.has(wkId)) return true;

  return false;
}

export const homeroomService = {
  /**
   * Fetches the current homeroom status for a user against active academic year and active classes.
   */
  async getHomeroomStatus(user: UserProfile | null): Promise<HomeroomStatus> {
    if (!user || !isUserProfileActive(user)) {
      return {
        isHomeroomTeacher: false,
        assignedClasses: [],
        activeAcademicYear: null,
        canonicalTeacherId: null,
        extraCandidateIds: []
      };
    }

    try {
      const [identityProfile, activeAcademicYear, allClasses] = await Promise.all([
        resolveTeacherIdentityProfile(user),
        academicYearService.getActiveAcademicYear(),
        classService.getClasses()
      ]);

      const { canonicalTeacherId, extraCandidateIds } = identityProfile;
      const candidateIds = getTeacherIdentityCandidates(user, canonicalTeacherId, extraCandidateIds);

      // Filter classes:
      // 1. Must be active (status === "Aktif"/"aktif" or unset legacy status) and not soft-deleted
      // 2. Must match the active academic year
      // 3. Must match canonical teacher identity keys (homeroomTeacherId / waliKelasId) or canonical UID->ClassID binding
      const activeClasses = allClasses.filter((c) => isClassStatusActive(c));

      const assignedClasses = activeClasses.filter((c) => {
        if (!isClassInActiveAcademicYear(c, activeAcademicYear)) {
          return false;
        }
        return isAssignedHomeroomClass(c, candidateIds, user);
      });

      return {
        isHomeroomTeacher: assignedClasses.length > 0,
        assignedClasses,
        activeAcademicYear,
        canonicalTeacherId,
        extraCandidateIds
      };
    } catch (error) {
      console.error("[homeroomService] Error getting homeroom status:", error);
      throw new Error(
        formatFirestoreErrorMessage(
          error,
          "memverifikasi status penugasan Wali Kelas",
          "Pastikan akun Anda aktif dan memiliki hak baca data kelas."
        )
      );
    }
  },

  /**
   * Synchronously filters preloaded classes to find assigned homeroom classes for a user.
   */
  filterAssignedClassesSync(
    user: UserProfile | null,
    classes: Class[],
    activeYear: AcademicYear | null,
    canonicalTeacherId?: string | null,
    extraCandidateIds?: Iterable<string>
  ): Class[] {
    if (!user || !isUserProfileActive(user) || classes.length === 0) return [];
    const candidateIds = getTeacherIdentityCandidates(user, canonicalTeacherId, extraCandidateIds);

    return classes.filter((c) => {
      if (!isClassStatusActive(c)) return false;
      if (!isClassInActiveAcademicYear(c, activeYear)) return false;
      return isAssignedHomeroomClass(c, candidateIds, user);
    });
  }
};
