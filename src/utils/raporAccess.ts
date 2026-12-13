import {
  AcademicYear,
  ActiveSubjectTeachersPointer,
  ActiveTeacherAssignmentPointer,
  Class,
  CurriculumMatrix,
  Schedule,
  Subject,
  TeacherAssignment,
  UserProfile
} from "../types";
import type {
  ERaporExtracurricular,
  ERaporExtracurricularAssessment
} from "../types/eRapor.types";
import { homeroomService, isClassInActiveAcademicYear } from "../services/homeroom.service";
import { buildAssignmentDocId, buildSubjectTeachersDocId } from "./docIdHelper";
import { isClassStatusActive, isUserProfileActive } from "./homeroomCanonicalBindings";
import { normalizeGradeLevel } from "./gradeLevelHelper";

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

function normalizeRoleToken(roleName: string | null | undefined): string {
  return (roleName || "")
    .toLowerCase()
    .trim()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ");
}

const SUBJECT_TEACHER_EXACT_ROLES = [
  "guru",
  "guru mapel",
  "guru mata pelajaran",
  "guru umum",
  "guru agama",
  "guru diniyah",
  "guru pondok",
  "guru kepesantrenan",
  "guru tahfidz",
  "guru tahsin",
  "guru quran",
  "guru al quran",
  "guru kelas",
  "guru bk",
  "ustadz",
  "ustadzah",
  "asatidz",
  "pengajar",
  "pendidik",
  "wali kelas",
  "walikelas"
];

const NON_PRIVILEGED_EXACT_ROLES = [
  ...SUBJECT_TEACHER_EXACT_ROLES,
  "guru halaqoh",
  "musrif",
  "musyrif"
];

export function isSubjectTeachingRoleName(roleName: string | null | undefined): boolean {
  const normalized = normalizeRoleToken(roleName);
  return SUBJECT_TEACHER_EXACT_ROLES.includes(normalized);
}

export function hasSubjectTeachingRole(user: UserProfile | null | undefined): boolean {
  if (!user || !isUserProfileActive(user)) return false;
  const rawRoles = [
    ...(Array.isArray(user.roles) ? user.roles : []),
    ...(user.role ? [user.role] : [])
  ];
  return rawRoles.some((r) => isSubjectTeachingRoleName(r));
}

export const HOMEROOM_EXCLUSIVE_MENU_PATHS: readonly string[] = [
  "/e-rapor/student-biodata",
  "/e-rapor/wali-kelas",
  "/e-rapor/monitoring-nilai",
  "/rapor-tengah-semester"
];

export const PRIVILEGED_RAPOR_MENU_PATHS: readonly string[] = [
  "/e-rapor/dashboard",
  "/e-rapor/settings"
];

export interface SidebarMenuItemBase {
  name: string;
  path: string;
  roles: string[];
  group?: string;
}

/**
 * Normalizes a single workspace role name into canonical sidebar menu role keys.
 */
export function getMappedMenuRoles(activeRoleVal: string | null | undefined): string[] {
  const role = normalizeRoleToken(activeRoleVal);
  if (!role) return [];
  if (
    role === "wakakur" ||
    role === "waka kurikulum" ||
    role === "wakakurikulum" ||
    role === "kurikulum" ||
    role === "wakasis" ||
    role === "wakasarpras" ||
    role === "wakil kepala sekolah"
  ) {
    return ["wakil kepala sekolah"];
  }
  if (role === "kepala sekolah") {
    return ["kepala sekolah", "pimpinan"];
  }
  if (role === "ketua yayasan") {
    return ["ketua yayasan", "pimpinan"];
  }
  if (role === "tata usaha") {
    return ["tata usaha", "operator"];
  }
  if (role === "guru halaqoh") {
    return ["guru halaqoh"];
  }
  if (role === "musrif" || role === "musyrif") {
    return ["musrif"];
  }
  if (SUBJECT_TEACHER_EXACT_ROLES.includes(role)) {
    return ["guru"];
  }
  return [role];
}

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
 * Evaluates whether a raw role name has privileged academic/leadership access across e-Rapor.
 */
export function isPrivilegedRaporRoleName(roleName: string | null | undefined): boolean {
  const normalized = normalizeRoleToken(roleName);
  if (!normalized) return false;
  if (NON_PRIVILEGED_EXACT_ROLES.includes(normalized)) {
    return false;
  }
  return PRIVILEGED_RAPOR_ROLES.some((r) => normalized.includes(normalizeRoleToken(r)));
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
  if (!user || !isUserProfileActive(user)) return false;
  return isPrivilegedRaporRoleName(getEffectiveRaporRole(user, activeRole));
}

/**
 * Checks whether the current user session is strictly an Admin (used for Admin-only e-Rapor settings
 * such as subject ordering). Non-admin roles (Guru, Wali Kelas, Musrif, Kurikulum, etc.) return false.
 */
export function isStrictRaporAdminRole(
  user: UserProfile | null | undefined,
  activeRole?: string | null
): boolean {
  if (!user || !isUserProfileActive(user)) return false;
  const effectiveRole = normalizeRoleToken(getEffectiveRaporRole(user, activeRole));
  if (NON_PRIVILEGED_EXACT_ROLES.includes(effectiveRole)) {
    return false;
  }
  if (effectiveRole === "admin") {
    return true;
  }
  const normalizedEmail = (user.email || "").toLowerCase().trim();
  if (normalizedEmail === "razor6155@gmail.com") {
    return !activeRole || effectiveRole === "admin";
  }
  const extendedUser = user as UserProfile & { isSuperadmin?: boolean; isAdmin?: boolean };
  if (extendedUser.isSuperadmin === true || extendedUser.isAdmin === true) {
    return !activeRole || effectiveRole === "admin";
  }
  return false;
}

/**
 * Unified homeroom route/menu access check shared by HomeroomRouteGuard and MainLayout.
 * Allows either privileged academic roles OR any legitimate active homeroom teacher
 * (even when currently viewing a Musrif / Guru Halaqoh workspace).
 */
export function canAccessHomeroomRapor(
  user: UserProfile | null | undefined,
  activeRole: string | null | undefined,
  isHomeroomTeacher: boolean
): boolean {
  if (!user || !isUserProfileActive(user)) return false;
  if (isPrivilegedRaporRole(user, activeRole)) return true;
  return Boolean(isHomeroomTeacher);
}

export function resolveAllowedSidebarMenuItems<T extends SidebarMenuItemBase>(params: {
  menuItems: T[];
  user: UserProfile | null | undefined;
  activeRole?: string | null;
  isHomeroomTeacher: boolean;
  hasActiveTeachingAssignment?: boolean;
  isAssignedPetugas: boolean;
  kepalaSekolahMenuItems: T[];
  ketuaYayasanMenuItems: T[];
  musrifMenuItems: T[];
  guruHalaqohMenuItems: T[];
}): T[] {
  const {
    menuItems,
    user,
    activeRole,
    isHomeroomTeacher,
    hasActiveTeachingAssignment = false,
    isAssignedPetugas,
    kepalaSekolahMenuItems,
    ketuaYayasanMenuItems,
    musrifMenuItems,
    guruHalaqohMenuItems
  } = params;

  if (!user || !isUserProfileActive(user)) return [];

  const effectiveRoleRaw = activeRole || user.role || (user.roles && user.roles[0]) || "";
  const activeMappedRoles = getMappedMenuRoles(effectiveRoleRaw);
  const isPrivilegedRapor = isPrivilegedRaporRole(user, activeRole);
  const canSeeHomeroomMenus = canAccessHomeroomRapor(user, activeRole, isHomeroomTeacher);

  if (activeMappedRoles.includes("kepala sekolah")) {
    return kepalaSekolahMenuItems;
  }

  if (activeMappedRoles.includes("ketua yayasan")) {
    return ketuaYayasanMenuItems;
  }

  const homeroomExclusiveItems = menuItems.filter((item) =>
    HOMEROOM_EXCLUSIVE_MENU_PATHS.includes(item.path)
  );

  const appendHomeroomMenusIfEligible = (workspaceItems: T[]): T[] => {
    const canTeachSubjectMapel = hasSubjectTeachingRole(user) || Boolean(hasActiveTeachingAssignment);
    if (!isHomeroomTeacher && !canTeachSubjectMapel) return workspaceItems;
    const existingPaths = new Set(workspaceItems.map((i) => i.path));
    const additions: T[] = [];
    if (canTeachSubjectMapel || isHomeroomTeacher) {
      const inputNilaiItem = menuItems.find((item) => item.path === "/e-rapor/input");
      if (inputNilaiItem && !existingPaths.has(inputNilaiItem.path)) {
        additions.push(inputNilaiItem);
        existingPaths.add(inputNilaiItem.path);
      }
    }
    if (isHomeroomTeacher) {
      const ekskulItem = menuItems.find((item) => item.path === "/e-rapor/ekstrakurikuler");
      if (ekskulItem && !existingPaths.has(ekskulItem.path)) {
        additions.push(ekskulItem);
        existingPaths.add(ekskulItem.path);
      }
      homeroomExclusiveItems.forEach((item) => {
        if (!existingPaths.has(item.path)) {
          additions.push(item);
          existingPaths.add(item.path);
        }
      });
    }
    if (additions.length === 0) return workspaceItems;

    const accountIdx = workspaceItems.findIndex((i) => i.group === "Akun Saya");
    if (accountIdx === -1) {
      return [...workspaceItems, ...additions];
    }
    return [
      ...workspaceItems.slice(0, accountIdx),
      ...additions,
      ...workspaceItems.slice(accountIdx)
    ];
  };

  if (activeMappedRoles.includes("musrif")) {
    return appendHomeroomMenusIfEligible(musrifMenuItems);
  }

  if (activeMappedRoles.includes("guru halaqoh")) {
    return appendHomeroomMenusIfEligible(guruHalaqohMenuItems);
  }

  return menuItems.filter((item) => {
    if (item.path === "/leaves") {
      const isDirectAdmin =
        activeMappedRoles.includes("admin") || activeMappedRoles.includes("operator");
      const effLower = effectiveRoleRaw.toLowerCase();
      const isWakakur =
        effLower.includes("wakakur") ||
        effLower.includes("kurikulum") ||
        (user.roles || []).some((r) => {
          const rl = (r || "").toLowerCase();
          return rl.includes("wakakur") || rl.includes("kurikulum");
        });
      return isDirectAdmin || isWakakur;
    }

    if (item.path === "/inventaris-santri") {
      const isAdminUser =
        activeMappedRoles.includes("admin") || activeMappedRoles.includes("operator");
      return isAdminUser || isAssignedPetugas;
    }

    if (PRIVILEGED_RAPOR_MENU_PATHS.includes(item.path)) {
      return isPrivilegedRapor;
    }

    if (HOMEROOM_EXCLUSIVE_MENU_PATHS.includes(item.path)) {
      return canSeeHomeroomMenus && (isPrivilegedRapor || item.roles.some((r) => activeMappedRoles.includes(r)) || isHomeroomTeacher);
    }

    if (item.path === "/e-rapor/input" && (Boolean(hasActiveTeachingAssignment) || isHomeroomTeacher)) {
      return true;
    }

    if (item.path === "/e-rapor/ekstrakurikuler" && isHomeroomTeacher) {
      return true;
    }

    return item.roles.some((r) => activeMappedRoles.includes(r));
  });
}

export function isWakasisManagerRole(
  user: UserProfile | null | undefined,
  activeRole?: string | null
): boolean {
  if (!user) return false;
  const effectiveRole = getEffectiveRaporRole(user, activeRole);
  if (!effectiveRole) return false;
  if (NON_PRIVILEGED_EXACT_ROLES.includes(effectiveRole)) {
    return false;
  }
  return (
    effectiveRole.includes("admin") ||
    effectiveRole.includes("operator") ||
    effectiveRole.includes("wakasis") ||
    effectiveRole.includes("kesiswaan") ||
    effectiveRole.includes("wakil kepala sekolah") ||
    effectiveRole.includes("wakil_kepala_sekolah") ||
    effectiveRole.includes("kepala sekolah") ||
    effectiveRole.includes("kepala_sekolah") ||
    effectiveRole.includes("pimpinan")
  );
}

export function isMusrifDevelopmentWriterRole(
  user: UserProfile | null | undefined,
  activeRole?: string | null
): boolean {
  if (!user) return false;
  const effectiveRole = getEffectiveRaporRole(user, activeRole);
  const allRoles = [effectiveRole, ...(user.roles || []).map((r) => (r || "").toLowerCase().trim())];
  if (effectiveRole === "musrif") return true;
  if (effectiveRole.includes("admin") || effectiveRole.includes("operator")) return true;
  return !activeRole && allRoles.includes("musrif");
}

export function isMusrifDevelopmentViewerRole(
  user: UserProfile | null | undefined,
  activeRole?: string | null
): boolean {
  if (!user) return false;
  if (isMusrifDevelopmentWriterRole(user, activeRole)) return true;
  return isPrivilegedRaporRole(user, activeRole) || isWakasisManagerRole(user, activeRole);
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
  extraCandidateIds?: Iterable<string>;
}): ScopedClassResult {
  const {
    user,
    activeRole,
    allClasses,
    targetAcademicYear = null,
    canonicalTeacherId,
    extraCandidateIds
  } = params;
  const activeClasses = allClasses.filter((c) => isClassStatusActive(c));
  const isPrivileged = isPrivilegedRaporRole(user, activeRole);

  if (!user || !isUserProfileActive(user)) {
    return {
      isPrivileged: false,
      allowedClasses: [],
      allowedClassIds: new Set<string>()
    };
  }

  if (isPrivileged) {
    const yearFiltered = targetAcademicYear
      ? activeClasses.filter((c) => isClassInActiveAcademicYear(c, targetAcademicYear))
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
    canonicalTeacherId,
    extraCandidateIds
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

export function getWibTodayDateString(): string {
  const wibDate = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const year = wibDate.getUTCFullYear();
  const month = String(wibDate.getUTCMonth() + 1).padStart(2, "0");
  const day = String(wibDate.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function cleanAssignedTeacherId(rawTeacherId: string | null | undefined): string {
  const trimmed = (rawTeacherId || "").trim();
  if (!trimmed || trimmed === "Belum Ditentukan") {
    return "";
  }
  return trimmed;
}

export function isEffectiveDateWindowActive(
  effectiveFrom?: string | null,
  effectiveUntil?: string | null,
  todayStr: string = getWibTodayDateString()
): boolean {
  const fromOk = !effectiveFrom || effectiveFrom.trim() === "" || todayStr >= effectiveFrom.trim();
  const untilOk = !effectiveUntil || effectiveUntil.trim() === "" || todayStr <= effectiveUntil.trim();
  return fromOk && untilOk;
}

export function hasInitializedActivePeriodAssignments(
  periodPointers: ActiveTeacherAssignmentPointer[],
  periodAssignments: TeacherAssignment[],
  todayStr: string = getWibTodayDateString()
): boolean {
  const hasPointer = periodPointers.some((p) => {
    if (p.isActive === false) return false;
    const primaryOk =
      cleanAssignedTeacherId(p.teacherId) !== "" &&
      isEffectiveDateWindowActive(p.effectiveFrom, p.effectiveUntil, todayStr);
    const pendingOk =
      cleanAssignedTeacherId(p.pendingTeacherId) !== "" &&
      isEffectiveDateWindowActive(p.pendingEffectiveFrom, p.pendingEffectiveUntil, todayStr);
    return primaryOk || pendingOk;
  });
  if (hasPointer) return true;

  return periodAssignments.some(
    (a) =>
      a.isActive !== false &&
      cleanAssignedTeacherId(a.teacherId) !== "" &&
      isEffectiveDateWindowActive(a.effectiveFrom, a.effectiveUntil, todayStr)
  );
}

/**
 * Resolves the effective teacher assignment for a (year, semester, subject, class) pair.
 * Any existing pointer/assignment record marks `isExplicit: true` even when its teacherId is empty
 * ("Belum Ditentukan"), deactivated (isActive === false), future (effectiveFrom > today), or expired,
 * preventing unsafe schedule fallbacks for placeholder or closed assignments.
 */
export function resolveEffectivePeriodTeacher(params: {
  academicYearId: string;
  semesterId: string;
  subjectId: string;
  classId: string;
  pointerMap: Map<string, ActiveTeacherAssignmentPointer>;
  periodAssignments: TeacherAssignment[];
  todayStr?: string;
}): { teacherId: string; isExplicit: boolean } {
  const {
    academicYearId,
    semesterId,
    subjectId,
    classId,
    pointerMap,
    periodAssignments,
    todayStr = getWibTodayDateString()
  } = params;

  const normAyId = (academicYearId || "").trim();
  const normSemId = (semesterId || "").trim();
  const normSubId = (subjectId || "").trim();
  const normClsId = (classId || "").trim();

  const ptrId = buildAssignmentDocId(normAyId, normSemId, normSubId, normClsId);
  const ptr = pointerMap.get(ptrId);
  if (ptr) {
    if (
      (ptr.academicYearId && ptr.academicYearId.trim() !== normAyId) ||
      (ptr.semesterId && ptr.semesterId.trim() !== normSemId) ||
      (ptr.subjectId && ptr.subjectId.trim() !== normSubId) ||
      (ptr.classId && ptr.classId.trim() !== normClsId)
    ) {
      return { teacherId: "", isExplicit: true };
    }
    if (ptr.isActive === false) {
      return { teacherId: "", isExplicit: true };
    }
    const primaryTid = cleanAssignedTeacherId(ptr.teacherId);
    if (primaryTid && isEffectiveDateWindowActive(ptr.effectiveFrom, ptr.effectiveUntil, todayStr)) {
      return { teacherId: primaryTid, isExplicit: true };
    }
    const pendingTid = cleanAssignedTeacherId(ptr.pendingTeacherId);
    if (pendingTid && isEffectiveDateWindowActive(ptr.pendingEffectiveFrom, ptr.pendingEffectiveUntil, todayStr)) {
      return { teacherId: pendingTid, isExplicit: true };
    }
    return { teacherId: "", isExplicit: true };
  }

  const matchingAssignments = periodAssignments.filter(
    (a) =>
      (a.academicYearId || "").trim() === normAyId &&
      (a.semesterId || "").trim() === normSemId &&
      (a.subjectId || "").trim() === normSubId &&
      (a.classId || "").trim() === normClsId
  );

  if (matchingAssignments.length > 0) {
    const activeNow = matchingAssignments.filter(
      (a) =>
        a.isActive !== false &&
        isEffectiveDateWindowActive(a.effectiveFrom, a.effectiveUntil, todayStr)
    );
    activeNow.sort((a, b) => (b.effectiveFrom || "").localeCompare(a.effectiveFrom || ""));
    const top = activeNow[0];
    const resolvedTid = top ? cleanAssignedTeacherId(top.teacherId) : "";
    return { teacherId: resolvedTid, isExplicit: true };
  }

  return { teacherId: "", isExplicit: false };
}

export function resolveTeacherInputClassIds(params: {
  academicYearId: string;
  semesterId: string;
  candidateTeacherIds: Set<string>;
  periodPointers: ActiveTeacherAssignmentPointer[];
  periodAssignments: TeacherAssignment[];
  schedules: Schedule[];
  todayStr?: string;
}): { classIds: Set<string>; hasActivePeriodAssignments: boolean } {
  const {
    academicYearId,
    semesterId,
    candidateTeacherIds,
    periodPointers,
    periodAssignments,
    schedules,
    todayStr = getWibTodayDateString()
  } = params;

  const normAyId = (academicYearId || "").trim();
  const normSemId = (semesterId || "").trim();
  const trimmedCandidateIds = new Set(
    Array.from(candidateTeacherIds).map((id) => (id || "").trim()).filter(Boolean)
  );

  const hasActivePeriodAssignments = hasInitializedActivePeriodAssignments(
    periodPointers,
    periodAssignments,
    todayStr
  );

  const pointerMap = new Map<string, ActiveTeacherAssignmentPointer>();
  periodPointers.forEach((p) => {
    const pSubId = (p.subjectId || "").trim();
    const pClsId = (p.classId || "").trim();
    const key =
      (p.id || "").trim() ||
      (pSubId && pClsId
        ? buildAssignmentDocId((p.academicYearId || normAyId).trim(), (p.semesterId || normSemId).trim(), pSubId, pClsId)
        : "");
    if (key) pointerMap.set(key, p);
  });

  const classIds = new Set<string>();
  const resolvedPairs = new Set<string>();

  periodPointers.forEach((p) => {
    const pSubId = (p.subjectId || "").trim();
    const pClsId = (p.classId || "").trim();
    if (pClsId && pSubId) {
      const pairKey = `${pSubId}_${pClsId}`;
      if (resolvedPairs.has(pairKey)) return;
      resolvedPairs.add(pairKey);
      const eff = resolveEffectivePeriodTeacher({
        academicYearId: normAyId,
        semesterId: normSemId,
        subjectId: pSubId,
        classId: pClsId,
        pointerMap,
        periodAssignments,
        todayStr
      });
      if (eff.isExplicit && eff.teacherId && trimmedCandidateIds.has(eff.teacherId)) {
        classIds.add(pClsId);
      }
    }
  });

  periodAssignments.forEach((a) => {
    const aSubId = (a.subjectId || "").trim();
    const aClsId = (a.classId || "").trim();
    if (aClsId && aSubId) {
      const pairKey = `${aSubId}_${aClsId}`;
      if (resolvedPairs.has(pairKey)) return;
      resolvedPairs.add(pairKey);
      const eff = resolveEffectivePeriodTeacher({
        academicYearId: normAyId,
        semesterId: normSemId,
        subjectId: aSubId,
        classId: aClsId,
        pointerMap,
        periodAssignments,
        todayStr
      });
      if (eff.isExplicit && eff.teacherId && trimmedCandidateIds.has(eff.teacherId)) {
        classIds.add(aClsId);
      }
    }
  });

  if (hasActivePeriodAssignments) {
    schedules
      .filter((s) => {
        const tid = cleanAssignedTeacherId(s.teacherId);
        return tid !== "" && trimmedCandidateIds.has(tid);
      })
      .forEach((s) => {
        const sSubId = (s.subjectId || "").trim();
        const sClsId = (s.classId || "").trim();
        if (!sSubId || !sClsId) return;
        const eff = resolveEffectivePeriodTeacher({
          academicYearId: normAyId,
          semesterId: normSemId,
          subjectId: sSubId,
          classId: sClsId,
          pointerMap,
          periodAssignments,
          todayStr
        });
        if (!eff.isExplicit) {
          classIds.add(sClsId);
        }
      });
  }

  return { classIds, hasActivePeriodAssignments };
}

export function findTeacherAssignmentPointerMismatches(params: {
  academicYearId: string;
  semesterId: string;
  candidateTeacherIds: Set<string>;
  periodPointers: ActiveTeacherAssignmentPointer[];
  periodAssignments: TeacherAssignment[];
  todayStr?: string;
}): Array<{ classId: string; subjectId: string; expectedTeacherId: string; pointerTeacherId: string; reason: "missing_pointer" | "stale_pointer" }> {
  const {
    academicYearId,
    semesterId,
    candidateTeacherIds,
    periodPointers,
    periodAssignments,
    todayStr = getWibTodayDateString()
  } = params;

  const normAyId = (academicYearId || "").trim();
  const normSemId = (semesterId || "").trim();
  const trimmedCandidateIds = new Set(
    Array.from(candidateTeacherIds).map((id) => (id || "").trim()).filter(Boolean)
  );
  if (trimmedCandidateIds.size === 0 || !normAyId || !normSemId) return [];

  const pointerMap = new Map<string, ActiveTeacherAssignmentPointer>();
  periodPointers.forEach((p) => {
    const pSubId = (p.subjectId || "").trim();
    const pClsId = (p.classId || "").trim();
    const key =
      (p.id || "").trim() ||
      (pSubId && pClsId
        ? buildAssignmentDocId((p.academicYearId || normAyId).trim(), (p.semesterId || normSemId).trim(), pSubId, pClsId)
        : "");
    if (key) pointerMap.set(key, p);
  });

  const mismatches: Array<{ classId: string; subjectId: string; expectedTeacherId: string; pointerTeacherId: string; reason: "missing_pointer" | "stale_pointer" }> = [];
  const checkedPairs = new Set<string>();

  for (const a of periodAssignments) {
    const aSubId = (a.subjectId || "").trim();
    const aClsId = (a.classId || "").trim();
    if (!aSubId || !aClsId) continue;
    const pairKey = `${aSubId}_${aClsId}`;
    if (checkedPairs.has(pairKey)) continue;
    checkedPairs.add(pairKey);

    const effFromAssignments = resolveEffectivePeriodTeacher({
      academicYearId: normAyId,
      semesterId: normSemId,
      subjectId: aSubId,
      classId: aClsId,
      pointerMap: new Map(),
      periodAssignments,
      todayStr
    });

    if (!effFromAssignments.teacherId || !trimmedCandidateIds.has(effFromAssignments.teacherId)) {
      continue;
    }

    const baseId = buildAssignmentDocId(normAyId, normSemId, aSubId, aClsId);
    const ptr = pointerMap.get(baseId);
    if (!ptr) {
      // Check if assignment doc itself uses non-base ID (meaning firestore.rules fallback legacy path wouldn't match either)
      const hasLegacyBaseDoc = periodAssignments.some(
        (pa) =>
          (pa.subjectId || "").trim() === aSubId &&
          (pa.classId || "").trim() === aClsId &&
          (pa.id || "").trim() === baseId &&
          pa.isActive !== false &&
          trimmedCandidateIds.has(cleanAssignedTeacherId(pa.teacherId))
      );
      if (!hasLegacyBaseDoc) {
        mismatches.push({
          classId: aClsId,
          subjectId: aSubId,
          expectedTeacherId: effFromAssignments.teacherId,
          pointerTeacherId: "",
          reason: "missing_pointer"
        });
      }
      continue;
    }

    const effFromPointer = resolveEffectivePeriodTeacher({
      academicYearId: normAyId,
      semesterId: normSemId,
      subjectId: aSubId,
      classId: aClsId,
      pointerMap,
      periodAssignments: [],
      todayStr
    });

    if (!effFromPointer.teacherId || !trimmedCandidateIds.has(effFromPointer.teacherId)) {
      mismatches.push({
        classId: aClsId,
        subjectId: aSubId,
        expectedTeacherId: effFromAssignments.teacherId,
        pointerTeacherId: effFromPointer.teacherId,
        reason: "stale_pointer"
      });
    }
  }

  return mismatches;
}

function resolveClassGradeLevelToken(cls: Pick<Class, "gradeLevel" | "grade" | "name">): "VII" | "VIII" | "IX" | "" {
  const candidates = [cls.gradeLevel, cls.grade, cls.name];
  for (const raw of candidates) {
    if (!raw) continue;
    const norm = normalizeGradeLevel(raw);
    if (norm === "VII" || norm === "VIII" || norm === "IX") {
      return norm;
    }
  }
  return "";
}

const GRADE_LEVEL_TO_DIGIT: Record<"VII" | "VIII" | "IX", "7" | "8" | "9"> = {
  VII: "7",
  VIII: "8",
  IX: "9"
};

/**
 * Determines whether a reportable subject is offered/taught in a given active SMP class (grades VII-IX).
 * Priority:
 * 1. Explicit presence in active period assignments/pointers or schedules for (subjectId, classId).
 * 2. curriculum_matrix JP allocation for that subject when total JP > 0 (jp_vii / jp_viii / jp_ix > 0).
 * 3. Subject master metadata (subject.grades / subject.grade) when matrix has no JP rows.
 * 4. Legacy fallback: true for grades VII-IX if no grade restriction metadata exists on the subject.
 */
export function isSubjectOfferedInClass(params: {
  cls: Pick<Class, "id" | "classId" | "gradeLevel" | "grade" | "name" | "status" | "isDeleted">;
  subject: Pick<Subject, "id" | "grades" | "grade">;
  curriculumMatrix?: CurriculumMatrix[];
  periodPointers?: ActiveTeacherAssignmentPointer[];
  periodAssignments?: TeacherAssignment[];
  schedules?: Schedule[];
}): boolean {
  const {
    cls,
    subject,
    curriculumMatrix = [],
    periodPointers = [],
    periodAssignments = [],
    schedules = []
  } = params;

  if (!isClassStatusActive(cls)) return false;

  const classId = (cls.id || cls.classId || "").trim();
  const subjectId = (subject.id || "").trim();
  if (!classId || !subjectId) return false;

  const gradeLevel = resolveClassGradeLevelToken(cls);
  if (!gradeLevel) return false;

  // 1. Explicit operational presence in this class for the current period
  const hasPointerInClass = periodPointers.some(
    (p) =>
      p.isActive !== false &&
      (p.classId || "").trim() === classId &&
      (p.subjectId || "").trim() === subjectId
  );
  if (hasPointerInClass) return true;

  const hasAssignmentInClass = periodAssignments.some(
    (a) =>
      a.isActive !== false &&
      (a.classId || "").trim() === classId &&
      (a.subjectId || "").trim() === subjectId
  );
  if (hasAssignmentInClass) return true;

  const hasScheduleInClass = schedules.some(
    (s) =>
      (s.classId || "").trim() === classId &&
      (s.subjectId || "").trim() === subjectId
  );
  if (hasScheduleInClass) return true;

  // 2. Curriculum Matrix JP allocation (authoritative when configured with total JP > 0)
  const matrixRow = curriculumMatrix.find((m) => (m.subjectId || "").trim() === subjectId);
  if (matrixRow) {
    const jpVii = typeof matrixRow.jp_vii === "number" ? matrixRow.jp_vii : 0;
    const jpViii = typeof matrixRow.jp_viii === "number" ? matrixRow.jp_viii : 0;
    const jpIx = typeof matrixRow.jp_ix === "number" ? matrixRow.jp_ix : 0;
    if (jpVii + jpViii + jpIx > 0) {
      if (gradeLevel === "VII") return jpVii > 0;
      if (gradeLevel === "VIII") return jpViii > 0;
      if (gradeLevel === "IX") return jpIx > 0;
    }
  }

  // 3. Subject master grade metadata fallback
  const targetDigit = GRADE_LEVEL_TO_DIGIT[gradeLevel];
  if (Array.isArray(subject.grades) && subject.grades.length > 0) {
    return subject.grades.some((g) => {
      const token = String(g || "").trim().toUpperCase();
      return token === targetDigit || token === gradeLevel || token === "SEMUA" || token === "ALL";
    });
  }

  if (typeof subject.grade === "string" && subject.grade.trim() !== "") {
    const token = subject.grade.trim().toUpperCase();
    if (token === "SEMUA" || token === "ALL") return true;
    return token === targetDigit || token === gradeLevel;
  }

  // 4. Legacy subjects with no grade metadata apply across VII-IX
  return true;
}

/**
 * Resolves the set of active subjectIds that a teacher is authorized to input grades for
 * in the selected academic period, regardless of which class (VII-IX) the assignment is recorded under.
 */
export function resolveTeacherAllowedSubjectIds(params: {
  academicYearId: string;
  semesterId: string;
  candidateTeacherIds: Set<string>;
  periodPointers: ActiveTeacherAssignmentPointer[];
  periodAssignments: TeacherAssignment[];
  schedules: Schedule[];
  todayStr?: string;
}): { subjectIds: Set<string>; hasActivePeriodAssignments: boolean } {
  const {
    academicYearId,
    semesterId,
    candidateTeacherIds,
    periodPointers,
    periodAssignments,
    schedules,
    todayStr = getWibTodayDateString()
  } = params;

  const normAyId = (academicYearId || "").trim();
  const normSemId = (semesterId || "").trim();
  const trimmedCandidateIds = new Set(
    Array.from(candidateTeacherIds).map((id) => (id || "").trim()).filter(Boolean)
  );

  const hasActivePeriodAssignments = hasInitializedActivePeriodAssignments(
    periodPointers,
    periodAssignments,
    todayStr
  );

  if (trimmedCandidateIds.size === 0 || !normAyId || !normSemId) {
    return { subjectIds: new Set<string>(), hasActivePeriodAssignments };
  }

  const pointerMap = new Map<string, ActiveTeacherAssignmentPointer>();
  periodPointers.forEach((p) => {
    const pSubId = (p.subjectId || "").trim();
    const pClsId = (p.classId || "").trim();
    const key =
      (p.id || "").trim() ||
      (pSubId && pClsId
        ? buildAssignmentDocId((p.academicYearId || normAyId).trim(), (p.semesterId || normSemId).trim(), pSubId, pClsId)
        : "");
    if (key) pointerMap.set(key, p);
  });

  const subjectIds = new Set<string>();
  const resolvedPairs = new Set<string>();

  periodPointers.forEach((p) => {
    const pSubId = (p.subjectId || "").trim();
    const pClsId = (p.classId || "").trim();
    if (pClsId && pSubId) {
      const pairKey = `${pSubId}_${pClsId}`;
      if (resolvedPairs.has(pairKey)) return;
      resolvedPairs.add(pairKey);
      const eff = resolveEffectivePeriodTeacher({
        academicYearId: normAyId,
        semesterId: normSemId,
        subjectId: pSubId,
        classId: pClsId,
        pointerMap,
        periodAssignments,
        todayStr
      });
      if (eff.isExplicit && eff.teacherId && trimmedCandidateIds.has(eff.teacherId)) {
        subjectIds.add(pSubId);
      }
    }
  });

  periodAssignments.forEach((a) => {
    const aSubId = (a.subjectId || "").trim();
    const aClsId = (a.classId || "").trim();
    if (aClsId && aSubId) {
      const pairKey = `${aSubId}_${aClsId}`;
      if (resolvedPairs.has(pairKey)) return;
      resolvedPairs.add(pairKey);
      const eff = resolveEffectivePeriodTeacher({
        academicYearId: normAyId,
        semesterId: normSemId,
        subjectId: aSubId,
        classId: aClsId,
        pointerMap,
        periodAssignments,
        todayStr
      });
      if (eff.isExplicit && eff.teacherId && trimmedCandidateIds.has(eff.teacherId)) {
        subjectIds.add(aSubId);
      }
    }
  });

  if (hasActivePeriodAssignments) {
    schedules
      .filter((s) => {
        const tid = cleanAssignedTeacherId(s.teacherId);
        return tid !== "" && trimmedCandidateIds.has(tid);
      })
      .forEach((s) => {
        const sSubId = (s.subjectId || "").trim();
        const sClsId = (s.classId || "").trim();
        if (!sSubId || !sClsId) return;
        const eff = resolveEffectivePeriodTeacher({
          academicYearId: normAyId,
          semesterId: normSemId,
          subjectId: sSubId,
          classId: sClsId,
          pointerMap,
          periodAssignments,
          todayStr
        });
        if (!eff.isExplicit) {
          subjectIds.add(sSubId);
        }
      });
  }

  return { subjectIds, hasActivePeriodAssignments };
}

/**
 * Resolves the subject-scoped Input Nilai access scope for non-privileged teachers:
 * - Restricts strictly by assigned subject(s) (pembatasan mapel).
 * - Does NOT restrict by class: allows all active classes in grades VII-IX where the teacher's
 *   assigned subject(s) exist/are taught.
 */
export function resolveSubjectScopedInputScope(params: {
  academicYearId: string;
  semesterId: string;
  candidateTeacherIds: Set<string>;
  allClasses: Class[];
  reportableSubjects: Subject[];
  periodPointers: ActiveTeacherAssignmentPointer[];
  periodAssignments: TeacherAssignment[];
  schedules: Schedule[];
  curriculumMatrix?: CurriculumMatrix[];
  todayStr?: string;
}): {
  allowedSubjectIds: Set<string>;
  allowedClasses: Class[];
  allowedClassIds: Set<string>;
  subjectsByClassId: Record<string, Subject[]>;
  hasActivePeriodAssignments: boolean;
} {
  const {
    academicYearId,
    semesterId,
    candidateTeacherIds,
    allClasses,
    reportableSubjects,
    periodPointers,
    periodAssignments,
    schedules,
    curriculumMatrix = [],
    todayStr = getWibTodayDateString()
  } = params;

  const { subjectIds: rawAllowedSubjectIds, hasActivePeriodAssignments } = resolveTeacherAllowedSubjectIds({
    academicYearId,
    semesterId,
    candidateTeacherIds,
    periodPointers,
    periodAssignments,
    schedules,
    todayStr
  });

  const allowedSubjects = reportableSubjects.filter((s) => {
    const sid = (s.id || "").trim();
    return Boolean(sid && rawAllowedSubjectIds.has(sid));
  });

  const allowedSubjectIds = new Set(allowedSubjects.map((s) => (s.id || "").trim()).filter(Boolean));
  const subjectsByClassId: Record<string, Subject[]> = {};
  const allowedClasses: Class[] = [];
  const allowedClassIds = new Set<string>();

  if (allowedSubjects.length === 0) {
    return {
      allowedSubjectIds,
      allowedClasses,
      allowedClassIds,
      subjectsByClassId,
      hasActivePeriodAssignments
    };
  }

  const activeClasses = allClasses.filter((c) => isClassStatusActive(c));
  for (const cls of activeClasses) {
    const classId = (cls.id || cls.classId || "").trim();
    if (!classId) continue;

    const classSubjects = allowedSubjects.filter((sub) =>
      isSubjectOfferedInClass({
        cls,
        subject: sub,
        curriculumMatrix,
        periodPointers,
        periodAssignments,
        schedules
      })
    );

    if (classSubjects.length > 0) {
      subjectsByClassId[classId] = classSubjects;
      allowedClasses.push(cls);
      allowedClassIds.add(classId);
    }
  }

  return {
    allowedSubjectIds,
    allowedClasses,
    allowedClassIds,
    subjectsByClassId,
    hasActivePeriodAssignments
  };
}

/**
 * Checks whether any of a teacher's allowed subjects is missing or stale in active_subject_teachers,
 * which Firestore Security Rules rely on for cross-class subject-scoped Input Nilai access.
 */
export function findSubjectTeacherPointerMismatches(params: {
  academicYearId: string;
  semesterId: string;
  allowedSubjectIds: Set<string>;
  candidateTeacherIds: Set<string>;
  userEmail?: string | null;
  subjectTeacherPointers: ActiveSubjectTeachersPointer[];
}): Array<{ subjectId: string; reason: "missing_subject_pointer" | "stale_subject_pointer" }> {
  const {
    academicYearId,
    semesterId,
    allowedSubjectIds,
    candidateTeacherIds,
    userEmail,
    subjectTeacherPointers
  } = params;

  const normAyId = (academicYearId || "").trim();
  const normSemId = (semesterId || "").trim();
  if (!normAyId || !normSemId || allowedSubjectIds.size === 0 || candidateTeacherIds.size === 0) {
    return [];
  }

  const trimmedCandidates = new Set(
    Array.from(candidateTeacherIds).map((id) => (id || "").trim()).filter(Boolean)
  );
  const normEmail = (userEmail || "").trim().toLowerCase();

  const ptrByDocId = new Map<string, ActiveSubjectTeachersPointer>();
  for (const p of subjectTeacherPointers) {
    const pSubId = (p.subjectId || "").trim();
    const key = (p.id || "").trim() || (pSubId ? buildSubjectTeachersDocId(normAyId, normSemId, pSubId) : "");
    if (key) ptrByDocId.set(key, p);
  }

  const mismatches: Array<{ subjectId: string; reason: "missing_subject_pointer" | "stale_subject_pointer" }> = [];
  allowedSubjectIds.forEach((subjectId) => {
    const docId = buildSubjectTeachersDocId(normAyId, normSemId, subjectId);
    const ptr = ptrByDocId.get(docId);
    if (!ptr) {
      mismatches.push({ subjectId, reason: "missing_subject_pointer" });
      return;
    }
    if (ptr.isActive === false) {
      mismatches.push({ subjectId, reason: "stale_subject_pointer" });
      return;
    }
    const idMatch = (ptr.teacherIds || []).some((tid) => trimmedCandidates.has((tid || "").trim()));
    const uidMatch = (ptr.teacherUserIds || []).some((uid) => trimmedCandidates.has((uid || "").trim()));
    const emailMatch = Boolean(
      normEmail && (ptr.teacherEmails || []).some((em) => (em || "").trim().toLowerCase() === normEmail)
    );
    if (!idMatch && !uidMatch && !emailMatch) {
      mismatches.push({ subjectId, reason: "stale_subject_pointer" });
    }
  });

  return mismatches;
}

/**
 * Resolves the combined Input Nilai access scope for non-privileged teachers and Wali Kelas:
 * 1. Subject-teaching scope (`resolveSubjectScopedInputScope`): assigned subject(s) across VII-IX.
 * 2. Homeroom scope (`homeroomService.filterAssignedClassesSync`): ALL reportable subjects (UMUM & PONDOK)
 *    offered in the teacher's officially assigned homeroom class(es), strictly isolated from sibling classes.
 * Also preserves the real assigned subject teacher per (classId, subjectId) so Wali Kelas edits never
 * overwrite another subject teacher's ownership.
 */
export function resolveHomeroomAndSubjectInputScope(params: {
  user: UserProfile | null | undefined;
  academicYearId: string;
  semesterId: string;
  targetAcademicYear?: AcademicYear | null;
  canonicalTeacherId?: string | null;
  extraCandidateIds?: Iterable<string>;
  candidateTeacherIds: Set<string>;
  allClasses: Class[];
  reportableSubjects: Subject[];
  periodPointers: ActiveTeacherAssignmentPointer[];
  periodAssignments: TeacherAssignment[];
  schedules: Schedule[];
  curriculumMatrix?: CurriculumMatrix[];
  todayStr?: string;
  precomputedSubjectScope?: ReturnType<typeof resolveSubjectScopedInputScope>;
}): {
  allowedSubjectIds: Set<string>;
  allowedClasses: Class[];
  allowedClassIds: Set<string>;
  homeroomClassIds: Set<string>;
  subjectsByClassId: Record<string, Subject[]>;
  taughtSubjectIdsByClassId: Record<string, Set<string>>;
  subjectAssignedTeacherByClassId: Record<string, Record<string, string>>;
  hasActivePeriodAssignments: boolean;
} {
  const {
    user,
    academicYearId,
    semesterId,
    targetAcademicYear = null,
    canonicalTeacherId,
    extraCandidateIds,
    candidateTeacherIds,
    allClasses,
    reportableSubjects,
    periodPointers,
    periodAssignments,
    schedules,
    curriculumMatrix = [],
    todayStr = getWibTodayDateString(),
    precomputedSubjectScope
  } = params;

  if (!user || !isUserProfileActive(user)) {
    return {
      allowedSubjectIds: new Set<string>(),
      allowedClasses: [],
      allowedClassIds: new Set<string>(),
      homeroomClassIds: new Set<string>(),
      subjectsByClassId: {},
      taughtSubjectIdsByClassId: {},
      subjectAssignedTeacherByClassId: {},
      hasActivePeriodAssignments: false
    };
  }

  const normAyId = (academicYearId || "").trim();
  const normSemId = (semesterId || "").trim();

  const subjectScope =
    precomputedSubjectScope ||
    resolveSubjectScopedInputScope({
      academicYearId: normAyId,
      semesterId: normSemId,
      candidateTeacherIds,
      allClasses,
      reportableSubjects,
      periodPointers,
      periodAssignments,
      schedules,
      curriculumMatrix,
      todayStr
    });

  const activeClasses = allClasses.filter((c) => isClassStatusActive(c));
  const homeroomClasses = homeroomService.filterAssignedClassesSync(
    user,
    activeClasses,
    targetAcademicYear,
    canonicalTeacherId,
    extraCandidateIds
  );
  const homeroomClassIds = new Set(
    homeroomClasses.map((c) => (c.id || c.classId || "").trim()).filter(Boolean)
  );

  const pointerMap = new Map<string, ActiveTeacherAssignmentPointer>();
  periodPointers.forEach((p) => {
    const pSubId = (p.subjectId || "").trim();
    const pClsId = (p.classId || "").trim();
    const key =
      (p.id || "").trim() ||
      (pSubId && pClsId
        ? buildAssignmentDocId((p.academicYearId || normAyId).trim(), (p.semesterId || normSemId).trim(), pSubId, pClsId)
        : "");
    if (key) pointerMap.set(key, p);
  });

  const trimmedCandidateIds = new Set(
    Array.from(candidateTeacherIds).map((id) => (id || "").trim()).filter(Boolean)
  );

  const allowedClasses: Class[] = [];
  const allowedClassIds = new Set<string>();
  const subjectsByClassId: Record<string, Subject[]> = {};
  const taughtSubjectIdsByClassId: Record<string, Set<string>> = {};
  const subjectAssignedTeacherByClassId: Record<string, Record<string, string>> = {};

  for (const cls of activeClasses) {
    const classId = (cls.id || cls.classId || "").trim();
    if (!classId) continue;

    const isHomeroomClass = homeroomClassIds.has(classId);
    const subjectScopedForClass = subjectScope.subjectsByClassId[classId] || [];
    if (!isHomeroomClass && subjectScopedForClass.length === 0) {
      continue;
    }

    let classSubjects: Subject[];
    if (isHomeroomClass) {
      const offered = reportableSubjects.filter((sub) =>
        isSubjectOfferedInClass({
          cls,
          subject: sub,
          curriculumMatrix,
          periodPointers,
          periodAssignments,
          schedules
        })
      );
      const seenSubIds = new Set<string>();
      const merged: Subject[] = [];
      for (const sub of [...offered, ...subjectScopedForClass]) {
        const sid = (sub.id || "").trim();
        if (!sid || seenSubIds.has(sid)) continue;
        seenSubIds.add(sid);
        merged.push(sub);
      }
      classSubjects = merged;
    } else {
      classSubjects = subjectScopedForClass;
    }

    if (classSubjects.length === 0) {
      continue;
    }

    const teacherMapForClass: Record<string, string> = {};
    const taughtSet = new Set<string>();
    const classSchedules = schedules.filter((s) => (s.classId || "").trim() === classId);

    for (const sub of classSubjects) {
      const subId = (sub.id || "").trim();
      if (!subId) continue;

      const eff = resolveEffectivePeriodTeacher({
        academicYearId: normAyId,
        semesterId: normSemId,
        subjectId: subId,
        classId,
        pointerMap,
        periodAssignments,
        todayStr
      });

      let resolvedTid = eff.teacherId;
      if (!resolvedTid && !eff.isExplicit && subjectScope.hasActivePeriodAssignments) {
        const schedMatch = classSchedules.find(
          (s) => (s.subjectId || "").trim() === subId && cleanAssignedTeacherId(s.teacherId) !== ""
        );
        resolvedTid = cleanAssignedTeacherId(schedMatch?.teacherId);
      }

      if (resolvedTid) {
        teacherMapForClass[subId] = resolvedTid;
      }

      const isTaughtByUser = resolvedTid
        ? trimmedCandidateIds.has(resolvedTid)
        : subjectScope.allowedSubjectIds.has(subId);
      if (isTaughtByUser) {
        taughtSet.add(subId);
      }
    }

    subjectsByClassId[classId] = classSubjects;
    taughtSubjectIdsByClassId[classId] = taughtSet;
    subjectAssignedTeacherByClassId[classId] = teacherMapForClass;
    allowedClasses.push(cls);
    allowedClassIds.add(classId);
  }

  return {
    allowedSubjectIds: subjectScope.allowedSubjectIds,
    allowedClasses,
    allowedClassIds,
    homeroomClassIds,
    subjectsByClassId,
    taughtSubjectIdsByClassId,
    subjectAssignedTeacherByClassId,
    hasActivePeriodAssignments: subjectScope.hasActivePeriodAssignments
  };
}

/**
 * Resolves the `teacherId` owner stored on an assessment/scheme document without allowing
 * a privileged actor or non-pengampu Wali Kelas to hijack/overwrite the real subject teacher's ID.
 */
export function resolveSubjectOwnerTeacherIdForInput(params: {
  isPrivilegedActor: boolean;
  isAssignedSubjectTeacher: boolean;
  assignedSubjectTeacherId?: string | null;
  existingTeacherId?: string | null;
  canonicalTeacherId?: string | null;
  fallbackUserUid?: string | null;
}): string {
  const {
    isPrivilegedActor,
    isAssignedSubjectTeacher,
    assignedSubjectTeacherId,
    existingTeacherId,
    canonicalTeacherId,
    fallbackUserUid
  } = params;

  const assignedTid = cleanAssignedTeacherId(assignedSubjectTeacherId);
  if (assignedTid) {
    return assignedTid;
  }

  const cleanExisting = cleanAssignedTeacherId(existingTeacherId);
  if (isPrivilegedActor || !isAssignedSubjectTeacher) {
    return cleanExisting;
  }

  if (cleanExisting) {
    return cleanExisting;
  }

  return cleanAssignedTeacherId(canonicalTeacherId) || cleanAssignedTeacherId(fallbackUserUid) || "";
}

function isUserAssignedToExtracurricularRecord(
  ekskul: Pick<ERaporExtracurricular, "penanggungJawabUid" | "penanggungJawabId" | "pembinaId"> | null | undefined,
  user: Pick<UserProfile, "uid" | "userId" | "teacherId"> | null | undefined
): boolean {
  if (!ekskul || !user) return false;
  const candidateIds = new Set(
    [user.uid, user.userId, user.teacherId]
      .map((id) => (typeof id === "string" ? id.trim() : ""))
      .filter((id) => id.length > 0)
  );
  const pjUid = typeof ekskul.penanggungJawabUid === "string" ? ekskul.penanggungJawabUid.trim() : "";
  const pjId = typeof ekskul.penanggungJawabId === "string" ? ekskul.penanggungJawabId.trim() : "";
  const pembinaId = typeof ekskul.pembinaId === "string" ? ekskul.pembinaId.trim() : "";
  if (pjUid && candidateIds.has(pjUid)) return true;
  if (pjId && candidateIds.has(pjId)) return true;
  if (pembinaId && candidateIds.has(pembinaId)) return true;
  return false;
}

export interface ExtracurricularPageAccessScope {
  isWakasisOrAdmin: boolean;
  isHomeroomTeacher: boolean;
  homeroomClasses: Class[];
  homeroomClassIds: Set<string>;
  manageableExtracurriculars: ERaporExtracurricular[];
  hasPageAccess: boolean;
}

/**
 * Resolves access to the Extracurricular input page for Wakasis/Admin, PJ Ekskul, and active Wali Kelas:
 * - Wakasis/Admin: all active extracurriculars and all classes.
 * - Active Wali Kelas (homeroom): all active extracurriculars, strictly scoped to students in `homeroomClassIds`
 *   (unless they are also the assigned PJ for that activity, in which case they can manage all classes for it).
 * - PJ Ekskul (non-homeroom): only assigned extracurriculars across all classes.
 */
export function resolveExtracurricularPageAccess(params: {
  user: UserProfile | null | undefined;
  activeRole?: string | null;
  allClasses: Class[];
  targetAcademicYear?: AcademicYear | null;
  canonicalTeacherId?: string | null;
  extraCandidateIds?: Iterable<string>;
  extracurriculars: ERaporExtracurricular[];
}): ExtracurricularPageAccessScope {
  const {
    user,
    activeRole,
    allClasses,
    targetAcademicYear = null,
    canonicalTeacherId,
    extraCandidateIds,
    extracurriculars
  } = params;

  const isWakasisOrAdmin = Boolean(user && isUserProfileActive(user) && isWakasisManagerRole(user, activeRole));
  if (!user || !isUserProfileActive(user)) {
    return {
      isWakasisOrAdmin: false,
      isHomeroomTeacher: false,
      homeroomClasses: [],
      homeroomClassIds: new Set<string>(),
      manageableExtracurriculars: [],
      hasPageAccess: false
    };
  }

  const activeClasses = allClasses.filter((c) => isClassStatusActive(c));
  const homeroomClasses = isWakasisOrAdmin
    ? []
    : homeroomService.filterAssignedClassesSync(
        user,
        activeClasses,
        targetAcademicYear,
        canonicalTeacherId,
        extraCandidateIds
      );
  const homeroomClassIds = new Set(
    homeroomClasses.map((c) => (c.id || c.classId || "").trim()).filter(Boolean)
  );
  const isHomeroomTeacher = homeroomClassIds.size > 0;

  const activeOnly = extracurriculars.filter((e) => e.active !== false);
  const manageableExtracurriculars =
    isWakasisOrAdmin || isHomeroomTeacher
      ? activeOnly
      : activeOnly.filter((e) => isUserAssignedToExtracurricularRecord(e, user));

  const hasPageAccess = isWakasisOrAdmin || isHomeroomTeacher || manageableExtracurriculars.length > 0;

  return {
    isWakasisOrAdmin,
    isHomeroomTeacher,
    homeroomClasses,
    homeroomClassIds,
    manageableExtracurriculars,
    hasPageAccess
  };
}

export function isUserHomeroomScopedForExtracurricular(params: {
  isWakasisOrAdmin: boolean;
  ekskul: Pick<ERaporExtracurricular, "penanggungJawabUid" | "penanggungJawabId" | "pembinaId"> | null | undefined;
  user: UserProfile | null | undefined;
  homeroomClassIds: Set<string>;
}): boolean {
  const { isWakasisOrAdmin, ekskul, user, homeroomClassIds } = params;
  if (isWakasisOrAdmin || !ekskul || !user || !isUserProfileActive(user)) return false;
  if (isUserAssignedToExtracurricularRecord(ekskul, user)) return false;
  return homeroomClassIds.size > 0;
}

export function canEditExtracurricularParticipantRow(params: {
  isWakasisOrAdmin: boolean;
  isPeriodOpen: boolean;
  isPjOfActivity: boolean;
  homeroomClassIds: Set<string>;
  row: Pick<ERaporExtracurricularAssessment, "classId" | "validationStatus">;
}): boolean {
  const { isWakasisOrAdmin, isPeriodOpen, isPjOfActivity, homeroomClassIds, row } = params;
  if (isWakasisOrAdmin) return true;
  if (!isPeriodOpen) return false;
  if (row.validationStatus === "TERVALIDASI") return false;
  if (isPjOfActivity) return true;
  const clsId = (row.classId || "").trim();
  return Boolean(clsId && homeroomClassIds.has(clsId));
}


