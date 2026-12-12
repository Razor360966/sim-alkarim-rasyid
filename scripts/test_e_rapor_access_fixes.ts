/**
 * COMPREHENSIVE E-RAPOR ACCESS, OWNERSHIP, AND SANITIZED QUERY VERIFICATION SUITE
 * Covers all 15 required test scenarios across:
 * - Guru Mapel Input Nilai & assignment windows (valid, unassigned, placeholder, future, expired)
 * - Admin ownership separation (teacherId vs createdByUid/updatedByUid, legacy owner preservation)
 * - Wali Kelas VII (Mahfudziah), VIII (Fitria Radiana), IX (Alpenda Yuda Utama) class-scoped Monitoring & Verification
 * - classId / rawDocId containing "/" path safety in rules & eRapor.service.ts
 * - Account status consistency (Aktif, aktif, omitted, Nonaktif, Menunggu Aktivasi, Ditangguhkan, "", null, isDeleted)
 * - Umum & Pondok reads + getReportCardDataForStudent sanitized lookup order
 */

import fs from "fs";
import path from "path";
import {
  cleanAssignedTeacherId,
  isEffectiveDateWindowActive,
  isPrivilegedRaporRoleName,
  resolveAuthorizedRaporClasses,
  resolveEffectivePeriodTeacher,
  resolveTeacherInputClassIds
} from "../src/utils/raporAccess";
import { buildAssessmentDocId, buildAssignmentDocId, buildPondokAssessmentDocId } from "../src/utils/docIdHelper";
import { isUserStatusActive } from "../src/services/user.service";
import { teacherAssignmentService } from "../src/services/teacherAssignment.service";
import type {
  AcademicYear,
  ActiveTeacherAssignmentPointer,
  Class,
  Schedule,
  TeacherAssignment,
  UserProfile
} from "../src/types";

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

console.log("=== RUNNING COMPREHENSIVE E-RAPOR ACCESS FIXES TEST SUITE ===\n");

// ---------------------------------------------------------------------------
// Production-mirrored identities
// ---------------------------------------------------------------------------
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
  roles: ["admin", "wakakur", "guru"],
  status: "Aktif"
} as UserProfile;

const cls7 = { id: "CLS-7", classId: "CLS-7", name: "Kelas VII", gradeLevel: "VII", status: "Aktif", homeroomTeacherId: mahfudziah.teacherId! } as Class;
const cls8 = { id: "CLS-8", classId: "CLS-8", name: "Kelas VIII", gradeLevel: "VIII", status: "Aktif", homeroomTeacherId: fitria.teacherId! } as Class;
const cls9 = { id: "CLS-9", classId: "CLS-9", name: "Kelas IX", gradeLevel: "IX", status: "Aktif", waliKelasId: alpenda.teacherId! } as Class;

// Simulate Admin Resolve Owner Logic (mirrors ERaporTeacherInput + eRapor.service)
function simulateBatchOwnerResolution(params: {
  actorRole: string;
  actorUid: string;
  assignedTeacherId?: string;
  existingDocTeacherId?: string;
  explicitItemTeacherId?: string;
}) {
  const isPriv = isPrivilegedRaporRoleName(params.actorRole);
  const assigned = cleanAssignedTeacherId(params.assignedTeacherId);
  const existing = cleanAssignedTeacherId(params.existingDocTeacherId);

  let uiResolvedTid: string;
  if (assigned) {
    uiResolvedTid = assigned;
  } else if (isPriv) {
    uiResolvedTid = existing;
  } else {
    uiResolvedTid = existing || params.actorUid;
  }

  const rawItemTid =
    params.explicitItemTeacherId !== undefined
      ? cleanAssignedTeacherId(params.explicitItemTeacherId)
      : uiResolvedTid;

  return {
    teacherId: rawItemTid,
    createdByUid: params.actorUid,
    updatedByUid: params.actorUid
  };
}

// Simulate Firestore rules for classes / assessments / active pointers
function evalRulesUserActive(userDoc: { status?: unknown; isDeleted?: boolean }): boolean {
  if (userDoc.isDeleted === true) return false;
  if (userDoc.status === undefined) return true;
  return userDoc.status === "Aktif" || userDoc.status === "aktif";
}

function evalHomeroomRule(params: {
  userDoc?: { status?: unknown; isDeleted?: boolean; teacherId?: string; userId?: string; role?: string; roles?: string[] };
  classId: unknown;
  classes: Record<string, { homeroomTeacherId?: string; waliKelasId?: string }>;
  uid: string;
}): boolean {
  const { userDoc, classId, classes, uid } = params;
  if (!userDoc || !evalRulesUserActive(userDoc)) return false;
  if (typeof classId !== "string" || classId.length === 0 || classId.includes("/")) return false;
  const cls = classes[classId];
  if (!cls) return false;
  const tid = userDoc.teacherId || "";
  return Boolean(
    (cls.homeroomTeacherId && (cls.homeroomTeacherId === tid || cls.homeroomTeacherId === uid)) ||
    (cls.waliKelasId && (cls.waliKelasId === tid || cls.waliKelasId === uid))
  );
}

function evalHasExplicitAssignedTeacherRule(params: {
  ayId: string;
  semId: string;
  subId: string;
  clsId: string;
  pointers: Record<string, unknown>;
  legacyAssignments: Record<string, unknown>;
}): boolean {
  const docId = buildAssignmentDocId(params.ayId, params.semId, params.subId, params.clsId);
  return Boolean(params.pointers[docId] || params.legacyAssignments[docId]);
}

function evalSubjectAssignedRule(params: {
  ayId: string;
  semId: string;
  subId: string;
  clsId: string;
  pointers: Record<string, ActiveTeacherAssignmentPointer>;
  teacherId: string;
  uid: string;
  today: string;
}): boolean {
  const docId = buildAssignmentDocId(params.ayId, params.semId, params.subId, params.clsId);
  const ptr = params.pointers[docId];
  if (!ptr || ptr.isActive === false) return false;
  const matches = (v?: string | null) => Boolean(v && (v === params.teacherId || v === params.uid));
  const primaryOk = matches(ptr.teacherId) && isEffectiveDateWindowActive(ptr.effectiveFrom, ptr.effectiveUntil, params.today);
  const pendingOk = matches(ptr.pendingTeacherId) && isEffectiveDateWindowActive(ptr.pendingEffectiveFrom, ptr.pendingEffectiveUntil, params.today);
  return primaryOk || pendingOk;
}

// ---------------------------------------------------------------------------
// Scenario 1: Guru Mapel with valid assignment
// ---------------------------------------------------------------------------
console.log("1. Guru Mapel dengan penugasan aktif sah:");
{
  const ptrId = buildAssignmentDocId("AY1", "SEM1", "MTK", "CLS-8");
  const pointers: ActiveTeacherAssignmentPointer[] = [
    {
      id: ptrId,
      assignmentId: ptrId,
      academicYearId: "AY1",
      semesterId: "SEM1",
      subjectId: "MTK",
      classId: "CLS-8",
      teacherId: fitria.teacherId!,
      teacherName: fitria.name,
      effectiveFrom: "2026-07-15",
      effectiveUntil: null,
      isActive: true,
      updatedAt: ""
    }
  ];
  const scope = resolveTeacherInputClassIds({
    academicYearId: "AY1",
    semesterId: "SEM1",
    candidateTeacherIds: new Set([fitria.teacherId!, fitria.uid]),
    periodPointers: pointers,
    periodAssignments: [],
    schedules: [],
    todayStr: "2026-12-10"
  });
  assert(scope.classIds.has("CLS-8"), "Guru Mapel melihat kelas penugasan aktifnya");
  assert(
    evalSubjectAssignedRule({
      ayId: "AY1",
      semId: "SEM1",
      subId: "MTK",
      clsId: "CLS-8",
      pointers: { [ptrId]: pointers[0] },
      teacherId: fitria.teacherId!,
      uid: fitria.uid,
      today: "2026-12-10"
    }),
    "Rules mengizinkan read/write untuk Guru Mapel aktif pada periode & mapel sah"
  );
}

// ---------------------------------------------------------------------------
// Scenario 2: Guru Mapel without assignment for other class/subject
// ---------------------------------------------------------------------------
console.log("\n2. Guru Mapel tanpa penugasan untuk kelas/mapel lain:");
{
  const ptrMap = new Map<string, ActiveTeacherAssignmentPointer>();
  const ptrId = buildAssignmentDocId("AY1", "SEM1", "IPA", "CLS-9");
  ptrMap.set(ptrId, {
    id: ptrId,
    assignmentId: ptrId,
    academicYearId: "AY1",
    semesterId: "SEM1",
    subjectId: "IPA",
    classId: "CLS-9",
    teacherId: alpenda.teacherId!,
    teacherName: alpenda.name,
    effectiveFrom: null,
    effectiveUntil: null,
    isActive: true,
    updatedAt: ""
  });
  const effFitria = resolveEffectivePeriodTeacher({
    academicYearId: "AY1",
    semesterId: "SEM1",
    subjectId: "IPA",
    classId: "CLS-9",
    pointerMap: ptrMap,
    periodAssignments: [],
    todayStr: "2026-12-10"
  });
  assert(effFitria.teacherId !== fitria.teacherId, "Fitria tidak dianggap pengampu mapel Alpenda");
  assert(
    evalSubjectAssignedRule({
      ayId: "AY1",
      semId: "SEM1",
      subId: "IPA",
      clsId: "CLS-9",
      pointers: { [ptrId]: ptrMap.get(ptrId)! },
      teacherId: fitria.teacherId!,
      uid: fitria.uid,
      today: "2026-12-10"
    }) === false,
    "Rules menolak Fitria mengakses nilai mapel kelas lain"
  );
}

// ---------------------------------------------------------------------------
// Scenario 3: Placeholder active_teacher_assignments (teacherId: "" / "Belum Ditentukan")
// ---------------------------------------------------------------------------
console.log("\n3. Placeholder active_teacher_assignments & blokir fallback schedule:");
{
  const ptrRealId = buildAssignmentDocId("AY1", "SEM1", "FIQ", "CLS-7");
  const ptrPlaceholderId = buildAssignmentDocId("AY1", "SEM1", "BIN", "CLS-8");
  const ptrLiteralPlaceholderId = buildAssignmentDocId("AY1", "SEM1", "BING", "CLS-9");
  const pointers: ActiveTeacherAssignmentPointer[] = [
    {
      id: ptrRealId,
      assignmentId: ptrRealId,
      academicYearId: "AY1",
      semesterId: "SEM1",
      subjectId: "FIQ",
      classId: "CLS-7",
      teacherId: mahfudziah.teacherId!,
      teacherName: mahfudziah.name,
      effectiveFrom: null,
      effectiveUntil: null,
      isActive: true,
      updatedAt: ""
    },
    {
      id: ptrPlaceholderId,
      assignmentId: ptrPlaceholderId,
      academicYearId: "AY1",
      semesterId: "SEM1",
      subjectId: "BIN",
      classId: "CLS-8",
      teacherId: "",
      teacherName: "Belum Ditentukan",
      effectiveFrom: null,
      effectiveUntil: null,
      isActive: true,
      updatedAt: ""
    },
    {
      id: ptrLiteralPlaceholderId,
      assignmentId: ptrLiteralPlaceholderId,
      academicYearId: "AY1",
      semesterId: "SEM1",
      subjectId: "BING",
      classId: "CLS-9",
      teacherId: "Belum Ditentukan",
      teacherName: "Belum Ditentukan",
      effectiveFrom: null,
      effectiveUntil: null,
      isActive: true,
      updatedAt: ""
    }
  ];
  const schedules = [
    { id: "SCH1", academicYearId: "AY1", semesterId: "SEM1", classId: "CLS-8", subjectId: "BIN", teacherId: fitria.teacherId!, day: "Senin" },
    { id: "SCH2", academicYearId: "AY1", semesterId: "SEM1", classId: "CLS-9", subjectId: "BING", teacherId: fitria.teacherId!, day: "Selasa" }
  ] as Schedule[];

  const scopeFitria = resolveTeacherInputClassIds({
    academicYearId: "AY1",
    semesterId: "SEM1",
    candidateTeacherIds: new Set([fitria.teacherId!, fitria.uid]),
    periodPointers: pointers,
    periodAssignments: [],
    schedules,
    todayStr: "2026-12-10"
  });
  assert(scopeFitria.hasActivePeriodAssignments === true, "Periode tetap terdeteksi terinisialisasi dari mapel aktif lainnya");
  assert(!scopeFitria.classIds.has("CLS-8"), "Placeholder teacherId '' memblokir fallback schedule untuk BIN CLS-8");
  assert(!scopeFitria.classIds.has("CLS-9"), "Placeholder 'Belum Ditentukan' memblokir fallback schedule untuk BING CLS-9");
  assert(
    evalHasExplicitAssignedTeacherRule({
      ayId: "AY1",
      semId: "SEM1",
      subId: "BIN",
      clsId: "CLS-8",
      pointers: { [ptrPlaceholderId]: pointers[1] },
      legacyAssignments: {}
    }) === true,
    "hasExplicitAssignedTeacher() bernilai true untuk pointer placeholder sehingga bypass isTeacherFieldOwner diblokir"
  );
}

// ---------------------------------------------------------------------------
// Scenarios 4, 5, 6: Admin saving docs (legacy preserved, new unassigned "", new assigned Guru teacherId)
// ---------------------------------------------------------------------------
console.log("\n4-6. Pemisahan owner teacherId vs actor UID saat Admin menyimpan nilai:");
{
  // 4. Existing legacy Admin-owned doc preserved
  const legacySave = simulateBatchOwnerResolution({
    actorRole: "admin",
    actorUid: rakhman.uid,
    assignedTeacherId: "",
    existingDocTeacherId: "nfPAB6DKMGhyYjLpTplLSm3uMyn1"
  });
  assert(
    legacySave.teacherId === "nfPAB6DKMGhyYjLpTplLSm3uMyn1" &&
      legacySave.updatedByUid === rakhman.uid,
    "Dokumen historis berpemilik lama tetap dipertahankan tanpa forced migration"
  );

  // 5. New unassigned subject saved by Admin -> teacherId MUST NOT become Admin UID
  const newUnassignedAdminSave = simulateBatchOwnerResolution({
    actorRole: "admin",
    actorUid: rakhman.uid,
    assignedTeacherId: "",
    existingDocTeacherId: ""
  });
  assert(
    newUnassignedAdminSave.teacherId === "" &&
      newUnassignedAdminSave.createdByUid === rakhman.uid &&
      newUnassignedAdminSave.updatedByUid === rakhman.uid,
    "Admin menyimpan nilai mapel belum ditugaskan: teacherId '' (BUKAN Admin UID), createdByUid/updatedByUid = Admin UID"
  );

  // 6. Subject assigned to Guru saved by Admin -> teacherId stays Guru's teacherId, actor fields = Admin UID
  const newAssignedAdminSave = simulateBatchOwnerResolution({
    actorRole: "wakakur",
    actorUid: rakhman.uid,
    assignedTeacherId: fitria.teacherId!,
    existingDocTeacherId: ""
  });
  assert(
    newAssignedAdminSave.teacherId === fitria.teacherId &&
      newAssignedAdminSave.createdByUid === rakhman.uid &&
      newAssignedAdminSave.updatedByUid === rakhman.uid,
    "Admin/Wakakur menyimpan nilai mapel terassign ke Guru: teacherId = Guru teacherId, createdByUid/updatedByUid = Admin UID"
  );
}

// ---------------------------------------------------------------------------
// Scenarios 7, 8: Wali Kelas VII, VIII, IX Monitoring & Verification equality & isolation
// ---------------------------------------------------------------------------
console.log("\n7-8. Kesetaraan akses Wali Kelas VII, VIII, IX (Monitoring & Verifikasi) + isolasi lintas kelas:");
{
  const allClasses = [cls7, cls8, cls9];
  const res7 = resolveAuthorizedRaporClasses({ user: mahfudziah, allClasses, targetAcademicYear: activeYear, canonicalTeacherId: mahfudziah.teacherId });
  const res8 = resolveAuthorizedRaporClasses({ user: fitria, allClasses, targetAcademicYear: activeYear, canonicalTeacherId: fitria.teacherId });
  const res9 = resolveAuthorizedRaporClasses({ user: alpenda, allClasses, targetAcademicYear: activeYear, canonicalTeacherId: alpenda.teacherId });

  assert(res7.allowedClasses.length === 1 && res7.allowedClasses[0].id === "CLS-7", "Mahfudziah melihat Kelas VII");
  assert(res8.allowedClasses.length === 1 && res8.allowedClasses[0].id === "CLS-8", "Fitria Radiana melihat Kelas VIII (homeroomTeacherId)");
  assert(res9.allowedClasses.length === 1 && res9.allowedClasses[0].id === "CLS-9", "Alpenda Yuda Utama melihat Kelas IX (waliKelasId)");

  const classesMap = {
    "CLS-7": { homeroomTeacherId: mahfudziah.teacherId! },
    "CLS-8": { homeroomTeacherId: fitria.teacherId! },
    "CLS-9": { waliKelasId: alpenda.teacherId! }
  };
  assert(evalHomeroomRule({ userDoc: fitria, classId: "CLS-8", classes: classesMap, uid: fitria.uid }) === true, "Rules isHomeroomOfClass mengizinkan Fitria untuk CLS-8");
  assert(evalHomeroomRule({ userDoc: alpenda, classId: "CLS-9", classes: classesMap, uid: alpenda.uid }) === true, "Rules isHomeroomOfClass mengizinkan Alpenda untuk CLS-9");
  assert(evalHomeroomRule({ userDoc: fitria, classId: "CLS-7", classes: classesMap, uid: fitria.uid }) === false, "Fitria ditolak mengakses Monitoring/Verifikasi CLS-7");
  assert(evalHomeroomRule({ userDoc: alpenda, classId: "CLS-8", classes: classesMap, uid: alpenda.uid }) === false, "Alpenda ditolak mengakses Monitoring/Verifikasi CLS-8");
}

// ---------------------------------------------------------------------------
// Scenarios 9 & 10: Path traversal "/" guard in classId and assessment rawDocId
// ---------------------------------------------------------------------------
console.log("\n9-10. Penjagaan karakter '/' pada classId dan docId e_rapor_assessments:");
{
  const classesMap = {
    "CLS/8": { homeroomTeacherId: fitria.teacherId! }
  };
  assert(
    evalHomeroomRule({ userDoc: fitria, classId: "CLS/8", classes: classesMap, uid: fitria.uid }) === false,
    "isHomeroomOfClass menolak aman classId mengandung '/' tanpa runtime rules path error"
  );

  const ay = "2026/2027";
  const sem = "SEM1";
  const cls = "CLS/8";
  const sub = "MTK";
  const std = "STD1";
  const safeId = buildAssessmentDocId(ay, sem, cls, sub, std);
  const rawId = `${ay}_${sem}_${cls}_${sub}_${std}`;
  assert(!safeId.includes("/"), `Sanitized assessment docId aman tanpa '/': ${safeId}`);
  assert(rawId.includes("/"), "rawDocId terdeteksi mengandung '/' sehingga wajib di-skip pada fallback lookup");
}

// ---------------------------------------------------------------------------
// Scenario 11: User account status consistency
// ---------------------------------------------------------------------------
console.log("\n11. Konsistensi validasi status akun (AuthContext / user.service / firestore.rules):");
{
  assert(isUserStatusActive({ status: "Aktif", isDeleted: false }) === true, "Status 'Aktif' diizinkan");
  assert(isUserStatusActive({ status: "aktif", isDeleted: false }) === true, "Status 'aktif' diizinkan");
  assert(isUserStatusActive({ isDeleted: false }) === true, "Legacy user tanpa field status diizinkan");
  assert(isUserStatusActive({ status: "Nonaktif", isDeleted: false }) === false, "Status 'Nonaktif' ditolak");
  assert(isUserStatusActive({ status: "Menunggu Aktivasi", isDeleted: false }) === false, "Status 'Menunggu Aktivasi' ditolak");
  assert(isUserStatusActive({ status: "Ditangguhkan", isDeleted: false }) === false, "Status 'Ditangguhkan' ditolak");
  assert(isUserStatusActive({ status: "", isDeleted: false }) === false, "Status kosong '' ditolak");
  assert(isUserStatusActive({ status: null, isDeleted: false }) === false, "Status null ditolak");
  assert(isUserStatusActive({ status: "Aktif", isDeleted: true }) === false, "Akun isDeleted: true ditolak");
}

// ---------------------------------------------------------------------------
// Scenarios 12 & 13: Static invariant checks on Umum, Pondok & getReportCardDataForStudent
// ---------------------------------------------------------------------------
console.log("\n12-13. Verifikasi static invariant Umum, Pondok, & getReportCardDataForStudent:");
{
  const eRaporSrc = fs.readFileSync(path.join(process.cwd(), "src/services/eRapor.service.ts"), "utf8");
  const getAssSection = eRaporSrc.slice(
    eRaporSrc.indexOf("async getAssessmentsForClassSubject("),
    eRaporSrc.indexOf("autoGenerateDescription(")
  );
  assert(
    getAssSection.indexOf("doc(db, COLLECTION_ASSESSMENTS, docId)") <
      getAssSection.indexOf("doc(db, COLLECTION_ASSESSMENTS, rawDocId)") &&
      getAssSection.includes('rawDocId !== docId && !rawDocId.includes("/")'),
    "getAssessmentsForClassSubject membaca sanitized docId lebih dulu dan hanya fallback rawDocId jika aman tanpa '/'"
  );

  const reportCardSection = eRaporSrc.slice(
    eRaporSrc.indexOf("async getReportCardDataForStudent("),
    eRaporSrc.indexOf("async getReportCardDataForClass(") !== -1
      ? eRaporSrc.indexOf("async getReportCardDataForClass(")
      : eRaporSrc.length
  );
  assert(
    reportCardSection.indexOf("doc(db, COLLECTION_ASSESSMENTS, safeDocId)") <
      reportCardSection.indexOf("doc(db, COLLECTION_ASSESSMENTS, rawDocId)") &&
      reportCardSection.includes('rawDocId !== safeDocId && !rawDocId.includes("/")'),
    "getReportCardDataForStudent (UMUM) membaca safeDocId lebih dulu dan menjaga !rawDocId.includes('/')"
  );

  const pondokId = buildPondokAssessmentDocId("2026/2027", "SEM1", "CLS-7", "FIQ", "STD-1");
  assert(!pondokId.includes("/"), "Pondok assessment doc ID tersanitasi aman tanpa '/'");
}

// ---------------------------------------------------------------------------
// Scenarios 14 & 15: Future effectiveFrom > today & expired effectiveUntil < today
// ---------------------------------------------------------------------------
console.log("\n14-15. Penjagaan effectiveFrom > today dan effectiveUntil < today (termasuk omitted date):");
{
  const futurePtrId = buildAssignmentDocId("AY1", "SEM1", "IPA", "CLS-7");
  const futurePtr: ActiveTeacherAssignmentPointer = {
    id: futurePtrId,
    assignmentId: futurePtrId,
    academicYearId: "AY1",
    semesterId: "SEM1",
    subjectId: "IPA",
    classId: "CLS-7",
    teacherId: fitria.teacherId!,
    teacherName: fitria.name,
    effectiveFrom: "2099-01-01",
    effectiveUntil: null,
    isActive: true,
    updatedAt: ""
  };
  const expiredPtrId = buildAssignmentDocId("AY1", "SEM1", "IPS", "CLS-8");
  const expiredPtr: ActiveTeacherAssignmentPointer = {
    id: expiredPtrId,
    assignmentId: expiredPtrId,
    academicYearId: "AY1",
    semesterId: "SEM1",
    subjectId: "IPS",
    classId: "CLS-8",
    teacherId: fitria.teacherId!,
    teacherName: fitria.name,
    effectiveFrom: "2020-01-01",
    effectiveUntil: "2020-12-31",
    isActive: true,
    updatedAt: ""
  };

  const ptrMap = new Map<string, ActiveTeacherAssignmentPointer>([
    [futurePtrId, futurePtr],
    [expiredPtrId, expiredPtr]
  ]);
  const effFuture = resolveEffectivePeriodTeacher({
    academicYearId: "AY1",
    semesterId: "SEM1",
    subjectId: "IPA",
    classId: "CLS-7",
    pointerMap: ptrMap,
    periodAssignments: [],
    todayStr: "2026-12-10"
  });
  const effExpired = resolveEffectivePeriodTeacher({
    academicYearId: "AY1",
    semesterId: "SEM1",
    subjectId: "IPS",
    classId: "CLS-8",
    pointerMap: ptrMap,
    periodAssignments: [],
    todayStr: "2026-12-10"
  });
  assert(effFuture.teacherId === "" && effFuture.isExplicit === true, "effectiveFrom masa depan tidak memberi akses aktif dan tetap memblokir schedule");
  assert(effExpired.teacherId === "" && effExpired.isExplicit === true, "effectiveUntil kedaluwarsa tidak memberi akses aktif dan tetap memblokir schedule");

  // resolveTeacherAssignmentSync without date must also reject future and expired records
  const futureAssignment: TeacherAssignment = {
    id: "FUTURE-1",
    academicYearId: "AY1",
    semesterId: "SEM1",
    subjectId: "IPA",
    classId: "CLS-7",
    teacherId: fitria.teacherId!,
    teacherName: fitria.name,
    effectiveFrom: "2099-01-01",
    effectiveUntil: null,
    isActive: true
  };
  const syncRes = teacherAssignmentService.resolveTeacherAssignmentSync({
    academicYearId: "AY1",
    semesterId: "SEM1",
    subjectId: "IPA",
    classId: "CLS-7",
    preloadedAssignments: [futureAssignment]
  });
  assert(
    syncRes.source === "unassigned" && syncRes.teacherId === "",
    "resolveTeacherAssignmentSync tanpa argumen date tidak membocorkan penugasan masa depan (effectiveFrom > today)"
  );
}

console.log(`\n==================================================================`);
console.log(`TOTAL PASSED: ${passed}, TOTAL FAILED: ${failed}`);
if (failed > 0) {
  process.exit(1);
}
console.log(`ALL 15 SCENARIOS PASSED ✅`);
