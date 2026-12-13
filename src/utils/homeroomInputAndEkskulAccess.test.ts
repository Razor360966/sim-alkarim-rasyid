import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type {
  AcademicYear,
  ActiveTeacherAssignmentPointer,
  Class,
  CurriculumMatrix,
  Schedule,
  Subject,
  TeacherAssignment,
  UserProfile
} from "../types";
import type { ERaporExtracurricular } from "../types/eRapor.types";
import {
  canEditExtracurricularParticipantRow,
  isUserHomeroomScopedForExtracurricular,
  resolveAllowedSidebarMenuItems,
  resolveExtracurricularPageAccess,
  resolveHomeroomAndSubjectInputScope,
  resolveSubjectOwnerTeacherIdForInput,
  type SidebarMenuItemBase
} from "./raporAccess";
import { buildAssignmentDocId } from "./docIdHelper";

const TODAY = "2026-04-15";

const ACTIVE_YEAR: AcademicYear = {
  id: "AY-2025",
  academicYearId: "AY-2025",
  year: "2025/2026",
  name: "2025/2026",
  semester: "Ganjil",
  startDate: TODAY,
  endDate: TODAY,
  isActive: true,
  createdAt: TODAY,
  updatedAt: TODAY,
  createdBy: "admin",
  updatedBy: "admin",
  isDeleted: false,
  deletedAt: null,
  deletedBy: null
};

const CLASSES: Class[] = [
  {
    id: "ZrW8COdBYOez3TGOf6Ze",
    classId: "ZrW8COdBYOez3TGOf6Ze",
    code: "7",
    name: "VII",
    gradeLevel: "VII",
    capacity: 30,
    academicYear: "2025/2026",
    academicYearId: "AY-2025",
    status: "Aktif",
    homeroomTeacherId: "tch-mahfudziah",
    homeroomTeacherName: "Mahfudziah",
    waliKelasId: "tch-mahfudziah",
    createdAt: TODAY
  },
  {
    id: "auvySsbG3Nl8KuyGJAQG",
    classId: "auvySsbG3Nl8KuyGJAQG",
    code: "8",
    name: "VIII",
    gradeLevel: "VIII",
    capacity: 30,
    academicYear: "2025/2026",
    academicYearId: "AY-2025",
    status: "Aktif",
    homeroomTeacherId: "tch-fitria",
    homeroomTeacherName: "Fitria Radiana",
    waliKelasId: "tch-fitria",
    createdAt: TODAY
  },
  {
    id: "NH1QWnH23leZTuEmMTuh",
    classId: "NH1QWnH23leZTuEmMTuh",
    code: "9",
    name: "IX",
    gradeLevel: "IX",
    capacity: 30,
    academicYear: "2025/2026",
    academicYearId: "AY-2025",
    status: "Aktif",
    homeroomTeacherId: "tch-alpenda",
    homeroomTeacherName: "Alpenda Yuda Utama",
    waliKelasId: "tch-alpenda",
    createdAt: TODAY
  }
];

const SUBJECTS: Subject[] = [
  { id: "SUB-MTK", name: "Matematika", code: "MTK", group: "A", kkm: 75, subjectType: "UMUM", grades: ["7", "8", "9"], reportDisplay: "TAMPIL_RAPOR", isActive: true, createdAt: TODAY },
  { id: "SUB-IPA", name: "Ilmu Pengetahuan Alam", code: "IPA", group: "A", kkm: 75, subjectType: "UMUM", grades: ["7", "8", "9"], reportDisplay: "TAMPIL_RAPOR", isActive: true, createdAt: TODAY },
  { id: "SUB-FQH", name: "Fiqih Pondok", code: "FQH", group: "C", kkm: 75, subjectType: "KEPESANTRENAN", grades: ["7", "8", "9"], reportDisplay: "TAMPIL_RAPOR", isActive: true, createdAt: TODAY },
  { id: "SUB-NHW", name: "Nahwu Shorof", code: "NHW", group: "C", kkm: 75, subjectType: "KEPESANTRENAN", grades: ["8", "9"], reportDisplay: "TAMPIL_RAPOR", isActive: true, createdAt: TODAY }
];

const CURRICULUM_MATRIX: CurriculumMatrix[] = [
  { id: "m1", subjectId: "SUB-MTK", jp_vii: 4, jp_viii: 4, jp_ix: 4 } as CurriculumMatrix,
  { id: "m2", subjectId: "SUB-IPA", jp_vii: 4, jp_viii: 4, jp_ix: 4 } as CurriculumMatrix,
  { id: "m3", subjectId: "SUB-FQH", jp_vii: 2, jp_viii: 2, jp_ix: 2 } as CurriculumMatrix,
  { id: "m4", subjectId: "SUB-NHW", jp_vii: 0, jp_viii: 2, jp_ix: 2 } as CurriculumMatrix
];

const POINTERS: ActiveTeacherAssignmentPointer[] = [
  {
    id: buildAssignmentDocId("AY-2025", "SEM-1", "SUB-MTK", "ZrW8COdBYOez3TGOf6Ze"),
    assignmentId: "asg-mtk-7",
    academicYearId: "AY-2025",
    semesterId: "SEM-1",
    subjectId: "SUB-MTK",
    classId: "ZrW8COdBYOez3TGOf6Ze",
    teacherId: "tch-guru-mtk",
    teacherName: "Guru MTK",
    effectiveFrom: TODAY,
    effectiveUntil: null,
    isActive: true,
    updatedAt: ""
  },
  {
    id: buildAssignmentDocId("AY-2025", "SEM-1", "SUB-FQH", "ZrW8COdBYOez3TGOf6Ze"),
    assignmentId: "asg-fqh-7",
    academicYearId: "AY-2025",
    semesterId: "SEM-1",
    subjectId: "SUB-FQH",
    classId: "ZrW8COdBYOez3TGOf6Ze",
    teacherId: "tch-guru-pondok",
    teacherName: "Ustadz Pondok",
    effectiveFrom: TODAY,
    effectiveUntil: null,
    isActive: true,
    updatedAt: ""
  },
  {
    id: buildAssignmentDocId("AY-2025", "SEM-1", "SUB-IPA", "auvySsbG3Nl8KuyGJAQG"),
    assignmentId: "asg-ipa-8",
    academicYearId: "AY-2025",
    semesterId: "SEM-1",
    subjectId: "SUB-IPA",
    classId: "auvySsbG3Nl8KuyGJAQG",
    teacherId: "tch-mahfudziah",
    teacherName: "Mahfudziah",
    effectiveFrom: TODAY,
    effectiveUntil: null,
    isActive: true,
    updatedAt: ""
  }
];

function makeUser(overrides: Partial<UserProfile>): UserProfile {
  return {
    uid: "uid-default",
    userId: "uid-default",
    email: "user@smpalkarim.sch.id",
    displayName: "User",
    name: "User",
    role: "guru",
    roles: ["guru"],
    status: "Aktif",
    teacherId: "tch-default",
    createdAt: "",
    ...overrides
  };
}

test("1. Wali Kelas VII, VIII, IX with 0 subject assignments can open Input Nilai ONLY for their assigned class and see all offered UMUM & PONDOK subjects", () => {
  const mahfudziahOnlyHomeroom = makeUser({
    uid: "PSo0W3cV1Lc9mpfjCk7XIG89F6F3",
    userId: "PSo0W3cV1Lc9mpfjCk7XIG89F6F3",
    name: "Mahfudziah",
    teacherId: "tch-mahfudziah",
    role: "wali kelas",
    roles: ["Wali Kelas"]
  });
  const scopeVII = resolveHomeroomAndSubjectInputScope({
    user: mahfudziahOnlyHomeroom,
    academicYearId: "AY-2025",
    semesterId: "SEM-1",
    targetAcademicYear: ACTIVE_YEAR,
    canonicalTeacherId: "tch-mahfudziah",
    candidateTeacherIds: new Set(["tch-mahfudziah", mahfudziahOnlyHomeroom.uid]),
    allClasses: CLASSES,
    reportableSubjects: SUBJECTS,
    periodPointers: POINTERS.filter((p) => p.teacherId !== "tch-mahfudziah"),
    periodAssignments: [] as TeacherAssignment[],
    schedules: [] as Schedule[],
    curriculumMatrix: CURRICULUM_MATRIX
  });
  assert.deepEqual(scopeVII.allowedClasses.map((c) => c.id), ["ZrW8COdBYOez3TGOf6Ze"], "Wali Kelas VII sees ONLY class VII");
  assert.deepEqual(
    (scopeVII.subjectsByClassId["ZrW8COdBYOez3TGOf6Ze"] || []).map((s) => s.id).sort(),
    ["SUB-FQH", "SUB-IPA", "SUB-MTK"],
    "Wali Kelas VII sees all VII UMUM & PONDOK subjects (excluding grade VIII/IX-only NHW)"
  );

  const fitriaVIII = makeUser({
    uid: "R9gDB8FoxwPzNNR3V46ZgvV64F92",
    userId: "R9gDB8FoxwPzNNR3V46ZgvV64F92",
    name: "Fitria Radiana",
    teacherId: "tch-fitria",
    role: "wali kelas",
    roles: ["Wali Kelas", "Guru"]
  });

  const scopeVIII = resolveHomeroomAndSubjectInputScope({
    user: fitriaVIII,
    academicYearId: "AY-2025",
    semesterId: "SEM-1",
    targetAcademicYear: ACTIVE_YEAR,
    canonicalTeacherId: "tch-fitria",
    candidateTeacherIds: new Set(["tch-fitria", fitriaVIII.uid]),
    allClasses: CLASSES,
    reportableSubjects: SUBJECTS,
    periodPointers: POINTERS,
    periodAssignments: [] as TeacherAssignment[],
    schedules: [] as Schedule[],
    curriculumMatrix: CURRICULUM_MATRIX
  });

  assert.deepEqual(
    scopeVIII.allowedClasses.map((c) => c.id),
    ["auvySsbG3Nl8KuyGJAQG"],
    "Wali Kelas VIII must ONLY see class VIII"
  );
  assert.equal(scopeVIII.homeroomClassIds.has("auvySsbG3Nl8KuyGJAQG"), true);
  assert.equal(scopeVIII.homeroomClassIds.has("ZrW8COdBYOez3TGOf6Ze"), false);
  assert.equal(scopeVIII.homeroomClassIds.has("NH1QWnH23leZTuEmMTuh"), false);

  const subIdsVIII = new Set((scopeVIII.subjectsByClassId["auvySsbG3Nl8KuyGJAQG"] || []).map((s) => s.id));
  assert.deepEqual(
    Array.from(subIdsVIII).sort(),
    ["SUB-FQH", "SUB-IPA", "SUB-MTK", "SUB-NHW"],
    "Wali Kelas VIII must see ALL UMUM and PONDOK subjects offered in class VIII"
  );

  // Wali Kelas IX isolation check
  const alpendaIX = makeUser({
    uid: "Cny4eParT4QRwr49MObl4VnMqZn2",
    userId: "Cny4eParT4QRwr49MObl4VnMqZn2",
    name: "Alpenda Yuda Utama",
    teacherId: "tch-alpenda"
  });
  const scopeIX = resolveHomeroomAndSubjectInputScope({
    user: alpendaIX,
    academicYearId: "AY-2025",
    semesterId: "SEM-1",
    targetAcademicYear: ACTIVE_YEAR,
    canonicalTeacherId: "tch-alpenda",
    candidateTeacherIds: new Set(["tch-alpenda", alpendaIX.uid]),
    allClasses: CLASSES,
    reportableSubjects: SUBJECTS,
    periodPointers: POINTERS,
    periodAssignments: [] as TeacherAssignment[],
    schedules: [] as Schedule[],
    curriculumMatrix: CURRICULUM_MATRIX
  });
  assert.deepEqual(scopeIX.allowedClasses.map((c) => c.id), ["NH1QWnH23leZTuEmMTuh"]);
});

test("2. Multi-role Wali Kelas + Guru Mapel sees ALL subjects in homeroom class, ONLY taught subject in sibling class, and preserves real teacherId ownership", () => {
  // Mahfudziah is Wali Kelas VII AND teaches IPA (via POINTERS in VIII)
  const mahfudziah = makeUser({
    uid: "PSo0W3cV1Lc9mpfjCk7XIG89F6F3",
    userId: "PSo0W3cV1Lc9mpfjCk7XIG89F6F3",
    name: "Mahfudziah",
    teacherId: "tch-mahfudziah"
  });

  const scope = resolveHomeroomAndSubjectInputScope({
    user: mahfudziah,
    academicYearId: "AY-2025",
    semesterId: "SEM-1",
    targetAcademicYear: ACTIVE_YEAR,
    canonicalTeacherId: "tch-mahfudziah",
    candidateTeacherIds: new Set(["tch-mahfudziah", mahfudziah.uid]),
    allClasses: CLASSES,
    reportableSubjects: SUBJECTS,
    periodPointers: POINTERS,
    periodAssignments: [] as TeacherAssignment[],
    schedules: [] as Schedule[],
    curriculumMatrix: CURRICULUM_MATRIX
  });

  assert.deepEqual(
    Array.from(scope.homeroomClassIds),
    ["ZrW8COdBYOez3TGOf6Ze"],
    "Only class VII is marked as homeroom class for Mahfudziah"
  );

  // Class VII (homeroom): sees all VII offered UMUM + PONDOK subjects (MTK, IPA, FQH; NHW jp_vii=0 excluded)
  assert.deepEqual(
    (scope.subjectsByClassId["ZrW8COdBYOez3TGOf6Ze"] || []).map((s) => s.id).sort(),
    ["SUB-FQH", "SUB-IPA", "SUB-MTK"]
  );
  // Class VIII & IX (non-homeroom): strictly IPA ONLY (cannot see MTK/FQH/NHW in VIII or IX)
  assert.deepEqual(
    (scope.subjectsByClassId["auvySsbG3Nl8KuyGJAQG"] || []).map((s) => s.id),
    ["SUB-IPA"]
  );
  assert.deepEqual(
    (scope.subjectsByClassId["NH1QWnH23leZTuEmMTuh"] || []).map((s) => s.id),
    ["SUB-IPA"]
  );

  // Ownership check: MTK VII & FQH VII preserve real Guru Pengampu, NEVER overwrite with Mahfudziah's teacherId
  assert.equal(scope.subjectAssignedTeacherByClassId["ZrW8COdBYOez3TGOf6Ze"]["SUB-MTK"], "tch-guru-mtk");
  assert.equal(scope.subjectAssignedTeacherByClassId["ZrW8COdBYOez3TGOf6Ze"]["SUB-FQH"], "tch-guru-pondok");
  assert.equal(scope.taughtSubjectIdsByClassId["ZrW8COdBYOez3TGOf6Ze"].has("SUB-MTK"), false);

  const ownerForMtk = resolveSubjectOwnerTeacherIdForInput({
    isPrivilegedActor: false,
    isAssignedSubjectTeacher: false,
    assignedSubjectTeacherId: scope.subjectAssignedTeacherByClassId["ZrW8COdBYOez3TGOf6Ze"]["SUB-MTK"],
    existingTeacherId: "tch-guru-mtk",
    canonicalTeacherId: "tch-mahfudziah",
    fallbackUserUid: mahfudziah.uid
  });
  assert.equal(ownerForMtk, "tch-guru-mtk");

  // Unassigned subject edited by non-pengampu Wali Kelas stays "" (never stamps Wali Kelas UID/teacherId)
  const ownerForUnassigned = resolveSubjectOwnerTeacherIdForInput({
    isPrivilegedActor: false,
    isAssignedSubjectTeacher: false,
    assignedSubjectTeacherId: "",
    existingTeacherId: "",
    canonicalTeacherId: "tch-mahfudziah",
    fallbackUserUid: mahfudziah.uid
  });
  assert.equal(ownerForUnassigned, "");

  // Subject actually taught by Mahfudziah preserves/assigns Mahfudziah's teacherId
  const ownerForTaught = resolveSubjectOwnerTeacherIdForInput({
    isPrivilegedActor: false,
    isAssignedSubjectTeacher: true,
    assignedSubjectTeacherId: scope.subjectAssignedTeacherByClassId["auvySsbG3Nl8KuyGJAQG"]["SUB-IPA"],
    existingTeacherId: "",
    canonicalTeacherId: "tch-mahfudziah",
    fallbackUserUid: mahfudziah.uid
  });
  assert.equal(ownerForTaught, "tch-mahfudziah");
});

test("3. Multi-class Wali Kelas receives full UMUM & PONDOK access for all assigned classes while blocking unassigned class", () => {
  const multiClasses: Class[] = [
    ...CLASSES.slice(0, 2).map((c) => ({ ...c, homeroomTeacherId: "tch-multi", waliKelasId: "tch-multi" })),
    CLASSES[2]
  ];
  const multiUser = makeUser({
    uid: "uid-multi",
    userId: "uid-multi",
    teacherId: "tch-multi",
    name: "Wali Multi"
  });

  const scope = resolveHomeroomAndSubjectInputScope({
    user: multiUser,
    academicYearId: "AY-2025",
    semesterId: "SEM-1",
    targetAcademicYear: ACTIVE_YEAR,
    canonicalTeacherId: "tch-multi",
    candidateTeacherIds: new Set(["tch-multi", "uid-multi"]),
    allClasses: multiClasses,
    reportableSubjects: SUBJECTS,
    periodPointers: POINTERS,
    periodAssignments: [] as TeacherAssignment[],
    schedules: [] as Schedule[],
    curriculumMatrix: CURRICULUM_MATRIX
  });

  assert.deepEqual(
    scope.allowedClasses.map((c) => c.id),
    ["ZrW8COdBYOez3TGOf6Ze", "auvySsbG3Nl8KuyGJAQG"]
  );
  assert.equal(scope.homeroomClassIds.size, 2);
  assert.equal(scope.allowedClassIds.has("NH1QWnH23leZTuEmMTuh"), false);
});

test("4. Extracurricular access allows active Wali Kelas strictly for their homeroom students while keeping PJ Ekskul and Wakasis intact", () => {
  const ekskuls: ERaporExtracurricular[] = [
    {
      id: "EKS-PRAMUKA",
      name: "Pramuka",
      category: "Wajib",
      pembinaId: "tch-pj-pramuka",
      pembinaName: "PJ Pramuka",
      penanggungJawabUid: "uid-pj-pramuka",
      active: true
    },
    {
      id: "EKS-PANAHAN",
      name: "Panahan",
      category: "Olahraga",
      pembinaId: "tch-fitria",
      pembinaName: "Fitria Radiana",
      penanggungJawabUid: "R9gDB8FoxwPzNNR3V46ZgvV64F92",
      active: true
    },
    {
      id: "EKS-OLD",
      name: "Teater Nonaktif",
      category: "Seni",
      pembinaId: "",
      pembinaName: "",
      active: false
    }
  ];

  // Fitria = Wali Kelas VIII AND PJ of Panahan (not Pramuka)
  const fitria = makeUser({
    uid: "R9gDB8FoxwPzNNR3V46ZgvV64F92",
    userId: "R9gDB8FoxwPzNNR3V46ZgvV64F92",
    teacherId: "tch-fitria",
    name: "Fitria Radiana"
  });

  const access = resolveExtracurricularPageAccess({
    user: fitria,
    activeRole: "guru",
    allClasses: CLASSES,
    targetAcademicYear: ACTIVE_YEAR,
    canonicalTeacherId: "tch-fitria",
    extracurriculars: ekskuls
  });

  assert.equal(access.isWakasisOrAdmin, false);
  assert.equal(access.isHomeroomTeacher, true);
  assert.deepEqual(Array.from(access.homeroomClassIds), ["auvySsbG3Nl8KuyGJAQG"]);
  assert.deepEqual(
    access.manageableExtracurriculars.map((e) => e.id),
    ["EKS-PRAMUKA", "EKS-PANAHAN"],
    "Wali Kelas sees all active extracurriculars (excluding inactive)"
  );

  // For Pramuka (not PJ): homeroom-scoped to VIII only!
  const pramukaScoped = isUserHomeroomScopedForExtracurricular({
    isWakasisOrAdmin: false,
    ekskul: ekskuls[0],
    user: fitria,
    homeroomClassIds: access.homeroomClassIds
  });
  assert.equal(pramukaScoped, true);

  // Can edit VIII DRAFT, cannot edit VII or IX, cannot edit TERVALIDASI
  assert.equal(
    canEditExtracurricularParticipantRow({
      isWakasisOrAdmin: false,
      isPeriodOpen: true,
      isPjOfActivity: false,
      homeroomClassIds: access.homeroomClassIds,
      row: { classId: "auvySsbG3Nl8KuyGJAQG", validationStatus: "DRAFT" }
    }),
    true
  );
  assert.equal(
    canEditExtracurricularParticipantRow({
      isWakasisOrAdmin: false,
      isPeriodOpen: true,
      isPjOfActivity: false,
      homeroomClassIds: access.homeroomClassIds,
      row: { classId: "ZrW8COdBYOez3TGOf6Ze", validationStatus: "DRAFT" }
    }),
    false
  );
  assert.equal(
    canEditExtracurricularParticipantRow({
      isWakasisOrAdmin: false,
      isPeriodOpen: true,
      isPjOfActivity: false,
      homeroomClassIds: access.homeroomClassIds,
      row: { classId: "auvySsbG3Nl8KuyGJAQG", validationStatus: "TERVALIDASI" }
    }),
    false
  );
  assert.equal(
    canEditExtracurricularParticipantRow({
      isWakasisOrAdmin: false,
      isPeriodOpen: false,
      isPjOfActivity: false,
      homeroomClassIds: access.homeroomClassIds,
      row: { classId: "auvySsbG3Nl8KuyGJAQG", validationStatus: "DRAFT" }
    }),
    false
  );

  // For Panahan (is PJ): can manage VII-IX as PJ
  const panahanScoped = isUserHomeroomScopedForExtracurricular({
    isWakasisOrAdmin: false,
    ekskul: ekskuls[1],
    user: fitria,
    homeroomClassIds: access.homeroomClassIds
  });
  assert.equal(panahanScoped, false);
  assert.equal(
    canEditExtracurricularParticipantRow({
      isWakasisOrAdmin: false,
      isPeriodOpen: true,
      isPjOfActivity: true,
      homeroomClassIds: access.homeroomClassIds,
      row: { classId: "ZrW8COdBYOez3TGOf6Ze", validationStatus: "DRAFT" }
    }),
    true
  );

  // Ordinary teacher with NO homeroom and NO PJ assignment gets no Ekskul access
  const ordinaryGuru = makeUser({ uid: "uid-guru-biasa", teacherId: "tch-guru-biasa" });
  const ordinaryAccess = resolveExtracurricularPageAccess({
    user: ordinaryGuru,
    activeRole: "guru",
    allClasses: CLASSES,
    targetAcademicYear: ACTIVE_YEAR,
    extracurriculars: ekskuls
  });
  assert.equal(ordinaryAccess.hasPageAccess, false);
  assert.equal(ordinaryAccess.manageableExtracurriculars.length, 0);
});

test("5. Sidebar exposes Input Nilai & Ekstrakurikuler to active Wali Kelas in Musrif/Halaqoh workspaces while hiding them from pure Musrif", () => {
  const menuItems: SidebarMenuItemBase[] = [
    { name: "Dashboard", path: "/", roles: ["admin", "guru", "musrif"] },
    { name: "Biodata & Cover Rapor", path: "/e-rapor/student-biodata", roles: ["admin", "guru"], group: "Modul e-Rapor" },
    { name: "Input Nilai Mapel", path: "/e-rapor/input", roles: ["admin", "guru"], group: "Modul e-Rapor" },
    { name: "Ekstrakurikuler & Validasi", path: "/e-rapor/ekstrakurikuler", roles: ["admin", "guru"], group: "Modul e-Rapor" },
    { name: "Wali Kelas & Verifikasi", path: "/e-rapor/wali-kelas", roles: ["admin", "guru"], group: "Modul e-Rapor" },
    { name: "Monitoring Kelengkapan Nilai", path: "/e-rapor/monitoring-nilai", roles: ["admin", "guru"], group: "Modul e-Rapor" },
    { name: "Rapor Tengah Semester", path: "/rapor-tengah-semester", roles: ["admin", "guru"], group: "Modul e-Rapor" },
    { name: "Profil Saya", path: "/profile", roles: ["admin", "guru"], group: "Akun Saya" }
  ];
  const musrifMenus: SidebarMenuItemBase[] = [
    { name: "Dashboard", path: "/", roles: ["musrif"] },
    { name: "Profil Saya", path: "/profile", roles: ["musrif"], group: "Akun Saya" }
  ];

  const musrifHomeroom = makeUser({
    uid: "uid-musrif-wk",
    role: "musrif",
    roles: ["musrif", "wali kelas"],
    teacherId: "tch-musrif-wk"
  });

  const wkPaths = resolveAllowedSidebarMenuItems({
    menuItems,
    user: musrifHomeroom,
    activeRole: "musrif",
    isHomeroomTeacher: true,
    hasActiveTeachingAssignment: false,
    isAssignedPetugas: false,
    kepalaSekolahMenuItems: [],
    ketuaYayasanMenuItems: [],
    musrifMenuItems: musrifMenus,
    guruHalaqohMenuItems: musrifMenus
  }).map((m) => m.path);

  assert.ok(wkPaths.includes("/e-rapor/input"), "Homeroom teacher in musrif workspace sees /e-rapor/input");
  assert.ok(wkPaths.includes("/e-rapor/ekstrakurikuler"), "Homeroom teacher in musrif workspace sees /e-rapor/ekstrakurikuler");
  assert.ok(wkPaths.includes("/e-rapor/wali-kelas"), "Homeroom teacher sees homeroom menus");

  const pureMusrifPaths = resolveAllowedSidebarMenuItems({
    menuItems,
    user: makeUser({ uid: "uid-pure-musrif", role: "musrif", roles: ["musrif"] }),
    activeRole: "musrif",
    isHomeroomTeacher: false,
    hasActiveTeachingAssignment: false,
    isAssignedPetugas: false,
    kepalaSekolahMenuItems: [],
    ketuaYayasanMenuItems: [],
    musrifMenuItems: musrifMenus,
    guruHalaqohMenuItems: musrifMenus
  }).map((m) => m.path);

  assert.ok(!pureMusrifPaths.includes("/e-rapor/input"));
  assert.ok(!pureMusrifPaths.includes("/e-rapor/ekstrakurikuler"));
});

test("6. Static verification of firestore.rules & service actor/owner safeguards", () => {
  const rules = fs.readFileSync(path.resolve("firestore.rules"), "utf8");
  const eRaporSvc = fs.readFileSync(path.resolve("src/services/eRapor.service.ts"), "utf8");
  const ekskulSvc = fs.readFileSync(path.resolve("src/services/extracurricular.service.ts"), "utf8");

  // Confirm isHomeroomOfClass write authorization is present in all 4 assessment/scheme collections + TPs
  const assessmentSection = rules.slice(
    rules.indexOf("match /e_rapor_assessments/{docId}"),
    rules.indexOf("match /e_rapor_pondok_assessments/{docId}")
  );
  assert.ok(assessmentSection.includes("isHomeroomOfClass(request.resource.data.classId)"));
  assert.ok(assessmentSection.includes("request.resource.data.get('updatedByUid', '') == request.auth.uid"));
  assert.ok(assessmentSection.includes("request.resource.data.get('teacherId', '') == resource.data.get('teacherId', '')"));

  const pondokAssessmentSection = rules.slice(
    rules.indexOf("match /e_rapor_pondok_assessments/{docId}"),
    rules.indexOf("match /e_rapor_pondok_schemes/{docId}")
  );
  assert.ok(pondokAssessmentSection.includes("isHomeroomOfClass(request.resource.data.classId)"));
  assert.ok(pondokAssessmentSection.includes("request.resource.data.get('updatedByUid', '') == request.auth.uid"));

  const pondokSchemeSection = rules.slice(
    rules.indexOf("match /e_rapor_pondok_schemes/{docId}"),
    rules.indexOf("match /e_rapor_extracurricular_assessments/{docId}")
  );
  assert.ok(pondokSchemeSection.includes("isHomeroomOfClass(request.resource.data.classId)"));
  assert.ok(pondokSchemeSection.includes("request.resource.data.get('updatedByUid', '') == request.auth.uid"));

  const ekskulSection = rules.slice(
    rules.indexOf("match /e_rapor_extracurricular_assessments/{docId}"),
    rules.indexOf("match /e_rapor_tps/{docId}")
  );
  assert.ok(ekskulSection.includes("isHomeroomOfClass(request.resource.data.classId)"));
  assert.ok(ekskulSection.includes("isHomeroomOfClass(resource.data.get('classId', ''))"));
  assert.ok(ekskulSection.includes("resource.data.get('validationStatus', 'DRAFT') != 'TERVALIDASI'"));
  assert.ok(!rules.includes("allow read, write: if request.auth != null"));

  // Confirm services support isHomeroomInput & preserveOwnerFields
  assert.ok(eRaporSvc.includes("isHomeroomInput?: boolean"));
  assert.ok(ekskulSvc.includes("getAssessmentsByActivityAndClasses"));
  assert.ok(ekskulSvc.includes("preserveOwnerFields"));
});
