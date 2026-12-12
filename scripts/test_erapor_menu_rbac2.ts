import {
  isClassInActiveAcademicYear,
  isAssignedHomeroomClass,
  getTeacherIdentityCandidates,
  homeroomService
} from "../src/services/homeroom.service";
import { Class, AcademicYear, UserProfile } from "../src/types";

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

console.log("\n=======================================================");
console.log("TEST SUITE: SIMAK — E-RAPOR MENU RBAC-2 AUDIT & VERIF");
console.log("=======================================================\n");

// Mock Data
const activeYear: AcademicYear = {
  id: "ay_2025_2026",
  year: "2025/2026",
  name: "2025/2026",
  isActive: true,
  createdAt: "2025-07-01",
  updatedAt: "2025-07-01"
} as AcademicYear;

const pastYear: AcademicYear = {
  id: "ay_2024_2025",
  year: "2024/2025",
  name: "2024/2025",
  isActive: false,
  createdAt: "2024-07-01",
  updatedAt: "2024-07-01"
} as AcademicYear;

const class7A: Class = {
  id: "cls_7a",
  classId: "cls_7a",
  code: "7A",
  name: "7A",
  gradeLevel: "VII",
  capacity: 30,
  homeroomTeacherId: "tch_ustadz_ahmad",
  homeroomTeacherName: "Ustadz Ahmad, S.Pd.",
  waliKelasId: "tch_ustadz_ahmad",
  academicYear: "2025/2026",
  academicYearId: "ay_2025_2026",
  status: "Aktif",
  createdAt: "2025-07-01",
  isDeleted: false
};

const class8B: Class = {
  id: "cls_8b",
  classId: "cls_8b",
  code: "8B",
  name: "8B",
  gradeLevel: "VIII",
  capacity: 30,
  homeroomTeacherId: "tch_ustadzah_fatimah",
  homeroomTeacherName: "Ustadzah Fatimah, M.Pd.",
  waliKelasId: "tch_ustadzah_fatimah",
  academicYear: "2025/2026",
  academicYearId: "ay_2025_2026",
  status: "Aktif",
  createdAt: "2025-07-01",
  isDeleted: false
};

const classPastYear: Class = {
  id: "cls_past_7a",
  classId: "cls_past_7a",
  code: "7A (Lama)",
  name: "7A Lama",
  gradeLevel: "VII",
  capacity: 30,
  homeroomTeacherId: "tch_ustadz_ahmad",
  homeroomTeacherName: "Ustadz Ahmad, S.Pd.",
  waliKelasId: "tch_ustadz_ahmad",
  academicYear: "2024/2025",
  academicYearId: "ay_2024_2025",
  status: "Aktif",
  createdAt: "2024-07-01",
  isDeleted: false
};

const classDeleted: Class = {
  id: "cls_deleted_9a",
  classId: "cls_deleted_9a",
  code: "9A",
  name: "9A",
  gradeLevel: "IX",
  capacity: 30,
  homeroomTeacherId: "tch_ustadz_ahmad",
  homeroomTeacherName: "Ustadz Ahmad, S.Pd.",
  waliKelasId: "tch_ustadz_ahmad",
  academicYear: "2025/2026",
  academicYearId: "ay_2025_2026",
  status: "Aktif",
  createdAt: "2025-07-01",
  isDeleted: true
};

const classNonaktif: Class = {
  id: "cls_nonaktif_9b",
  classId: "cls_nonaktif_9b",
  code: "9B",
  name: "9B",
  gradeLevel: "IX",
  capacity: 30,
  homeroomTeacherId: "tch_ustadz_ahmad",
  homeroomTeacherName: "Ustadz Ahmad, S.Pd.",
  waliKelasId: "tch_ustadz_ahmad",
  academicYear: "2025/2026",
  academicYearId: "ay_2025_2026",
  status: "Nonaktif",
  createdAt: "2025-07-01",
  isDeleted: false
};

// Users
const ustadzAhmadUser: UserProfile = {
  uid: "usr_ahmad_123",
  userId: "usr_ahmad_123",
  email: "ahmad@alkarim.sch.id",
  displayName: "Ustadz Ahmad, S.Pd.",
  role: "guru",
  roles: ["guru"],
  teacherId: "tch_ustadz_ahmad",
  teacherName: "Ustadz Ahmad, S.Pd.",
  createdAt: "2025-07-01"
};

const guruBiasaUser: UserProfile = {
  uid: "usr_budi_456",
  userId: "usr_budi_456",
  email: "budi@alkarim.sch.id",
  displayName: "Ustadz Budi, S.Pd.",
  role: "guru",
  roles: ["guru"],
  teacherId: "tch_ustadz_budi",
  teacherName: "Ustadz Budi, S.Pd.",
  createdAt: "2025-07-01"
};

const adminUser: UserProfile = {
  uid: "usr_admin_001",
  userId: "usr_admin_001",
  email: "admin@alkarim.sch.id",
  displayName: "Admin Sekolah",
  role: "admin",
  roles: ["admin"],
  createdAt: "2025-07-01"
};

const multiRoleUser: UserProfile = {
  uid: "usr_multi_789",
  userId: "usr_multi_789",
  email: "multirole@alkarim.sch.id",
  displayName: "Ustadz Zaid, M.Pd.",
  role: "guru",
  roles: ["admin", "guru"],
  teacherId: "tch_ustadz_zaid",
  teacherName: "Ustadz Zaid, M.Pd.",
  createdAt: "2025-07-01"
};

const allClasses = [class7A, class8B, classPastYear, classDeleted, classNonaktif];

console.log("Test Group 1: Academic Year & Assignment Validity");
assert(isClassInActiveAcademicYear(class7A, activeYear) === true, "class7A matches active academic year 2025/2026");
assert(isClassInActiveAcademicYear(classPastYear, activeYear) === false, "classPastYear (2024/2025) does NOT match active year 2025/2026");

console.log("\nTest Group 2: Identity Candidate Extraction & Anti-Name Matching");
const ahmadCandidates = getTeacherIdentityCandidates(ustadzAhmadUser);
assert(ahmadCandidates.has("tch_ustadz_ahmad"), "Ahmad candidates includes teacherId 'tch_ustadz_ahmad'");
assert(ahmadCandidates.has("usr_ahmad_123"), "Ahmad candidates includes uid 'usr_ahmad_123'");

// Test name spoofing: a user named "Ustadz Ahmad, S.Pd." but with different teacherId
const impostorUser: UserProfile = {
  uid: "usr_impostor_999",
  email: "impostor@alkarim.sch.id",
  displayName: "Ustadz Ahmad, S.Pd.",
  role: "guru",
  roles: ["guru"],
  teacherId: "tch_impostor_999",
  teacherName: "Ustadz Ahmad, S.Pd.",
  createdAt: "2025-07-01"
};
const impostorCandidates = getTeacherIdentityCandidates(impostorUser);
assert(!isAssignedHomeroomClass(class7A, impostorCandidates), "Impostor with same display name but different teacherId is REJECTED");

console.log("\nTest Group 3: Homeroom Class Filtering & Scoping");
const ahmadAssigned = homeroomService.filterAssignedClassesSync(ustadzAhmadUser, allClasses, activeYear);
assert(ahmadAssigned.length === 1, "Ustadz Ahmad gets exactly 1 assigned class");
assert(ahmadAssigned[0].id === "cls_7a", "Ustadz Ahmad assigned class is class7A ('7A')");
assert(!ahmadAssigned.some(c => c.id === "cls_8b"), "Ustadz Ahmad does NOT get access to class8B");
assert(!ahmadAssigned.some(c => c.id === "cls_past_7a"), "Ustadz Ahmad past-year assignment is excluded");
assert(!ahmadAssigned.some(c => c.id === "cls_deleted_9a"), "Soft-deleted class is excluded");
assert(!ahmadAssigned.some(c => c.id === "cls_nonaktif_9b"), "Nonaktif class is excluded");

const budiAssigned = homeroomService.filterAssignedClassesSync(guruBiasaUser, allClasses, activeYear);
assert(budiAssigned.length === 0, "Guru biasa (Ustadz Budi) has 0 assigned homeroom classes");

console.log("\nTest Group 4: MainLayout Modul e-Rapor Menu Visibility Simulation");
// Simulation of MainLayout's allowedMenuItems filter
const menuItems = [
  { name: "Biodata & Cover Rapor", path: "/e-rapor/student-biodata", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"] },
  { name: "Input Nilai Mapel", path: "/e-rapor/input", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"] },
  { name: "Wali Kelas & Verifikasi", path: "/e-rapor/wali-kelas", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"] },
  { name: "Leger Nilai", path: "/e-rapor/leger", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"] },
  { name: "Rapor Tengah Semester", path: "/rapor-tengah-semester", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"] },
  { name: "Executive Dashboard", path: "/e-rapor/dashboard", roles: ["admin", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator", "ketua yayasan"] },
  { name: "Pengaturan Bobot", path: "/e-rapor/settings", roles: ["admin", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"] },
];

function filterMenuForUser(user: UserProfile, activeRoleVal: string, isHomeroom: boolean) {
  const activeMappedRoles = [activeRoleVal.toLowerCase()];
  return menuItems.filter(item => {
    const isHomeroomExclusiveItem =
      item.path === "/e-rapor/student-biodata" ||
      item.path === "/e-rapor/wali-kelas" ||
      item.path === "/rapor-tengah-semester";

    if (isHomeroomExclusiveItem) {
      const hasPrivilegedAccess = activeMappedRoles.some(r =>
        ["admin", "operator", "kepala sekolah", "wakil kepala sekolah", "pimpinan", "ketua yayasan"].includes(r)
      );
      if (!hasPrivilegedAccess && activeMappedRoles.includes("guru")) {
        if (!isHomeroom) {
          return false;
        }
      }
    }

    return item.roles.some(r => activeMappedRoles.includes(r));
  });
}

// 4A: Category A — Guru ditugasi sebagai Wali Kelas
const ahmadMenu = filterMenuForUser(ustadzAhmadUser, "guru", true);
const ahmadMenuNames = ahmadMenu.map(m => m.name);
assert(ahmadMenuNames.includes("Biodata & Cover Rapor"), "Wali Kelas sees 'Biodata & Cover Rapor'");
assert(ahmadMenuNames.includes("Input Nilai Mapel"), "Wali Kelas sees 'Input Nilai Mapel'");
assert(ahmadMenuNames.includes("Wali Kelas & Verifikasi"), "Wali Kelas sees 'Wali Kelas & Verifikasi'");
assert(ahmadMenuNames.includes("Leger Nilai"), "Wali Kelas sees 'Leger Nilai'");
assert(ahmadMenuNames.includes("Rapor Tengah Semester"), "Wali Kelas sees 'Rapor Tengah Semester'");
assert(!ahmadMenuNames.includes("Executive Dashboard"), "Wali Kelas does NOT see 'Executive Dashboard'");
assert(!ahmadMenuNames.includes("Pengaturan Bobot"), "Wali Kelas does NOT see 'Pengaturan Bobot'");

// 4B: Category B — Guru TIDAK ditugasi sebagai Wali Kelas
const budiMenu = filterMenuForUser(guruBiasaUser, "guru", false);
const budiMenuNames = budiMenu.map(m => m.name);
assert(!budiMenuNames.includes("Biodata & Cover Rapor"), "Non-Wali Kelas HIDES 'Biodata & Cover Rapor'");
assert(budiMenuNames.includes("Input Nilai Mapel"), "Non-Wali Kelas SEES 'Input Nilai Mapel'");
assert(!budiMenuNames.includes("Wali Kelas & Verifikasi"), "Non-Wali Kelas HIDES 'Wali Kelas & Verifikasi'");
assert(budiMenuNames.includes("Leger Nilai"), "Non-Wali Kelas SEES 'Leger Nilai'");
assert(!budiMenuNames.includes("Rapor Tengah Semester"), "Non-Wali Kelas HIDES 'Rapor Tengah Semester'");
assert(!budiMenuNames.includes("Executive Dashboard"), "Non-Wali Kelas HIDES 'Executive Dashboard'");
assert(!budiMenuNames.includes("Pengaturan Bobot"), "Non-Wali Kelas HIDES 'Pengaturan Bobot'");
assert(budiMenu.length === 2, "Non-Wali Kelas has exactly 2 e-Rapor menu items (Input Nilai Mapel & Leger Nilai)");

// 4C: Admin role
const adminMenu = filterMenuForUser(adminUser, "admin", false);
const adminMenuNames = adminMenu.map(m => m.name);
assert(adminMenuNames.includes("Biodata & Cover Rapor"), "Admin sees 'Biodata & Cover Rapor'");
assert(adminMenuNames.includes("Input Nilai Mapel"), "Admin sees 'Input Nilai Mapel'");
assert(adminMenuNames.includes("Wali Kelas & Verifikasi"), "Admin sees 'Wali Kelas & Verifikasi'");
assert(adminMenuNames.includes("Leger Nilai"), "Admin sees 'Leger Nilai'");
assert(adminMenuNames.includes("Rapor Tengah Semester"), "Admin sees 'Rapor Tengah Semester'");
assert(adminMenuNames.includes("Executive Dashboard"), "Admin sees 'Executive Dashboard'");
assert(adminMenuNames.includes("Pengaturan Bobot"), "Admin sees 'Pengaturan Bobot'");

// 4D: Multi-role user
const multiRoleAdminMenu = filterMenuForUser(multiRoleUser, "admin", false);
assert(multiRoleAdminMenu.length === 7, "Multi-role user in Admin workspace sees all 7 menus");

const multiRoleGuruMenu = filterMenuForUser(multiRoleUser, "guru", false);
assert(multiRoleGuruMenu.length === 2, "Multi-role user in Guru workspace without homeroom assignment sees only 2 menus");

console.log("\n=======================================================");
console.log(`TOTAL TESTS: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
console.log("=======================================================\n");

if (failed > 0) {
  process.exit(1);
}
