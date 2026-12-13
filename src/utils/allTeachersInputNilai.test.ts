import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { ActiveTeacherAssignmentPointer, Class, Schedule, TeacherAssignment, UserProfile } from "../types";
import {
  getMappedMenuRoles,
  hasSubjectTeachingRole,
  isPrivilegedRaporRole,
  isSubjectTeachingRoleName,
  resolveAllowedSidebarMenuItems,
  resolveAuthorizedRaporClasses,
  resolveTeacherInputClassIds,
  type SidebarMenuItemBase
} from "./raporAccess";
import { getPrimaryRole, isUserStatusActive } from "../services/user.service";
import { getTeacherIdentityCandidates } from "../services/homeroom.service";
import { verifyAuthenticatedSession, type VerifySessionDeps } from "../contexts/AuthContext";
import { buildAssignmentDocId } from "./docIdHelper";

const sampleMenuItems: SidebarMenuItemBase[] = [
  { name: "Dashboard", path: "/", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "musrif", "operator"] },
  { name: "Biodata & Cover Rapor", path: "/e-rapor/student-biodata", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Modul e-Rapor" },
  { name: "Input Nilai Mapel", path: "/e-rapor/input", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Modul e-Rapor" },
  { name: "Wali Kelas & Verifikasi", path: "/e-rapor/wali-kelas", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Modul e-Rapor" },
  { name: "Monitoring Kelengkapan Nilai", path: "/e-rapor/monitoring-nilai", roles: ["admin", "guru", "pimpinan", "kepala sekolah", "wakil kepala sekolah", "operator"], group: "Modul e-Rapor" },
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

function getAllowedPaths(
  user: UserProfile,
  activeRole: string | null,
  isHomeroomTeacher: boolean,
  hasActiveTeachingAssignment = false
): string[] {
  return resolveAllowedSidebarMenuItems({
    menuItems: sampleMenuItems,
    user,
    activeRole,
    isHomeroomTeacher,
    hasActiveTeachingAssignment,
    isAssignedPetugas: false,
    kepalaSekolahMenuItems: [{ name: "Dashboard", path: "/", roles: ["kepala sekolah"] }],
    ketuaYayasanMenuItems: [{ name: "Dashboard", path: "/", roles: ["ketua yayasan"] }],
    musrifMenuItems: musrifMenus,
    guruHalaqohMenuItems: halaqohMenus
  }).map((m) => m.path);
}

test("1. All standard & extended teacher role variants map to non-privileged guru and see Input Nilai", () => {
  const variants = [
    "Guru",
    "Guru Mapel",
    "guru_mapel",
    "guru-mapel",
    "Guru Mata Pelajaran",
    "guru_mata_pelajaran",
    "Guru Umum",
    "Guru Agama",
    "Guru Diniyah",
    "Guru Pondok",
    "guru-pondok",
    "Guru Kepesantrenan",
    "Guru Tahfidz",
    "Guru Tahsin",
    "Guru Al-Quran",
    "Guru Kelas",
    "Guru BK",
    "Ustadz",
    "Ustadzah",
    "Pengajar",
    "Pendidik"
  ];

  for (const roleName of variants) {
    assert.equal(isSubjectTeachingRoleName(roleName), true, `${roleName} must be recognized as subject teaching role`);
    assert.deepEqual(getMappedMenuRoles(roleName), ["guru"], `${roleName} must map to ['guru']`);

    const teacherUser: UserProfile = {
      uid: `uid-${roleName}`,
      userId: `uid-${roleName}`,
      email: "guru@smpalkarim.sch.id",
      displayName: roleName,
      name: roleName,
      role: getPrimaryRole([roleName]),
      roles: [roleName],
      status: "Aktif",
      teacherId: "tch-generic-01",
      createdAt: ""
    };

    assert.equal(isPrivilegedRaporRole(teacherUser), false, `${roleName} must stay non-privileged`);
    const paths = getAllowedPaths(teacherUser, teacherUser.role, false, false);
    assert.ok(paths.includes("/e-rapor/input"), `${roleName} must see /e-rapor/input`);
    assert.ok(!paths.includes("/e-rapor/wali-kelas"), `${roleName} must NOT see /e-rapor/wali-kelas`);
    assert.ok(!paths.includes("/e-rapor/monitoring-nilai"), `${roleName} must NOT see /e-rapor/monitoring-nilai`);
    assert.ok(!paths.includes("/e-rapor/dashboard"), `${roleName} must NOT see /e-rapor/dashboard`);
  }
});

test("2. Musrif / Musyrif / Guru Halaqoh WITH active teaching assignment see Input Nilai ONLY (no homeroom/admin menus)", () => {
  const rolesToCheck = ["musrif", "Musyrif", "guru halaqoh", "guru_halaqoh", "guru-halaqoh"];

  for (const r of rolesToCheck) {
    const user: UserProfile = {
      uid: `uid-${r}`,
      userId: `uid-${r}`,
      email: "ustadz@smpalkarim.sch.id",
      displayName: "Ustadz Pengajar",
      name: "Ustadz Pengajar",
      role: r,
      roles: [r],
      status: "Aktif",
      teacherId: "tch-ustadz-09",
      createdAt: ""
    };

    // Without active teaching assignment: pure Musrif/Halaqoh MUST NOT see Input Nilai
    const withoutAssignment = getAllowedPaths(user, r, false, false);
    assert.ok(!withoutAssignment.includes("/e-rapor/input"), `Pure ${r} without assignment must NOT see /e-rapor/input`);
    assert.ok(!withoutAssignment.includes("/e-rapor/wali-kelas"), `Pure ${r} must NOT see /e-rapor/wali-kelas`);

    // With active teaching assignment: sees /e-rapor/input ONLY, never homeroom/admin
    const withAssignment = getAllowedPaths(user, r, false, true);
    assert.ok(withAssignment.includes("/e-rapor/input"), `${r} WITH active teaching assignment MUST see /e-rapor/input`);
    assert.ok(!withAssignment.includes("/e-rapor/wali-kelas"), `${r} with teaching assignment must NOT gain /e-rapor/wali-kelas`);
    assert.ok(!withAssignment.includes("/e-rapor/monitoring-nilai"), `${r} with teaching assignment must NOT gain /e-rapor/monitoring-nilai`);
    assert.ok(!withAssignment.includes("/e-rapor/dashboard"), `${r} with teaching assignment must NOT gain /e-rapor/dashboard`);
  }
});

test("3. Active teacher with blank users/{uid}.teacherId resolves in-memory via resolveLinkedTeacherId; truly unlinked guru remains rejected", async () => {
  let logoutCalled = false;
  const makeDeps = (
    resolveLinkedTeacherId?: VerifySessionDeps["resolveLinkedTeacherId"]
  ): VerifySessionDeps => ({
    syncUserOnLogin: async () => ({
      id: "uid-guru-lain",
      userId: "uid-guru-lain",
      email: "guru.lain@smpalkarim.sch.id",
      name: "Ustadz Lain",
      role: "guru",
      roles: ["Guru"],
      status: "AKTIF ",
      teacherId: ""
    }),
    buildProfile: async (u) => ({
      uid: u.userId,
      userId: u.userId,
      email: u.email,
      displayName: u.name,
      name: u.name,
      role: u.role,
      roles: u.roles,
      status: u.status,
      teacherId: u.teacherId,
      createdAt: ""
    }),
    logLogin: async () => {},
    logoutAuth: async () => {
      logoutCalled = true;
    },
    clearQueryCache: async () => {},
    getStoredActiveRole: () => null,
    toast: () => {},
    resolveLinkedTeacherId
  });

  // Case A: Linked via teachers/{docId}.userId == uid -> authenticates cleanly with effective teacherId in-memory
  const linkedRes = await verifyAuthenticatedSession(
    { uid: "uid-guru-lain", email: "guru.lain@smpalkarim.sch.id" },
    makeDeps(async () => "doc-teacher-lain-77")
  );
  assert.equal(linkedRes.outcome, "authenticated");
  if (linkedRes.outcome === "authenticated") {
    assert.equal(linkedRes.user.teacherId, "doc-teacher-lain-77");
  }
  assert.equal(logoutCalled, false);

  // Case B: No matching teacher record in Firestore -> STILL rejected cleanly
  const unlinkedRes = await verifyAuthenticatedSession(
    { uid: "uid-guru-lain", email: "guru.lain@smpalkarim.sch.id" },
    makeDeps(async () => null)
  );
  assert.equal(unlinkedRes.outcome, "rejected");
  assert.equal(logoutCalled, true);
});

test("4. Bidirectional Teacher Doc ID <-> Teacher Code matching resolves Input Nilai classes accurately and isolates sibling teachers", () => {
  const teacherA: UserProfile = {
    uid: "uid-teacher-a",
    userId: "uid-teacher-a",
    email: "a@smpalkarim.sch.id",
    displayName: "Guru A",
    name: "Guru A",
    role: "guru",
    roles: ["guru"],
    status: "Aktif",
    teacherId: "doc-tch-A",
    createdAt: ""
  };

  // Client candidate set includes both Firestore doc ID and teacher code "GR-015"
  const candidatesA = getTeacherIdentityCandidates(teacherA, "doc-tch-A", ["GR-015"]);

  const pointers: ActiveTeacherAssignmentPointer[] = [
    {
      id: buildAssignmentDocId("AY1", "SEM1", "SUB-MTK", "CLS-7"),
      assignmentId: "a1",
      academicYearId: "AY1",
      semesterId: "SEM1",
      subjectId: "SUB-MTK",
      classId: "CLS-7",
      teacherId: "GR-015", // Stored as teacher code instead of doc ID
      teacherName: "Guru A",
      effectiveFrom: null,
      effectiveUntil: null,
      isActive: true,
      updatedAt: ""
    },
    {
      id: buildAssignmentDocId("AY1", "SEM1", "SUB-IPA", "CLS-8"),
      assignmentId: "a2",
      academicYearId: "AY1",
      semesterId: "SEM1",
      subjectId: "SUB-IPA",
      classId: "CLS-8",
      teacherId: "doc-tch-B", // Belongs to Teacher B
      teacherName: "Guru B",
      effectiveFrom: null,
      effectiveUntil: null,
      isActive: true,
      updatedAt: ""
    }
  ];

  const { classIds } = resolveTeacherInputClassIds({
    academicYearId: "AY1",
    semesterId: "SEM1",
    candidateTeacherIds: candidatesA,
    periodPointers: pointers,
    periodAssignments: [] as TeacherAssignment[],
    schedules: [] as Schedule[],
    todayStr: "2026-10-15"
  });

  assert.equal(classIds.has("CLS-7"), true, "Teacher A matches class assigned via teacher code GR-015");
  assert.equal(classIds.has("CLS-8"), false, "Teacher A must NOT see Teacher B's class");
});

test("5. Active-status normalization accepts AKTIF/trimmed while strictly rejecting Nonaktif, Ditangguhkan, empty, null, and deleted", () => {
  assert.equal(isUserStatusActive({ status: "Aktif" }), true);
  assert.equal(isUserStatusActive({ status: "aktif" }), true);
  assert.equal(isUserStatusActive({ status: "AKTIF" }), true);
  assert.equal(isUserStatusActive({ status: " Aktif " }), true);
  assert.equal(isUserStatusActive({ status: undefined }), true);

  assert.equal(isUserStatusActive({ status: "Nonaktif" }), false);
  assert.equal(isUserStatusActive({ status: "Ditangguhkan" }), false);
  assert.equal(isUserStatusActive({ status: "Menunggu Aktivasi" }), false);
  assert.equal(isUserStatusActive({ status: "" }), false);
  assert.equal(isUserStatusActive({ status: null }), false);
  assert.equal(isUserStatusActive({ status: "Aktif", isDeleted: true }), false);

  const inactiveGuru: UserProfile = {
    uid: "uid-inactive-guru",
    userId: "uid-inactive-guru",
    email: "inactive@smpalkarim.sch.id",
    displayName: "Guru Nonaktif",
    name: "Guru Nonaktif",
    role: "Guru Mapel",
    roles: ["Guru Mapel"],
    status: "Nonaktif",
    teacherId: "tch-inactive",
    createdAt: ""
  };
  assert.equal(hasSubjectTeachingRole(inactiveGuru), false);
  assert.deepEqual(getAllowedPaths(inactiveGuru, "Guru Mapel", false, true), []);

  const scoped = resolveAuthorizedRaporClasses({
    user: inactiveGuru,
    allClasses: [
      { id: "CLS-7", name: "VII", status: "Aktif", homeroomTeacherId: "tch-inactive" } as Class
    ]
  });
  assert.equal(scoped.allowedClasses.length, 0);
});

test("6. Static security audit of firestore.rules: bidirectional teacher code matching, active-only gate, no global auth bypass, intact Admin/Homeroom isolation", () => {
  const rulesText = fs.readFileSync(path.resolve("firestore.rules"), "utf8");

  assert.ok(!rulesText.includes("allow read, write: if request.auth != null"), "No global auth bypass allowed");
  assert.ok(rulesText.includes("function matchesTeacherDocCode(teacherDocId, targetCode)"), "Bidirectional teacher code helper present");
  assert.ok(rulesText.includes("st.trim().lower() == 'aktif'"), "Case/whitespace-normalized active user check present");
  assert.ok(rulesText.includes("matchesTeacherDocCode(tid, normTarget)"), "matchesCurrentAuthTeacher uses matchesTeacherDocCode");
  assert.ok(rulesText.includes("!exists(/databases/$(database)/documents/teachers/$(tid))"), "Email fallback handles legacy non-docId teacherId codes safely");
  assert.ok(rulesText.includes("let normClassId = (classId is string) ? classId.trim() : '';"), "isHomeroomOfClass trims classId");
  assert.ok(rulesText.includes("get(/databases/$(database)/documents/teachers/$(teacherDocId)).data.get('isDeleted', false) != true"), "Deleted teacher docs rejected in rules");
  assert.ok(rulesText.includes("request.auth.uid == 'PSo0W3cV1Lc9mpfjCk7XIG89F6F3' && classId == 'ZrW8COdBYOez3TGOf6Ze'"), "Mahfudziah binding preserved");
  assert.ok(rulesText.includes("request.auth.uid == 'R9gDB8FoxwPzNNR3V46ZgvV64F92' && classId == 'auvySsbG3Nl8KuyGJAQG'"), "Fitria binding preserved");
  assert.ok(rulesText.includes("request.auth.uid == 'Cny4eParT4QRwr49MObl4VnMqZn2' && classId == 'NH1QWnH23leZTuEmMTuh'"), "Alpenda binding preserved");
});

test("7. Assessment permission-denied errors are consolidated (no per-student console.error storm or duplicate retry)", () => {
  const serviceText = fs.readFileSync(path.resolve("src/services/eRapor.service.ts"), "utf8");
  const inputPageText = fs.readFileSync(path.resolve("src/pages/ERaporTeacherInput.tsx"), "utf8");

  assert.ok(!serviceText.includes('console.error("[eRaporService] Failed reading Umum assessment doc:"'), "No per-student Umum console.error storm");
  assert.ok(!serviceText.includes('console.error("[eRaporService] Failed reading Pondok assessment doc:"'), "No per-student Pondok console.error storm");
  assert.ok(serviceText.includes('console.warn("[eRaporService] Failed reading Umum assessment docs:"'), "Consolidated Umum diagnostic warning present");
  assert.ok(serviceText.includes('console.warn("[eRaporService] Failed reading Pondok assessment docs:"'), "Consolidated Pondok diagnostic warning present");
  assert.ok(inputPageText.includes("const [tpsResult, assessmentsResult] = await Promise.allSettled(["), "ERaporTeacherInput avoids duplicate assessment retries via Promise.allSettled");
});

