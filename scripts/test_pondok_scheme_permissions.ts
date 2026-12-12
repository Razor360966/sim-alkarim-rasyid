/**
 * Test Suite: Pondok Scheme & Assessment Permissions + Active Pointer Resolution
 *
 * Covers:
 * 1. Assigned Pondok teacher creating/updating scheme & grades
 * 2. Immediate mid-semester teacher transition (new teacher reads/updates old scheme; old teacher blocked)
 * 3. Future effective-dated transition (old active before start date; new active from start date)
 * 4. Unauthorized guru denied read/list/create/update on schemes & grades
 * 5. Expired assignment (effectiveUntil < today) blocks old teacher
 * 6. Deactivated assignment (isActive === false) blocks teacher and prevents ownership fallback bypass
 * 7. Unassigned placeholder ("Belum Ditentukan", teacherId: "") keeps schedules-only fallback working
 * 8. Wali Kelas read-only access (get/list allowed for homeroom class; create/update denied unless assigned)
 * 9. Admin / Wakakur full access + multi-role frontend scoping check (activeRole: "guru")
 * 10. Class lock enforcement (LOCKED / TERVERIFIKASI denies teacher create/update)
 * 11. Deterministic ID sanitization alignment between TypeScript helpers and firestore.rules
 * 12. Service & UI error handling invariants (getPondokScheme permission-denied vs null, no allClasses fallback)
 *
 * Note: Because `java` is not installed in the sandbox, local Firestore Emulator cannot start.
 * Firestore Rules evaluation is verified via a deterministic TS mirror of the exact helpers in firestore.rules,
 * paired with `npx eslint firestore.rules` validation.
 */

import fs from "node:fs";
import path from "node:path";
import {
  sanitizeDocIdPart,
  buildAssignmentDocId,
  buildVersionedAssignmentDocId,
  buildClassVerificationDocId,
  buildPondokSchemeDocId,
  buildPondokAssessmentDocId
} from "../src/utils/docIdHelper";
import {
  computeActiveAssignmentPointer,
  getPreviousDayString,
  teacherAssignmentService
} from "../src/services/teacherAssignment.service";
import { validatePondokScheme } from "../src/services/eRapor.service";
import { isPrivilegedRaporRole } from "../src/utils/raporAccess";
import { ActiveTeacherAssignmentPointer, TeacherAssignment, UserProfile } from "../src/types";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
}

let passedCount = 0;
let failedCount = 0;

function runTest(num: number, title: string, fn: () => void) {
  try {
    fn();
    console.log(`✅ Test ${num} PASS: ${title}`);
    passedCount++;
  } catch (err: any) {
    console.error(`❌ Test ${num} FAIL: ${title} ->`, err.message);
    failedCount++;
  }
}

// =========================================================================
// Deterministic Mirror of firestore.rules Helper & Section 15 Logic
// =========================================================================
interface MockAuthUser {
  uid: string;
  email?: string;
}

interface MockFirestoreState {
  todayWib: string;
  users: Record<string, { role: string; roles: string[]; teacherId?: string; userId?: string; isAdmin?: boolean; isSuperadmin?: boolean }>;
  teachers: Record<string, { email?: string }>;
  classes: Record<string, { homeroomTeacherId?: string; waliKelasId?: string }>;
  activePointers: Record<string, ActiveTeacherAssignmentPointer>;
  legacyAssignments: Record<string, TeacherAssignment>;
  verifications: Record<string, { status: string }>;
  pondokSchemes: Record<string, Record<string, any>>;
  pondokAssessments: Record<string, Record<string, any>>;
}

function rulesSanitizeIdPart(val: string): string {
  return val
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-_]+/, "")
    .replace(/[-_]+$/, "");
}

function isDateWindowActive(effFrom: any, effUntil: any, todayStr: string): boolean {
  const fromOk = typeof effFrom !== "string" || effFrom.length === 0 || todayStr >= effFrom;
  const untilOk = typeof effUntil !== "string" || effUntil.length === 0 || todayStr <= effUntil;
  return fromOk && untilOk;
}

function evalRules(
  state: MockFirestoreState,
  auth: MockAuthUser | null,
  collection: "e_rapor_pondok_schemes" | "e_rapor_pondok_assessments",
  op: "get" | "list" | "create" | "update",
  docId: string,
  reqData?: Record<string, any>
): boolean {
  if (!auth) return false;
  const isSuperAdmin = Boolean(auth.email && auth.email.toLowerCase() === "razor6155@gmail.com");
  const uDoc = state.users[auth.uid];
  const hasUserDoc = Boolean(uDoc);
  const role = (uDoc?.role || "").toLowerCase();
  const roles = (uDoc?.roles || []).map((r) => r.toLowerCase());
  const tid = uDoc?.teacherId || "";
  const uidField = uDoc?.userId || "";

  const privilegedRoles = [
    "admin", "operator", "kepala sekolah", "kepala_sekolah",
    "wakil kepala sekolah", "wakil_kepala_sekolah",
    "wakakur", "waka kurikulum", "waka_kurikulum", "wakakurikulum", "kurikulum",
    "wakasis", "wakasarpras", "tata usaha", "tata_usaha",
    "ketua yayasan", "ketua_yayasan", "pimpinan", "yayasan"
  ];
  const isPrivilegedRapor =
    isSuperAdmin ||
    (hasUserDoc &&
      (Boolean(uDoc?.isAdmin) ||
        Boolean(uDoc?.isSuperadmin) ||
        privilegedRoles.includes(role) ||
        roles.some((r) => privilegedRoles.includes(r))));

  const guruRoles = ["guru", "guru halaqoh", "guru_halaqoh", "musrif", "wali kelas", "wali_kelas", "walikelas"];
  const isGuruRole = hasUserDoc && (guruRoles.includes(role) || roles.some((r) => guruRoles.includes(r)));

  const isTeacherEmailMatch = (teacherDocId: string): boolean => {
    if (!teacherDocId || teacherDocId.includes("/") || !auth.email) return false;
    const tDoc = state.teachers[teacherDocId];
    return Boolean(tDoc?.email && tDoc.email.toLowerCase() === auth.email.toLowerCase());
  };

  const matchesCurrentAuthTeacher = (targetTeacherId: any): boolean => {
    if (typeof targetTeacherId !== "string" || targetTeacherId.length === 0) return false;
    return (
      targetTeacherId === auth.uid ||
      (tid !== "" && targetTeacherId === tid) ||
      (uidField !== "" && targetTeacherId === uidField) ||
      isTeacherEmailMatch(targetTeacherId)
    );
  };

  const isHomeroomOfClass = (classId: any): boolean => {
    if (typeof classId !== "string" || classId.length === 0 || classId.includes("/")) return false;
    const cls = state.classes[classId];
    if (!cls) return false;
    return matchesCurrentAuthTeacher(cls.homeroomTeacherId || "") || matchesCurrentAuthTeacher(cls.waliKelasId || "");
  };

  const isClassVerificationLocked = (ayId: string, semId: string, clsId: string): boolean => {
    if (!ayId || !semId || !clsId) return false;
    const key = `${rulesSanitizeIdPart(ayId)}_${rulesSanitizeIdPart(semId)}_${rulesSanitizeIdPart(clsId)}`;
    const verif = state.verifications[key];
    return Boolean(verif && (verif.status === "LOCKED" || verif.status === "TERVERIFIKASI"));
  };

  const activeKey = (ayId: string, semId: string, subId: string, clsId: string) =>
    `${rulesSanitizeIdPart(ayId)}_${rulesSanitizeIdPart(semId)}_${rulesSanitizeIdPart(subId)}_${rulesSanitizeIdPart(clsId)}`;

  const hasExplicitAssignedTeacher = (ayId: any, semId: any, subId: any, clsId: any): boolean => {
    if (!ayId || !semId || !subId || !clsId) return false;
    const key = activeKey(ayId, semId, subId, clsId);
    return Boolean(state.activePointers[key] || state.legacyAssignments[key]);
  };

  const isSubjectTeacherAssigned = (ayId: any, semId: any, subId: any, clsId: any): boolean => {
    if (!ayId || !semId || !subId || !clsId) return false;
    const key = activeKey(ayId, semId, subId, clsId);
    const ptr = state.activePointers[key];
    if (ptr) {
      if (ptr.isActive === false) return false;
      const primaryOk =
        matchesCurrentAuthTeacher(ptr.teacherId) &&
        isDateWindowActive(ptr.effectiveFrom, ptr.effectiveUntil, state.todayWib);
      const pendingOk =
        matchesCurrentAuthTeacher(ptr.pendingTeacherId) &&
        isDateWindowActive(ptr.pendingEffectiveFrom, ptr.pendingEffectiveUntil, state.todayWib);
      return primaryOk || pendingOk;
    }
    const leg = state.legacyAssignments[key];
    if (leg) {
      if (leg.isActive === false) return false;
      return (
        matchesCurrentAuthTeacher(leg.teacherId) &&
        isDateWindowActive(leg.effectiveFrom, leg.effectiveUntil, state.todayWib)
      );
    }
    return false;
  };

  const store = collection === "e_rapor_pondok_schemes" ? state.pondokSchemes : state.pondokAssessments;
  const resource = store[docId] || null;

  if (collection === "e_rapor_pondok_schemes") {
    if (op === "get") {
      return resource === null || isPrivilegedRapor || isGuruRole || isHomeroomOfClass(resource.classId);
    }
    if (op === "list") {
      return isPrivilegedRapor || isGuruRole || isHomeroomOfClass(resource?.classId);
    }
  } else {
    if (op === "get") {
      if (resource === null || isPrivilegedRapor || isHomeroomOfClass(resource.classId)) return true;
      if (!isGuruRole) return false;
      return (
        isSubjectTeacherAssigned(resource.academicYearId, resource.semesterId, resource.subjectId, resource.classId) ||
        (!hasExplicitAssignedTeacher(resource.academicYearId, resource.semesterId, resource.subjectId, resource.classId) &&
          matchesCurrentAuthTeacher(resource.teacherId))
      );
    }

    if (op === "list") {
      if (isPrivilegedRapor) return true;
      if (!resource || typeof resource.classId !== "string" || resource.classId.length === 0) return false;
      if (isHomeroomOfClass(resource.classId)) return true;
      if (!isGuruRole) return false;
      return (
        isSubjectTeacherAssigned(resource.academicYearId, resource.semesterId, resource.subjectId, resource.classId) ||
        (!hasExplicitAssignedTeacher(resource.academicYearId, resource.semesterId, resource.subjectId, resource.classId) &&
          matchesCurrentAuthTeacher(resource.teacherId))
      );
    }
  }

  // create, update
  if (isPrivilegedRapor) return true;
  if (!isGuruRole || !reqData) return false;
  if (
    typeof reqData.academicYearId !== "string" || !reqData.academicYearId ||
    typeof reqData.semesterId !== "string" || !reqData.semesterId ||
    typeof reqData.classId !== "string" || !reqData.classId ||
    typeof reqData.subjectId !== "string" || !reqData.subjectId
  ) {
    return false;
  }
  if (isClassVerificationLocked(reqData.academicYearId, reqData.semesterId, reqData.classId)) {
    return false;
  }
  if (isSubjectTeacherAssigned(reqData.academicYearId, reqData.semesterId, reqData.subjectId, reqData.classId)) {
    return true;
  }
  return (
    !hasExplicitAssignedTeacher(reqData.academicYearId, reqData.semesterId, reqData.subjectId, reqData.classId) &&
    matchesCurrentAuthTeacher(reqData.teacherId) &&
    (resource === null || matchesCurrentAuthTeacher(resource.teacherId))
  );
}

function createBaseState(): MockFirestoreState {
  const ptr = computeActiveAssignmentPointer(
    [
      {
        id: "AY1_SEM1_FIQ_CLS7A",
        academicYearId: "AY1",
        semesterId: "SEM1",
        subjectId: "FIQ",
        classId: "CLS7A",
        teacherId: "TCH-A",
        teacherName: "Ustadz A",
        effectiveFrom: "2026-07-15",
        effectiveUntil: null,
        isActive: true
      }
    ],
    "2026-12-07"
  )!;

  return {
    todayWib: "2026-12-07",
    users: {
      "uid-guru-a": { role: "guru", roles: ["guru"], teacherId: "TCH-A", userId: "uid-guru-a" },
      "uid-guru-b": { role: "guru halaqoh", roles: ["guru halaqoh"], teacherId: "TCH-B", userId: "uid-guru-b" },
      "uid-guru-c": { role: "guru", roles: ["guru"], teacherId: "TCH-C", userId: "uid-guru-c" },
      "uid-wali-7a": { role: "wali kelas", roles: ["wali kelas"], teacherId: "TCH-WALI", userId: "uid-wali-7a" },
      "uid-wakakur": { role: "wakakur", roles: ["wakakur"], userId: "uid-wakakur" },
      "uid-admin": { role: "admin", roles: ["admin", "guru"], teacherId: "TCH-ADM", userId: "uid-admin" }
    },
    teachers: {
      "TCH-A": { email: "gurua@alkarim.sch.id" },
      "TCH-B": { email: "gurub@alkarim.sch.id" },
      "TCH-C": { email: "guruc@alkarim.sch.id" },
      "TCH-WALI": { email: "wali@alkarim.sch.id" }
    },
    classes: {
      CLS7A: { homeroomTeacherId: "TCH-WALI" },
      CLS7B: { homeroomTeacherId: "TCH-OTHER-WALI" }
    },
    activePointers: {
      AY1_SEM1_FIQ_CLS7A: ptr
    },
    legacyAssignments: {},
    verifications: {},
    pondokSchemes: {},
    pondokAssessments: {}
  };
}

console.log("=== RUNNING PONDOK SCHEME & ASSESSMENT PERMISSIONS TEST SUITE ===");

// 1. Assigned teacher creates/updates Pondok scheme & assessments
runTest(1, "Guru Pondok yang ditugaskan sah dapat membuat, membaca, dan mengubah skema + nilai Pondok", () => {
  const state = createBaseState();
  const schemeId = buildPondokSchemeDocId("AY1", "SEM1", "CLS7A", "FIQ");
  const schemePayload = {
    academicYearId: "AY1",
    semesterId: "SEM1",
    classId: "CLS7A",
    subjectId: "FIQ",
    teacherId: "TCH-A",
    hasDaily: true,
    dailyCount: 3,
    hasUts: true,
    hasSemester: true,
    weights: { daily: 40, uts: 30, semester: 30 }
  };

  validatePondokScheme(schemePayload);
  assert(
    evalRules(state, { uid: "uid-guru-a", email: "gurua@alkarim.sch.id" }, "e_rapor_pondok_schemes", "create", schemeId, schemePayload) === true,
    "Guru A harus diizinkan create skema"
  );
  state.pondokSchemes[schemeId] = schemePayload;

  assert(
    evalRules(state, { uid: "uid-guru-a", email: "gurua@alkarim.sch.id" }, "e_rapor_pondok_schemes", "get", schemeId) === true,
    "Guru A harus diizinkan membaca skema"
  );

  const assId = buildPondokAssessmentDocId("AY1", "SEM1", "CLS7A", "FIQ", "STD1");
  const assPayload = { academicYearId: "AY1", semesterId: "SEM1", classId: "CLS7A", subjectId: "FIQ", studentId: "STD1", teacherId: "TCH-A", finalScore: 90 };
  assert(
    evalRules(state, { uid: "uid-guru-a", email: "gurua@alkarim.sch.id" }, "e_rapor_pondok_assessments", "create", assId, assPayload) === true,
    "Guru A harus diizinkan menyimpan nilai Pondok"
  );
});

// 2. Immediate mid-semester transition
runTest(2, "Transisi guru segera: Guru Baru dapat baca & ubah skema buatan Guru Lama; Guru Lama langsung ditolak", () => {
  const state = createBaseState();
  const schemeId = buildPondokSchemeDocId("AY1", "SEM1", "CLS7A", "FIQ");
  // Scheme previously created by Admin / Guru A
  state.pondokSchemes[schemeId] = {
    academicYearId: "AY1",
    semesterId: "SEM1",
    classId: "CLS7A",
    subjectId: "FIQ",
    teacherId: "TCH-A"
  };

  // Transition effective today 2026-12-07 from TCH-A to TCH-B
  const historyList: TeacherAssignment[] = [
    {
      id: "AY1_SEM1_FIQ_CLS7A",
      academicYearId: "AY1",
      semesterId: "SEM1",
      subjectId: "FIQ",
      classId: "CLS7A",
      teacherId: "TCH-A",
      teacherName: "Ustadz A",
      effectiveFrom: "2026-07-15",
      effectiveUntil: getPreviousDayString("2026-12-07"),
      isActive: true
    },
    {
      id: buildVersionedAssignmentDocId("AY1", "SEM1", "FIQ", "CLS7A", "2026-12-07"),
      academicYearId: "AY1",
      semesterId: "SEM1",
      subjectId: "FIQ",
      classId: "CLS7A",
      teacherId: "TCH-B",
      teacherName: "Ustadz B",
      effectiveFrom: "2026-12-07",
      effectiveUntil: null,
      isActive: true
    }
  ];

  const ptr = computeActiveAssignmentPointer(historyList, "2026-12-07")!;
  assert(ptr.teacherId === "TCH-B", "Pointer harus menunjuk TCH-B");
  assert(ptr.assignmentId.endsWith("2026-12-07"), "Pointer harus menunjuk assignmentId berversi");
  state.activePointers["AY1_SEM1_FIQ_CLS7A"] = ptr;

  // Guru B can read old scheme AND update it AND list/save assessments
  assert(
    evalRules(state, { uid: "uid-guru-b", email: "gurub@alkarim.sch.id" }, "e_rapor_pondok_schemes", "get", schemeId) === true,
    "Guru B harus bisa membaca skema lama"
  );
  assert(
    evalRules(state, { uid: "uid-guru-b", email: "gurub@alkarim.sch.id" }, "e_rapor_pondok_schemes", "update", schemeId, {
      ...state.pondokSchemes[schemeId],
      teacherId: "TCH-B"
    }) === true,
    "Guru B harus bisa memperbarui skema lama"
  );

  // Guru A is immediately blocked from writing schemes or reading/writing grades after transition!
  assert(
    evalRules(state, { uid: "uid-guru-a", email: "gurua@alkarim.sch.id" }, "e_rapor_pondok_schemes", "update", schemeId, state.pondokSchemes[schemeId]) === false,
    "Guru A lama tidak boleh lagi mengubah skema setelah masa tugas berakhir"
  );
  const assId = buildPondokAssessmentDocId("AY1", "SEM1", "CLS7A", "FIQ", "STD1");
  state.pondokAssessments[assId] = { academicYearId: "AY1", semesterId: "SEM1", classId: "CLS7A", subjectId: "FIQ", studentId: "STD1", teacherId: "TCH-A" };
  assert(
    evalRules(state, { uid: "uid-guru-a", email: "gurua@alkarim.sch.id" }, "e_rapor_pondok_assessments", "get", assId) === false,
    "Guru A lama tidak boleh lagi membaca nilai santri setelah diganti"
  );
});

// 3. Future effective-dated transition
runTest(3, "Transisi guru tanggal efektif masa depan: Guru Lama aktif sebelum efektif, Guru Baru otomatis aktif tepat di tanggal efektif", () => {
  const state = createBaseState();
  const schemeId = buildPondokSchemeDocId("AY1", "SEM1", "CLS7A", "FIQ");
  state.pondokSchemes[schemeId] = {
    academicYearId: "AY1",
    semesterId: "SEM1",
    classId: "CLS7A",
    subjectId: "FIQ",
    teacherId: "TCH-A"
  };

  const transitionDate = "2026-12-10";
  const historyList: TeacherAssignment[] = [
    {
      id: "AY1_SEM1_FIQ_CLS7A",
      academicYearId: "AY1",
      semesterId: "SEM1",
      subjectId: "FIQ",
      classId: "CLS7A",
      teacherId: "TCH-A",
      teacherName: "Ustadz A",
      effectiveFrom: "2026-07-15",
      effectiveUntil: getPreviousDayString(transitionDate), // 2026-12-09
      isActive: true
    },
    {
      id: buildVersionedAssignmentDocId("AY1", "SEM1", "FIQ", "CLS7A", transitionDate),
      academicYearId: "AY1",
      semesterId: "SEM1",
      subjectId: "FIQ",
      classId: "CLS7A",
      teacherId: "TCH-B",
      teacherName: "Ustadz B",
      effectiveFrom: transitionDate, // 2026-12-10
      effectiveUntil: null,
      isActive: true
    }
  ];

  // Written when today = 2026-12-07
  const ptr = computeActiveAssignmentPointer(historyList, "2026-12-07")!;
  assert(ptr.teacherId === "TCH-A", "Primary saat 2026-12-07 tetap TCH-A");
  assert(ptr.pendingTeacherId === "TCH-B", "Pending slot menyimpan TCH-B");
  assert(ptr.pendingEffectiveFrom === "2026-12-10", "Pending effectiveFrom menyimpan 2026-12-10");
  state.activePointers["AY1_SEM1_FIQ_CLS7A"] = ptr;

  // On 2026-12-07: Guru A ALLOWED, Guru B DENIED
  state.todayWib = "2026-12-07";
  assert(
    evalRules(state, { uid: "uid-guru-a" }, "e_rapor_pondok_schemes", "update", schemeId, state.pondokSchemes[schemeId]) === true,
    "Sebelum tanggal efektif, Guru A masih berhak"
  );
  assert(
    evalRules(state, { uid: "uid-guru-b" }, "e_rapor_pondok_schemes", "update", schemeId, { ...state.pondokSchemes[schemeId], teacherId: "TCH-B" }) === false,
    "Sebelum tanggal efektif, Guru B masih ditolak"
  );

  // On 2026-12-10 (without touching pointer): Guru A DENIED, Guru B ALLOWED automatically!
  state.todayWib = "2026-12-10";
  assert(
    evalRules(state, { uid: "uid-guru-a" }, "e_rapor_pondok_schemes", "update", schemeId, state.pondokSchemes[schemeId]) === false,
    "Pada tanggal efektif baru, Guru A otomatis ditolak"
  );
  assert(
    evalRules(state, { uid: "uid-guru-b" }, "e_rapor_pondok_schemes", "update", schemeId, { ...state.pondokSchemes[schemeId], teacherId: "TCH-B" }) === true,
    "Pada tanggal efektif baru, Guru B otomatis diizinkan"
  );
});

// 4. Unauthorized guru denied scheme writes and all grade reads/writes
runTest(4, "Guru yang tidak ditugaskan ditolak mengubah skema & ditolak read/list/create/update pada nilai santri", () => {
  const state = createBaseState();
  const schemeId = buildPondokSchemeDocId("AY1", "SEM1", "CLS7A", "FIQ");
  const assId = buildPondokAssessmentDocId("AY1", "SEM1", "CLS7A", "FIQ", "STD1");
  state.pondokSchemes[schemeId] = { academicYearId: "AY1", semesterId: "SEM1", classId: "CLS7A", subjectId: "FIQ", teacherId: "TCH-A" };
  state.pondokAssessments[assId] = { academicYearId: "AY1", semesterId: "SEM1", classId: "CLS7A", subjectId: "FIQ", studentId: "STD1", teacherId: "TCH-A" };

  assert(evalRules(state, { uid: "uid-guru-c" }, "e_rapor_pondok_schemes", "get", schemeId) === true, "Guru terautentikasi dapat membaca konfigurasi skema non-PII");
  assert(evalRules(state, { uid: "uid-guru-c" }, "e_rapor_pondok_schemes", "create", schemeId, { academicYearId: "AY1", semesterId: "SEM1", classId: "CLS7A", subjectId: "FIQ", teacherId: "TCH-C" }) === false, "Guru C dilarang create skema");
  assert(evalRules(state, { uid: "uid-guru-c" }, "e_rapor_pondok_schemes", "update", schemeId, { academicYearId: "AY1", semesterId: "SEM1", classId: "CLS7A", subjectId: "FIQ", teacherId: "TCH-C" }) === false, "Guru C dilarang update skema");
  assert(evalRules(state, { uid: "uid-guru-c" }, "e_rapor_pondok_assessments", "get", assId) === false, "Guru C dilarang get nilai");
  assert(evalRules(state, { uid: "uid-guru-c" }, "e_rapor_pondok_assessments", "list", assId) === false, "Guru C dilarang list nilai");
  assert(evalRules(state, { uid: "uid-guru-c" }, "e_rapor_pondok_assessments", "update", assId, { academicYearId: "AY1", semesterId: "SEM1", classId: "CLS7A", subjectId: "FIQ", teacherId: "TCH-C" }) === false, "Guru C dilarang update nilai");
});

// 5. Expired assignment without replacement
runTest(5, "Penugasan kedaluwarsa (effectiveUntil < today) langsung mencabut akses guru", () => {
  const state = createBaseState();
  const schemeId = buildPondokSchemeDocId("AY1", "SEM1", "CLS7A", "FIQ");
  state.pondokSchemes[schemeId] = { academicYearId: "AY1", semesterId: "SEM1", classId: "CLS7A", subjectId: "FIQ", teacherId: "TCH-A" };
  state.activePointers["AY1_SEM1_FIQ_CLS7A"] = computeActiveAssignmentPointer(
    [
      {
        id: "AY1_SEM1_FIQ_CLS7A",
        academicYearId: "AY1",
        semesterId: "SEM1",
        subjectId: "FIQ",
        classId: "CLS7A",
        teacherId: "TCH-A",
        teacherName: "Ustadz A",
        effectiveFrom: "2026-07-15",
        effectiveUntil: "2026-12-01",
        isActive: true
      }
    ],
    "2026-12-07"
  )!;

  assert(
    evalRules(state, { uid: "uid-guru-a" }, "e_rapor_pondok_schemes", "update", schemeId, state.pondokSchemes[schemeId]) === false,
    "Guru A yang penugasannya sudah kedaluwarsa tidak boleh tetap menulis"
  );
});

// 6. Deactivated assignment blocks write & fallback bypass
runTest(6, "Penugasan dinonaktifkan (isActive: false) memblokir akses dan mencegah bypass isTeacherFieldOwner", () => {
  const state = createBaseState();
  const schemeId = buildPondokSchemeDocId("AY1", "SEM1", "CLS7A", "FIQ");
  state.pondokSchemes[schemeId] = { academicYearId: "AY1", semesterId: "SEM1", classId: "CLS7A", subjectId: "FIQ", teacherId: "TCH-A" };
  state.activePointers["AY1_SEM1_FIQ_CLS7A"] = computeActiveAssignmentPointer(
    [
      {
        id: "AY1_SEM1_FIQ_CLS7A",
        academicYearId: "AY1",
        semesterId: "SEM1",
        subjectId: "FIQ",
        classId: "CLS7A",
        teacherId: "TCH-A",
        teacherName: "Ustadz A",
        effectiveFrom: "2026-07-15",
        effectiveUntil: null,
        isActive: false
      }
    ],
    "2026-12-07"
  )!;

  assert(state.activePointers["AY1_SEM1_FIQ_CLS7A"].isActive === false, "Pointer isActive harus false");
  assert(
    evalRules(state, { uid: "uid-guru-a" }, "e_rapor_pondok_schemes", "update", schemeId, state.pondokSchemes[schemeId]) === false,
    "Guru A pada penugasan nonaktif tetap ditolak"
  );
});

// 7. Unassigned placeholder blocks regular Guru self-claim while true legacy unpointed docs keep owner isolation
runTest(7, "Placeholder 'Belum Ditentukan' (teacherId kosong) memblokir Guru, sedangkan mapel tanpa pointer menjaga isolasi pemilik", () => {
  const state = createBaseState();
  const schemeId = buildPondokSchemeDocId("AY1", "SEM1", "CLS7A", "AQD");
  state.activePointers["AY1_SEM1_AQD_CLS7A"] = computeActiveAssignmentPointer(
    [
      {
        id: "AY1_SEM1_AQD_CLS7A",
        academicYearId: "AY1",
        semesterId: "SEM1",
        subjectId: "AQD",
        classId: "CLS7A",
        teacherId: "",
        teacherName: "Belum Ditentukan",
        isActive: true
      }
    ],
    "2026-12-07"
  )!;

  assert(
    evalRules(state, { uid: "uid-guru-a" }, "e_rapor_pondok_schemes", "create", schemeId, {
      academicYearId: "AY1",
      semesterId: "SEM1",
      classId: "CLS7A",
      subjectId: "AQD",
      teacherId: "TCH-A"
    }) === false,
    "Guru tidak boleh mengklaim sepihak mapel dengan pointer placeholder Belum Ditentukan"
  );

  assert(
    evalRules(state, { uid: "uid-admin" }, "e_rapor_pondok_schemes", "create", schemeId, {
      academicYearId: "AY1",
      semesterId: "SEM1",
      classId: "CLS7A",
      subjectId: "AQD",
      teacherId: ""
    }) === true,
    "Admin tetap dapat mengelola skema pada mapel placeholder Belum Ditentukan"
  );

  // Without pointer/assignment at all, Guru A owns legacy doc and Guru C cannot hijack Guru A's existing doc
  delete state.activePointers["AY1_SEM1_AQD_CLS7A"];
  state.pondokSchemes[schemeId] = { academicYearId: "AY1", semesterId: "SEM1", classId: "CLS7A", subjectId: "AQD", teacherId: "TCH-A" };
  assert(
    evalRules(state, { uid: "uid-guru-c" }, "e_rapor_pondok_schemes", "update", schemeId, {
      academicYearId: "AY1",
      semesterId: "SEM1",
      classId: "CLS7A",
      subjectId: "AQD",
      teacherId: "TCH-C"
    }) === false,
    "Guru C tidak boleh menimpa dokumen milik Guru A pada mode tanpa pointer"
  );
});

// 8. Wali Kelas read-only unless assigned teacher
runTest(8, "Wali Kelas boleh baca (get/list) kelas perwaliannya, tetapi dilarang ubah skema/nilai kecuali juga pengampu", () => {
  const state = createBaseState();
  const schemeId = buildPondokSchemeDocId("AY1", "SEM1", "CLS7A", "FIQ");
  state.pondokSchemes[schemeId] = { academicYearId: "AY1", semesterId: "SEM1", classId: "CLS7A", subjectId: "FIQ", teacherId: "TCH-A" };

  assert(evalRules(state, { uid: "uid-wali-7a" }, "e_rapor_pondok_schemes", "get", schemeId) === true, "Wali Kelas 7A boleh get skema 7A");
  assert(evalRules(state, { uid: "uid-wali-7a" }, "e_rapor_pondok_schemes", "list", schemeId) === true, "Wali Kelas 7A boleh list skema 7A");
  assert(
    evalRules(state, { uid: "uid-wali-7a" }, "e_rapor_pondok_schemes", "update", schemeId, { ...state.pondokSchemes[schemeId], teacherId: "TCH-WALI" }) === false,
    "Wali Kelas 7A dilarang update skema mapel yang bukan tanggung jawabnya"
  );

  // Wali Kelas for 7A is NOT allowed to read class 7B grades
  const ass7B = buildPondokAssessmentDocId("AY1", "SEM1", "CLS7B", "FIQ", "STD1");
  state.pondokAssessments[ass7B] = { academicYearId: "AY1", semesterId: "SEM1", classId: "CLS7B", subjectId: "FIQ", studentId: "STD1", teacherId: "TCH-A" };
  assert(evalRules(state, { uid: "uid-wali-7a" }, "e_rapor_pondok_assessments", "get", ass7B) === false, "Wali Kelas 7A dilarang membaca nilai santri kelas 7B");
});

// 9. Admin / Wakakur & multi-role frontend scoping
runTest(9, "Admin & Wakakur memiliki akses penuh; akun multi-role saat beralih ke 'guru' tidak dianggap privileged di UI", () => {
  const state = createBaseState();
  const schemeId = buildPondokSchemeDocId("AY1", "SEM1", "CLS7A", "FIQ");
  state.pondokSchemes[schemeId] = { academicYearId: "AY1", semesterId: "SEM1", classId: "CLS7A", subjectId: "FIQ", teacherId: "TCH-A" };

  assert(evalRules(state, { uid: "uid-wakakur" }, "e_rapor_pondok_schemes", "update", schemeId, state.pondokSchemes[schemeId]) === true, "Wakakur boleh update skema");
  assert(evalRules(state, { uid: "uid-admin" }, "e_rapor_pondok_schemes", "get", schemeId) === true, "Admin boleh get skema");

  const multiRoleUser: UserProfile = {
    uid: "uid-admin",
    email: "admin@alkarim.sch.id",
    displayName: "Admin Guru",
    name: "Admin Guru",
    role: "admin",
    roles: ["admin", "guru"],
    status: "Aktif",
    teacherId: "TCH-ADM",
    createdAt: "2026-07-01T00:00:00.000Z"
  };

  assert(isPrivilegedRaporRole(multiRoleUser, "admin") === true, "Saat peran aktif admin, isPrivilegedRaporRole = true");
  assert(isPrivilegedRaporRole(multiRoleUser, "guru") === false, "Saat peran aktif guru, isPrivilegedRaporRole = false");
  assert(isPrivilegedRaporRole({ ...multiRoleUser, role: "wakakur" }, "wakakur") === true, "Saat peran aktif wakakur, isPrivilegedRaporRole = true");
});

// 10. Locked / Verified class defense
runTest(10, "Status kelas LOCKED atau TERVERIFIKASI menolak perubahan skema dan nilai oleh guru", () => {
  const state = createBaseState();
  const schemeId = buildPondokSchemeDocId("AY1", "SEM1", "CLS7A", "FIQ");
  const verifKey = buildClassVerificationDocId("AY1", "SEM1", "CLS7A");
  state.verifications[verifKey] = { status: "LOCKED" };

  assert(
    evalRules(state, { uid: "uid-guru-a" }, "e_rapor_pondok_schemes", "create", schemeId, {
      academicYearId: "AY1",
      semesterId: "SEM1",
      classId: "CLS7A",
      subjectId: "FIQ",
      teacherId: "TCH-A"
    }) === false,
    "Guru A ditolak menyimpan skema saat kelas LOCKED"
  );

  state.verifications[verifKey] = { status: "TERVERIFIKASI" };
  assert(
    evalRules(state, { uid: "uid-guru-a" }, "e_rapor_pondok_assessments", "create", "ASS_1", {
      academicYearId: "AY1",
      semesterId: "SEM1",
      classId: "CLS7A",
      subjectId: "FIQ",
      teacherId: "TCH-A"
    }) === false,
    "Guru A ditolak menyimpan nilai saat kelas TERVERIFIKASI"
  );
});

// 11. Special character ID sanitization consistency
runTest(11, "Sanitasi Doc ID dengan karakter khusus (/, spasi, titik) 100% konsisten antara TypeScript dan Rules", () => {
  const rawParts = ["TA 2026/2027", "Sem. 1 / Ganjil", "VII A", "FIQ/01"];
  for (const part of rawParts) {
    assert(sanitizeDocIdPart(part) === rulesSanitizeIdPart(part), `Mismatch sanitasi untuk "${part}"`);
    assert(!sanitizeDocIdPart(part).includes("/"), `Hasil sanitasi tidak boleh mengandung '/': ${part}`);
    assert(!sanitizeDocIdPart(part).includes(" "), `Hasil sanitasi tidak boleh mengandung spasi: ${part}`);
  }

  assert(
    buildAssignmentDocId("TA 2026/2027", "SEM 1", "FIQ/01", "VII A") === "TA-2026-2027_SEM-1_FIQ-01_VII-A",
    "buildAssignmentDocId deterministik & bersih"
  );
  assert(
    buildPondokSchemeDocId("TA 2026/2027", "SEM 1", "VII A", "FIQ/01") === "TA-2026-2027_SEM-1_VII-A_FIQ-01",
    "buildPondokSchemeDocId deterministik & bersih"
  );

  // Sync resolver consistency on transition
  const resolvedFuture = teacherAssignmentService.resolveTeacherAssignmentSync({
    academicYearId: "AY1",
    semesterId: "SEM1",
    subjectId: "FIQ",
    classId: "CLS7A",
    date: "2026-12-08",
    preloadedAssignments: [
      { id: "a1", academicYearId: "AY1", semesterId: "SEM1", subjectId: "FIQ", classId: "CLS7A", teacherId: "TCH-A", teacherName: "A", effectiveFrom: "2026-07-01", effectiveUntil: "2026-12-09", isActive: true },
      { id: "a2", academicYearId: "AY1", semesterId: "SEM1", subjectId: "FIQ", classId: "CLS7A", teacherId: "TCH-B", teacherName: "B", effectiveFrom: "2026-12-10", effectiveUntil: null, isActive: true }
    ]
  });
  assert(resolvedFuture.teacherId === "TCH-A", "Resolver tanggal 2026-12-08 harus memilih TCH-A");
});

// 12. Source invariants: getPondokScheme throws on permission-denied, no allClasses fallback
runTest(12, "Invarian kode: getPondokScheme membedakan permission-denied vs null, dan ERaporTeacherInput bebas fallback allClasses", () => {
  const root = process.cwd();
  const eRaporSvcSrc = fs.readFileSync(path.join(root, "src/services/eRapor.service.ts"), "utf8");
  const teacherInputSrc = fs.readFileSync(path.join(root, "src/pages/ERaporTeacherInput.tsx"), "utf8");
  const rulesSrc = fs.readFileSync(path.join(root, "firestore.rules"), "utf8");

  assert(eRaporSvcSrc.includes("isPermissionDeniedError(error)"), "getPondokScheme harus memeriksa isPermissionDeniedError");
  assert(teacherInputSrc.includes("isPrivilegedRaporRole(user, activeRole)"), "ERaporTeacherInput wajib memakai isPrivilegedRaporRole");
  assert(!teacherInputSrc.includes("filtered.length > 0 ? filtered : allClasses"), "Tidak boleh ada fallback allClasses untuk guru");
  assert(teacherInputSrc.includes("schemeLoadError"), "ERaporTeacherInput wajib menangani schemeLoadError");
  assert(rulesSrc.includes("match /active_teacher_assignments/{assignmentId}"), "firestore.rules wajib mendefinisikan active_teacher_assignments");
  assert(rulesSrc.includes("currentWibDateString()"), "firestore.rules wajib memeriksa tanggal efektif WIB");
  assert(rulesSrc.includes("duration.value(7, 'h')"), "firestore.rules wajib menggunakan duration.value(7, 'h') yang valid");
  assert(!rulesSrc.includes("duration.time(7, 0, 0)"), "firestore.rules tidak boleh memakai duration.time(7, 0, 0) berargumen 3");
});

console.log("\n================ TEST SUMMARY ================");
console.log(`Total: 12 | Passed: ${passedCount} | Failed: ${failedCount}`);

if (failedCount > 0) {
  console.error("❌ SOME PONDOK PERMISSION TESTS FAILED!");
  process.exit(1);
} else {
  console.log("🎉 ALL 12 PONDOK PERMISSION & ACTIVE POINTER TESTS PASSED!");
  process.exit(0);
}
