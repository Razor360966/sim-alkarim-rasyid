import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type {
  ActiveSubjectTeachersPointer,
  ActiveTeacherAssignmentPointer,
  Class,
  CurriculumMatrix,
  Schedule,
  Subject,
  TeacherAssignment
} from "../types";
import {
  findSubjectTeacherPointerMismatches,
  isSubjectOfferedInClass,
  resolveSubjectScopedInputScope,
  resolveTeacherAllowedSubjectIds
} from "./raporAccess";
import { computeActiveSubjectTeachersPointer } from "../services/teacherAssignment.service";
import { buildAssignmentDocId, buildSubjectTeachersDocId } from "./docIdHelper";

const AY_ID = "ay-2025-2026";
const SEM_ID = "sem-genap";
const TODAY = "2026-04-15";

function makeClass(overrides: Partial<Class> & { id: string; name: string; gradeLevel: "VII" | "VIII" | "IX" }): Class {
  return {
    classId: overrides.id,
    code: overrides.name,
    capacity: 30,
    waliKelasId: "",
    homeroomTeacherId: "",
    homeroomTeacherName: "",
    academicYearId: AY_ID,
    academicYear: "2025/2026",
    status: "Aktif",
    createdAt: TODAY,
    ...overrides
  };
}

function makeSubject(overrides: Partial<Subject> & { id: string; code: string; name: string }): Subject {
  return {
    group: "A",
    kkm: 75,
    grades: ["7", "8", "9"],
    reportDisplay: "TAMPIL_RAPOR",
    isActive: true,
    createdAt: TODAY,
    ...overrides
  };
}

function makeMatrix(overrides: Partial<CurriculumMatrix> & { id: string; subjectId: string; subjectName: string }): CurriculumMatrix {
  return {
    curriculumId: overrides.id,
    jp_vii: 0,
    jp_viii: 0,
    jp_ix: 0,
    teacherId: "",
    teacherName: "",
    createdAt: TODAY,
    updatedAt: TODAY,
    createdBy: "admin",
    updatedBy: "admin",
    ...overrides
  };
}

function makeSchedule(overrides: Partial<Schedule> & { id: string; classId: string; subjectId: string; teacherId: string }): Schedule {
  return {
    academicYearId: AY_ID,
    semesterId: SEM_ID,
    className: overrides.classId,
    day: "Senin",
    lessonPeriodId: "jp-1",
    sequence: 1,
    jp: "JP 1",
    subjectName: overrides.subjectId,
    teacherName: overrides.teacherId,
    createdAt: TODAY,
    updatedAt: TODAY,
    createdBy: "admin",
    isLocked: false,
    ...overrides
  };
}

const classesFixture: Class[] = [
  makeClass({ id: "cls-7", name: "VII", gradeLevel: "VII", status: "Aktif" }),
  makeClass({ id: "cls-8", name: "VIII", gradeLevel: "VIII", status: "Aktif" }),
  makeClass({ id: "cls-9", name: "IX", gradeLevel: "IX", status: "Aktif" }),
  makeClass({ id: "cls-9-inactive", name: "IX Arsip", gradeLevel: "IX", status: "Nonaktif" }),
  makeClass({ id: "cls-8-deleted", name: "VIII Hapus", gradeLevel: "VIII", status: "Aktif", isDeleted: true })
];

const subjectsFixture: Subject[] = [
  makeSubject({ id: "sub-mtk", code: "MTK", name: "Matematika", subjectType: "UMUM", grades: ["7", "8", "9"] }),
  makeSubject({ id: "sub-ipa", code: "IPA", name: "IPA", subjectType: "UMUM", grades: ["7", "8", "9"] }),
  makeSubject({ id: "sub-inf", code: "INF", name: "Informatika", subjectType: "UMUM", grades: ["7", "8"] }),
  makeSubject({ id: "sub-fqh", code: "FQH", name: "Fiqih", subjectType: "PONDOK", grades: ["7", "8", "9"] })
];

const matrixFixture: CurriculumMatrix[] = [
  makeMatrix({ id: "m-mtk", subjectId: "sub-mtk", subjectName: "Matematika", jp_vii: 4, jp_viii: 4, jp_ix: 4 }),
  makeMatrix({ id: "m-ipa", subjectId: "sub-ipa", subjectName: "IPA", jp_vii: 4, jp_viii: 4, jp_ix: 4 }),
  makeMatrix({ id: "m-inf", subjectId: "sub-inf", subjectName: "Informatika", jp_vii: 2, jp_viii: 2, jp_ix: 0 }),
  makeMatrix({ id: "m-fqh", subjectId: "sub-fqh", subjectName: "Fiqih", jp_vii: 2, jp_viii: 2, jp_ix: 2 })
];

test("1. Teacher assigned to Matematika in Kelas VII only can access Matematika across VII, VIII, IX and CANNOT access unassigned subjects", () => {
  const assignments: TeacherAssignment[] = [
    {
      id: buildAssignmentDocId(AY_ID, SEM_ID, "sub-mtk", "cls-7"),
      academicYearId: AY_ID,
      semesterId: SEM_ID,
      subjectId: "sub-mtk",
      subjectName: "Matematika",
      classId: "cls-7",
      className: "VII",
      teacherId: "tch-mtk-1",
      teacherName: "Ust. Ahmad",
      isActive: true
    },
    {
      id: buildAssignmentDocId(AY_ID, SEM_ID, "sub-ipa", "cls-8"),
      academicYearId: AY_ID,
      semesterId: SEM_ID,
      subjectId: "sub-ipa",
      subjectName: "IPA",
      classId: "cls-8",
      className: "VIII",
      teacherId: "tch-ipa-2",
      teacherName: "Ust. Budi",
      isActive: true
    }
  ];

  const scope = resolveSubjectScopedInputScope({
    academicYearId: AY_ID,
    semesterId: SEM_ID,
    candidateTeacherIds: new Set(["tch-mtk-1"]),
    allClasses: classesFixture,
    reportableSubjects: subjectsFixture,
    periodPointers: [],
    periodAssignments: assignments,
    schedules: [],
    curriculumMatrix: matrixFixture,
    todayStr: TODAY
  });

  assert.equal(scope.hasActivePeriodAssignments, true);
  assert.deepEqual(Array.from(scope.allowedSubjectIds), ["sub-mtk"]);
  assert.deepEqual(Array.from(scope.allowedClassIds).sort(), ["cls-7", "cls-8", "cls-9"]);
  assert.equal(scope.allowedClassIds.has("cls-9-inactive"), false);
  assert.equal(scope.allowedClassIds.has("cls-8-deleted"), false);

  for (const cid of ["cls-7", "cls-8", "cls-9"]) {
    assert.deepEqual(
      scope.subjectsByClassId[cid].map((s) => s.id),
      ["sub-mtk"],
      `Class ${cid} must expose ONLY sub-mtk`
    );
  }
});

test("2. Teacher assigned to a subject offered only in VII & VIII sees VII & VIII only (NOT IX)", () => {
  const assignments: TeacherAssignment[] = [
    {
      id: buildAssignmentDocId(AY_ID, SEM_ID, "sub-inf", "cls-7"),
      academicYearId: AY_ID,
      semesterId: SEM_ID,
      subjectId: "sub-inf",
      subjectName: "Informatika",
      classId: "cls-7",
      className: "VII",
      teacherId: "tch-inf-1",
      teacherName: "Ustadzah Fitria",
      isActive: true
    }
  ];

  const scope = resolveSubjectScopedInputScope({
    academicYearId: AY_ID,
    semesterId: SEM_ID,
    candidateTeacherIds: new Set(["tch-inf-1"]),
    allClasses: classesFixture,
    reportableSubjects: subjectsFixture,
    periodPointers: [],
    periodAssignments: assignments,
    schedules: [],
    curriculumMatrix: matrixFixture,
    todayStr: TODAY
  });

  assert.deepEqual(Array.from(scope.allowedSubjectIds), ["sub-inf"]);
  assert.deepEqual(Array.from(scope.allowedClassIds).sort(), ["cls-7", "cls-8"]);
  assert.equal(scope.allowedClassIds.has("cls-9"), false);
  assert.equal(scope.subjectsByClassId["cls-9"], undefined);
});

test("3. Teacher with 2 subjects (MTK in VII-IX, INF in VII-VIII) sees both in VII & VIII and only MTK in IX", () => {
  const pointers: ActiveTeacherAssignmentPointer[] = [
    {
      id: buildAssignmentDocId(AY_ID, SEM_ID, "sub-mtk", "cls-9"),
      assignmentId: "a1",
      academicYearId: AY_ID,
      semesterId: SEM_ID,
      subjectId: "sub-mtk",
      classId: "cls-9",
      teacherId: "tch-multi",
      teacherName: "Ust. Multi",
      effectiveFrom: null,
      effectiveUntil: null,
      isActive: true,
      updatedAt: TODAY
    },
    {
      id: buildAssignmentDocId(AY_ID, SEM_ID, "sub-inf", "cls-7"),
      assignmentId: "a2",
      academicYearId: AY_ID,
      semesterId: SEM_ID,
      subjectId: "sub-inf",
      classId: "cls-7",
      teacherId: "tch-multi",
      teacherName: "Ust. Multi",
      effectiveFrom: null,
      effectiveUntil: null,
      isActive: true,
      updatedAt: TODAY
    }
  ];

  const scope = resolveSubjectScopedInputScope({
    academicYearId: AY_ID,
    semesterId: SEM_ID,
    candidateTeacherIds: new Set(["tch-multi"]),
    allClasses: classesFixture,
    reportableSubjects: subjectsFixture,
    periodPointers: pointers,
    periodAssignments: [],
    schedules: [],
    curriculumMatrix: matrixFixture,
    todayStr: TODAY
  });

  assert.deepEqual(Array.from(scope.allowedSubjectIds).sort(), ["sub-inf", "sub-mtk"]);
  assert.deepEqual(Array.from(scope.allowedClassIds).sort(), ["cls-7", "cls-8", "cls-9"]);
  assert.deepEqual(
    scope.subjectsByClassId["cls-7"].map((s) => s.id).sort(),
    ["sub-inf", "sub-mtk"]
  );
  assert.deepEqual(
    scope.subjectsByClassId["cls-8"].map((s) => s.id).sort(),
    ["sub-inf", "sub-mtk"]
  );
  assert.deepEqual(
    scope.subjectsByClassId["cls-9"].map((s) => s.id),
    ["sub-mtk"]
  );
});

test("4. Reassigned, deactivated, expired, future, and placeholder assignments revoke subject access across ALL classes", () => {
  const periodAssignments: TeacherAssignment[] = [
    {
      id: buildAssignmentDocId(AY_ID, SEM_ID, "sub-mtk", "cls-7"),
      academicYearId: AY_ID,
      semesterId: SEM_ID,
      subjectId: "sub-mtk",
      classId: "cls-7",
      teacherId: "tch-revoked",
      teacherName: "Ust. Revoked",
      isActive: false
    },
    {
      id: buildAssignmentDocId(AY_ID, SEM_ID, "sub-ipa", "cls-7"),
      academicYearId: AY_ID,
      semesterId: SEM_ID,
      subjectId: "sub-ipa",
      classId: "cls-7",
      teacherId: "tch-revoked",
      teacherName: "Ust. Revoked",
      effectiveFrom: "2026-01-01",
      effectiveUntil: "2026-03-31",
      isActive: true
    },
    {
      id: buildAssignmentDocId(AY_ID, SEM_ID, "sub-inf", "cls-7"),
      academicYearId: AY_ID,
      semesterId: SEM_ID,
      subjectId: "sub-inf",
      classId: "cls-7",
      teacherId: "tch-revoked",
      teacherName: "Ust. Revoked",
      effectiveFrom: "2026-05-01",
      isActive: true
    },
    {
      id: buildAssignmentDocId(AY_ID, SEM_ID, "sub-fqh", "cls-7"),
      academicYearId: AY_ID,
      semesterId: SEM_ID,
      subjectId: "sub-fqh",
      classId: "cls-7",
      teacherId: "Belum Ditentukan",
      teacherName: "Belum Ditentukan",
      isActive: true
    },
    {
      id: buildAssignmentDocId(AY_ID, SEM_ID, "sub-fqh", "cls-8"),
      academicYearId: AY_ID,
      semesterId: SEM_ID,
      subjectId: "sub-fqh",
      classId: "cls-8",
      teacherId: "tch-other",
      teacherName: "Ust. Other",
      isActive: true
    }
  ];

  const staleSchedules: Schedule[] = [
    makeSchedule({
      id: "sch-1",
      classId: "cls-7",
      subjectId: "sub-mtk",
      teacherId: "tch-revoked"
    })
  ];

  const { subjectIds } = resolveTeacherAllowedSubjectIds({
    academicYearId: AY_ID,
    semesterId: SEM_ID,
    candidateTeacherIds: new Set(["tch-revoked"]),
    periodPointers: [],
    periodAssignments,
    schedules: staleSchedules,
    todayStr: TODAY
  });

  assert.equal(subjectIds.size, 0, "Revoked/expired/future/placeholder teacher must have 0 allowed subjects");
});

test("5. isSubjectOfferedInClass falls back cleanly from matrix to subject.grades and honors explicit schedules", () => {
  const cls9 = classesFixture[2];
  const subNoMatrix: Subject = makeSubject({
    id: "sub-bhs",
    code: "BHS",
    name: "Bahasa Arab",
    subjectType: "PONDOK",
    grades: ["7", "8"]
  });

  assert.equal(
    isSubjectOfferedInClass({
      cls: cls9,
      subject: subNoMatrix,
      curriculumMatrix: matrixFixture
    }),
    false
  );

  assert.equal(
    isSubjectOfferedInClass({
      cls: cls9,
      subject: subNoMatrix,
      curriculumMatrix: matrixFixture,
      schedules: [
        makeSchedule({
          id: "sch-9",
          classId: "cls-9",
          subjectId: "sub-bhs",
          teacherId: "tch-arab",
          day: "Selasa"
        })
      ]
    }),
    true
  );
});

test("6. computeActiveSubjectTeachersPointer aggregates active teachers across classes, enriches directory identities, and deactivates when empty", () => {
  const assignmentsForSubject: TeacherAssignment[] = [
    {
      id: buildAssignmentDocId(AY_ID, SEM_ID, "sub-mtk", "cls-7"),
      academicYearId: AY_ID,
      semesterId: SEM_ID,
      subjectId: "sub-mtk",
      subjectName: "Matematika",
      classId: "cls-7",
      teacherId: "tch-doc-1",
      teacherName: "Guru 1",
      isActive: true
    },
    {
      id: buildAssignmentDocId(AY_ID, SEM_ID, "sub-mtk", "cls-8"),
      academicYearId: AY_ID,
      semesterId: SEM_ID,
      subjectId: "sub-mtk",
      subjectName: "Matematika",
      classId: "cls-8",
      teacherId: "tch-doc-2",
      teacherName: "Guru 2",
      isActive: true
    },
    {
      id: buildAssignmentDocId(AY_ID, SEM_ID, "sub-mtk", "cls-9"),
      academicYearId: AY_ID,
      semesterId: SEM_ID,
      subjectId: "sub-mtk",
      subjectName: "Matematika",
      classId: "cls-9",
      teacherId: "tch-old-inactive",
      teacherName: "Guru Lama",
      isActive: false
    }
  ];

  const directory = [
    { id: "tch-doc-1", teacherId: "G-001", userId: "uid-guru-1", email: "Guru1@SMPAlkarim.sch.id", isDeleted: false },
    { id: "tch-doc-2", teacherId: "G-002", userId: "uid-guru-2", email: "guru2@smpalkarim.sch.id", isDeleted: false },
    { id: "tch-old-inactive", teacherId: "G-999", userId: "uid-old", email: "old@smpalkarim.sch.id", isDeleted: false }
  ];

  const ptr = computeActiveSubjectTeachersPointer(assignmentsForSubject, TODAY, "admin-uid", directory);
  assert.ok(ptr, "Pointer must be computed");
  assert.equal(ptr!.id, buildSubjectTeachersDocId(AY_ID, SEM_ID, "sub-mtk"));
  assert.equal(ptr!.isActive, true);
  assert.deepEqual(ptr!.teacherIds, ["G-001", "G-002", "tch-doc-1", "tch-doc-2"]);
  assert.deepEqual(ptr!.teacherUserIds, ["uid-guru-1", "uid-guru-2"]);
  assert.deepEqual(ptr!.teacherEmails, ["guru1@smpalkarim.sch.id", "guru2@smpalkarim.sch.id"]);
  assert.deepEqual(ptr!.classIds, ["cls-7", "cls-8"]);

  const allInactivePtr = computeActiveSubjectTeachersPointer(
    [
      {
        id: buildAssignmentDocId(AY_ID, SEM_ID, "sub-mtk", "cls-7"),
        academicYearId: AY_ID,
        semesterId: SEM_ID,
        subjectId: "sub-mtk",
        classId: "cls-7",
        teacherId: "tch-doc-1",
        teacherName: "Guru 1",
        isActive: false
      }
    ],
    TODAY,
    "admin-uid",
    directory
  );
  assert.ok(allInactivePtr);
  assert.equal(allInactivePtr!.isActive, false);
  assert.deepEqual(allInactivePtr!.teacherIds, []);
  assert.deepEqual(allInactivePtr!.teacherUserIds, []);
  assert.deepEqual(allInactivePtr!.teacherEmails, []);
});

test("7. findSubjectTeacherPointerMismatches detects missing and stale active_subject_teachers pointers", () => {
  const docMtk = buildSubjectTeachersDocId(AY_ID, SEM_ID, "sub-mtk");
  const docInf = buildSubjectTeachersDocId(AY_ID, SEM_ID, "sub-inf");

  const validPointer: ActiveSubjectTeachersPointer = {
    id: docMtk,
    academicYearId: AY_ID,
    semesterId: SEM_ID,
    subjectId: "sub-mtk",
    teacherIds: ["tch-1"],
    teacherUserIds: ["uid-1"],
    teacherEmails: ["guru1@smpalkarim.sch.id"],
    isActive: true,
    updatedAt: TODAY
  };

  const stalePointer: ActiveSubjectTeachersPointer = {
    id: docInf,
    academicYearId: AY_ID,
    semesterId: SEM_ID,
    subjectId: "sub-inf",
    teacherIds: ["tch-other"],
    teacherUserIds: ["uid-other"],
    teacherEmails: ["other@smpalkarim.sch.id"],
    isActive: true,
    updatedAt: TODAY
  };

  const okRes = findSubjectTeacherPointerMismatches({
    academicYearId: AY_ID,
    semesterId: SEM_ID,
    allowedSubjectIds: new Set(["sub-mtk"]),
    candidateTeacherIds: new Set(["tch-1"]),
    userEmail: "guru1@smpalkarim.sch.id",
    subjectTeacherPointers: [validPointer]
  });
  assert.deepEqual(okRes, []);

  const mismatchRes = findSubjectTeacherPointerMismatches({
    academicYearId: AY_ID,
    semesterId: SEM_ID,
    allowedSubjectIds: new Set(["sub-mtk", "sub-inf", "sub-fqh"]),
    candidateTeacherIds: new Set(["tch-1"]),
    userEmail: "guru1@smpalkarim.sch.id",
    subjectTeacherPointers: [validPointer, stalePointer]
  });
  assert.deepEqual(mismatchRes, [
    { subjectId: "sub-inf", reason: "stale_subject_pointer" },
    { subjectId: "sub-fqh", reason: "missing_subject_pointer" }
  ]);
});

test("8. Static security audit of firestore.rules & ERaporTeacherInput.tsx for subject-scoped Input Nilai", () => {
  const rootDir = process.cwd();
  const rulesText = fs.readFileSync(path.join(rootDir, "firestore.rules"), "utf8");
  const inputPageText = fs.readFileSync(path.join(rootDir, "src/pages/ERaporTeacherInput.tsx"), "utf8");

  assert.ok(rulesText.includes("match /active_subject_teachers/{assignmentId}"), "active_subject_teachers rule must exist");
  assert.ok(rulesText.includes("function isSubjectTeacherAuthorizedForSubject("), "isSubjectTeacherAuthorizedForSubject helper must exist");
  assert.ok(rulesText.includes("function matchesSubjectTeacherPointer("), "matchesSubjectTeacherPointer helper must exist");

  const collectionsToCheck = [
    "match /e_rapor_assessments/{docId}",
    "match /e_rapor_pondok_assessments/{docId}",
    "match /e_rapor_pondok_schemes/{docId}"
  ];
  for (const header of collectionsToCheck) {
    const startIdx = rulesText.indexOf(header);
    assert.ok(startIdx !== -1, `Missing rules block: ${header}`);
    const blockEnd = rulesText.indexOf("\n    match /", startIdx + header.length);
    const block = rulesText.slice(startIdx, blockEnd === -1 ? startIdx + 3000 : blockEnd);
    assert.ok(
      block.includes("isSubjectTeacherAuthorizedForSubject("),
      `${header} must authorize active subject teachers via isSubjectTeacherAuthorizedForSubject`
    );
    assert.ok(
      block.includes("isHomeroomOfClass("),
      `${header} must preserve homeroom teacher access`
    );
    assert.ok(
      block.includes("!isClassVerificationLocked("),
      `${header} must preserve verification lock guard on writes`
    );
  }

  assert.ok(
    inputPageText.includes("resolveSubjectScopedInputScope("),
    "ERaporTeacherInput.tsx must use resolveSubjectScopedInputScope"
  );
  assert.ok(
    inputPageText.includes("findSubjectTeacherPointerMismatches("),
    "ERaporTeacherInput.tsx must check active_subject_teachers pointer sync"
  );
});
