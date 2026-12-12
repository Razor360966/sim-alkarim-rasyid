/**
 * Verification Suite: Audit & Fix Akses Input Nilai Guru Mapel dan Wali Kelas
 *
 * Covers all 12 Section G verification scenarios + systemic fixes:
 * 1. Mahfudziah (Wali Kelas VII benchmark): menu, scope, rules access
 * 2. Fitria Radiana (Wali Kelas VIII): mixed-case/multi-role normalization, teaching vs homeroom separation
 * 3. Alpenda Yuda Utama (Wali Kelas IX): alternate teacherId/docId candidate matching & WALI_KELAS variant
 * 4. Guru Mapel Umum ("Guru Mapel" / "guru_mapel"): menu visible, no homeroom menus, Rapor Umum rules
 * 5. Guru Mapel Pondok ("Guru Pondok" / "Guru Tahfidz" / "Guru Kepesantrenan"): scheme + assessment rules
 * 6. Multi-role Musrif/Guru Halaqoh + Guru Mapel: Input Nilai stays accessible even in Musrif/Halaqoh workspace
 * 7. Pure Musrif & Pure Guru Halaqoh: MUST NOT see Input Nilai or Wali Kelas menus
 * 8. Year + Semester active period matching & inactive class filtering
 * 9. Case-insensitive storedActiveRole & whitespace-trimmed IDs
 * 10. Missing / Stale active_teacher_assignments pointer mismatch detection
 * 11. Semester 2 schedules-only gating, Nonaktif rejection, & locked class write protection
 * 12. Cross-class/cross-subject isolation & deterministic firestore.rules mirror validation
 */

import fs from "node:fs";
import path from "node:path";
import { UserProfile, Class, ActiveTeacherAssignmentPointer, TeacherAssignment, Schedule } from "../src/types";
import {
  getMappedMenuRoles,
  isPrivilegedRaporRole,
  isSubjectTeachingRoleName,
  hasSubjectTeachingRole,
  resolveAllowedSidebarMenuItems,
  resolveTeacherInputClassIds,
  findTeacherAssignmentPointerMismatches,
  SidebarMenuItemBase
} from "../src/utils/raporAccess";
import { getPrimaryRole, isUserStatusActive } from "../src/services/user.service";
import { getTeacherIdentityCandidates } from "../src/services/homeroom.service";
import { verifyAuthenticatedSession, VerifySessionDeps } from "../src/contexts/AuthContext";
import { buildAssignmentDocId, sanitizeDocIdPart } from "../src/utils/docIdHelper";

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string) {
  if (condition) {
    console.log(`  [PASS] ${label}`);
    passed++;
  } else {
    console.error(`  [FAIL] ${label}`);
    failed++;
  }
}

// ============================================================================
// Sample Menu Definitions (mirrored from MainLayout.tsx)
// ============================================================================
const mainMenuItems: SidebarMenuItemBase[] = [
  { name: "Dashboard", path: "/", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "musrif", "operator"] },
  { name: "Biodata & Cover Rapor", path: "/e-rapor/student-biodata", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Modul e-Rapor" },
  { name: "Input Nilai Mapel", path: "/e-rapor/input", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Modul e-Rapor" },
  { name: "Ekstrakurikuler & Validasi", path: "/e-rapor/ekstrakurikuler", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Modul e-Rapor" },
  { name: "Wali Kelas & Verifikasi", path: "/e-rapor/wali-kelas", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Modul e-Rapor" },
  { name: "Monitoring Kelengkapan Nilai", path: "/e-rapor/monitoring-nilai", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Modul e-Rapor" },
  { name: "Leger Nilai", path: "/e-rapor/leger", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Modul e-Rapor" },
  { name: "Executive Dashboard", path: "/e-rapor/dashboard", roles: ["admin", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator", "ketua yayasan"], group: "Modul e-Rapor" },
  { name: "Profil Saya", path: "/profile", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Akun Saya" }
];

const musrifMenus: SidebarMenuItemBase[] = [
  { name: "Dashboard", path: "/", roles: ["musrif"] },
  { name: "Perkembangan Santri", path: "/perkembangan-santri", roles: ["musrif"], group: "Halaqah Musrif (Asrama)" },
  { name: "Profil Saya", path: "/profile", roles: ["musrif"], group: "Akun Saya" }
];

const halaqohMenus: SidebarMenuItemBase[] = [
  { name: "Dashboard", path: "/", roles: ["guru halaqoh"] },
  { name: "Jurnal Halaqah", path: "/musrif-journals?tab=jurnal", roles: ["guru halaqoh"], group: "Halaqah Al-Qur'an (Tahfidz)" },
  { name: "Profil Saya", path: "/profile", roles: ["guru halaqoh"], group: "Akun Saya" }
];

function getMenuPaths(user: UserProfile, activeRole: string | null, isHomeroom: boolean): string[] {
  return resolveAllowedSidebarMenuItems({
    menuItems: mainMenuItems,
    user,
    activeRole,
    isHomeroomTeacher: isHomeroom,
    isAssignedPetugas: false,
    kepalaSekolahMenuItems: [],
    ketuaYayasanMenuItems: [],
    musrifMenuItems: musrifMenus,
    guruHalaqohMenuItems: halaqohMenus
  }).map((m) => m.path);
}

// ============================================================================
// Deterministic Firestore Rules Mirror (matching updated /firestore.rules)
// ============================================================================
interface MockUserDoc {
  uid: string;
  userId?: string;
  email: string;
  role: string;
  roles: string[];
  status?: string;
  isDeleted?: boolean;
  teacherId?: string;
}

interface MockTeacherDoc {
  id: string;
  teacherId?: string;
  userId?: string;
  email?: string;
  isDeleted?: boolean;
}

interface MockClassDoc {
  id: string;
  homeroomTeacherId?: string;
  waliKelasId?: string;
  status?: string;
  isDeleted?: boolean;
}

interface MockPointerDoc {
  id: string;
  teacherId?: string;
  pendingTeacherId?: string;
  effectiveFrom?: string | null;
  effectiveUntil?: string | null;
  pendingEffectiveFrom?: string | null;
  pendingEffectiveUntil?: string | null;
  isActive?: boolean;
}

interface MockVerifDoc {
  id: string;
  status: "DRAFT" | "LOCKED" | "TERVERIFIKASI";
}

const mockUsers = new Map<string, MockUserDoc>();
const mockTeachers = new Map<string, MockTeacherDoc>();
const mockClasses = new Map<string, MockClassDoc>();
const mockPointers = new Map<string, MockPointerDoc>();
const mockVerifs = new Map<string, MockVerifDoc>();

const TODAY_WIB = "2026-10-15";

const GURU_ROLES_EXACT_IN_RULES = new Set([
  "guru", "Guru", "GURU",
  "guru halaqoh", "Guru Halaqoh", "GURU HALAQOH", "guru_halaqoh", "GURU_HALAQOH",
  "musrif", "Musrif", "MUSRIF",
  "wali kelas", "Wali Kelas", "WALI KELAS", "wali_kelas", "WALI_KELAS", "walikelas", "Walikelas", "WALIKELAS",
  "guru mapel", "Guru Mapel", "GURU MAPEL", "guru_mapel", "GURU_MAPEL",
  "guru pondok", "Guru Pondok", "GURU PONDOK", "guru_pondok", "GURU_PONDOK",
  "guru kepesantrenan", "Guru Kepesantrenan", "GURU KEPESANTRENAN", "guru_kepesantrenan", "GURU_KEPESANTRENAN",
  "guru tahfidz", "Guru Tahfidz", "GURU TAHFIDZ", "guru_tahfidz", "GURU_TAHFIDZ"
]);

function rulesIsUserDocActive(u: MockUserDoc): boolean {
  return u.isDeleted !== true && (u.status === undefined || u.status === "Aktif" || u.status === "aktif");
}

function rulesGetUserTeacherId(u: MockUserDoc): string {
  return typeof u.teacherId === "string" ? u.teacherId.trim() : "";
}

function rulesIsUserDocGuru(uid: string): boolean {
  const u = mockUsers.get(uid);
  if (!u || !rulesIsUserDocActive(u)) return false;
  const r = (u.role || "").toLowerCase().trim();
  const rs = Array.isArray(u.roles) ? u.roles : [];
  if (
    [
      "guru", "guru halaqoh", "guru_halaqoh", "musrif",
      "wali kelas", "wali_kelas", "walikelas",
      "guru mapel", "guru_mapel", "guru pondok", "guru_pondok",
      "guru kepesantrenan", "guru_kepesantrenan", "guru tahfidz", "guru_tahfidz"
    ].includes(r)
  ) {
    return true;
  }
  if (rs.some((item) => GURU_ROLES_EXACT_IN_RULES.has(item))) {
    return true;
  }
  return rulesGetUserTeacherId(u) !== "" && !["siswa", "santri"].includes(r);
}

function rulesMatchesCurrentAuthTeacher(uid: string, targetTeacherId: string): boolean {
  const u = mockUsers.get(uid);
  if (!u) return false;
  const normTarget = typeof targetTeacherId === "string" ? targetTeacherId.trim() : "";
  if (!normTarget) return false;
  const tid = rulesGetUserTeacherId(u);
  const uidField = (u.userId || "").trim();
  if (normTarget === uid || (tid && normTarget === tid) || (uidField && normTarget === uidField)) {
    return true;
  }
  const t = mockTeachers.get(normTarget);
  if (!t) return false;
  if (t.userId === uid) return true;
  if (tid === "" && t.email && t.email.trim().toLowerCase() === u.email.trim().toLowerCase()) return true;
  return false;
}

function rulesIsDateWindowActive(effFrom?: string | null, effUntil?: string | null): boolean {
  const fromOk = !effFrom || effFrom.length === 0 || TODAY_WIB >= effFrom;
  const untilOk = !effUntil || effUntil.length === 0 || TODAY_WIB <= effUntil;
  return fromOk && untilOk;
}

function rulesCanReadOrWriteSubjectAssessment(
  uid: string,
  ayId: string,
  semId: string,
  subId: string,
  clsId: string,
  mode: "read" | "write"
): boolean {
  if (!rulesIsUserDocGuru(uid)) return false;
  const verifKey = `${sanitizeDocIdPart(ayId)}_${sanitizeDocIdPart(semId)}_${sanitizeDocIdPart(clsId)}`;
  if (mode === "write") {
    const v = mockVerifs.get(verifKey);
    if (v && (v.status === "LOCKED" || v.status === "TERVERIFIKASI")) {
      return false;
    }
  }
  const ptrId = buildAssignmentDocId(ayId, semId, subId, clsId);
  const ptr = mockPointers.get(ptrId);
  if (!ptr || ptr.isActive === false) return false;
  const primaryOk =
    Boolean(ptr.teacherId) &&
    rulesMatchesCurrentAuthTeacher(uid, ptr.teacherId!) &&
    rulesIsDateWindowActive(ptr.effectiveFrom, ptr.effectiveUntil);
  const pendingOk =
    Boolean(ptr.pendingTeacherId) &&
    rulesMatchesCurrentAuthTeacher(uid, ptr.pendingTeacherId!) &&
    rulesIsDateWindowActive(ptr.pendingEffectiveFrom, ptr.pendingEffectiveUntil);
  return primaryOk || pendingOk;
}

// ============================================================================
// Seed Benchmark & Target Fixtures
// ============================================================================
const mahfudziahUser: UserProfile = {
  uid: "PSo0W3cV1Lc9mpfjCk7XIG89F6F3",
  userId: "PSo0W3cV1Lc9mpfjCk7XIG89F6F3",
  email: "mahfudziah@smpalkarim.sch.id",
  displayName: "Mahfudziah",
  name: "Mahfudziah",
  role: "guru",
  roles: ["guru"],
  status: "Aktif",
  teacherId: "HbPaPMpYsAocAhDY10Vc",
  createdAt: ""
};

const fitriaUser: UserProfile = {
  uid: "R9gDB8FoxwPzNNR3V46ZgvV64F92",
  userId: "R9gDB8FoxwPzNNR3V46ZgvV64F92",
  email: "fitria@smpalkarim.sch.id",
  displayName: "Fitria Radiana",
  name: "Fitria Radiana",
  role: getPrimaryRole(["Musrif", "Wali Kelas"]),
  roles: ["Musrif", "Wali Kelas"],
  status: "Aktif",
  teacherId: "NBbHJXz5L0WirAhSxwP9",
  createdAt: ""
};

const alpendaUser: UserProfile = {
  uid: "Cny4eParT4QRwr49MObl4VnMqZn2",
  userId: "Cny4eParT4QRwr49MObl4VnMqZn2",
  email: "alpenda@smpalkarim.sch.id",
  displayName: "Alpenda Yuda Utama",
  name: "Alpenda Yuda Utama",
  role: getPrimaryRole(["WALI_KELAS"]),
  roles: ["WALI_KELAS"],
  status: "Aktif",
  teacherId: "vj3Orow3fIrOZOVZW8Pk",
  createdAt: ""
};

const guruMapelUmumUser: UserProfile = {
  uid: "uid-guru-mapel-umum",
  userId: "uid-guru-mapel-umum",
  email: "budi.mtk@smpalkarim.sch.id",
  displayName: "Budi Santoso",
  name: "Budi Santoso",
  role: getPrimaryRole(["Guru Mapel"]),
  roles: ["Guru Mapel"],
  status: "Aktif",
  teacherId: "TCH-MTK-01",
  createdAt: ""
};

const guruPondokUser: UserProfile = {
  uid: "uid-guru-pondok",
  userId: "uid-guru-pondok",
  email: "ust.pondok@smpalkarim.sch.id",
  displayName: "Ustadz Hasan",
  name: "Ustadz Hasan",
  role: getPrimaryRole(["Guru Pondok"]),
  roles: ["Guru Pondok"],
  status: "Aktif",
  teacherId: "TCH-PND-01",
  createdAt: ""
};

const multiRoleMusrifMapelUser: UserProfile = {
  uid: "uid-musrif-mapel",
  userId: "uid-musrif-mapel",
  email: "musrif.mapel@smpalkarim.sch.id",
  displayName: "Ustadz Salman",
  name: "Ustadz Salman",
  role: getPrimaryRole(["Musrif", "Guru Mapel"]),
  roles: ["Musrif", "Guru Mapel"],
  status: "Aktif",
  teacherId: "TCH-MSF-MP",
  createdAt: ""
};

const pureMusrifUser: UserProfile = {
  uid: "uid-pure-musrif",
  userId: "uid-pure-musrif",
  email: "pure.musrif@smpalkarim.sch.id",
  displayName: "Musrif Murni",
  name: "Musrif Murni",
  role: "musrif",
  roles: ["musrif"],
  status: "Aktif",
  createdAt: ""
};

const pureHalaqohUser: UserProfile = {
  uid: "uid-pure-halaqoh",
  userId: "uid-pure-halaqoh",
  email: "pure.halaqoh@smpalkarim.sch.id",
  displayName: "Halaqoh Murni",
  name: "Halaqoh Murni",
  role: "guru halaqoh",
  roles: ["guru halaqoh"],
  status: "Aktif",
  createdAt: ""
};

mockUsers.set(mahfudziahUser.uid, { uid: mahfudziahUser.uid, email: mahfudziahUser.email!, role: "guru", roles: ["guru"], status: "Aktif", teacherId: mahfudziahUser.teacherId });
mockUsers.set(fitriaUser.uid, { uid: fitriaUser.uid, email: fitriaUser.email!, role: "Wali Kelas", roles: ["Musrif", "Wali Kelas"], status: "Aktif", teacherId: fitriaUser.teacherId });
mockUsers.set(alpendaUser.uid, { uid: alpendaUser.uid, email: alpendaUser.email!, role: "WALI_KELAS", roles: ["WALI_KELAS"], status: "Aktif", teacherId: alpendaUser.teacherId });
mockUsers.set(guruMapelUmumUser.uid, { uid: guruMapelUmumUser.uid, email: guruMapelUmumUser.email!, role: "Guru Mapel", roles: ["Guru Mapel"], status: "Aktif", teacherId: guruMapelUmumUser.teacherId });
mockUsers.set(guruPondokUser.uid, { uid: guruPondokUser.uid, email: guruPondokUser.email!, role: "Guru Pondok", roles: ["Guru Pondok"], status: "Aktif", teacherId: guruPondokUser.teacherId });
mockUsers.set(multiRoleMusrifMapelUser.uid, { uid: multiRoleMusrifMapelUser.uid, email: multiRoleMusrifMapelUser.email!, role: "guru mapel", roles: ["Musrif", "Guru Mapel"], status: "Aktif", teacherId: multiRoleMusrifMapelUser.teacherId });
mockUsers.set(pureMusrifUser.uid, { uid: pureMusrifUser.uid, email: pureMusrifUser.email!, role: "musrif", roles: ["musrif"], status: "Aktif" });
mockUsers.set("uid-nonaktif", { uid: "uid-nonaktif", email: "nonaktif@smpalkarim.sch.id", role: "Guru Mapel", roles: ["Guru Mapel"], status: "Nonaktif", teacherId: "TCH-MTK-01" });

mockClasses.set("ZrW8COdBYOez3TGOf6Ze", { id: "ZrW8COdBYOez3TGOf6Ze", homeroomTeacherId: "HbPaPMpYsAocAhDY10Vc", status: "Aktif" });
mockClasses.set("CLS-8", { id: "CLS-8", homeroomTeacherId: "NBbHJXz5L0WirAhSxwP9", status: "Aktif" });
mockClasses.set("CLS-9", { id: "CLS-9", waliKelasId: "vj3Orow3fIrOZOVZW8Pk", status: "Aktif" });

mockPointers.set(buildAssignmentDocId("AY-2627", "SEM-1", "SUB-BINA", "ZrW8COdBYOez3TGOf6Ze"), {
  id: buildAssignmentDocId("AY-2627", "SEM-1", "SUB-BINA", "ZrW8COdBYOez3TGOf6Ze"),
  teacherId: "HbPaPMpYsAocAhDY10Vc",
  isActive: true
});
mockPointers.set(buildAssignmentDocId("AY-2627", "SEM-1", "SUB-IPA", "CLS-8"), {
  id: buildAssignmentDocId("AY-2627", "SEM-1", "SUB-IPA", "CLS-8"),
  teacherId: " NBbHJXz5L0WirAhSxwP9 ", // Intentional whitespace to verify trimming!
  isActive: true
});
mockPointers.set(buildAssignmentDocId("AY-2627", "SEM-1", "SUB-PKN", "CLS-9"), {
  id: buildAssignmentDocId("AY-2627", "SEM-1", "SUB-PKN", "CLS-9"),
  teacherId: "vj3Orow3fIrOZOVZW8Pk",
  isActive: true
});
mockPointers.set(buildAssignmentDocId("AY-2627", "SEM-1", "SUB-MTK", "ZrW8COdBYOez3TGOf6Ze"), {
  id: buildAssignmentDocId("AY-2627", "SEM-1", "SUB-MTK", "ZrW8COdBYOez3TGOf6Ze"),
  teacherId: "TCH-MTK-01",
  isActive: true
});
mockPointers.set(buildAssignmentDocId("AY-2627", "SEM-1", "SUB-FIQIH", "CLS-8"), {
  id: buildAssignmentDocId("AY-2627", "SEM-1", "SUB-FIQIH", "CLS-8"),
  teacherId: "TCH-PND-01",
  isActive: true
});

// ============================================================================
// Execute Verification Scenarios
// ============================================================================
async function main() {
  console.log("=== Verification Suite: Input Nilai Guru Mapel & Wali Kelas ===\n");

  // 1. Mahfudziah benchmark
  console.log("1. Benchmark Mahfudziah (Wali Kelas VII):");
  const mahfudziahMenus = getMenuPaths(mahfudziahUser, "guru", true);
  assert(mahfudziahMenus.includes("/e-rapor/input"), "Mahfudziah melihat menu '/e-rapor/input'");
  assert(mahfudziahMenus.includes("/e-rapor/wali-kelas"), "Mahfudziah melihat menu '/e-rapor/wali-kelas'");
  assert(
    rulesCanReadOrWriteSubjectAssessment(mahfudziahUser.uid, "AY-2627", "SEM-1", "SUB-BINA", "ZrW8COdBYOez3TGOf6Ze", "write"),
    "Mahfudziah dapat baca & simpan nilai mapel ampuannya di kelas VII"
  );

  // 2. Fitria Radiana (Wali Kelas VIII) with multi-role ["Musrif", "Wali Kelas"]
  console.log("\n2. Fitria Radiana (Wali Kelas VIII + mixed-case multi-role):");
  assert(
    fitriaUser.role === "wali kelas",
    `getPrimaryRole(['Musrif', 'Wali Kelas']) memprioritaskan 'wali kelas' (actual: '${fitriaUser.role}')`
  );
  const fitriaMenus = getMenuPaths(fitriaUser, fitriaUser.role, true);
  assert(fitriaMenus.includes("/e-rapor/input"), "Fitria dengan role 'wali kelas' melihat menu '/e-rapor/input'");
  assert(fitriaMenus.includes("/e-rapor/wali-kelas"), "Fitria melihat menu '/e-rapor/wali-kelas'");
  assert(
    rulesCanReadOrWriteSubjectAssessment(fitriaUser.uid, "AY-2627", "SEM-1", "SUB-IPA", "CLS-8", "write"),
    "Fitria diizinkan membaca/menulis nilai IPA CLS-8 meski teacherId pointer punya spasi pinggir"
  );

  // 3. Alpenda Yuda Utama (Wali Kelas IX) with WALI_KELAS & extra teacher code candidate
  console.log("\n3. Alpenda Yuda Utama (Wali Kelas IX + WALI_KELAS & extra candidates):");
  assert(
    getMappedMenuRoles(alpendaUser.role).includes("guru"),
    "Role 'wali_kelas' / 'WALI_KELAS' terpetakan ke ['guru']"
  );
  const alpendaMenus = getMenuPaths(alpendaUser, alpendaUser.role, true);
  assert(alpendaMenus.includes("/e-rapor/input"), "Alpenda dengan role 'wali_kelas' melihat menu '/e-rapor/input'");
  const alpendaCandidates = getTeacherIdentityCandidates(alpendaUser, alpendaUser.teacherId, ["KODE-ALP-09"]);
  assert(
    alpendaCandidates.has("vj3Orow3fIrOZOVZW8Pk") && alpendaCandidates.has("KODE-ALP-09"),
    "getTeacherIdentityCandidates mengumpulkan docId, teacherId, uid, dan extraCandidateIds"
  );
  assert(
    rulesCanReadOrWriteSubjectAssessment(alpendaUser.uid, "AY-2627", "SEM-1", "SUB-PKN", "CLS-9", "write"),
    "Alpenda dengan roles ['WALI_KELAS'] lulus isUserDocGuru & diizinkan tulis PKN CLS-9"
  );

  // 4. Guru Mapel Umum
  console.log("\n4. Guru Mapel Umum ('Guru Mapel' / 'guru_mapel' / 'guru tahfidz'):");
  assert(
    ["Guru Mapel", "guru_mapel", "Guru Pondok", "guru_pondok", "Guru Kepesantrenan", "Guru Tahfidz"]
      .every((r) => isSubjectTeachingRoleName(r) && getMappedMenuRoles(r).includes("guru") && !isPrivilegedRaporRole({ ...guruMapelUmumUser, role: r, roles: [r] })),
    "Seluruh varian peran Guru Mapel/Pondok/Kepesantrenan/Tahfidz terpetakan ke 'guru' non-privileged"
  );
  const umumMenus = getMenuPaths(guruMapelUmumUser, "Guru Mapel", false);
  assert(umumMenus.includes("/e-rapor/input"), "Guru Mapel Umum melihat menu '/e-rapor/input'");
  assert(!umumMenus.includes("/e-rapor/wali-kelas"), "Guru Mapel biasa (non-wali kelas) TIDAK melihat '/e-rapor/wali-kelas'");
  assert(
    rulesCanReadOrWriteSubjectAssessment(guruMapelUmumUser.uid, "AY-2627", "SEM-1", "SUB-MTK", "ZrW8COdBYOez3TGOf6Ze", "write"),
    "Guru Mapel Umum diizinkan simpan nilai MTK kelas ampuannya"
  );

  // 5. Guru Mapel Pondok
  console.log("\n5. Guru Mapel Pondok ('Guru Pondok'):");
  const pondokMenus = getMenuPaths(guruPondokUser, "Guru Pondok", false);
  assert(pondokMenus.includes("/e-rapor/input"), "Guru Mapel Pondok melihat menu '/e-rapor/input'");
  assert(
    rulesCanReadOrWriteSubjectAssessment(guruPondokUser.uid, "AY-2627", "SEM-1", "SUB-FIQIH", "CLS-8", "write"),
    "Guru Pondok diizinkan baca/simpan skema & nilai Fiqih CLS-8"
  );

  // 6. Multi-role Musrif + Guru Mapel even when switched to activeRole = 'musrif' or 'guru halaqoh'
  console.log("\n6. Multi-role Musrif / Guru Halaqoh + Guru Mapel:");
  assert(hasSubjectTeachingRole(multiRoleMusrifMapelUser) === true, "Multi-role ['Musrif', 'Guru Mapel'] terdeteksi memiliki peran mapel");
  assert(
    multiRoleMusrifMapelUser.role === "guru mapel",
    `getPrimaryRole(['Musrif', 'Guru Mapel']) memilih 'guru mapel' sebagai peran default (actual: '${multiRoleMusrifMapelUser.role}')`
  );
  const musrifSwitchedMenus = getMenuPaths(multiRoleMusrifMapelUser, "musrif", false);
  const halaqohSwitchedMenus = getMenuPaths(multiRoleMusrifMapelUser, "guru halaqoh", false);
  assert(
    musrifSwitchedMenus.includes("/e-rapor/input"),
    "Multi-role Musrif + Guru Mapel tetap melihat '/e-rapor/input' saat workspace aktif = 'musrif'"
  );
  assert(
    halaqohSwitchedMenus.includes("/e-rapor/input"),
    "Multi-role Guru Halaqoh + Guru Mapel tetap melihat '/e-rapor/input' saat workspace aktif = 'guru halaqoh'"
  );

  // 7. Pure Musrif & Pure Guru Halaqoh MUST NOT see Input Nilai
  console.log("\n7. Pure Musrif & Pure Guru Halaqoh (tanpa peran guru mapel / wali kelas):");
  assert(hasSubjectTeachingRole(pureMusrifUser) === false, "Pure Musrif tidak memiliki subject teaching role");
  assert(hasSubjectTeachingRole(pureHalaqohUser) === false, "Pure Guru Halaqoh tidak memiliki subject teaching role");
  assert(!getMenuPaths(pureMusrifUser, "musrif", false).includes("/e-rapor/input"), "Pure Musrif TIDAK melihat '/e-rapor/input'");
  assert(!getMenuPaths(pureHalaqohUser, "guru halaqoh", false).includes("/e-rapor/input"), "Pure Guru Halaqoh TIDAK melihat '/e-rapor/input'");

  // 8. Year + Semester matching & whitespace IDs in resolveTeacherInputClassIds
  console.log("\n8. Resiliensi Whitespace IDs & Filtering Kelas Aktif:");
  const { classIds: fitriaClassIds } = resolveTeacherInputClassIds({
    academicYearId: " AY-2627 ",
    semesterId: " SEM-1 ",
    candidateTeacherIds: new Set(["NBbHJXz5L0WirAhSxwP9"]),
    periodPointers: [
      {
        id: buildAssignmentDocId("AY-2627", "SEM-1", "SUB-IPA", "CLS-8"),
        assignmentId: buildAssignmentDocId("AY-2627", "SEM-1", "SUB-IPA", "CLS-8"),
        academicYearId: "AY-2627 ",
        semesterId: "SEM-1",
        subjectId: "SUB-IPA ",
        classId: " CLS-8 ",
        teacherId: " NBbHJXz5L0WirAhSxwP9 ",
        teacherName: "Fitria",
        effectiveFrom: null,
        effectiveUntil: null,
        isActive: true,
        updatedAt: ""
      }
    ],
    periodAssignments: [],
    schedules: [],
    todayStr: TODAY_WIB
  });
  assert(fitriaClassIds.has("CLS-8") && fitriaClassIds.size === 1, "resolveTeacherInputClassIds menangani whitespace pada academicYearId/subjectId/classId/teacherId");

  // Simulate loadMasters year-matched semester selection logic
  const years = [{ id: "AY-2526", isActive: false }, { id: "AY-2627", isActive: true }];
  const sems = [
    { id: "SEM-OLD", academicYearId: "AY-2526", isActive: true },
    { id: "SEM-1", academicYearId: "AY-2627", isActive: true }
  ];
  const activeYr = years.find((y) => y.isActive) || years[0];
  const semsForActiveYr = activeYr ? sems.filter((s) => !s.academicYearId || s.academicYearId === activeYr.id) : sems;
  const activeSem = semsForActiveYr.find((s) => s.isActive) || semsForActiveYr[0] || sems.find((s) => s.isActive) || sems[0];
  assert(activeYr.id === "AY-2627" && activeSem.id === "SEM-1", "Auto-seleksi semester memfilter berdasarkan tahun ajaran aktif (bukan mengambil SEM-OLD dari tahun lama)");

  // 9. Case-insensitive storedActiveRole in verifyAuthenticatedSession
  console.log("\n9. Case-insensitive storedActiveRole & Auth Bootstrap Guard:");
  let rejectedUnlinked = false;
  const baseDeps = (storedRole: string | null): VerifySessionDeps => ({
    syncUserOnLogin: async () => ({
      id: fitriaUser.uid,
      userId: fitriaUser.uid,
      email: fitriaUser.email,
      name: fitriaUser.name,
      role: "wali kelas",
      roles: ["Musrif", "Wali Kelas"],
      status: "Aktif",
      teacherId: fitriaUser.teacherId
    }),
    buildProfile: async (u) => ({ ...fitriaUser, uid: u.userId, userId: u.userId, role: u.role, roles: u.roles }),
    logLogin: async () => {},
    logoutAuth: async () => { rejectedUnlinked = true; },
    clearQueryCache: async () => {},
    getStoredActiveRole: () => storedRole,
    toast: () => {}
  });
  const fitriaSession = await verifyAuthenticatedSession({ uid: fitriaUser.uid, email: fitriaUser.email }, baseDeps("wali kelas"));
  assert(
    fitriaSession.outcome === "authenticated" && fitriaSession.user.role === "Wali Kelas",
    "verifyAuthenticatedSession mencocokkan storedActiveRole secara case-insensitive"
  );

  // Unlinked exact 'Guru' still rejected
  const unlinkedRes = await verifyAuthenticatedSession(
    { uid: "uid-unlinked", email: "unlinked@smpalkarim.sch.id" },
    {
      ...baseDeps(null),
      syncUserOnLogin: async () => ({
        id: "uid-unlinked",
        userId: "uid-unlinked",
        email: "unlinked@smpalkarim.sch.id",
        name: "Unlinked",
        role: "guru",
        roles: ["Guru"],
        status: "Aktif",
        teacherId: null
      })
    }
  );
  assert(unlinkedRes.outcome === "rejected" && rejectedUnlinked, "Akun Guru tanpa teacherId tetap ditolak pada bootstrap autentikasi");

  // 10. Stale / Missing active_teacher_assignments pointer mismatch detection
  console.log("\n10. Deteksi Pointer Stale / Hilang (findTeacherAssignmentPointerMismatches):");
  const missingPtrMismatches = findTeacherAssignmentPointerMismatches({
    academicYearId: "AY-2627",
    semesterId: "SEM-1",
    candidateTeacherIds: new Set(["TCH-NEW"]),
    periodPointers: [
      {
        id: buildAssignmentDocId("AY-2627", "SEM-1", "SUB-IPA", "CLS-7"),
        assignmentId: "OLD-ASSIGN",
        academicYearId: "AY-2627",
        semesterId: "SEM-1",
        subjectId: "SUB-IPA",
        classId: "CLS-7",
        teacherId: "TCH-OLD",
        teacherName: "Guru Lama",
        effectiveFrom: null,
        effectiveUntil: null,
        isActive: true,
        updatedAt: ""
      }
    ],
    periodAssignments: [
      {
        id: buildAssignmentDocId("AY-2627", "SEM-1", "SUB-IPA", "CLS-7") + "_2026-10-01",
        academicYearId: "AY-2627",
        semesterId: "SEM-1",
        subjectId: "SUB-IPA",
        classId: "CLS-7",
        teacherId: "TCH-NEW",
        teacherName: "Guru Baru",
        effectiveFrom: "2026-10-01",
        isActive: true,
        createdAt: "",
        updatedAt: ""
      } as TeacherAssignment,
      {
        id: "AUTO-DOC-ID-NO-POINTER",
        academicYearId: "AY-2627",
        semesterId: "SEM-1",
        subjectId: "SUB-BIN",
        classId: "CLS-9",
        teacherId: "TCH-NEW",
        teacherName: "Guru Baru",
        isActive: true,
        createdAt: "",
        updatedAt: ""
      } as TeacherAssignment
    ],
    todayStr: TODAY_WIB
  });
  assert(
    missingPtrMismatches.some((m) => m.subjectId === "SUB-IPA" && m.reason === "stale_pointer") &&
      missingPtrMismatches.some((m) => m.subjectId === "SUB-BIN" && m.reason === "missing_pointer"),
    "findTeacherAssignmentPointerMismatches mendeteksi stale_pointer dan missing_pointer non-base doc"
  );

  // 11. Semester 2 gating, Nonaktif user, & Class Verification LOCKED protection
  console.log("\n11. Proteksi Semester 2 Kosong, Status Nonaktif, & Kelas Terkunci:");
  const { classIds: s2Classes } = resolveTeacherInputClassIds({
    academicYearId: "AY-2627",
    semesterId: "SEM-2",
    candidateTeacherIds: new Set(["NBbHJXz5L0WirAhSxwP9"]),
    periodPointers: [],
    periodAssignments: [],
    schedules: [{ id: "SCH-1", classId: "CLS-8", subjectId: "SUB-IPA", teacherId: "NBbHJXz5L0WirAhSxwP9" } as Schedule],
    todayStr: TODAY_WIB
  });
  assert(s2Classes.size === 0, "Semester 2 tanpa active assignments tidak memunculkan kelas hanya dari jadwal");
  assert(isUserStatusActive({ status: "Nonaktif" }) === false, "Status Nonaktif ditolak oleh isUserStatusActive");
  assert(
    rulesCanReadOrWriteSubjectAssessment("uid-nonaktif", "AY-2627", "SEM-1", "SUB-MTK", "ZrW8COdBYOez3TGOf6Ze", "read") === false,
    "Rules mirror menolak akun status Nonaktif"
  );
  mockVerifs.set("AY-2627_SEM-1_ZrW8COdBYOez3TGOf6Ze", { id: "AY-2627_SEM-1_ZrW8COdBYOez3TGOf6Ze", status: "LOCKED" });
  assert(
    rulesCanReadOrWriteSubjectAssessment(mahfudziahUser.uid, "AY-2627", "SEM-1", "SUB-BINA", "ZrW8COdBYOez3TGOf6Ze", "write") === false,
    "Rules mirror menolak tulis nilai ketika kelas berstatus LOCKED"
  );
  assert(
    rulesCanReadOrWriteSubjectAssessment(mahfudziahUser.uid, "AY-2627", "SEM-1", "SUB-BINA", "ZrW8COdBYOez3TGOf6Ze", "read") === true,
    "Rules mirror tetap mengizinkan baca nilai meskipun kelas berstatus LOCKED"
  );

  // 12. Cross-class/subject isolation & Static security rules invariants
  console.log("\n12. Isolasi Antar-Kelas/Mapel & Integritas Keamanan firestore.rules:");
  assert(
    rulesCanReadOrWriteSubjectAssessment(guruMapelUmumUser.uid, "AY-2627", "SEM-1", "SUB-MTK", "CLS-8", "read") === false &&
      rulesCanReadOrWriteSubjectAssessment(guruMapelUmumUser.uid, "AY-2627", "SEM-1", "SUB-BINA", "ZrW8COdBYOez3TGOf6Ze", "read") === false,
    "Guru Mapel Umum ditolak membaca kelas/mapel yang bukan penugasannya"
  );

  const rulesSrc = fs.readFileSync(path.resolve("firestore.rules"), "utf8");
  assert(!rulesSrc.includes("allow read, write: if request.auth != null"), "Tidak ada aturan permisif global request.auth != null");
  assert(rulesSrc.includes("'GURU MAPEL'") && rulesSrc.includes("'WALI KELAS'") && rulesSrc.includes("'GURU PONDOK'"), "firestore.rules mencakup varian peran huruf kapital GURU MAPEL / WALI KELAS / GURU PONDOK");

  console.log("\n========================================================");
  console.log(`TOTAL TESTS: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
  console.log("========================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
