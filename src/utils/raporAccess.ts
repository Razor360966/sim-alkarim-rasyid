import { AcademicYear, Class, UserProfile } from "../types";
import { homeroomService } from "../services/homeroom.service";

const PRIVILEGED_RAPOR_ROLES = [
  "admin",
  "operator",
  "kepala sekolah",
  "kepala_sekolah",
  "wakil kepala sekolah",
  "wakil_kepala_sekolah",
  "wakakur",
  "waka kurikulum",
  "waka_kurikulum",
  "wakakurikulum",
  "kurikulum",
  "pimpinan",
  "ketua yayasan",
  "ketua_yayasan"
];

/**
 * Returns the effective active role of the user (preferring switched workspace role).
 */
export function getEffectiveRaporRole(
  user: UserProfile | null | undefined,
  activeRole?: string | null
): string {
  if (!user) return "";
  const raw = activeRole || user.role || (user.roles && user.roles[0]) || "";
  return raw.toLowerCase().trim();
}

/**
 * Determines whether the user currently has full administrative/leadership/curriculum
 * access across all classes in e-Rapor modules.
 * Note: If a multi-role user explicitly switches workspace to "guru",
 * they are scoped strictly to their assigned homeroom/subject classes.
 */
export function isPrivilegedRaporRole(
  user: UserProfile | null | undefined,
  activeRole?: string | null
): boolean {
  if (!user) return false;
  const effectiveRole = getEffectiveRaporRole(user, activeRole);
  if (!effectiveRole) return false;
  if (effectiveRole === "guru" || effectiveRole === "guru halaqoh" || effectiveRole === "guru_halaqoh" || effectiveRole === "musrif") {
    return false;
  }
  return PRIVILEGED_RAPOR_ROLES.some((r) => effectiveRole.includes(r));
}

export interface ScopedClassResult {
  isPrivileged: boolean;
  allowedClasses: Class[];
  allowedClassIds: Set<string>;
}

/**
 * Resolves the strictly authorized class list for e-Rapor pages.
 * - Privileged roles (Admin, Operator, Wakakur/Kurikulum, Kepsek, Pimpinan) see all active classes.
 * - Non-privileged users (Wali Kelas / Guru) ONLY see classes officially assigned to them
 *   via homeroomTeacherId / waliKelasId matching canonical teacher identity.
 * - Never falls back to all classes if assignedClasses is empty.
 */
export function resolveAuthorizedRaporClasses(params: {
  user: UserProfile | null | undefined;
  activeRole?: string | null;
  allClasses: Class[];
  targetAcademicYear?: AcademicYear | null;
  canonicalTeacherId?: string | null;
}): ScopedClassResult {
  const { user, activeRole, allClasses, targetAcademicYear = null, canonicalTeacherId } = params;
  const activeClasses = allClasses.filter((c) => !c.isDeleted && (c.status === "Aktif" || !c.status));
  const isPrivileged = isPrivilegedRaporRole(user, activeRole);

  if (!user) {
    return {
      isPrivileged: false,
      allowedClasses: [],
      allowedClassIds: new Set<string>()
    };
  }

  if (isPrivileged) {
    const yearFiltered = targetAcademicYear
      ? activeClasses.filter((c) => {
          const yearName = (targetAcademicYear.year || targetAcademicYear.name || "").trim().toLowerCase();
          const yearId = (targetAcademicYear.id || targetAcademicYear.academicYearId || "").trim().toLowerCase();
          const cYear = (c.academicYear || "").trim().toLowerCase();
          const cYearId = (c.academicYearId || "").trim().toLowerCase();
          if (!cYear && !cYearId) return true;
          if (yearName && (cYear === yearName || cYearId === yearName)) return true;
          if (yearId && (cYear === yearId || cYearId === yearId)) return true;
          return false;
        })
      : activeClasses;

    const finalClasses = yearFiltered.length > 0 ? yearFiltered : activeClasses;
    return {
      isPrivileged: true,
      allowedClasses: finalClasses,
      allowedClassIds: new Set(finalClasses.map((c) => c.id || c.classId).filter(Boolean) as string[])
    };
  }

  const assignedClasses = homeroomService.filterAssignedClassesSync(
    user,
    activeClasses,
    targetAcademicYear,
    canonicalTeacherId
  );

  return {
    isPrivileged: false,
    allowedClasses: assignedClasses,
    allowedClassIds: new Set(assignedClasses.map((c) => c.id || c.classId).filter(Boolean) as string[])
  };
}

/**
 * Validates that a target classId is authorized for the user before performing any query or action.
 */
export function isClassAccessAuthorized(
  classId: string | null | undefined,
  allowedClassIds: Set<string>,
  isPrivileged: boolean
): boolean {
  if (!classId || classId.trim() === "") return false;
  if (isPrivileged) return true;
  return allowedClassIds.has(classId);
}

/**
 * Throws an explicit access violation error if a non-privileged user attempts to query an unassigned class.
 */
export function assertAuthorizedRaporClassAccess(
  classId: string | null | undefined,
  allowedClassIds: Set<string>,
  isPrivileged: boolean
): void {
  if (!isClassAccessAuthorized(classId, allowedClassIds, isPrivileged)) {
    throw new Error(
      "Akses Ditolak: Anda hanya diizinkan mengakses data rapor santri untuk kelas yang menjadi tanggung jawab Anda sebagai Wali Kelas."
    );
  }
}
