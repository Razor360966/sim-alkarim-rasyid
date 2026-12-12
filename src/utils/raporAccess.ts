import {
  AcademicYear,
  ActiveTeacherAssignmentPointer,
  Class,
  Schedule,
  TeacherAssignment,
  UserProfile
} from "../types";
import { homeroomService } from "../services/homeroom.service";
import { buildAssignmentDocId } from "./docIdHelper";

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

const SUBJECT_TEACHER_EXACT_ROLES = [
  "guru",
  "guru mapel",
  "guru_mapel",
  "guru pondok",
  "guru_pondok",
  "guru kepesantrenan",
  "guru_kepesantrenan",
  "guru tahfidz",
  "guru_tahfidz",
  "wali kelas",
  "wali_kelas",
  "walikelas"
];

const NON_PRIVILEGED_EXACT_ROLES = [
  ...SUBJECT_TEACHER_EXACT_ROLES,
  "guru halaqoh",
  "guru_halaqoh",
  "musrif"
];

export function isSubjectTeachingRoleName(roleName: string | null | undefined): boolean {
  const normalized = (roleName || "").toLowerCase().trim();
  return SUBJECT_TEACHER_EXACT_ROLES.includes(normalized);
}

export function hasSubjectTeachingRole(user: UserProfile | null | undefined): boolean {
  if (!user) return false;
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
  const role = (activeRoleVal || "").toLowerCase().trim();
  if (!role) return [];
  if (
    role === "wakakur" ||
    role === "waka kurikulum" ||
    role === "waka_kurikulum" ||
    role === "wakakurikulum" ||
    role === "kurikulum" ||
    role === "wakasis" ||
    role === "wakasarpras" ||
    role === "wakil kepala sekolah" ||
    role === "wakil_kepala_sekolah"
  ) {
    return ["wakil kepala sekolah"];
  }
  if (role === "kepala_sekolah" || role === "kepala sekolah") {
    return ["kepala sekolah", "pimpinan"];
  }
  if (role === "ketua_yayasan" || role === "ketua yayasan") {
    return ["ketua yayasan", "pimpinan"];
  }
  if (role === "tata_usaha" || role === "tata usaha") {
    return ["tata usaha", "operator"];
  }
  if (role === "guru_halaqoh" || role === "guru halaqoh") {
    return ["guru halaqoh"];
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
  const normalized = (roleName || "").toLowerCase().trim();
  if (!normalized) return false;
  if (NON_PRIVILEGED_EXACT_ROLES.includes(normalized)) {
    return false;
  }
  return PRIVILEGED_RAPOR_ROLES.some((r) => normalized.includes(r));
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
  if (!user) return false;
  const effectiveRole = getEffectiveRaporRole(user, activeRole);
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
 * Allows either privileged academic roles OR any legitimate homeroom teacher
 * (even when currently viewing a Musrif / Guru Halaqoh workspace).
 */
export function canAccessHomeroomRapor(
  user: UserProfile | null | undefined,
  activeRole: string | null | undefined,
  isHomeroomTeacher: boolean
): boolean {
  if (!user) return false;
  if (isPrivilegedRaporRole(user, activeRole)) return true;
  return Boolean(isHomeroomTeacher);
}

export function resolveAllowedSidebarMenuItems<T extends SidebarMenuItemBase>(params: {
  menuItems: T[];
  user: UserProfile | null | undefined;
  activeRole?: string | null;
  isHomeroomTeacher: boolean;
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
    isAssignedPetugas,
    kepalaSekolahMenuItems,
    ketuaYayasanMenuItems,
    musrifMenuItems,
    guruHalaqohMenuItems
  } = params;

  if (!user) return [];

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
    const canTeachSubjectMapel = hasSubjectTeachingRole(user);
    if (!isHomeroomTeacher && !canTeachSubjectMapel) return workspaceItems;
    const existingPaths = new Set(workspaceItems.map((i) => i.path));
    const additions: T[] = [];
    if (canTeachSubjectMapel) {
      const inputNilaiItem = menuItems.find((item) => item.path === "/e-rapor/input");
      if (inputNilaiItem && !existingPaths.has(inputNilaiItem.path)) {
        additions.push(inputNilaiItem);
        existingPaths.add(inputNilaiItem.path);
      }
    }
    if (isHomeroomTeacher) {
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
