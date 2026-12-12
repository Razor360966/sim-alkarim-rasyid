import fs from "fs";
import path from "path";
import {
  classifyFirestoreError,
  formatFirestoreErrorMessage,
  isPermissionDeniedFirestoreError
} from "../src/utils/firestoreError";
import {
  getTeacherIdentityCandidates,
  isAssignedHomeroomClass
} from "../src/services/homeroom.service";
import {
  isPrivilegedRaporRole,
  resolveAuthorizedRaporClasses,
  resolveTeacherInputClassIds
} from "../src/utils/raporAccess";
import { buildAssignmentDocId, sanitizeDocIdPart } from "../src/utils/docIdHelper";
import { calculatePondokAssessmentResult } from "../src/services/eRapor.service";
import type { AcademicYear, ActiveTeacherAssignmentPointer, Class, Schedule, UserProfile } from "../src/types";
import type { ERaporPondokScheme } from "../src/types/eRapor.types";

let passed = 0;
let failed = 0;

function assert(cond: boolean, label: string) {
  if (cond) {
    console.log(`  ✅ PASS: ${label}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${label}`);
    failed++;
  }
}

console.log("=== RUNNING TAHAP 3 ACCESS FIX VERIFICATION SUITE ===\n");

// ---------------------------------------------------------------------------
// 1. Production-mirrored Identity Chain (without teachers.email / userId)
// ---------------------------------------------------------------------------
console.log("1. Production-Mirrored Accounts & Identity Chain:");

const activeYear = {
  id: "AY-2026-2027",
  academicYearId: "AY-2026-2027",
  year: "2026/2027",
  name: "2026/2027",
  isActive: true
} as AcademicYear;

const mahfudziah = {
  uid: "PSo0W3cV1Lc9mpfjCk7XIG89F6F3",
  teacherId: "HbPaPMpYsAocAhDY10Vc",
  name: "Mahfudziah",
  role: "guru",
  roles: ["guru"],
  status: "Aktif"
} as UserProfile;

const fitria = {
  uid: "R9gDB8FoxwPzNNR3V46ZgvV64F92",
  teacherId: "NBbHJXz5L0WirAhSxwP9",
  name: "Fitria Radiana",
  role: "guru",
  roles: ["guru"],
  status: "Aktif"
} as UserProfile;

const alpenda = {
  uid: "Cny4eParT4QRwr49MObl4VnMqZn2",
  teacherId: "vj3Orow3fIrOZOVZW8Pk",
  name: "Alpenda Yuda Utama",
  role: "guru",
  roles: ["guru"],
  status: "Aktif"
} as UserProfile;

const rakhman = {
  uid: "nfPAB6DKMGhyYjLpTplLSm3uMyn1",
  teacherId: "4lV8Pofm5hO3MS0Kt3vD",
  name: "M. Rakhman Azizi",
  role: "admin",
  roles: ["admin", "wakil kepala sekolah", "guru"],
  status: "Aktif"
} as UserProfile;

const guruMapelBiasa = {
  uid: "UID_GURU_MAPEL_X",
  teacherId: "TCH_GURU_MAPEL_X",
  name: "Ustadz Mapel",
  role: "guru",
  roles: ["guru"],
  status: "Aktif"
} as UserProfile;

const deactivatedUser = {
  uid: "UID_NONAKTIF",
  teacherId: "TCH_NONAKTIF",
  name: "Guru Nonaktif",
  role: "guru",
  roles: ["guru"],
  status: "Nonaktif"
} as UserProfile;

const cls7 = {
  id: "CLS-7",
  classId: "CLS-7",
  code: "7A",
  capacity: 30,
  name: "VII A",
  gradeLevel: "VII",
  academicYearId: "AY-2026-2027",
  academicYear: "2026/2027",
  homeroomTeacherId: "HbPaPMpYsAocAhDY10Vc",
  waliKelasId: "HbPaPMpYsAocAhDY10Vc",
  homeroomTeacherName: "Mahfudziah",
  status: "Aktif",
  isDeleted: false,
  createdAt: ""
} as Class;

const cls8 = {
  id: "CLS-8",
  classId: "CLS-8",
  code: "8A",
  capacity: 30,
  name: "VIII A",
  gradeLevel: "VIII",
  academicYearId: "AY-2026-2027",
  academicYear: "2026/2027",
  homeroomTeacherId: "NBbHJXz5L0WirAhSxwP9",
  waliKelasId: "NBbHJXz5L0WirAhSxwP9",
  homeroomTeacherName: "Fitria Radiana",
  status: "Aktif",
  isDeleted: false,
  createdAt: ""
} as Class;

const cls9 = {
  id: "CLS-9",
  classId: "CLS-9",
  code: "9A",
  capacity: 30,
  name: "IX A",
  gradeLevel: "IX",
  academicYearId: "AY-2026-2027",
  academicYear: "2026/2027",
  homeroomTeacherId: "",
  waliKelasId: "vj3Orow3fIrOZOVZW8Pk", // legacy field parity
  homeroomTeacherName: "Alpenda Yuda Utama",
  status: "Aktif",
  isDeleted: false,
  createdAt: ""
} as Class;

const clsInactive = {
  id: "CLS-INACTIVE",
  classId: "CLS-INACTIVE",
  code: "8N",
  capacity: 30,
  name: "VIII Nonaktif",
  gradeLevel: "VIII",
  academicYearId: "AY-2026-2027",
  academicYear: "2026/2027",
  homeroomTeacherId: "NBbHJXz5L0WirAhSxwP9",
  waliKelasId: "NBbHJXz5L0WirAhSxwP9",
  status: "Nonaktif",
  isDeleted: false,
  createdAt: ""
} as Class;

const allClasses = [cls7, cls8, cls9, clsInactive];

// Homeroom scoping checks
const mahfudziahScope = resolveAuthorizedRaporClasses({
  user: mahfudziah,
  activeRole: "guru",
  allClasses,
  targetAcademicYear: activeYear
});
assert(
  mahfudziahScope.allowedClassIds.size === 1 && mahfudziahScope.allowedClassIds.has("CLS-7"),
  "Mahfudziah (Wali Kelas VII) hanya mengakses CLS-7"
);

const fitriaScope = resolveAuthorizedRaporClasses({
  user: fitria,
  activeRole: "guru",
  allClasses,
  targetAcademicYear: activeYear
});
assert(
  fitriaScope.allowedClassIds.size === 1 && fitriaScope.allowedClassIds.has("CLS-8"),
  "Fitria Radiana (Wali Kelas VIII) mengakses CLS-8 dan mengecualikan CLS-INACTIVE"
);

const alpendaScope = resolveAuthorizedRaporClasses({
  user: alpenda,
  activeRole: "guru",
  allClasses,
  targetAcademicYear: activeYear
});
assert(
  alpendaScope.allowedClassIds.size === 1 && alpendaScope.allowedClassIds.has("CLS-9"),
  "Alpenda Yuda Utama (Wali Kelas IX via waliKelasId) mengakses CLS-9"
);

const mapelScope = resolveAuthorizedRaporClasses({
  user: guruMapelBiasa,
  activeRole: "guru",
  allClasses,
  targetAcademicYear: activeYear
});
assert(
  mapelScope.allowedClassIds.size === 0 && !mapelScope.isPrivileged,
  "Guru Mapel biasa memiliki 0 kelas wali kelas dan bukan privileged"
);

// Multi-role switching check (M. Rakhman Azizi)
assert(
  isPrivilegedRaporRole(rakhman, "admin") === true,
  "M. Rakhman Azizi saat activeRole='admin' bersifat privileged"
);
assert(
  isPrivilegedRaporRole(rakhman, "wakil kepala sekolah") === true,
  "M. Rakhman Azizi saat activeRole='wakil kepala sekolah' bersifat privileged"
);
assert(
  isPrivilegedRaporRole(rakhman, "guru") === false,
  "M. Rakhman Azizi saat activeRole='guru' TIDAK privileged (ter-scope ke mapel/kelas guru)"
);
const rakhmanGuruScope = resolveAuthorizedRaporClasses({
  user: rakhman,
  activeRole: "guru",
  allClasses,
  targetAcademicYear: activeYear
});
assert(
  !rakhmanGuruScope.isPrivileged && rakhmanGuruScope.allowedClassIds.size === 0,
  "M. Rakhman Azizi saat activeRole='guru' dan tidak menjadi wali kelas mendapat 0 homeroom class"
);

// Canonical teacherId independent of teachers.email & teachers.userId
const candidatesFitria = getTeacherIdentityCandidates(fitria);
assert(
  candidatesFitria.has("NBbHJXz5L0WirAhSxwP9") && candidatesFitria.has("R9gDB8FoxwPzNNR3V46ZgvV64F92"),
  "Kandidat identitas Fitria memakai users.teacherId & uid tanpa membutuhkan teachers.email/userId"
);
assert(
  isAssignedHomeroomClass(cls8, candidatesFitria) === true,
  "isAssignedHomeroomClass valid tanpa field teachers.email/userId"
);

// ---------------------------------------------------------------------------
// 2. Rules Mirror Evaluation (Active User, Active Class, Sanitized Direct, Multi-Role)
// ---------------------------------------------------------------------------
console.log("\n2. Firestore Rules Security Mirror Evaluation:");

interface RulesDb {
  users: Record<string, any>;
  classes: Record<string, any>;
  activePointers: Record<string, any>;
}

const mockRulesDb: RulesDb = {
  users: {
    [mahfudziah.uid]: mahfudziah,
    [fitria.uid]: fitria,
    [alpenda.uid]: alpenda,
    [rakhman.uid]: rakhman,
    [guruMapelBiasa.uid]: guruMapelBiasa,
    [deactivatedUser.uid]: deactivatedUser
  },
  classes: {
    "CLS-7": cls7,
    "CLS-8": cls8,
    "CLS-9": cls9,
    "CLS-INACTIVE": clsInactive
  },
  activePointers: {
    [buildAssignmentDocId("AY-2026-2027", "SEM-1", "MTK/7", "CLS 7")]: {
      academicYearId: "AY-2026-2027",
      semesterId: "SEM-1",
      subjectId: "MTK/7",
      classId: "CLS 7",
      teacherId: fitria.teacherId,
      isActive: true
    },
    [buildAssignmentDocId("AY-2026-2027", "SEM-1", "FIQIH", "CLS-8")]: {
      academicYearId: "AY-2026-2027",
      semesterId: "SEM-1",
      subjectId: "FIQIH",
      classId: "CLS-8",
      teacherId: guruMapelBiasa.teacherId,
      isActive: true
    }
  }
};

function rulesIsUserDocActive(uid: string): boolean {
  const u = mockRulesDb.users[uid];
  if (!u) return false;
  if (u.isDeleted === true) return false;
  const st = u.status ?? "Aktif";
  return st === "Aktif" || st === "aktif";
}

function rulesIsUserDocGuru(uid: string): boolean {
  if (!rulesIsUserDocActive(uid)) return false;
  const u = mockRulesDb.users[uid];
  const r = String(u.role || "").toLowerCase();
  const roles = Array.isArray(u.roles) ? u.roles.map((x: string) => x.toLowerCase()) : [];
  return r === "guru" || roles.includes("guru");
}

function rulesIsHomeroomOfClass(uid: string, classId: string): boolean {
  if (!rulesIsUserDocActive(uid) || !classId) return false;
  const cls = mockRulesDb.classes[classId];
  if (!cls || cls.isDeleted === true) return false;
  const cStatus = cls.status ?? "";
  if (!(cStatus === "" || cStatus === "Aktif" || cStatus === "aktif")) return false;
  const u = mockRulesDb.users[uid];
  const tid = u.teacherId || "";
  return (
    cls.homeroomTeacherId === uid ||
    cls.waliKelasId === uid ||
    (tid !== "" && (cls.homeroomTeacherId === tid || cls.waliKelasId === tid))
  );
}

function rulesIsSubjectTeacherAssigned(uid: string, ayId: string, semId: string, subId: string, clsId: string): boolean {
  if (!rulesIsUserDocGuru(uid)) return false;
  const ptrId = `${sanitizeDocIdPart(ayId)}_${sanitizeDocIdPart(semId)}_${sanitizeDocIdPart(subId)}_${sanitizeDocIdPart(clsId)}`;
  const ptr = mockRulesDb.activePointers[ptrId];
  if (!ptr || ptr.isActive === false) return false;
  const u = mockRulesDb.users[uid];
  const tid = u.teacherId || "";
  return ptr.teacherId === uid || (tid !== "" && ptr.teacherId === tid);
}

assert(
  rulesIsHomeroomOfClass(fitria.uid, "CLS-8") === true,
  "Rules mirror: Fitria Radiana sah sebagai wali kelas CLS-8"
);
assert(
  rulesIsHomeroomOfClass(fitria.uid, "CLS-INACTIVE") === false,
  "Rules mirror: Class status Nonaktif ditolak oleh isHomeroomOfClass"
);
assert(
  rulesIsHomeroomOfClass(fitria.uid, "CLS-9") === false,
  "Rules mirror: Fitria ditolak mengakses kelas wali kelas Alpenda (CLS-9)"
);
assert(
  rulesIsHomeroomOfClass(alpenda.uid, "CLS-9") === true,
  "Rules mirror: Alpenda Yuda Utama sah sebagai wali kelas CLS-9 (waliKelasId)"
);
assert(
  rulesIsSubjectTeacherAssigned(fitria.uid, "AY-2026-2027", "SEM-1", "MTK/7", "CLS 7") === true,
  "Rules mirror: Sanitized ID (MTK/7, CLS 7) cocok di pointer & isSubjectTeacherAssignedDirect"
);
assert(
  rulesIsSubjectTeacherAssigned(guruMapelBiasa.uid, "AY-2026-2027", "SEM-1", "FIQIH", "CLS-8") === true,
  "Rules mirror: Guru Mapel dengan teacherId sah (tanpa email/userId) diizinkan baca/tulis FIQIH CLS-8"
);
assert(
  rulesIsSubjectTeacherAssigned(guruMapelBiasa.uid, "AY-2026-2027", "SEM-1", "MTK/7", "CLS 7") === false,
  "Rules mirror: Guru Mapel ditolak mengakses mapel/kelas yang bukan penugasannya"
);
assert(
  rulesIsUserDocGuru(deactivatedUser.uid) === false,
  "Rules mirror: Akun status 'Nonaktif' ditolak oleh isUserDocActive / isUserDocGuru"
);

// ---------------------------------------------------------------------------
// 3. Semester 1 vs Semester 2 Active Assignment Gating & Homeroom Input Scoping
// ---------------------------------------------------------------------------
console.log("\n3. Semester 1 vs Semester 2 Gating & Wali Kelas Input Scoping:");

function resolveClassesForTeacherInput(params: {
  candidateTeacherIds: Set<string>;
  allClasses: Class[];
  periodPointers: Array<{ academicYearId: string; semesterId: string; classId: string; subjectId: string; teacherId?: string; isActive?: boolean }>;
  schedules: Array<{ classId: string; subjectId: string; teacherId: string }>;
}) {
  const { classIds } = resolveTeacherInputClassIds({
    academicYearId: "AY-2026-2027",
    semesterId: "SEM-1",
    candidateTeacherIds: params.candidateTeacherIds,
    periodPointers: params.periodPointers.map((p) => ({
      id: buildAssignmentDocId(p.academicYearId, p.semesterId, p.subjectId, p.classId),
      assignmentId: buildAssignmentDocId(p.academicYearId, p.semesterId, p.subjectId, p.classId),
      ...p,
      teacherId: p.teacherId || "",
      teacherName: p.teacherId ? "Guru" : "Belum Ditentukan",
      isActive: p.isActive !== false,
      updatedAt: ""
    })) as ActiveTeacherAssignmentPointer[],
    periodAssignments: [],
    schedules: params.schedules as Schedule[]
  });

  return params.allClasses.filter((c) => classIds.has(c.id!));
}

// Case A: Fitria is Wali Kelas VIII (CLS-8) where she teaches 0 subjects, and teaches MTK in CLS-7 (S1)
const fitriaInputS1 = resolveClassesForTeacherInput({
  candidateTeacherIds: new Set(candidatesFitria),
  allClasses: [cls7, cls8, cls9],
  periodPointers: [
    { academicYearId: "AY-2026-2027", semesterId: "SEM-1", classId: "CLS-7", subjectId: "MTK", teacherId: fitria.teacherId, isActive: true }
  ],
  schedules: []
});
assert(
  fitriaInputS1.length === 1 && fitriaInputS1[0].id === "CLS-7",
  "Wali Kelas Fitria hanya melihat CLS-7 (yang dia ajar) di Input Nilai, TIDAK memasukkan CLS-8 (kelas perwalian yang 0 mapel)"
);

// Case B: Semester 2 has isActive: true and schedules prepared, but NO active_teacher_assignments
const s2InputFitria = resolveClassesForTeacherInput({
  candidateTeacherIds: new Set(candidatesFitria),
  allClasses: [cls7, cls8, cls9],
  periodPointers: [],
  schedules: [
    { classId: "CLS-8", subjectId: "IPA", teacherId: fitria.teacherId }
  ]
});
assert(
  s2InputFitria.length === 0,
  "Semester 2 (tanpa active_teacher_assignments) TIDAK menganggap schedule sebagai penugasan aktif"
);

// Case C: Semester 1 initialized, pointer for (SUB-X, CLS-9) is placeholder teacherId: "" -> schedule fallback MUST be blocked to prevent permission-denied on Firestore
const s1PlaceholderAlpenda = resolveClassesForTeacherInput({
  candidateTeacherIds: new Set(getTeacherIdentityCandidates(alpenda)),
  allClasses: [cls7, cls8, cls9],
  periodPointers: [
    { academicYearId: "AY-2026-2027", semesterId: "SEM-1", classId: "CLS-7", subjectId: "FIQIH", teacherId: mahfudziah.teacherId, isActive: true },
    { academicYearId: "AY-2026-2027", semesterId: "SEM-1", classId: "CLS-9", subjectId: "SUB-X", teacherId: "", isActive: true }
  ],
  schedules: [
    { classId: "CLS-9", subjectId: "SUB-X", teacherId: alpenda.teacherId! }
  ]
});
assert(
  s1PlaceholderAlpenda.length === 0,
  "Semester 1 terinisialisasi dengan placeholder Belum Ditentukan (teacherId '') memblokir schedule fallback agar guru tidak mendapat izin palsu"
);

// ---------------------------------------------------------------------------
// 4. Error Classification & Non-Swallowing
// ---------------------------------------------------------------------------
console.log("\n4. Classified Firestore Error Handling:");

assert(
  classifyFirestoreError({ code: "permission-denied", message: "Missing or insufficient permissions." }) === "permission-denied",
  "classifyFirestoreError mengenali permission-denied"
);
assert(
  classifyFirestoreError({ code: "failed-precondition", message: "The query requires an index." }) === "failed-precondition",
  "classifyFirestoreError mengenali failed-precondition (index error)"
);
assert(
  classifyFirestoreError({ code: "not-found", message: "No document" }) === "not-found",
  "classifyFirestoreError mengenali not-found"
);
assert(
  classifyFirestoreError({ code: "unavailable", message: "Network offline" }) === "unavailable",
  "classifyFirestoreError mengenali unavailable"
);
assert(
  isPermissionDeniedFirestoreError({ code: "permission-denied" }) === true &&
    isPermissionDeniedFirestoreError({ code: "failed-precondition" }) === false,
  "isPermissionDeniedFirestoreError membedakan permission-denied vs failed-precondition"
);
const failedPrecondMsg = formatFirestoreErrorMessage({ code: "failed-precondition" }, "memuat monitoring");
assert(
  failedPrecondMsg.includes("failed-precondition") && !failedPrecondMsg.includes("Akses ditolak"),
  "formatFirestoreErrorMessage menghasilkan pesan failed-precondition yang akurat (bukan pesan permission-denied)"
);

// ---------------------------------------------------------------------------
// 5. Business Rules Preservation & Static Code Invariants
// ---------------------------------------------------------------------------
console.log("\n5. Business Rules Preservation & Static Invariants:");

const scheme: ERaporPondokScheme = {
  id: "S1",
  academicYearId: "AY-2026-2027",
  semesterId: "SEM-1",
  classId: "CLS-7",
  subjectId: "FIQIH",
  teacherId: mahfudziah.teacherId!,
  hasDaily: true,
  dailyCount: 2,
  dailyLabels: ["PH 1", "PH 2"],
  hasUts: true,
  hasSemester: true,
  weights: { daily: 40, uts: 30, semester: 30 },
  createdAt: "",
  updatedAt: ""
};

const calc = calculatePondokAssessmentResult({
  scheme,
  dailyScores: [80, 90],
  utsScore: 85,
  semesterScore: 90
});
assert(calc.dailyAverage === 85 && calc.finalScore === 87 && calc.isComplete === true, "Perhitungan bobot Pondok tetap akurat (PH=85, UTS=85, SAS=90 -> 87)");

const root = process.cwd();
const rulesSrc = fs.readFileSync(path.join(root, "firestore.rules"), "utf8");
const teacherInputSrc = fs.readFileSync(path.join(root, "src/pages/ERaporTeacherInput.tsx"), "utf8");
const homeroomViewSrc = fs.readFileSync(path.join(root, "src/pages/ERaporHomeroomView.tsx"), "utf8");
const monitoringViewSrc = fs.readFileSync(path.join(root, "src/pages/GradeCompletenessMonitoring.tsx"), "utf8");
const homeroomGuardSrc = fs.readFileSync(path.join(root, "src/components/HomeroomRouteGuard.tsx"), "utf8");

assert(rulesSrc.includes("function isUserDocActive()"), "firestore.rules memiliki helper isUserDocActive()");
assert(
  rulesSrc.includes("function isSubjectTeacherAssignedDirect(ayId, semId, subId, clsId) {\n      return isSubjectTeacherAssigned(ayId, semId, subId, clsId);"),
  "firestore.rules isSubjectTeacherAssignedDirect mendelegasikan langsung ke isSubjectTeacherAssigned (sanitized)"
);
assert(!teacherInputSrc.includes("isHomeroomClass(c)"), "ERaporTeacherInput tidak lagi memasukkan homeroom-only class ke dropdown Input Nilai guru");
assert(teacherInputSrc.includes("hasActivePeriodAssignments"), "ERaporTeacherInput memvalidasi periode yang memiliki active assignments");
assert(homeroomViewSrc.includes("masterError") && homeroomViewSrc.includes("classLoadError"), "ERaporHomeroomView menampilkan error eksplisit (masterError & classLoadError)");
assert(monitoringViewSrc.includes("errorMessage && authorizedClasses.length === 0"), "GradeCompletenessMonitoring membedakan gagal muat master vs bukan wali kelas");
assert(homeroomGuardSrc.includes("Gagal Memverifikasi Status Wali Kelas"), "HomeroomRouteGuard menampilkan error verifikasi dengan tombol coba lagi");

console.log("\n========================================================");
console.log(`TOTAL TESTS: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
console.log("========================================================\n");

if (failed > 0) {
  process.exit(1);
}
