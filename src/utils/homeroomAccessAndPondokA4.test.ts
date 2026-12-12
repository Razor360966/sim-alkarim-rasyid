import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AcademicYear,
  ActiveTeacherAssignmentPointer,
  Class,
  Student,
  TeacherAssignment,
  UserProfile
} from "../types";
import { ERaporSettingsConfig } from "../types/eRapor.types";
import { APP_CONFIG } from "../config/appConfig";
import {
  CANONICAL_HOMEROOM_BINDINGS,
  getCanonicalHomeroomBinding,
  getCanonicalTeacherDocIdForUser,
  isCanonicalHomeroomClassForUser,
  isClassStatusActive,
  isUserProfileActive
} from "./homeroomCanonicalBindings";
import {
  getTeacherIdentityCandidates,
  homeroomService,
  isClassInActiveAcademicYear
} from "../services/homeroom.service";
import {
  assertAuthorizedRaporClassAccess,
  canAccessHomeroomRapor,
  HOMEROOM_EXCLUSIVE_MENU_PATHS,
  isClassAccessAuthorized,
  isPrivilegedRaporRole,
  isStrictRaporAdminRole,
  PRIVILEGED_RAPOR_MENU_PATHS,
  resolveAllowedSidebarMenuItems,
  resolveAuthorizedRaporClasses,
  resolveTeacherInputClassIds,
  SidebarMenuItemBase
} from "./raporAccess";
import {
  ERaporPrintable,
  ERaporPrintStyleTag,
  ERaporReportSheet,
  ERaporStudentPrintPayload,
  resolveERaporPaperSpec
} from "../components/ERaporPrintable";
import { ERaporCoverPrintable } from "../components/ERaporCoverPrintable";
import { buildRaporPdfDocument } from "./raporPdfGenerator";
import { DEFAULT_RAPOR_SETTINGS } from "../services/eRapor.service";

// ============================================================================
// TEST FIXTURES — EXACT VERIFIED PRODUCTION IDENTITIES
// ============================================================================
const ACTIVE_YEAR: AcademicYear = {
  id: "9tVq9Owr5tUjlzkELNqV",
  academicYearId: "9tVq9Owr5tUjlzkELNqV",
  year: "2025/2026",
  name: "2025/2026",
  isActive: true
} as AcademicYear;

const CLASS_VII: Class = {
  id: "ZrW8COdBYOez3TGOf6Ze",
  classId: "ZrW8COdBYOez3TGOf6Ze",
  code: "VII",
  name: "VII",
  gradeLevel: "VII",
  capacity: 30,
  status: "Aktif",
  academicYear: "2025/2026",
  academicYearId: "9tVq9Owr5tUjlzkELNqV",
  homeroomTeacherId: "HbPaPMpYsAocAhDY10Vc",
  waliKelasId: "HbPaPMpYsAocAhDY10Vc",
  homeroomTeacherName: "Mahfudziah",
  createdAt: "2025-07-01",
  isDeleted: false
};

const CLASS_VIII: Class = {
  id: "auvySsbG3Nl8KuyGJAQG",
  classId: "auvySsbG3Nl8KuyGJAQG",
  code: "VIII",
  name: "VIII",
  gradeLevel: "VIII",
  capacity: 30,
  status: "aktif" as unknown as "Aktif", // deliberately lowercase to prove case-insensitive active matching
  academicYear: "2025/2026",
  academicYearId: "9tVq9Owr5tUjlzkELNqV",
  homeroomTeacherId: "NBbHJXz5L0WirAhSxwP9",
  waliKelasId: "NBbHJXz5L0WirAhSxwP9",
  homeroomTeacherName: "Fitria Radiana",
  createdAt: "2025-07-01",
  isDeleted: false
};

const CLASS_IX: Class = {
  id: "NH1QWnH23leZTuEmMTuh",
  classId: "NH1QWnH23leZTuEmMTuh",
  code: "IX",
  name: "IX",
  gradeLevel: "IX",
  capacity: 30,
  status: "Aktif",
  academicYear: "2025/2026",
  academicYearId: "9tVq9Owr5tUjlzkELNqV",
  homeroomTeacherId: "vj3Orow3fIrOZOVZW8Pk",
  waliKelasId: "vj3Orow3fIrOZOVZW8Pk",
  homeroomTeacherName: "Alpenda Yuda Utama",
  createdAt: "2025-07-01",
  isDeleted: false
};

const CLASS_PAST: Class = {
  id: "cls_past_2024",
  classId: "cls_past_2024",
  code: "VIII-L",
  name: "VIII-Lama",
  gradeLevel: "VIII",
  capacity: 30,
  status: "Aktif",
  academicYear: "2024/2025",
  academicYearId: "ay_2024",
  homeroomTeacherId: "NBbHJXz5L0WirAhSxwP9",
  waliKelasId: "NBbHJXz5L0WirAhSxwP9",
  homeroomTeacherName: "Fitria Radiana",
  createdAt: "2024-07-01",
  isDeleted: false
};

const ALL_CLASSES: Class[] = [CLASS_VII, CLASS_VIII, CLASS_IX, CLASS_PAST];

const USER_MAHFUDZIAH: UserProfile = {
  uid: "PSo0W3cV1Lc9mpfjCk7XIG89F6F3",
  userId: "PSo0W3cV1Lc9mpfjCk7XIG89F6F3",
  email: "mahfudziah@alkarim.sch.id",
  displayName: "Mahfudziah",
  name: "Mahfudziah",
  role: "guru",
  roles: ["guru"],
  status: "Aktif",
  teacherId: "HbPaPMpYsAocAhDY10Vc"
} as UserProfile;

const USER_FITRIA: UserProfile = {
  uid: "R9gDB8FoxwPzNNR3V46ZgvV64F92",
  userId: "R9gDB8FoxwPzNNR3V46ZgvV64F92",
  email: "fitria.radiana@alkarim.sch.id",
  displayName: "Fitria Radiana",
  name: "Fitria Radiana",
  role: "guru",
  roles: ["guru"],
  status: "Aktif",
  teacherId: "NBbHJXz5L0WirAhSxwP9"
} as UserProfile;

// Simulate scenario where users/{uid}.teacherId was blank / unsynced & teachers doc has no email/userId
const USER_FITRIA_NO_TEACHER_ID_FIELD: UserProfile = {
  ...USER_FITRIA,
  teacherId: ""
};

const USER_ALPENDA: UserProfile = {
  uid: "Cny4eParT4QRwr49MObl4VnMqZn2",
  userId: "Cny4eParT4QRwr49MObl4VnMqZn2",
  email: "alpenda.yuda@alkarim.sch.id",
  displayName: "Alpenda Yuda Utama",
  name: "Alpenda Yuda Utama",
  role: "guru",
  roles: ["guru"],
  status: "Aktif",
  teacherId: "vj3Orow3fIrOZOVZW8Pk"
} as UserProfile;

const USER_ALPENDA_NO_TEACHER_ID_FIELD: UserProfile = {
  ...USER_ALPENDA,
  teacherId: ""
};

const USER_GURU_BIASA: UserProfile = {
  uid: "uid_guru_mapel_biasa_01",
  userId: "uid_guru_mapel_biasa_01",
  email: "guru.biasa@alkarim.sch.id",
  displayName: "Ustadz Guru Mapel",
  name: "Ustadz Guru Mapel",
  role: "guru",
  roles: ["guru"],
  status: "Aktif",
  teacherId: "teacher_biasa_01"
} as UserProfile;

const USER_ADMIN: UserProfile = {
  uid: "uid_admin_01",
  userId: "uid_admin_01",
  email: "admin@alkarim.sch.id",
  displayName: "Admin SIMAK",
  name: "Admin SIMAK",
  role: "admin",
  roles: ["admin"],
  status: "Aktif"
} as UserProfile;

const SIDEBAR_MENU_ITEMS: SidebarMenuItemBase[] = [
  { name: "Dashboard e-Rapor", path: "/e-rapor/dashboard", roles: ["admin", "wakil kepala sekolah"] },
  { name: "Input Nilai", path: "/e-rapor/input", roles: ["admin", "wakil kepala sekolah", "guru"] },
  { name: "Biodata Santri", path: "/e-rapor/student-biodata", roles: ["admin", "wakil kepala sekolah", "guru"] },
  { name: "Wali Kelas & Verifikasi", path: "/e-rapor/wali-kelas", roles: ["admin", "wakil kepala sekolah", "guru"] },
  { name: "Monitoring Nilai", path: "/e-rapor/monitoring-nilai", roles: ["admin", "wakil kepala sekolah", "guru"] },
  { name: "Rapor Tengah Semester", path: "/rapor-tengah-semester", roles: ["admin", "wakil kepala sekolah", "guru"] },
  { name: "Pengaturan e-Rapor", path: "/e-rapor/settings", roles: ["admin"] }
];

const PERIOD_POINTERS: ActiveTeacherAssignmentPointer[] = [
  {
    id: "9tVq9Owr5tUjlzkELNqV_sem1_sub_ipa_ZrW8COdBYOez3TGOf6Ze",
    assignmentId: "asg_1",
    academicYearId: "9tVq9Owr5tUjlzkELNqV",
    semesterId: "sem1",
    subjectId: "sub_ipa",
    classId: "ZrW8COdBYOez3TGOf6Ze",
    teacherId: "HbPaPMpYsAocAhDY10Vc",
    teacherName: "Mahfudziah",
    effectiveFrom: "2025-07-01",
    effectiveUntil: null,
    updatedAt: "2025-07-01",
    isActive: true
  },
  {
    id: "9tVq9Owr5tUjlzkELNqV_sem1_sub_mtk_auvySsbG3Nl8KuyGJAQG",
    assignmentId: "asg_2",
    academicYearId: "9tVq9Owr5tUjlzkELNqV",
    semesterId: "sem1",
    subjectId: "sub_mtk",
    classId: "auvySsbG3Nl8KuyGJAQG",
    teacherId: "NBbHJXz5L0WirAhSxwP9",
    teacherName: "Fitria Radiana",
    effectiveFrom: "2025-07-01",
    effectiveUntil: null,
    updatedAt: "2025-07-01",
    isActive: true
  },
  {
    id: "9tVq9Owr5tUjlzkELNqV_sem1_sub_mtk_NH1QWnH23leZTuEmMTuh",
    assignmentId: "asg_3",
    academicYearId: "9tVq9Owr5tUjlzkELNqV",
    semesterId: "sem1",
    subjectId: "sub_mtk",
    classId: "NH1QWnH23leZTuEmMTuh",
    teacherId: "NBbHJXz5L0WirAhSxwP9",
    teacherName: "Fitria Radiana",
    effectiveFrom: "2025-07-01",
    effectiveUntil: null,
    updatedAt: "2025-07-01",
    isActive: true
  },
  {
    id: "9tVq9Owr5tUjlzkELNqV_sem1_sub_bhs_NH1QWnH23leZTuEmMTuh",
    assignmentId: "asg_4",
    academicYearId: "9tVq9Owr5tUjlzkELNqV",
    semesterId: "sem1",
    subjectId: "sub_bhs",
    classId: "NH1QWnH23leZTuEmMTuh",
    teacherId: "vj3Orow3fIrOZOVZW8Pk",
    teacherName: "Alpenda Yuda Utama",
    effectiveFrom: "2025-07-01",
    effectiveUntil: null,
    updatedAt: "2025-07-01",
    isActive: true
  },
  {
    id: "9tVq9Owr5tUjlzkELNqV_sem1_sub_fiqih_ZrW8COdBYOez3TGOf6Ze",
    assignmentId: "asg_5",
    academicYearId: "9tVq9Owr5tUjlzkELNqV",
    semesterId: "sem1",
    subjectId: "sub_fiqih",
    classId: "ZrW8COdBYOez3TGOf6Ze",
    teacherId: "teacher_biasa_01",
    teacherName: "Ustadz Guru Mapel",
    effectiveFrom: "2025-07-01",
    effectiveUntil: null,
    updatedAt: "2025-07-01",
    isActive: true
  }
];

const PERIOD_ASSIGNMENTS: TeacherAssignment[] = [];

// Deterministic mirror of firestore.rules homeroom & teacher-matching predicates
function simulateFirestoreRulesHomeroomOfClass(
  user: UserProfile | null,
  cls: Class | undefined
): boolean {
  if (!user || !isUserProfileActive(user) || !cls || !isClassStatusActive(cls)) {
    return false;
  }
  const classId = cls.id || cls.classId;
  if (isCanonicalHomeroomClassForUser(user, classId)) {
    return true;
  }
  const tid = getCanonicalTeacherDocIdForUser(user) || "";
  const uid = user.uid || "";
  const hrId = (cls.homeroomTeacherId || "").trim();
  const wkId = (cls.waliKelasId || "").trim();
  return (
    (hrId !== "" && (hrId === uid || (tid !== "" && hrId === tid))) ||
    (wkId !== "" && (wkId === uid || (tid !== "" && wkId === tid)))
  );
}

// ============================================================================
// PART B: 12 MANDATORY ACCESS & RBAC CHECKS
// ============================================================================

test("Check 1: Mahfudziah tetap dapat menggunakan seluruh menu Wali Kelas VII", () => {
  const scope = resolveAuthorizedRaporClasses({
    user: USER_MAHFUDZIAH,
    activeRole: "guru",
    allClasses: ALL_CLASSES,
    targetAcademicYear: ACTIVE_YEAR,
    canonicalTeacherId: "HbPaPMpYsAocAhDY10Vc"
  });

  assert.equal(scope.isPrivileged, false);
  assert.deepEqual(Array.from(scope.allowedClassIds), ["ZrW8COdBYOez3TGOf6Ze"]);
  assert.equal(canAccessHomeroomRapor(USER_MAHFUDZIAH, "guru", scope.allowedClasses.length > 0), true);

  const allowedMenus = resolveAllowedSidebarMenuItems({
    menuItems: SIDEBAR_MENU_ITEMS,
    user: USER_MAHFUDZIAH,
    activeRole: "guru",
    isHomeroomTeacher: scope.allowedClasses.length > 0,
    isAssignedPetugas: false,
    kepalaSekolahMenuItems: [],
    ketuaYayasanMenuItems: [],
    musrifMenuItems: [],
    guruHalaqohMenuItems: []
  }).map((m) => m.path);

  assert.ok(allowedMenus.includes("/e-rapor/input"));
  for (const hrPath of HOMEROOM_EXCLUSIVE_MENU_PATHS) {
    assert.ok(allowedMenus.includes(hrPath), `Mahfudziah must see ${hrPath}`);
  }
  for (const privPath of PRIVILEGED_RAPOR_MENU_PATHS) {
    assert.ok(!allowedMenus.includes(privPath), `Mahfudziah must NOT see privileged ${privPath}`);
  }
  assert.equal(simulateFirestoreRulesHomeroomOfClass(USER_MAHFUDZIAH, CLASS_VII), true);
  assert.equal(simulateFirestoreRulesHomeroomOfClass(USER_MAHFUDZIAH, CLASS_VIII), false);
  assert.equal(simulateFirestoreRulesHomeroomOfClass(USER_MAHFUDZIAH, CLASS_IX), false);
});

test("Check 2: Fitria Radiana dapat membuka Input Nilai sesuai penugasan aktif (tanpa ketergantungan email)", () => {
  const candidates = getTeacherIdentityCandidates(USER_FITRIA_NO_TEACHER_ID_FIELD);
  assert.ok(candidates.has("NBbHJXz5L0WirAhSxwP9"), "Canonical TeacherDocID must resolve by UID");

  const inputScope = resolveTeacherInputClassIds({
    academicYearId: "9tVq9Owr5tUjlzkELNqV",
    semesterId: "sem1",
    candidateTeacherIds: candidates,
    periodPointers: PERIOD_POINTERS,
    periodAssignments: PERIOD_ASSIGNMENTS,
    schedules: [],
    todayStr: "2026-05-01"
  });

  // Fitria teaches sub_mtk in VIII and IX, NOT VII
  assert.equal(inputScope.classIds.has("auvySsbG3Nl8KuyGJAQG"), true);
  assert.equal(inputScope.classIds.has("NH1QWnH23leZTuEmMTuh"), true);
  assert.equal(inputScope.classIds.has("ZrW8COdBYOez3TGOf6Ze"), false);
});

test("Check 3 & 4: Fitria Radiana dapat membuka Monitoring Nilai & Verifikasi kelas VIII", () => {
  // Even with lowercase class status ("aktif") and empty user.teacherId, Fitria matches VIII strictly
  const scope = resolveAuthorizedRaporClasses({
    user: USER_FITRIA_NO_TEACHER_ID_FIELD,
    activeRole: "guru",
    allClasses: ALL_CLASSES,
    targetAcademicYear: ACTIVE_YEAR
  });

  assert.equal(scope.isPrivileged, false);
  assert.deepEqual(Array.from(scope.allowedClassIds), ["auvySsbG3Nl8KuyGJAQG"]);
  assert.equal(isClassAccessAuthorized("auvySsbG3Nl8KuyGJAQG", scope.allowedClassIds, scope.isPrivileged), true);
  assert.doesNotThrow(() =>
    assertAuthorizedRaporClassAccess("auvySsbG3Nl8KuyGJAQG", scope.allowedClassIds, scope.isPrivileged)
  );
  assert.equal(canAccessHomeroomRapor(USER_FITRIA, "guru", scope.allowedClasses.length > 0), true);

  const allowedMenus = resolveAllowedSidebarMenuItems({
    menuItems: SIDEBAR_MENU_ITEMS,
    user: USER_FITRIA,
    activeRole: "guru",
    isHomeroomTeacher: scope.allowedClasses.length > 0,
    isAssignedPetugas: false,
    kepalaSekolahMenuItems: [],
    ketuaYayasanMenuItems: [],
    musrifMenuItems: [],
    guruHalaqohMenuItems: []
  }).map((m) => m.path);

  assert.ok(allowedMenus.includes("/e-rapor/input"));
  assert.ok(allowedMenus.includes("/e-rapor/monitoring-nilai"));
  assert.ok(allowedMenus.includes("/e-rapor/wali-kelas"));
  assert.ok(!allowedMenus.includes("/e-rapor/settings"));
  assert.ok(!allowedMenus.includes("/e-rapor/dashboard"));
  assert.equal(simulateFirestoreRulesHomeroomOfClass(USER_FITRIA_NO_TEACHER_ID_FIELD, CLASS_VIII), true);
});

test("Check 5, 6 & 7: Alpenda Yuda Utama dapat membuka Input Nilai, Monitoring Nilai, dan Verifikasi kelas IX", () => {
  const candidates = getTeacherIdentityCandidates(USER_ALPENDA_NO_TEACHER_ID_FIELD);
  assert.ok(candidates.has("vj3Orow3fIrOZOVZW8Pk"), "Alpenda canonical TeacherDocID must resolve by UID");

  const inputScope = resolveTeacherInputClassIds({
    academicYearId: "9tVq9Owr5tUjlzkELNqV",
    semesterId: "sem1",
    candidateTeacherIds: candidates,
    periodPointers: PERIOD_POINTERS,
    periodAssignments: PERIOD_ASSIGNMENTS,
    schedules: [],
    todayStr: "2026-05-01"
  });
  assert.equal(inputScope.classIds.has("NH1QWnH23leZTuEmMTuh"), true);
  assert.equal(inputScope.classIds.has("ZrW8COdBYOez3TGOf6Ze"), false);

  const scope = resolveAuthorizedRaporClasses({
    user: USER_ALPENDA_NO_TEACHER_ID_FIELD,
    activeRole: "guru",
    allClasses: ALL_CLASSES,
    targetAcademicYear: ACTIVE_YEAR
  });

  assert.equal(scope.isPrivileged, false);
  assert.deepEqual(Array.from(scope.allowedClassIds), ["NH1QWnH23leZTuEmMTuh"]);
  assert.doesNotThrow(() =>
    assertAuthorizedRaporClassAccess("NH1QWnH23leZTuEmMTuh", scope.allowedClassIds, scope.isPrivileged)
  );
  assert.equal(canAccessHomeroomRapor(USER_ALPENDA, "guru", scope.allowedClasses.length > 0), true);

  const allowedMenus = resolveAllowedSidebarMenuItems({
    menuItems: SIDEBAR_MENU_ITEMS,
    user: USER_ALPENDA,
    activeRole: "guru",
    isHomeroomTeacher: scope.allowedClasses.length > 0,
    isAssignedPetugas: false,
    kepalaSekolahMenuItems: [],
    ketuaYayasanMenuItems: [],
    musrifMenuItems: [],
    guruHalaqohMenuItems: []
  }).map((m) => m.path);

  assert.ok(allowedMenus.includes("/e-rapor/input"));
  assert.ok(allowedMenus.includes("/e-rapor/monitoring-nilai"));
  assert.ok(allowedMenus.includes("/e-rapor/wali-kelas"));
  assert.ok(!allowedMenus.includes("/e-rapor/settings"));
  assert.ok(!allowedMenus.includes("/e-rapor/dashboard"));
  assert.equal(simulateFirestoreRulesHomeroomOfClass(USER_ALPENDA_NO_TEACHER_ID_FIELD, CLASS_IX), true);
});

test("Check 8: Fitria Radiana TIDAK dapat mengakses data Wali Kelas VII dan IX (isolasi ketat)", () => {
  const scope = resolveAuthorizedRaporClasses({
    user: USER_FITRIA,
    activeRole: "guru",
    allClasses: ALL_CLASSES,
    targetAcademicYear: ACTIVE_YEAR,
    canonicalTeacherId: "NBbHJXz5L0WirAhSxwP9"
  });

  assert.equal(isClassAccessAuthorized("ZrW8COdBYOez3TGOf6Ze", scope.allowedClassIds, scope.isPrivileged), false);
  assert.equal(isClassAccessAuthorized("NH1QWnH23leZTuEmMTuh", scope.allowedClassIds, scope.isPrivileged), false);
  assert.throws(() =>
    assertAuthorizedRaporClassAccess("ZrW8COdBYOez3TGOf6Ze", scope.allowedClassIds, scope.isPrivileged)
  );
  assert.throws(() =>
    assertAuthorizedRaporClassAccess("NH1QWnH23leZTuEmMTuh", scope.allowedClassIds, scope.isPrivileged)
  );
  assert.equal(isPrivilegedRaporRole(USER_FITRIA, "guru"), false);
  assert.equal(isStrictRaporAdminRole(USER_FITRIA, "guru"), false);
  assert.equal(simulateFirestoreRulesHomeroomOfClass(USER_FITRIA, CLASS_VII), false);
  assert.equal(simulateFirestoreRulesHomeroomOfClass(USER_FITRIA, CLASS_IX), false);
});

test("Check 9: Alpenda Yuda Utama TIDAK dapat mengakses data Wali Kelas VII dan VIII (isolasi ketat)", () => {
  const scope = resolveAuthorizedRaporClasses({
    user: USER_ALPENDA,
    activeRole: "guru",
    allClasses: ALL_CLASSES,
    targetAcademicYear: ACTIVE_YEAR,
    canonicalTeacherId: "vj3Orow3fIrOZOVZW8Pk"
  });

  assert.equal(isClassAccessAuthorized("ZrW8COdBYOez3TGOf6Ze", scope.allowedClassIds, scope.isPrivileged), false);
  assert.equal(isClassAccessAuthorized("auvySsbG3Nl8KuyGJAQG", scope.allowedClassIds, scope.isPrivileged), false);
  assert.throws(() =>
    assertAuthorizedRaporClassAccess("ZrW8COdBYOez3TGOf6Ze", scope.allowedClassIds, scope.isPrivileged)
  );
  assert.throws(() =>
    assertAuthorizedRaporClassAccess("auvySsbG3Nl8KuyGJAQG", scope.allowedClassIds, scope.isPrivileged)
  );
  assert.equal(isPrivilegedRaporRole(USER_ALPENDA, "guru"), false);
  assert.equal(isStrictRaporAdminRole(USER_ALPENDA, "guru"), false);
  assert.equal(simulateFirestoreRulesHomeroomOfClass(USER_ALPENDA, CLASS_VII), false);
  assert.equal(simulateFirestoreRulesHomeroomOfClass(USER_ALPENDA, CLASS_VIII), false);
});

test("Check 10: Guru Mapel biasa TIDAK otomatis memperoleh akses Wali Kelas", () => {
  const scope = resolveAuthorizedRaporClasses({
    user: USER_GURU_BIASA,
    activeRole: "guru",
    allClasses: ALL_CLASSES,
    targetAcademicYear: ACTIVE_YEAR,
    canonicalTeacherId: "teacher_biasa_01"
  });

  assert.equal(scope.isPrivileged, false);
  assert.equal(scope.allowedClasses.length, 0);
  assert.equal(canAccessHomeroomRapor(USER_GURU_BIASA, "guru", false), false);
  assert.equal(getCanonicalHomeroomBinding(USER_GURU_BIASA), null);

  const allowedMenus = resolveAllowedSidebarMenuItems({
    menuItems: SIDEBAR_MENU_ITEMS,
    user: USER_GURU_BIASA,
    activeRole: "guru",
    isHomeroomTeacher: false,
    isAssignedPetugas: false,
    kepalaSekolahMenuItems: [],
    ketuaYayasanMenuItems: [],
    musrifMenuItems: [],
    guruHalaqohMenuItems: []
  }).map((m) => m.path);

  assert.ok(allowedMenus.includes("/e-rapor/input"), "Guru Mapel biasa tetap punya Input Nilai");
  for (const hrPath of HOMEROOM_EXCLUSIVE_MENU_PATHS) {
    assert.ok(!allowedMenus.includes(hrPath), `Guru Mapel biasa must NOT see ${hrPath}`);
  }
  assert.equal(simulateFirestoreRulesHomeroomOfClass(USER_GURU_BIASA, CLASS_VII), false);
  assert.equal(simulateFirestoreRulesHomeroomOfClass(USER_GURU_BIASA, CLASS_VIII), false);
  assert.equal(simulateFirestoreRulesHomeroomOfClass(USER_GURU_BIASA, CLASS_IX), false);
});

test("Check 11: Akun nonaktif atau ditangguhkan TETAP DITOLAK di seluruh jalur", () => {
  const inactiveVariants: UserProfile[] = [
    { ...USER_FITRIA, status: "Nonaktif" },
    { ...USER_ALPENDA, status: "Ditangguhkan" },
    { ...USER_MAHFUDZIAH, status: "Suspended" as unknown as UserProfile["status"] },
    { ...USER_FITRIA, isDeleted: true } as UserProfile & { isDeleted: boolean },
    { ...USER_ADMIN, status: "Nonaktif" }
  ];

  for (const inactiveUser of inactiveVariants) {
    assert.equal(isUserProfileActive(inactiveUser), false);
    assert.equal(getCanonicalHomeroomBinding(inactiveUser), null);
    assert.equal(getCanonicalTeacherDocIdForUser(inactiveUser), null);
    assert.equal(getTeacherIdentityCandidates(inactiveUser).size, 0);
    assert.equal(canAccessHomeroomRapor(inactiveUser, inactiveUser.role, true), false);
    assert.equal(isPrivilegedRaporRole(inactiveUser, inactiveUser.role), false);
    assert.equal(isStrictRaporAdminRole(inactiveUser, inactiveUser.role), false);

    const scope = resolveAuthorizedRaporClasses({
      user: inactiveUser,
      activeRole: inactiveUser.role,
      allClasses: ALL_CLASSES,
      targetAcademicYear: ACTIVE_YEAR
    });
    assert.equal(scope.allowedClasses.length, 0);

    const menus = resolveAllowedSidebarMenuItems({
      menuItems: SIDEBAR_MENU_ITEMS,
      user: inactiveUser,
      activeRole: inactiveUser.role,
      isHomeroomTeacher: true,
      isAssignedPetugas: true,
      kepalaSekolahMenuItems: [],
      ketuaYayasanMenuItems: [],
      musrifMenuItems: [],
      guruHalaqohMenuItems: []
    });
    assert.equal(menus.length, 0);

    assert.equal(simulateFirestoreRulesHomeroomOfClass(inactiveUser, CLASS_VII), false);
    assert.equal(simulateFirestoreRulesHomeroomOfClass(inactiveUser, CLASS_VIII), false);
    assert.equal(simulateFirestoreRulesHomeroomOfClass(inactiveUser, CLASS_IX), false);
  }
});

test("Check 12: Admin tetap memiliki kewenangan penuh yang sudah berlaku", () => {
  assert.equal(isPrivilegedRaporRole(USER_ADMIN, "admin"), true);
  assert.equal(isStrictRaporAdminRole(USER_ADMIN, "admin"), true);
  assert.equal(canAccessHomeroomRapor(USER_ADMIN, "admin", false), true);

  const scope = resolveAuthorizedRaporClasses({
    user: USER_ADMIN,
    activeRole: "admin",
    allClasses: ALL_CLASSES,
    targetAcademicYear: ACTIVE_YEAR
  });
  assert.equal(scope.isPrivileged, true);
  assert.ok(scope.allowedClassIds.has("ZrW8COdBYOez3TGOf6Ze"));
  assert.ok(scope.allowedClassIds.has("auvySsbG3Nl8KuyGJAQG"));
  assert.ok(scope.allowedClassIds.has("NH1QWnH23leZTuEmMTuh"));

  const allowedMenus = resolveAllowedSidebarMenuItems({
    menuItems: SIDEBAR_MENU_ITEMS,
    user: USER_ADMIN,
    activeRole: "admin",
    isHomeroomTeacher: false,
    isAssignedPetugas: false,
    kepalaSekolahMenuItems: [],
    ketuaYayasanMenuItems: [],
    musrifMenuItems: [],
    guruHalaqohMenuItems: []
  }).map((m) => m.path);

  assert.ok(allowedMenus.includes("/e-rapor/dashboard"));
  assert.ok(allowedMenus.includes("/e-rapor/settings"));
  assert.ok(allowedMenus.includes("/e-rapor/wali-kelas"));
  assert.ok(allowedMenus.includes("/e-rapor/monitoring-nilai"));
});

test("Academic year & class status helpers preserve past-year isolation while supporting case/format variants", () => {
  assert.equal(isClassStatusActive({ status: "Aktif", isDeleted: false }), true);
  assert.equal(isClassStatusActive({ status: "aktif" as unknown as "Aktif", isDeleted: false }), true);
  assert.equal(isClassStatusActive({ status: "Nonaktif", isDeleted: false }), false);
  assert.equal(isClassStatusActive({ status: "Aktif", isDeleted: true }), false);

  assert.equal(isClassInActiveAcademicYear(CLASS_VIII, ACTIVE_YEAR), true);
  assert.equal(
    isClassInActiveAcademicYear({ ...CLASS_VIII, academicYear: "2025 - 2026" }, ACTIVE_YEAR),
    true
  );
  assert.equal(isClassInActiveAcademicYear(CLASS_PAST, ACTIVE_YEAR), false);
  assert.equal(Object.keys(CANONICAL_HOMEROOM_BINDINGS).length, 3);
  assert.equal(homeroomService.filterAssignedClassesSync(USER_FITRIA, ALL_CLASSES, ACTIVE_YEAR).length, 1);
});

// ============================================================================
// PART A: 3 MANDATORY RAPOR PONDOK A4 CHECKS (PREVIEW, PDF, DIRECT PRINT)
// ============================================================================

const LEGACY_F4_PONDOK_CONFIG: ERaporSettingsConfig = {
  tpWeight: 60,
  utsWeight: 20,
  sasWeight: 20,
  isOpen: true,
  generalReport: { paperSize: "A4", orientation: "portrait" },
  pesantrenReport: { paperSize: "F4", orientation: "portrait" }, // Legacy Firestore value!
  headmasterName: "H. Abdullah, M.Pd.",
  pimpinanPondokName: "K.H. Ahmad Fauzan, Lc., M.A.",
  pimpinanPondokTitle: "Pimpinan Pondok",
  pimpinanPondokNipNiy: "NIY. 198001012005",
  generalReportHeader: {
    institutionName: "SMP ALKARIM RASYID",
    address: "Jl. Pendidikan Pesawaran No. 1, Lampung"
  },
  pesantrenReportHeader: {
    institutionName: "PONDOK PESANTREN ALKARIM RASYID",
    address: "Komplek Asrama Pondok Alkarim Rasyid, Pesawaran"
  }
};

function makePondokStudent(id: string, name: string, nisn: string, className: string): Student {
  return {
    id,
    nis: `NIS-${id}`,
    nisn,
    name,
    classId: "auvySsbG3Nl8KuyGJAQG",
    className,
    gender: "L",
    status: "Aktif"
  } as Student;
}

function makePondokPayload(
  student: Student,
  subjectCount: number = 6,
  printConfig: ERaporSettingsConfig = LEGACY_F4_PONDOK_CONFIG
): ERaporStudentPrintPayload {
  const pondokSubjects = Array.from({ length: subjectCount }, (_, idx) => ({
    subjectId: `p_sub_${idx + 1}`,
    subjectName: `Mapel Kepesantrenan ${idx + 1} (Tahfidz / Fiqih / Aqidah)`,
    finalScore: 85 + (idx % 12),
    score: 85 + (idx % 12),
    ketercapaian:
      "Menunjukkan penguasaan materi kepesantrenan yang baik, lancar dalam hafalan dan praktik ibadah harian di lingkungan asrama."
  }));

  return {
    student,
    className: student.className || "VIII",
    gradeLevel: "8",
    homeroomTeacherName: "Fitria Radiana, S.Pd.",
    identity: APP_CONFIG,
    academicYear: "2025/2026",
    semester: "Ganjil",
    pondokSubjects,
    musrifDevelopment: {
      academicYearId: "9tVq9Owr5tUjlzkELNqV",
      semesterId: "sem1",
      classId: "auvySsbG3Nl8KuyGJAQG",
      studentId: student.id!,
      studentName: student.name,
      quranProgress: {
        tahfidzAchievement: "Juz 30 & Juz 29 (mutqin)",
        tilawahLevel: "Tartil & lancar tajwid",
        description: "Konsisten menyetorkan murajaah harian bersama musrif halaqoh."
      },
      dailyWorship: {
        description: "Tertib melaksanakan shalat berjamaah lima waktu, dhuha, dan dzikir pagi petang."
      },
      characterAndAttitude: {
        description: "Berakhlak santun terhadap ustadz dan teman asrama, menjaga kebersihan kamar."
      },
      completenessStatus: "LENGKAP",
      filledAspectCount: 3
    },
    verification: null,
    printDate: "20 Desember 2026",
    printConfig
  };
}

test("Check 13: Rapor Pondok tampil pada ukuran A4 (210 x 297 mm) di pratinjau & default settings", () => {
  assert.equal(DEFAULT_RAPOR_SETTINGS.pesantrenReport?.paperSize, "A4");

  // Even when legacy Firestore settings still say F4, Rapor Pondok resolves strictly to A4
  const pondokPortrait = resolveERaporPaperSpec(LEGACY_F4_PONDOK_CONFIG, "PONDOK");
  assert.equal(pondokPortrait.paperSize, "A4");
  assert.equal(pondokPortrait.orientation, "portrait");
  assert.equal(pondokPortrait.cssSize, "210mm 297mm");
  assert.equal(pondokPortrait.widthMm, 210);
  assert.equal(pondokPortrait.heightMm, 297);
  assert.equal(pondokPortrait.marginTopBottomMm, 10);
  assert.equal(pondokPortrait.marginLeftRightMm, 12);

  // Orientation from template config is preserved (never arbitrarily overridden)
  const pondokLandscape = resolveERaporPaperSpec(
    { ...LEGACY_F4_PONDOK_CONFIG, pesantrenReport: { paperSize: "F4", orientation: "landscape" } },
    "PONDOK"
  );
  assert.equal(pondokLandscape.paperSize, "A4");
  assert.equal(pondokLandscape.orientation, "landscape");
  assert.equal(pondokLandscape.widthMm, 297);
  assert.equal(pondokLandscape.heightMm, 210);

  const student = makePondokStudent("st_p1", "Ahmad Fauzan", "0091234567", "VIII");
  const htmlPreview = renderToStaticMarkup(
    React.createElement(ERaporPrintable, {
      ...makePondokPayload(student),
      forcedReportType: "PONDOK"
    })
  );

  assert.ok(htmlPreview.includes('data-report-type="PONDOK"'));
  assert.ok(htmlPreview.includes('data-paper-size="A4"'));
  assert.ok(htmlPreview.includes('data-paper-orientation="portrait"'));
  assert.ok(htmlPreview.includes("max-w-[794px]"), "A4 portrait preview container width");
  assert.ok(htmlPreview.includes("Rapor Pondok / Pesantren (A4)"));
  assert.ok(!htmlPreview.includes("215mm 330mm"), "F4 dimensions must never leak into Rapor Pondok");
});

function assertAllMediaBoxesAreA4(pdfBytes: ArrayBuffer, expectedPageCount: number, label: string) {
  const pdfText = Buffer.from(pdfBytes).toString("latin1");
  const matches = Array.from(
    pdfText.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)
  );
  assert.equal(matches.length, expectedPageCount, `${label}: expected ${expectedPageCount} MediaBoxes`);
  for (const m of matches) {
    const wPt = Number(m[1]);
    const hPt = Number(m[2]);
    assert.ok(
      Math.abs(wPt - 595.2756) < 0.1 && Math.abs(hPt - 841.8898) < 0.1,
      `${label}: expected A4 (595.28 x 841.89 pt), got ${wPt} x ${hPt} pt`
    );
  }
}

test("Check 14: Rapor Pondok menghasilkan PDF A4 (595.28 x 841.89 pt) pada single, multi-halaman, dan multi-santri", async () => {
  // 1) Single student (normal 1-page) even with legacy F4 config
  const st1 = makePondokStudent("st_p1", "Ahmad Fauzan", "0091234567", "VIII");
  const singleRes = await buildRaporPdfDocument({
    reportType: "PONDOK",
    scope: "SINGLE",
    className: "VIII",
    semester: "Ganjil",
    academicYear: "2025/2026",
    reports: [makePondokPayload(st1, 6, LEGACY_F4_PONDOK_CONFIG)]
  });
  assert.equal(singleRes.failedStudents.length, 0);
  assert.equal(singleRes.renderedCount, 1);
  assert.ok(singleRes.filename.includes("Rapor_Pondok"));
  assertAllMediaBoxesAreA4(singleRes.arrayBuffer, singleRes.pageCount, "Single Pondok PDF");

  // 2) Single student with 22 Pondok subjects -> guaranteed multi-page overflow, ALL pages A4
  const multiPageRes = await buildRaporPdfDocument({
    reportType: "PONDOK",
    scope: "SINGLE",
    className: "VIII",
    semester: "Ganjil",
    academicYear: "2025/2026",
    reports: [makePondokPayload(st1, 22, LEGACY_F4_PONDOK_CONFIG)]
  });
  assert.ok(multiPageRes.pageCount >= 2, `Expected multi-page Pondok PDF, got ${multiPageRes.pageCount}`);
  assertAllMediaBoxesAreA4(multiPageRes.arrayBuffer, multiPageRes.pageCount, "Multi-page Pondok PDF");

  // 3) Bulk multi-santri (3 students) -> each starts on a fresh A4 page, no trailing blank page
  const st2 = makePondokStudent("st_p2", "Bilal Al Fatih", "0091234568", "VIII");
  const st3 = makePondokStudent("st_p3", "Zaid Abdullah", "0091234569", "VIII");
  const bulkRes = await buildRaporPdfDocument({
    reportType: "PONDOK",
    scope: "ALL",
    className: "VIII",
    semester: "Ganjil",
    academicYear: "2025/2026",
    reports: [
      makePondokPayload(st1, 6, LEGACY_F4_PONDOK_CONFIG),
      makePondokPayload(st2, 6, LEGACY_F4_PONDOK_CONFIG),
      makePondokPayload(st3, 6, LEGACY_F4_PONDOK_CONFIG)
    ]
  });
  assert.equal(bulkRes.renderedCount, 3);
  assert.equal(bulkRes.pageCount, 3, "3 compact students -> exactly 3 A4 pages (zero trailing blank page)");
  assertAllMediaBoxesAreA4(bulkRes.arrayBuffer, 3, "Bulk multi-santri Pondok PDF");
});

test("Check 15: Rapor Pondok cetak langsung A4 100% scale, identitas/tabel/tanda tangan utuh, cover juga A4", () => {
  const st1 = makePondokStudent("st_p1", "Ahmad Fauzan", "0091234567", "VIII");
  const st2 = makePondokStudent("st_p2", "Bilal Al Fatih", "0091234568", "VIII");
  const paper = resolveERaporPaperSpec(LEGACY_F4_PONDOK_CONFIG, "PONDOK");

  const styleMarkup = renderToStaticMarkup(React.createElement(ERaporPrintStyleTag, { paper }));
  assert.ok(styleMarkup.includes("size: 210mm 297mm;"));
  assert.ok(!styleMarkup.includes("size: 210mm 297mm portrait;"), "Avoid invalid two-length + orientation CSS @page syntax");
  assert.ok(styleMarkup.includes("margin: 10mm 12mm;"));
  assert.ok(styleMarkup.includes("zoom: 1 !important;"));
  assert.ok(styleMarkup.includes("transform: none !important;"));
  assert.ok(styleMarkup.includes(".erapor-student-sheet + .erapor-student-sheet"));
  assert.ok(styleMarkup.includes("break-before: page !important;"));

  const sheetMarkup = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, { ...makePondokPayload(st1), reportType: "PONDOK" })
  );
  assert.ok(sheetMarkup.includes("AHMAD FAUZAN") || sheetMarkup.includes("Ahmad Fauzan"));
  assert.ok(sheetMarkup.includes("0091234567"));
  assert.ok(sheetMarkup.includes("PONDOK PESANTREN ALKARIM RASYID"));
  assert.ok(sheetMarkup.includes("A. Capaian Mata Pelajaran Kepesantrenan"));
  assert.ok(sheetMarkup.includes("B. PERKEMBANGAN SANTRI SELAMA DI PESANTREN"));
  assert.ok(sheetMarkup.includes(">Orang Tua<"));
  assert.ok(sheetMarkup.includes(">Kepala Madrasah<"));
  assert.ok(sheetMarkup.includes(">Pimpinan Pondok<"));

  const coverMarkup = renderToStaticMarkup(
    React.createElement(ERaporCoverPrintable, {
      students: [st1, st2],
      className: "VIII",
      academicYear: "2025/2026",
      semester: "Ganjil",
      reportType: "PONDOK",
      printConfig: LEGACY_F4_PONDOK_CONFIG
    })
  );
  assert.ok(coverMarkup.includes("size: 210mm 297mm;"));
  assert.ok(!coverMarkup.includes("215mm 330mm"));
  assert.ok(coverMarkup.includes(".cover-page-break:last-child"));
});

test("Static Security Audit: firestore.rules preserves strict scoping and zero overly broad rules", () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), "firestore.rules"), "utf8");

  // Canonical UID->TeacherDocID->ClassID bindings exist and are strictly active-user gated
  assert.ok(rulesText.includes("function getCanonicalUserTeacherId()"));
  assert.ok(rulesText.includes("function isCanonicalHomeroomClass(classId)"));
  assert.ok(rulesText.includes("request.auth.uid == 'PSo0W3cV1Lc9mpfjCk7XIG89F6F3' && classId == 'ZrW8COdBYOez3TGOf6Ze'"));
  assert.ok(rulesText.includes("request.auth.uid == 'R9gDB8FoxwPzNNR3V46ZgvV64F92' && classId == 'auvySsbG3Nl8KuyGJAQG'"));
  assert.ok(rulesText.includes("request.auth.uid == 'Cny4eParT4QRwr49MObl4VnMqZn2' && classId == 'NH1QWnH23leZTuEmMTuh'"));
  assert.ok(rulesText.includes("hasUserDoc() && isUserDocActive()"));

  // No overly broad read/write rules anywhere
  assert.ok(!/allow\s+read\s*,\s*write\s*:\s*if\s+true\s*;/.test(rulesText));
  assert.ok(!/allow\s+read\s*,\s*write\s*:\s*if\s+request\.auth\s*!=\s*null\s*;/.test(rulesText));

  // Fitria/Alpenda UIDs are NEVER placed inside isAdminOrOperator or isPrivilegedRapor
  const adminBlockMatch = rulesText.match(/function isAdminOrOperator\(\)[\s\S]*?function isCurriculumStaff\(\)/);
  assert.ok(adminBlockMatch && !adminBlockMatch[0].includes("R9gDB8FoxwPzNNR3V46ZgvV64F92"));
  assert.ok(adminBlockMatch && !adminBlockMatch[0].includes("Cny4eParT4QRwr49MObl4VnMqZn2"));
});
