/**
 * Test Suite: Perbaikan Terarah Akses Wali Kelas & Monitoring Kelengkapan Nilai
 * SIMAK SMP Alkarim Rasyid
 *
 * Menguji:
 * 1. Resolusi kelas wali kelas (status "Aktif" & status kosong/legacy, tolak Nonaktif & isDeleted, filter tahun ajaran aktif)
 * 2. Isolasi kelas: Wali Kelas VII hanya mendapat Kelas VII, bukan VIII/IX
 * 3. Multi-role sidebar menu & route guard consistency:
 *    - Guru + Wali Kelas -> menu Wali Kelas & Verifikasi + Monitoring Kelengkapan Nilai tampil
 *    - Guru + Musrif + Wali Kelas (activeRole="musrif") -> menu Wali Kelas tetap tampil
 *    - Guru + Guru Halaqoh + Wali Kelas (activeRole="guru halaqoh") -> menu Wali Kelas tetap tampil
 *    - Musrif murni / Guru Halaqoh murni (bukan wali kelas) -> tidak mendapat menu e-Rapor
 *    - Guru mapel biasa (bukan wali kelas) -> tidak mendapat menu Wali Kelas & Monitoring
 *    - Wakasis murni (bukan wali kelas) -> tidak mendapat hak akademik / dashboard / wali kelas
 *    - Admin / Operator / Wakakur / Kurikulum -> akses penuh
 * 4. Verifikasi statis /firestore.rules:
 *    - isHomeroomOfClass dievaluasi SEBELUM isSubjectTeacherAssignedDirect & isSubjectTeacherAssigned
 *    - e_rapor_class_verifications & e_rapor_grade_change_requests mengizinkan isHomeroomOfClass pada allow list
 *    - Tidak ada pelonggaran akses global lintas kelas untuk guru non-wali kelas
 */

import fs from "fs";
import path from "path";
import {
  isClassInActiveAcademicYear,
  isAssignedHomeroomClass,
  getTeacherIdentityCandidates,
  homeroomService
} from "../src/services/homeroom.service";
import {
  canAccessHomeroomRapor,
  getMappedMenuRoles,
  isPrivilegedRaporRole,
  resolveAllowedSidebarMenuItems,
  resolveAuthorizedRaporClasses,
  SidebarMenuItemBase
} from "../src/utils/raporAccess";
import { AcademicYear, Class, UserProfile } from "../src/types";

let passed = 0;
let failed = 0;

function assert(condition: boolean, msg: string) {
  if (condition) {
    console.log(`  ✅ PASS: ${msg}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${msg}`);
    failed++;
  }
}

console.log("\n======================================================================");
console.log("TEST SUITE: AKSES WALI KELAS & MONITORING KELENGKAPAN NILAI (SIMAK)");
console.log("======================================================================\n");

// Shared fixtures (synthetic unit-test fixtures)
const activeYear: AcademicYear = {
  id: "ay_2026_2027",
  year: "2026/2027",
  name: "2026/2027",
  isActive: true,
  createdAt: "2026-07-01",
  updatedAt: "2026-07-01"
} as AcademicYear;

const class7Aktif: Class = {
  id: "cls_7",
  classId: "cls_7",
  code: "VII",
  name: "VII",
  gradeLevel: "VII",
  capacity: 30,
  homeroomTeacherId: "tch_wali_7",
  homeroomTeacherName: "Wali Kelas VII",
  waliKelasId: "tch_wali_7",
  academicYear: "2026/2027",
  academicYearId: "ay_2026_2027",
  status: "Aktif",
  createdAt: "2026-07-01",
  isDeleted: false
};

const class7LegacyEmptyStatus: Class = {
  id: "cls_7_legacy",
  classId: "cls_7_legacy",
  code: "VII-B",
  name: "VII B",
  gradeLevel: "VII",
  capacity: 30,
  homeroomTeacherId: "tch_wali_7",
  homeroomTeacherName: "Wali Kelas VII",
  waliKelasId: "tch_wali_7",
  academicYear: "2026/2027",
  academicYearId: "ay_2026_2027",
  status: "" as any,
  createdAt: "2026-07-01",
  isDeleted: false
};

const class8Other: Class = {
  id: "cls_8",
  classId: "cls_8",
  code: "VIII",
  name: "VIII",
  gradeLevel: "VIII",
  capacity: 30,
  homeroomTeacherId: "tch_wali_8",
  homeroomTeacherName: "Wali Kelas VIII",
  waliKelasId: "tch_wali_8",
  academicYear: "2026/2027",
  academicYearId: "ay_2026_2027",
  status: "Aktif",
  createdAt: "2026-07-01",
  isDeleted: false
};

const class9Nonaktif: Class = {
  id: "cls_9_nonaktif",
  classId: "cls_9_nonaktif",
  code: "IX",
  name: "IX",
  gradeLevel: "IX",
  capacity: 30,
  homeroomTeacherId: "tch_wali_7",
  homeroomTeacherName: "Wali Kelas VII",
  waliKelasId: "tch_wali_7",
  academicYear: "2026/2027",
  academicYearId: "ay_2026_2027",
  status: "Nonaktif",
  createdAt: "2026-07-01",
  isDeleted: false
};

const class9Deleted: Class = {
  id: "cls_9_deleted",
  classId: "cls_9_deleted",
  code: "IX-Del",
  name: "IX Del",
  gradeLevel: "IX",
  capacity: 30,
  homeroomTeacherId: "tch_wali_7",
  homeroomTeacherName: "Wali Kelas VII",
  waliKelasId: "tch_wali_7",
  academicYear: "2026/2027",
  academicYearId: "ay_2026_2027",
  status: "Aktif",
  createdAt: "2026-07-01",
  isDeleted: true
};

const waliKelas7User: UserProfile = {
  uid: "uid_wali_7",
  userId: "uid_wali_7",
  email: "wali7@alkarim.sch.id",
  displayName: "Wali Kelas VII",
  role: "guru",
  roles: ["guru"],
  teacherId: "tch_wali_7",
  status: "Aktif",
  createdAt: "2026-07-01"
};

const multiRoleMusrifWaliUser: UserProfile = {
  uid: "uid_wali_7",
  userId: "uid_wali_7",
  email: "wali7@alkarim.sch.id",
  displayName: "Wali Kelas VII + Musrif",
  role: "guru",
  roles: ["guru", "musrif", "guru halaqoh"],
  teacherId: "tch_wali_7",
  status: "Aktif",
  createdAt: "2026-07-01"
};

const pureMusrifUser: UserProfile = {
  uid: "uid_musrif_pure",
  userId: "uid_musrif_pure",
  email: "musrif@alkarim.sch.id",
  displayName: "Musrif Murni",
  role: "musrif",
  roles: ["musrif"],
  status: "Aktif",
  createdAt: "2026-07-01"
};

const pureGuruHalaqohUser: UserProfile = {
  uid: "uid_halaqoh_pure",
  userId: "uid_halaqoh_pure",
  email: "halaqoh@alkarim.sch.id",
  displayName: "Guru Halaqoh Murni",
  role: "guru halaqoh",
  roles: ["guru halaqoh"],
  status: "Aktif",
  createdAt: "2026-07-01"
};

const regularSubjectTeacherUser: UserProfile = {
  uid: "uid_guru_mapel",
  userId: "uid_guru_mapel",
  email: "mapel@alkarim.sch.id",
  displayName: "Guru Mapel Biasa",
  role: "guru",
  roles: ["guru"],
  teacherId: "tch_mapel_biasa",
  status: "Aktif",
  createdAt: "2026-07-01"
};

const wakasisUser: UserProfile = {
  uid: "uid_wakasis",
  userId: "uid_wakasis",
  email: "wakasis@alkarim.sch.id",
  displayName: "Wakasis",
  role: "wakasis",
  roles: ["wakasis"],
  status: "Aktif",
  createdAt: "2026-07-01"
};

const wakakurUser: UserProfile = {
  uid: "uid_wakakur",
  userId: "uid_wakakur",
  email: "wakakur@alkarim.sch.id",
  displayName: "Waka Kurikulum",
  role: "wakakur",
  roles: ["wakakur"],
  status: "Aktif",
  createdAt: "2026-07-01"
};

const adminUser: UserProfile = {
  uid: "uid_admin",
  userId: "uid_admin",
  email: "admin@alkarim.sch.id",
  displayName: "Administrator",
  role: "admin",
  roles: ["admin"],
  status: "Aktif",
  createdAt: "2026-07-01"
};

// 1. Homeroom Class Resolution & Scoping
console.log("1. Homeroom Class Resolution & Status Filtering:");
const allClasses = [class7Aktif, class7LegacyEmptyStatus, class8Other, class9Nonaktif, class9Deleted];
const assignedForWali7 = homeroomService.filterAssignedClassesSync(waliKelas7User, allClasses, activeYear);
assert(assignedForWali7.some((c) => c.id === "cls_7"), "Class VII status 'Aktif' matched");
assert(assignedForWali7.some((c) => c.id === "cls_7_legacy"), "Class VII with empty legacy status matched (consistent with raporAccess)");
assert(!assignedForWali7.some((c) => c.id === "cls_8"), "Class VIII assigned to another teacher is EXCLUDED");
assert(!assignedForWali7.some((c) => c.id === "cls_9_nonaktif"), "Class IX with status 'Nonaktif' is EXCLUDED");
assert(!assignedForWali7.some((c) => c.id === "cls_9_deleted"), "Class IX with isDeleted=true is EXCLUDED");

const scopeWali7 = resolveAuthorizedRaporClasses({
  user: waliKelas7User,
  activeRole: "guru",
  allClasses,
  targetAcademicYear: activeYear
});
assert(scopeWali7.isPrivileged === false, "Wali Kelas is NOT treated as globally privileged");
assert(scopeWali7.allowedClassIds.has("cls_7") && !scopeWali7.allowedClassIds.has("cls_8"), "Wali Kelas VII strictly scoped to Class VII only");

// 2. Role Alias & RBAC Consistency
console.log("\n2. Role Aliases & Guard Helpers:");
assert(getMappedMenuRoles("kurikulum").includes("wakil kepala sekolah"), "Role alias 'kurikulum' maps to 'wakil kepala sekolah'");
assert(getMappedMenuRoles("waka_kurikulum").includes("wakil kepala sekolah"), "Role alias 'waka_kurikulum' maps to 'wakil kepala sekolah'");
assert(getMappedMenuRoles("wali kelas").includes("guru"), "Role alias 'wali kelas' maps to 'guru'");
assert(isPrivilegedRaporRole(wakakurUser) === true, "Wakakur is privileged e-Rapor role");
assert(isPrivilegedRaporRole(wakasisUser) === false, "Wakasis is NOT privileged academic e-Rapor role");
assert(isPrivilegedRaporRole(waliKelas7User) === false, "Wali Kelas is NOT globally privileged");
assert(canAccessHomeroomRapor(multiRoleMusrifWaliUser, "musrif", true) === true, "Multi-role Musrif+Wali Kelas can access homeroom routes");
assert(canAccessHomeroomRapor(multiRoleMusrifWaliUser, "guru halaqoh", true) === true, "Multi-role Guru Halaqoh+Wali Kelas can access homeroom routes");
assert(canAccessHomeroomRapor(pureMusrifUser, "musrif", false) === false, "Pure Musrif (non-wali kelas) CANNOT access homeroom routes");
assert(canAccessHomeroomRapor(pureGuruHalaqohUser, "guru halaqoh", false) === false, "Pure Guru Halaqoh (non-wali kelas) CANNOT access homeroom routes");
assert(canAccessHomeroomRapor(regularSubjectTeacherUser, "guru", false) === false, "Regular subject teacher CANNOT access homeroom routes");
assert(canAccessHomeroomRapor(wakasisUser, "wakasis", false) === false, "Wakasis (non-wali kelas) CANNOT access homeroom routes");

// 3. Production Sidebar Menu Resolution (resolveAllowedSidebarMenuItems)
console.log("\n3. Production Sidebar Menu Resolution Across Multi-Role Workspaces:");
const sampleMainMenus: SidebarMenuItemBase[] = [
  { name: "Dashboard", path: "/", roles: ["admin", "guru", "wakil kepala sekolah", "musrif", "operator"] },
  { name: "Biodata & Cover Rapor", path: "/e-rapor/student-biodata", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Modul e-Rapor" },
  { name: "Input Nilai Mapel", path: "/e-rapor/input", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Modul e-Rapor" },
  { name: "Ekstrakurikuler & Validasi", path: "/e-rapor/ekstrakurikuler", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Modul e-Rapor" },
  { name: "Perkembangan Santri", path: "/perkembangan-santri", roles: ["admin", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator", "musrif"], group: "Modul e-Rapor" },
  { name: "Wali Kelas & Verifikasi", path: "/e-rapor/wali-kelas", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Modul e-Rapor" },
  { name: "Monitoring Kelengkapan Nilai", path: "/e-rapor/monitoring-nilai", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Modul e-Rapor" },
  { name: "Leger Nilai", path: "/e-rapor/leger", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Modul e-Rapor" },
  { name: "Rapor Tengah Semester", path: "/rapor-tengah-semester", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Modul e-Rapor" },
  { name: "Executive Dashboard", path: "/e-rapor/dashboard", roles: ["admin", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator", "ketua yayasan"], group: "Modul e-Rapor" },
  { name: "Pengaturan Bobot", path: "/e-rapor/settings", roles: ["admin", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Modul e-Rapor" },
];

const musrifBaseMenus: SidebarMenuItemBase[] = [
  { name: "Dashboard", path: "/", roles: ["musrif"] },
  { name: "Perkembangan Santri", path: "/perkembangan-santri", roles: ["musrif"], group: "Halaqah Musrif (Asrama)" },
  { name: "Profil Saya", path: "/profile", roles: ["musrif"], group: "Akun Saya" }
];

const halaqohBaseMenus: SidebarMenuItemBase[] = [
  { name: "Dashboard", path: "/", roles: ["guru halaqoh"] },
  { name: "Jurnal Halaqah", path: "/musrif-journals?tab=jurnal", roles: ["guru halaqoh"], group: "Halaqah Al-Qur'an (Tahfidz)" },
  { name: "Profil Saya", path: "/profile", roles: ["guru halaqoh"], group: "Akun Saya" }
];

const resolveMenus = (user: UserProfile, activeRole: string | null, isHomeroom: boolean) =>
  resolveAllowedSidebarMenuItems({
    menuItems: sampleMainMenus,
    user,
    activeRole,
    isHomeroomTeacher: isHomeroom,
    isAssignedPetugas: false,
    kepalaSekolahMenuItems: [],
    ketuaYayasanMenuItems: [],
    musrifMenuItems: musrifBaseMenus,
    guruHalaqohMenuItems: halaqohBaseMenus
  }).map((m) => m.path);

// A. Wali Kelas VII normal Guru workspace
const wali7Menus = resolveMenus(waliKelas7User, "guru", true);
assert(wali7Menus.includes("/e-rapor/wali-kelas"), "Wali Kelas sees '/e-rapor/wali-kelas'");
assert(wali7Menus.includes("/e-rapor/monitoring-nilai"), "Wali Kelas sees '/e-rapor/monitoring-nilai'");
assert(!wali7Menus.includes("/e-rapor/dashboard"), "Wali Kelas does NOT see Executive Dashboard");

// B. Multi-role Guru + Musrif + Wali Kelas while activeRole === "musrif"
const musrifWaliMenus = resolveMenus(multiRoleMusrifWaliUser, "musrif", true);
assert(musrifWaliMenus.includes("/e-rapor/wali-kelas"), "Multi-role Musrif+Wali Kelas keeps '/e-rapor/wali-kelas' when activeRole='musrif'");
assert(musrifWaliMenus.includes("/e-rapor/monitoring-nilai"), "Multi-role Musrif+Wali Kelas keeps '/e-rapor/monitoring-nilai' when activeRole='musrif'");

// C. Multi-role Guru + Guru Halaqoh + Wali Kelas while activeRole === "guru halaqoh"
const halaqohWaliMenus = resolveMenus(multiRoleMusrifWaliUser, "guru halaqoh", true);
assert(halaqohWaliMenus.includes("/e-rapor/wali-kelas"), "Multi-role Guru Halaqoh+Wali Kelas keeps '/e-rapor/wali-kelas'");
assert(halaqohWaliMenus.includes("/e-rapor/monitoring-nilai"), "Multi-role Guru Halaqoh+Wali Kelas keeps '/e-rapor/monitoring-nilai'");

// D. Pure Musrif & Pure Guru Halaqoh (NOT wali kelas)
const pureMusrifMenus = resolveMenus(pureMusrifUser, "musrif", false);
assert(!pureMusrifMenus.includes("/e-rapor/wali-kelas"), "Pure Musrif does NOT get '/e-rapor/wali-kelas'");
assert(!pureMusrifMenus.includes("/e-rapor/monitoring-nilai"), "Pure Musrif does NOT get '/e-rapor/monitoring-nilai'");
assert(!pureMusrifMenus.includes("/e-rapor/input"), "Pure Musrif does NOT get '/e-rapor/input'");

const pureHalaqohMenus = resolveMenus(pureGuruHalaqohUser, "guru halaqoh", false);
assert(!pureHalaqohMenus.includes("/e-rapor/wali-kelas"), "Pure Guru Halaqoh does NOT get '/e-rapor/wali-kelas'");
assert(!pureHalaqohMenus.includes("/e-rapor/monitoring-nilai"), "Pure Guru Halaqoh does NOT get '/e-rapor/monitoring-nilai'");

// E. Regular Subject Teacher & Wakasis (NOT wali kelas)
const subjectTeacherMenus = resolveMenus(regularSubjectTeacherUser, "guru", false);
assert(!subjectTeacherMenus.includes("/e-rapor/wali-kelas"), "Regular Guru Mapel does NOT see '/e-rapor/wali-kelas'");
assert(!subjectTeacherMenus.includes("/e-rapor/monitoring-nilai"), "Regular Guru Mapel does NOT see '/e-rapor/monitoring-nilai'");
assert(subjectTeacherMenus.includes("/e-rapor/input"), "Regular Guru Mapel still sees '/e-rapor/input'");

const wakasisMenus = resolveMenus(wakasisUser, "wakasis", false);
assert(!wakasisMenus.includes("/e-rapor/wali-kelas"), "Wakasis (non-wali kelas) does NOT see '/e-rapor/wali-kelas'");
assert(!wakasisMenus.includes("/e-rapor/monitoring-nilai"), "Wakasis (non-wali kelas) does NOT see '/e-rapor/monitoring-nilai'");
assert(!wakasisMenus.includes("/e-rapor/dashboard"), "Wakasis does NOT see '/e-rapor/dashboard'");
assert(!wakasisMenus.includes("/e-rapor/settings"), "Wakasis does NOT see '/e-rapor/settings'");

// F. Admin & Wakakur
const adminMenus = resolveMenus(adminUser, "admin", false);
assert(adminMenus.includes("/e-rapor/wali-kelas") && adminMenus.includes("/e-rapor/monitoring-nilai") && adminMenus.includes("/e-rapor/dashboard"), "Admin sees all e-Rapor menus");
const wakakurMenus = resolveMenus(wakakurUser, "wakakur", false);
assert(wakakurMenus.includes("/e-rapor/wali-kelas") && wakakurMenus.includes("/e-rapor/monitoring-nilai") && wakakurMenus.includes("/e-rapor/settings"), "Wakakur sees all e-Rapor menus");

// 4. Static Verification of /firestore.rules
console.log("\n4. Static Verification of /firestore.rules Patch:");
const rulesSrc = fs.readFileSync(path.resolve("firestore.rules"), "utf-8");

const extractRuleBlock = (collectionMatch: string): string => {
  const start = rulesSrc.indexOf(collectionMatch);
  if (start === -1) return "";
  const end = rulesSrc.indexOf("match /", start + collectionMatch.length);
  return end === -1 ? rulesSrc.slice(start) : rulesSrc.slice(start, end);
};

const umumBlock = extractRuleBlock("match /e_rapor_assessments/{docId}");
const pondokBlock = extractRuleBlock("match /e_rapor_pondok_assessments/{docId}");
const verifBlock = extractRuleBlock("match /e_rapor_class_verifications/{docId}");
const reqBlock = extractRuleBlock("match /e_rapor_grade_change_requests/{docId}");

const umumList = umumBlock.slice(umumBlock.indexOf("allow list:"), umumBlock.indexOf("allow create"));
const pondokList = pondokBlock.slice(pondokBlock.indexOf("allow list:"), pondokBlock.indexOf("allow create"));
const umumGet = umumBlock.slice(umumBlock.indexOf("allow get:"), umumBlock.indexOf("allow list:"));
const pondokGet = pondokBlock.slice(pondokBlock.indexOf("allow get:"), pondokBlock.indexOf("allow list:"));

assert(
  umumList.indexOf("isHomeroomOfClass(resource.data.classId)") > -1 &&
    umumList.indexOf("isHomeroomOfClass(resource.data.classId)") < umumList.indexOf("isSubjectTeacherAssignedDirect("),
  "e_rapor_assessments allow list evaluates isHomeroomOfClass BEFORE isSubjectTeacherAssignedDirect"
);
assert(
  pondokList.indexOf("isHomeroomOfClass(resource.data.classId)") > -1 &&
    pondokList.indexOf("isHomeroomOfClass(resource.data.classId)") < pondokList.indexOf("isSubjectTeacherAssignedDirect("),
  "e_rapor_pondok_assessments allow list evaluates isHomeroomOfClass BEFORE isSubjectTeacherAssignedDirect"
);
assert(
  umumGet.indexOf("isHomeroomOfClass(resource.data.get('classId', ''))") > -1 &&
    umumGet.indexOf("isHomeroomOfClass(resource.data.get('classId', ''))") < umumGet.indexOf("isSubjectTeacherAssigned("),
  "e_rapor_assessments allow get evaluates isHomeroomOfClass BEFORE isSubjectTeacherAssigned"
);
assert(
  pondokGet.indexOf("isHomeroomOfClass(resource.data.get('classId', ''))") > -1 &&
    pondokGet.indexOf("isHomeroomOfClass(resource.data.get('classId', ''))") < pondokGet.indexOf("isSubjectTeacherAssigned("),
  "e_rapor_pondok_assessments allow get evaluates isHomeroomOfClass BEFORE isSubjectTeacherAssigned"
);
assert(
  verifBlock.slice(verifBlock.indexOf("allow list:")).includes("isHomeroomOfClass(resource.data.classId)"),
  "e_rapor_class_verifications allow list explicitly supports isHomeroomOfClass(resource.data.classId)"
);
assert(
  reqBlock.slice(reqBlock.indexOf("allow list:")).includes("isHomeroomOfClass(resource.data.classId)"),
  "e_rapor_grade_change_requests allow list explicitly supports isHomeroomOfClass(resource.data.classId)"
);
assert(
  !umumList.includes("allow list: if isAuthenticated() && isGuruRole();") &&
    !pondokList.includes("allow list: if isAuthenticated() && isGuruRole();"),
  "No global un-scoped guru list relaxation on assessment collections"
);

// Sanity check identity candidates anti-spoof still active
const fakeCandidates = getTeacherIdentityCandidates({ ...regularSubjectTeacherUser, displayName: "Wali Kelas VII" });
assert(!isAssignedHomeroomClass(class7Aktif, fakeCandidates), "Display name spoofing without matching ID still REJECTED");
assert(isClassInActiveAcademicYear(class7Aktif, activeYear) === true, "Active year check remains operational");

console.log("\n======================================================================");
console.log(`TOTAL TESTS: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
console.log("======================================================================\n");

if (failed > 0) {
  process.exit(1);
}
