import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { AcademicYear, Class, Semester, Student, Subject, UserProfile } from "../types";
import type {
  ERaporAssessment,
  ERaporPondokAssessment,
  ERaporPondokScheme,
  ERaporSettingsConfig
} from "../types/eRapor.types";
import {
  buildGradeAwareLegerColumns,
  deduplicateAssessmentByKey,
  getTargetSemesterSequenceForGrade,
  resolveDefaultLegerSequence
} from "./legerSemesterHelper";
import {
  assignCompetitionRanks,
  buildRankingAnnouncementPayload,
  classifyMasterSubjectForRanking,
  computeStudentRankings,
  parseRankingAnnouncementSnapshot,
  resolvePondokAssessmentFinalScore,
  resolveRankingViewerScope,
  resolveUmumAssessmentFinalScore
} from "./studentRankingHelper";

// ---------------------------------------------------------------------------
// SHARED FIXTURES
// ---------------------------------------------------------------------------

const DEFAULT_SETTINGS: Partial<ERaporSettingsConfig> = {
  tpWeight: 60,
  utsWeight: 20,
  sasWeight: 20
};

const STANDARD_PONDOK_SCHEME: ERaporPondokScheme = {
  id: "scheme-p1",
  academicYearId: "ay-2025",
  semesterId: "sem-2025-1",
  classId: "cls-7",
  subjectId: "p1",
  teacherId: "t-1",
  hasDaily: true,
  dailyCount: 2,
  hasUts: true,
  hasSemester: true,
  weights: { daily: 40, uts: 30, semester: 30 },
  createdAt: "2025-07-01T00:00:00.000Z",
  updatedAt: "2025-07-01T00:00:00.000Z"
};

function makeClass(id: string, name: string, gradeLevel: "VII" | "VIII" | "IX"): Class {
  const gradeDigit = gradeLevel === "VII" ? "7" : gradeLevel === "VIII" ? "8" : "9";
  return {
    id,
    classId: id,
    code: id.toUpperCase(),
    name,
    gradeLevel,
    grade: gradeDigit,
    capacity: 30,
    waliKelasId: "",
    homeroomTeacherId: "",
    academicYearId: "ay-2025",
    status: "Aktif",
    academicYear: "2025/2026",
    createdAt: "2025-07-01"
  } as Class;
}

function makeStudent(id: string, name: string, classId: string, className: string): Student {
  return {
    id,
    nis: `NIS-${id}`,
    nisn: `NISN-${id}`,
    name,
    gender: "L",
    birthPlace: "Kabupaten",
    birthDate: "2012-01-01",
    address: "Alamat Santri",
    academicYearId: "ay-2025",
    classId,
    className,
    status: "Aktif",
    createdAt: "2025-07-01"
  };
}

function makeSubject(
  id: string,
  name: string,
  opts: Partial<Subject> = {}
): Subject {
  return {
    id,
    code: id.toUpperCase(),
    name,
    group: ("group" in opts ? opts.group : "A") as Subject["group"],
    subjectType: opts.subjectType,
    categoryType: opts.categoryType,
    reportDisplay: opts.reportDisplay ?? "TAMPIL_RAPOR",
    kkm: 75,
    grades: opts.grades ?? ["7", "8", "9"],
    createdAt: "2025-07-01"
  };
}

function makeUmumDoc(
  overrides: Partial<ERaporAssessment> & {
    classId: string;
    subjectId: string;
    studentId: string;
  }
): ERaporAssessment {
  return {
    academicYearId: overrides.academicYearId ?? "ay-2025",
    semesterId: overrides.semesterId ?? "sem-2025-1",
    classId: overrides.classId,
    subjectId: overrides.subjectId,
    studentId: overrides.studentId,
    studentName: overrides.studentName ?? `Santri ${overrides.studentId}`,
    teacherId: "t-1",
    tpScores: overrides.tpScores ?? [{ tpId: "tp1", tpCode: "TP1", score: 85 }],
    tpAverage: overrides.tpAverage ?? 85,
    utsScore: overrides.utsScore !== undefined ? overrides.utsScore : 85,
    sasScore: overrides.sasScore !== undefined ? overrides.sasScore : 85,
    finalScore: overrides.finalScore !== undefined ? overrides.finalScore : 85,
    description: "",
    status: overrides.status ?? "LENGKAP",
    updatedAt: overrides.updatedAt ?? "2025-12-01T10:00:00.000Z"
  };
}

function makePondokDoc(
  overrides: Partial<ERaporPondokAssessment> & {
    classId: string;
    subjectId: string;
    studentId: string;
  }
): ERaporPondokAssessment {
  return {
    academicYearId: overrides.academicYearId ?? "ay-2025",
    semesterId: overrides.semesterId ?? "sem-2025-1",
    classId: overrides.classId,
    subjectId: overrides.subjectId,
    studentId: overrides.studentId,
    studentName: overrides.studentName ?? `Santri ${overrides.studentId}`,
    teacherId: "t-2",
    dailyScores: overrides.dailyScores,
    utsScore: overrides.utsScore,
    semesterScore: overrides.semesterScore,
    schemeSnapshot: overrides.schemeSnapshot,
    score: overrides.score,
    finalScore: overrides.finalScore,
    ketercapaian: "Baik",
    status: overrides.status ?? "LENGKAP",
    updatedAt: overrides.updatedAt ?? "2025-12-01T10:00:00.000Z"
  };
}

const ADMIN_SCOPE = {
  mode: "ALL_GRADES" as const,
  canViewRanking: true,
  canViewJuaraUmum: true,
  allowedClassIds: null
};

// ===========================================================================
// PART 1: RANKING ENGINE TESTS (Section D.1 — 11 Requirements)
// ===========================================================================

describe("Student Ranking Engine (SIMAK Dashboard)", () => {
  it("1 & 2. Computes Top 10 Mapel Umum and Top 10 Mapel Pondok separately per grade (VII, VIII, IX)", () => {
    const classes = [
      makeClass("cls-7", "VII A", "VII"),
      makeClass("cls-8", "VIII A", "VIII"),
      makeClass("cls-9", "IX A", "IX")
    ];

    const subjects = [
      makeSubject("u1", "Matematika", { group: "A", subjectType: "UMUM" }),
      makeSubject("u2", "IPA", { group: "A", subjectType: "UMUM" }),
      makeSubject("p1", "Fiqih", { group: "C", subjectType: "PONDOK" }),
      makeSubject("p2", "Aqidah Akhlak", { group: "C", subjectType: "PONDOK" })
    ];

    const students: Student[] = [];
    const umumDocs: ERaporAssessment[] = [];
    const pondokDocs: ERaporPondokAssessment[] = [];

    // 12 students in Kelas VII to test Top 10 cut
    for (let i = 1; i <= 12; i++) {
      const sid = `s7-${String(i).padStart(2, "0")}`;
      students.push(makeStudent(sid, `Santri VII ${i}`, "cls-7", "VII A"));
      const uScore = 70 + i * 2; // 72 .. 94
      const pScore = 96 - i;     // 95 .. 84
      umumDocs.push(
        makeUmumDoc({ classId: "cls-7", subjectId: "u1", studentId: sid, tpScores: [{ tpId: "1", tpCode: "TP1", score: uScore }], utsScore: uScore, sasScore: uScore, finalScore: uScore }),
        makeUmumDoc({ classId: "cls-7", subjectId: "u2", studentId: sid, tpScores: [{ tpId: "1", tpCode: "TP1", score: uScore }], utsScore: uScore, sasScore: uScore, finalScore: uScore })
      );
      pondokDocs.push(
        makePondokDoc({ classId: "cls-7", subjectId: "p1", studentId: sid, score: pScore, finalScore: pScore }),
        makePondokDoc({ classId: "cls-7", subjectId: "p2", studentId: sid, score: pScore, finalScore: pScore })
      );
    }

    // 2 students in VIII & 2 in IX
    students.push(
      makeStudent("s8-1", "Santri VIII A", "cls-8", "VIII A"),
      makeStudent("s8-2", "Santri VIII B", "cls-8", "VIII A"),
      makeStudent("s9-1", "Santri IX A", "cls-9", "IX A"),
      makeStudent("s9-2", "Santri IX B", "cls-9", "IX A")
    );
    umumDocs.push(
      makeUmumDoc({ classId: "cls-8", subjectId: "u1", studentId: "s8-1", tpScores: [{ tpId: "1", tpCode: "TP1", score: 90 }], utsScore: 90, sasScore: 90 }),
      makeUmumDoc({ classId: "cls-8", subjectId: "u2", studentId: "s8-1", tpScores: [{ tpId: "1", tpCode: "TP1", score: 92 }], utsScore: 92, sasScore: 92 }),
      makeUmumDoc({ classId: "cls-8", subjectId: "u1", studentId: "s8-2", tpScores: [{ tpId: "1", tpCode: "TP1", score: 80 }], utsScore: 80, sasScore: 80 }),
      makeUmumDoc({ classId: "cls-8", subjectId: "u2", studentId: "s8-2", tpScores: [{ tpId: "1", tpCode: "TP1", score: 82 }], utsScore: 82, sasScore: 82 }),
      makeUmumDoc({ classId: "cls-9", subjectId: "u1", studentId: "s9-1", tpScores: [{ tpId: "1", tpCode: "TP1", score: 96 }], utsScore: 96, sasScore: 96 }),
      makeUmumDoc({ classId: "cls-9", subjectId: "u2", studentId: "s9-1", tpScores: [{ tpId: "1", tpCode: "TP1", score: 98 }], utsScore: 98, sasScore: 98 }),
      makeUmumDoc({ classId: "cls-9", subjectId: "u1", studentId: "s9-2", tpScores: [{ tpId: "1", tpCode: "TP1", score: 88 }], utsScore: 88, sasScore: 88 }),
      makeUmumDoc({ classId: "cls-9", subjectId: "u2", studentId: "s9-2", tpScores: [{ tpId: "1", tpCode: "TP1", score: 88 }], utsScore: 88, sasScore: 88 })
    );
    pondokDocs.push(
      makePondokDoc({ classId: "cls-8", subjectId: "p1", studentId: "s8-1", score: 88, finalScore: 88 }),
      makePondokDoc({ classId: "cls-8", subjectId: "p2", studentId: "s8-1", score: 90, finalScore: 90 }),
      makePondokDoc({ classId: "cls-8", subjectId: "p1", studentId: "s8-2", score: 96, finalScore: 96 }),
      makePondokDoc({ classId: "cls-8", subjectId: "p2", studentId: "s8-2", score: 98, finalScore: 98 }),
      makePondokDoc({ classId: "cls-9", subjectId: "p1", studentId: "s9-1", score: 91, finalScore: 91 }),
      makePondokDoc({ classId: "cls-9", subjectId: "p2", studentId: "s9-1", score: 93, finalScore: 93 }),
      makePondokDoc({ classId: "cls-9", subjectId: "p1", studentId: "s9-2", score: 84, finalScore: 84 }),
      makePondokDoc({ classId: "cls-9", subjectId: "p2", studentId: "s9-2", score: 86, finalScore: 86 })
    );

    const res = computeStudentRankings({
      academicYearId: "ay-2025",
      semesterId: "sem-2025-1",
      scope: ADMIN_SCOPE,
      classes,
      students,
      subjects,
      umumAssessments: umumDocs,
      pondokAssessments: pondokDocs,
      settings: DEFAULT_SETTINGS
    });

    // Top 10 cut in Kelas VII (12 eligible students -> 10 in topEntries)
    assert.equal(res.umumByGrade.VII.eligibleStudentCount, 12);
    assert.equal(res.umumByGrade.VII.topEntries.length, 10);
    assert.equal(res.umumByGrade.VII.topEntries[0].studentId, "s7-12");
    assert.equal(res.umumByGrade.VII.topEntries[0].averageScore, 94);

    assert.equal(res.pondokByGrade.VII.topEntries.length, 10);
    assert.equal(res.pondokByGrade.VII.topEntries[0].studentId, "s7-01");
    assert.equal(res.pondokByGrade.VII.topEntries[0].averageScore, 95);

    // Grade VIII & IX accuracy
    assert.equal(res.umumByGrade.VIII.topEntries[0].studentId, "s8-1");
    assert.equal(res.umumByGrade.VIII.topEntries[0].averageScore, 91);
    assert.equal(res.umumByGrade.IX.topEntries[0].studentId, "s9-1");
    assert.equal(res.umumByGrade.IX.topEntries[0].averageScore, 97);

    assert.equal(res.pondokByGrade.VIII.topEntries[0].studentId, "s8-2");
    assert.equal(res.pondokByGrade.VIII.topEntries[0].averageScore, 97);
    assert.equal(res.pondokByGrade.IX.topEntries[0].studentId, "s9-1");
    assert.equal(res.pondokByGrade.IX.topEntries[0].averageScore, 92);
  });

  it("3 & 4. Computes Juara Umum (Top 3 cross-grade Umum & Pondok) using normalized averages despite differing subject counts", () => {
    const classes = [
      makeClass("cls-7", "VII", "VII"),
      makeClass("cls-8", "VIII", "VIII"),
      makeClass("cls-9", "IX", "IX")
    ];

    // Kelas VII has 2 Umum subjects; Kelas IX has 4 Umum subjects!
    // Raw sum for IX (90*4 = 360) > Raw sum for VII (95*2 = 190),
    // but normalized average for VII (95.00) MUST outrank IX (90.00)!
    const subjects = [
      makeSubject("u1", "Matematika", { group: "A", subjectType: "UMUM", grades: ["7", "8", "9"] }),
      makeSubject("u2", "Bahasa Indonesia", { group: "A", subjectType: "UMUM", grades: ["7", "8", "9"] }),
      makeSubject("u3", "Informatika", { group: "B", subjectType: "UMUM", grades: ["9"] }),
      makeSubject("u4", "Prakarya", { group: "B", subjectType: "UMUM", grades: ["9"] }),
      makeSubject("p1", "Tahfidz", { group: "C", subjectType: "PONDOK", grades: ["7", "8", "9"] }),
      makeSubject("p2", "Nahwu", { group: "C", subjectType: "PONDOK", grades: ["8", "9"] })
    ];

    const students = [
      makeStudent("st-7", "Ahmad VII", "cls-7", "VII"),
      makeStudent("st-8", "Budi VIII", "cls-8", "VIII"),
      makeStudent("st-9a", "Chandra IX", "cls-9", "IX"),
      makeStudent("st-9b", "Dedi IX", "cls-9", "IX")
    ];

    const umumDocs: ERaporAssessment[] = [
      // st-7: 2 mapel, avg = 95.00
      makeUmumDoc({ classId: "cls-7", subjectId: "u1", studentId: "st-7", tpScores: [{ tpId: "1", tpCode: "TP1", score: 94 }], utsScore: 94, sasScore: 94 }),
      makeUmumDoc({ classId: "cls-7", subjectId: "u2", studentId: "st-7", tpScores: [{ tpId: "1", tpCode: "TP1", score: 96 }], utsScore: 96, sasScore: 96 }),
      // st-8: 2 mapel, avg = 92.50
      makeUmumDoc({ classId: "cls-8", subjectId: "u1", studentId: "st-8", tpScores: [{ tpId: "1", tpCode: "TP1", score: 92 }], utsScore: 92, sasScore: 92 }),
      makeUmumDoc({ classId: "cls-8", subjectId: "u2", studentId: "st-8", tpScores: [{ tpId: "1", tpCode: "TP1", score: 93 }], utsScore: 93, sasScore: 93 }),
      // st-9a: 4 mapel, avg = 90.00 (raw sum 360 > 190!)
      makeUmumDoc({ classId: "cls-9", subjectId: "u1", studentId: "st-9a", tpScores: [{ tpId: "1", tpCode: "TP1", score: 90 }], utsScore: 90, sasScore: 90 }),
      makeUmumDoc({ classId: "cls-9", subjectId: "u2", studentId: "st-9a", tpScores: [{ tpId: "1", tpCode: "TP1", score: 90 }], utsScore: 90, sasScore: 90 }),
      makeUmumDoc({ classId: "cls-9", subjectId: "u3", studentId: "st-9a", tpScores: [{ tpId: "1", tpCode: "TP1", score: 90 }], utsScore: 90, sasScore: 90 }),
      makeUmumDoc({ classId: "cls-9", subjectId: "u4", studentId: "st-9a", tpScores: [{ tpId: "1", tpCode: "TP1", score: 90 }], utsScore: 90, sasScore: 90 }),
      // st-9b: 4 mapel, avg = 85.00
      makeUmumDoc({ classId: "cls-9", subjectId: "u1", studentId: "st-9b", tpScores: [{ tpId: "1", tpCode: "TP1", score: 85 }], utsScore: 85, sasScore: 85 }),
      makeUmumDoc({ classId: "cls-9", subjectId: "u2", studentId: "st-9b", tpScores: [{ tpId: "1", tpCode: "TP1", score: 85 }], utsScore: 85, sasScore: 85 }),
      makeUmumDoc({ classId: "cls-9", subjectId: "u3", studentId: "st-9b", tpScores: [{ tpId: "1", tpCode: "TP1", score: 85 }], utsScore: 85, sasScore: 85 }),
      makeUmumDoc({ classId: "cls-9", subjectId: "u4", studentId: "st-9b", tpScores: [{ tpId: "1", tpCode: "TP1", score: 85 }], utsScore: 85, sasScore: 85 })
    ];

    const pondokDocs: ERaporPondokAssessment[] = [
      // st-7: 1 mapel (p1), avg = 96
      makePondokDoc({ classId: "cls-7", subjectId: "p1", studentId: "st-7", score: 96, finalScore: 96 }),
      // st-8: 2 mapel (p1, p2), avg = 94
      makePondokDoc({ classId: "cls-8", subjectId: "p1", studentId: "st-8", score: 93, finalScore: 93 }),
      makePondokDoc({ classId: "cls-8", subjectId: "p2", studentId: "st-8", score: 95, finalScore: 95 }),
      // st-9a: 2 mapel (p1, p2), avg = 98
      makePondokDoc({ classId: "cls-9", subjectId: "p1", studentId: "st-9a", score: 98, finalScore: 98 }),
      makePondokDoc({ classId: "cls-9", subjectId: "p2", studentId: "st-9a", score: 98, finalScore: 98 }),
      // st-9b: 2 mapel (p1, p2), avg = 80
      makePondokDoc({ classId: "cls-9", subjectId: "p1", studentId: "st-9b", score: 80, finalScore: 80 }),
      makePondokDoc({ classId: "cls-9", subjectId: "p2", studentId: "st-9b", score: 80, finalScore: 80 })
    ];

    const res = computeStudentRankings({
      academicYearId: "ay-2025",
      semesterId: "sem-2025-1",
      scope: ADMIN_SCOPE,
      classes,
      students,
      subjects,
      umumAssessments: umumDocs,
      pondokAssessments: pondokDocs,
      settings: DEFAULT_SETTINGS
    });

    assert.equal(res.juaraUmumUmum.length, 3);
    assert.deepEqual(
      res.juaraUmumUmum.map((e) => [e.rank, e.studentId, e.averageScore]),
      [
        [1, "st-7", 95],
        [2, "st-8", 92.5],
        [3, "st-9a", 90]
      ]
    );

    assert.equal(res.juaraUmumPondok.length, 3);
    assert.deepEqual(
      res.juaraUmumPondok.map((e) => [e.rank, e.studentId, e.averageScore]),
      [
        [1, "st-9a", 98],
        [2, "st-7", 96],
        [3, "st-8", 94]
      ]
    );
  });

  it("5 & 6. Excludes incomplete students, rejects empty/null as 0, yet accepts explicit numeric 0", () => {
    // Direct component resolution checks
    const partialUmum = resolveUmumAssessmentFinalScore(
      { tpScores: [{ tpId: "1", tpCode: "TP1", score: 95 }], utsScore: null, sasScore: null },
      DEFAULT_SETTINGS
    );
    assert.equal(partialUmum.isComplete, false);
    assert.equal(partialUmum.score, null);

    const explicitZeroUmum = resolveUmumAssessmentFinalScore(
      { tpScores: [{ tpId: "1", tpCode: "TP1", score: 0 }], utsScore: 0, sasScore: 0 },
      DEFAULT_SETTINGS
    );
    assert.equal(explicitZeroUmum.isComplete, true);
    assert.equal(explicitZeroUmum.score, 0);

    const emptyPondok = resolvePondokAssessmentFinalScore(
      { dailyScores: [null, null], utsScore: null, semesterScore: null },
      STANDARD_PONDOK_SCHEME
    );
    assert.equal(emptyPondok.isComplete, false);
    assert.equal(emptyPondok.score, null);

    const explicitZeroPondok = resolvePondokAssessmentFinalScore(
      { dailyScores: [0, 0], utsScore: 0, semesterScore: 0 },
      STANDARD_PONDOK_SCHEME
    );
    assert.equal(explicitZeroPondok.isComplete, true);
    assert.equal(explicitZeroPondok.score, 0);

    // End-to-end ranking check: student with 100 in 1/3 subjects MUST NOT beat complete students
    const classes = [makeClass("cls-7", "VII A", "VII")];
    const subjects = [
      makeSubject("u1", "Matematika", { group: "A", subjectType: "UMUM" }),
      makeSubject("u2", "IPA", { group: "A", subjectType: "UMUM" }),
      makeSubject("u3", "Bahasa Inggris", { group: "A", subjectType: "UMUM" })
    ];
    const students = [
      makeStudent("st-complete", "Santri Lengkap", "cls-7", "VII A"),
      makeStudent("st-zero", "Santri Nilai Nol Sah", "cls-7", "VII A"),
      makeStudent("st-incomplete", "Santri Belum Lengkap", "cls-7", "VII A")
    ];
    const umumDocs: ERaporAssessment[] = [
      // st-complete: 3/3 subjects (85, 85, 85) -> avg 85
      makeUmumDoc({ classId: "cls-7", subjectId: "u1", studentId: "st-complete", tpScores: [{ tpId: "1", tpCode: "TP1", score: 85 }], utsScore: 85, sasScore: 85 }),
      makeUmumDoc({ classId: "cls-7", subjectId: "u2", studentId: "st-complete", tpScores: [{ tpId: "1", tpCode: "TP1", score: 85 }], utsScore: 85, sasScore: 85 }),
      makeUmumDoc({ classId: "cls-7", subjectId: "u3", studentId: "st-complete", tpScores: [{ tpId: "1", tpCode: "TP1", score: 85 }], utsScore: 85, sasScore: 85 }),
      // st-zero: 3/3 subjects with explicit numeric 0 in u3 (90, 90, 0) -> avg 60
      makeUmumDoc({ classId: "cls-7", subjectId: "u1", studentId: "st-zero", tpScores: [{ tpId: "1", tpCode: "TP1", score: 90 }], utsScore: 90, sasScore: 90 }),
      makeUmumDoc({ classId: "cls-7", subjectId: "u2", studentId: "st-zero", tpScores: [{ tpId: "1", tpCode: "TP1", score: 90 }], utsScore: 90, sasScore: 90 }),
      makeUmumDoc({ classId: "cls-7", subjectId: "u3", studentId: "st-zero", tpScores: [{ tpId: "1", tpCode: "TP1", score: 0 }], utsScore: 0, sasScore: 0 }),
      // st-incomplete: only 1/3 subjects (100, missing u2, partial u3 with null SAS)
      makeUmumDoc({ classId: "cls-7", subjectId: "u1", studentId: "st-incomplete", tpScores: [{ tpId: "1", tpCode: "TP1", score: 100 }], utsScore: 100, sasScore: 100 }),
      makeUmumDoc({ classId: "cls-7", subjectId: "u3", studentId: "st-incomplete", tpScores: [{ tpId: "1", tpCode: "TP1", score: 100 }], utsScore: 100, sasScore: null })
    ];

    const res = computeStudentRankings({
      academicYearId: "ay-2025",
      semesterId: "sem-2025-1",
      scope: ADMIN_SCOPE,
      classes,
      students,
      subjects,
      umumAssessments: umumDocs,
      pondokAssessments: [],
      settings: DEFAULT_SETTINGS
    });

    assert.equal(res.umumByGrade.VII.eligibleStudentCount, 2);
    assert.equal(res.umumByGrade.VII.incompleteStudentCount, 1);
    assert.deepEqual(
      res.umumByGrade.VII.topEntries.map((e) => [e.rank, e.studentId, e.averageScore]),
      [
        [1, "st-complete", 85],
        [2, "st-zero", 60]
      ]
    );
  });

  it("7. Handles tied averages using standard competition ranking (1, 1, 3) and retains boundary ties fairly", () => {
    const { rankedAll, topEntries } = assignCompetitionRanks(
      [
        { studentId: "s-z", studentName: "Zaid", studentNis: "1", classId: "c7", className: "VII", gradeLevel: "VII", category: "UMUM", averageScore: 92.5, evaluatedSubjectCount: 4, expectedSubjectCount: 4 },
        { studentId: "s-a", studentName: "Ahmad", studentNis: "2", classId: "c7", className: "VII", gradeLevel: "VII", category: "UMUM", averageScore: 92.5, evaluatedSubjectCount: 4, expectedSubjectCount: 4 },
        { studentId: "s-b", studentName: "Budi", studentNis: "3", classId: "c8", className: "VIII", gradeLevel: "VIII", category: "UMUM", averageScore: 90, evaluatedSubjectCount: 4, expectedSubjectCount: 4 },
        { studentId: "s-c", studentName: "Cahya", studentNis: "4", classId: "c9", className: "IX", gradeLevel: "IX", category: "UMUM", averageScore: 90, evaluatedSubjectCount: 4, expectedSubjectCount: 4 },
        { studentId: "s-d", studentName: "Dedi", studentNis: "5", classId: "c9", className: "IX", gradeLevel: "IX", category: "UMUM", averageScore: 85, evaluatedSubjectCount: 4, expectedSubjectCount: 4 }
      ],
      3
    );

    assert.deepEqual(
      rankedAll.map((r) => [r.rank, r.isTied, r.averageScore]),
      [
        [1, true, 92.5],
        [1, true, 92.5],
        [3, true, 90],
        [3, true, 90],
        [5, false, 85]
      ]
    );
    // Boundary tie at Rank 3 keeps BOTH tied students rather than arbitrarily cutting one by name!
    assert.equal(topEntries.length, 4);
    assert.equal(topEntries.every((e) => e.rank <= 3), true);
  });

  it("8. Updates ranking immediately when an assessment score changes and uses accumulated finalScore for both Umum & Pondok", () => {
    const classes = [makeClass("cls-7", "VII A", "VII")];
    const subjects = [
      makeSubject("u1", "Matematika", { group: "A", subjectType: "UMUM" }),
      makeSubject("p1", "Fiqih", { group: "C", subjectType: "PONDOK" })
    ];
    const students = [
      makeStudent("st-1", "Ali", "cls-7", "VII A"),
      makeStudent("st-2", "Umar", "cls-7", "VII A")
    ];

    // Umum accumulated: TP 60% + UTS 20% + SAS 20%
    // Pondok accumulated via scheme: Daily 40% + UTS 30% + Sem 30%
    const umumBefore = [
      makeUmumDoc({ classId: "cls-7", subjectId: "u1", studentId: "st-1", tpScores: [{ tpId: "1", tpCode: "TP1", score: 80 }], utsScore: 70, sasScore: 70 }), // 48+14+14 = 76
      makeUmumDoc({ classId: "cls-7", subjectId: "u1", studentId: "st-2", tpScores: [{ tpId: "1", tpCode: "TP1", score: 90 }], utsScore: 80, sasScore: 80 })  // 54+16+16 = 86
    ];
    const pondokBefore = [
      makePondokDoc({ classId: "cls-7", subjectId: "p1", studentId: "st-1", dailyScores: [90, 90], utsScore: 80, semesterScore: 100 }), // 36+24+30 = 90
      makePondokDoc({ classId: "cls-7", subjectId: "p1", studentId: "st-2", dailyScores: [70, 70], utsScore: 80, semesterScore: 80 })   // 28+24+24 = 76
    ];

    const resBefore = computeStudentRankings({
      academicYearId: "ay-2025",
      semesterId: "sem-2025-1",
      scope: ADMIN_SCOPE,
      classes,
      students,
      subjects,
      umumAssessments: umumBefore,
      pondokAssessments: pondokBefore,
      pondokSchemes: [STANDARD_PONDOK_SCHEME],
      settings: DEFAULT_SETTINGS
    });

    assert.equal(resBefore.umumByGrade.VII.topEntries[0].studentId, "st-2");
    assert.equal(resBefore.umumByGrade.VII.topEntries[0].averageScore, 86);
    assert.equal(resBefore.pondokByGrade.VII.topEntries[0].studentId, "st-1");
    assert.equal(resBefore.pondokByGrade.VII.topEntries[0].averageScore, 90);

    // Update st-1 Umum score to 95 across components -> overtakes st-2!
    const umumAfter = [
      makeUmumDoc({ classId: "cls-7", subjectId: "u1", studentId: "st-1", tpScores: [{ tpId: "1", tpCode: "TP1", score: 95 }], utsScore: 95, sasScore: 95 }),
      umumBefore[1]
    ];
    const resAfter = computeStudentRankings({
      academicYearId: "ay-2025",
      semesterId: "sem-2025-1",
      scope: ADMIN_SCOPE,
      classes,
      students,
      subjects,
      umumAssessments: umumAfter,
      pondokAssessments: pondokBefore,
      pondokSchemes: [STANDARD_PONDOK_SCHEME],
      settings: DEFAULT_SETTINGS
    });

    assert.equal(resAfter.umumByGrade.VII.topEntries[0].studentId, "st-1");
    assert.equal(resAfter.umumByGrade.VII.topEntries[0].averageScore, 95);
  });

  it("9. Verifies ranking is NEVER imported or rendered in Rapor printable / PDF documents", () => {
    const raporFiles = [
      "src/components/ERaporPrintable.tsx",
      "src/components/ERaporCoverPrintable.tsx",
      "src/components/ERaporStudentBiodataPrintable.tsx",
      "src/components/ERaporPrintPreviewModal.tsx",
      "src/components/MidtermStudentReportPrintable.tsx",
      "src/utils/raporPdfGenerator.ts"
    ];

    for (const relPath of raporFiles) {
      const fullPath = path.resolve(process.cwd(), relPath);
      if (!fs.existsSync(fullPath)) continue;
      const content = fs.readFileSync(fullPath, "utf8");
      assert.equal(
        content.includes("StudentRankingWidget") ||
          content.includes("studentRanking") ||
          content.includes("computeStudentRankings"),
        false,
        `${relPath} must NOT import or render student ranking information`
      );
    }
  });

  it("10. Enforces strict RBAC scope: Privileged (ALL_GRADES) vs Guru Announcement (no raw assessment reads) vs Homeroom fallback vs Musrif (denied)", () => {
    const adminUser = { uid: "u-admin", role: "admin", status: "Aktif" } as UserProfile;
    const kepsekUser = { uid: "u-ks", role: "kepala_sekolah", status: "Aktif" } as UserProfile;
    const waliUser = { uid: "u-wk", role: "guru", status: "Aktif" } as UserProfile;
    const pureGuruUser = { uid: "u-guru", role: "guru", status: "Aktif" } as UserProfile;
    const musrifUser = { uid: "u-musrif", role: "musrif", status: "Aktif" } as UserProfile;

    assert.deepEqual(resolveRankingViewerScope({ user: adminUser }), {
      mode: "ALL_GRADES",
      canViewRanking: true,
      canViewJuaraUmum: true,
      allowedClassIds: null,
      canPublishAnnouncement: true
    });

    assert.deepEqual(resolveRankingViewerScope({ user: kepsekUser }), {
      mode: "ALL_GRADES",
      canViewRanking: true,
      canViewJuaraUmum: true,
      allowedClassIds: null,
      canPublishAnnouncement: true
    });

    // Admin previewing Guru Dashboard gets ANNOUNCEMENT_READONLY with publish capability
    const adminPreviewGuru = resolveRankingViewerScope({
      user: adminUser,
      viewingRole: "guru",
      variant: "announcement"
    });
    assert.deepEqual(adminPreviewGuru, {
      mode: "ANNOUNCEMENT_READONLY",
      canViewRanking: true,
      canViewJuaraUmum: true,
      allowedClassIds: null,
      canPublishAnnouncement: true,
      fallbackHomeroomClassIds: []
    });

    // Wali Kelas on Guru Dashboard gets ANNOUNCEMENT_READONLY + fallback homeroom classIds
    const waliGuruScope = resolveRankingViewerScope({
      user: waliUser,
      viewingRole: "guru",
      homeroomClassIds: ["cls-8"],
      variant: "announcement"
    });
    assert.deepEqual(waliGuruScope, {
      mode: "ANNOUNCEMENT_READONLY",
      canViewRanking: true,
      canViewJuaraUmum: true,
      allowedClassIds: null,
      canPublishAnnouncement: false,
      fallbackHomeroomClassIds: ["cls-8"]
    });

    // Pure Guru gets ANNOUNCEMENT_READONLY (can view published announcement, CANNOT publish, NO raw assessment access)
    const pureGuruScope = resolveRankingViewerScope({
      user: pureGuruUser,
      viewingRole: "guru",
      homeroomClassIds: [],
      variant: "announcement"
    });
    assert.deepEqual(pureGuruScope, {
      mode: "ANNOUNCEMENT_READONLY",
      canViewRanking: true,
      canViewJuaraUmum: true,
      allowedClassIds: null,
      canPublishAnnouncement: false,
      fallbackHomeroomClassIds: []
    });

    // Musrif remains denied
    const musrifScope = resolveRankingViewerScope({
      user: musrifUser,
      homeroomClassIds: ["cls-8"]
    });
    assert.equal(musrifScope.canViewRanking, false);

    // Verify ANNOUNCEMENT_READONLY can NEVER directly compute from raw assessments
    const classes = [makeClass("cls-7", "VII", "VII"), makeClass("cls-8", "VIII", "VIII")];
    const subjects = [makeSubject("u1", "Matematika", { group: "A", subjectType: "UMUM" })];
    const students = [
      makeStudent("s7", "Santri 7", "cls-7", "VII"),
      makeStudent("s8", "Santri 8", "cls-8", "VIII")
    ];
    const umumDocs = [
      makeUmumDoc({ classId: "cls-7", subjectId: "u1", studentId: "s7", tpScores: [{ tpId: "1", tpCode: "TP1", score: 99 }], utsScore: 99, sasScore: 99 }),
      makeUmumDoc({ classId: "cls-8", subjectId: "u1", studentId: "s8", tpScores: [{ tpId: "1", tpCode: "TP1", score: 88 }], utsScore: 88, sasScore: 88 })
    ];

    const blockedRawAttempt = computeStudentRankings({
      academicYearId: "ay-2025",
      semesterId: "sem-2025-1",
      scope: pureGuruScope,
      classes,
      students,
      subjects,
      umumAssessments: umumDocs,
      pondokAssessments: [],
      settings: DEFAULT_SETTINGS
    });
    assert.equal(blockedRawAttempt.umumByGrade.VII.topEntries.length, 0);
    assert.equal(blockedRawAttempt.umumByGrade.VIII.topEntries.length, 0);
    assert.equal(blockedRawAttempt.juaraUmumUmum.length, 0);

    // Verify explicit HOMEROOM_ONLY fallback scope excludes other classes & Juara Umum
    const homeroomFallbackScope = {
      mode: "HOMEROOM_ONLY" as const,
      canViewRanking: true,
      canViewJuaraUmum: false,
      allowedClassIds: ["cls-8"]
    };
    const waliResult = computeStudentRankings({
      academicYearId: "ay-2025",
      semesterId: "sem-2025-1",
      scope: homeroomFallbackScope,
      classes,
      students,
      subjects,
      umumAssessments: umumDocs,
      pondokAssessments: [],
      settings: DEFAULT_SETTINGS
    });

    assert.equal(waliResult.umumByGrade.VII.topEntries.length, 0);
    assert.equal(waliResult.umumByGrade.VIII.topEntries.length, 1);
    assert.equal(waliResult.umumByGrade.VIII.topEntries[0].studentId, "s8");
    assert.equal(waliResult.juaraUmumUmum.length, 0);
    assert.equal(waliResult.juaraUmumPondok.length, 0);
  });

  it("12. Sanitizes announcement snapshot (strips non-top-10 allEligibleEntries), computes stable contentHash, and enforces strict semester matching", () => {
    const classes = [makeClass("cls-7", "VII A", "VII")];
    const subjects = [makeSubject("u1", "Matematika", { group: "A", subjectType: "UMUM" })];
    const students = Array.from({ length: 12 }, (_, idx) =>
      makeStudent(`s-${idx + 1}`, `Santri ${idx + 1}`, "cls-7", "VII A")
    );
    const umumDocs = students.map((st, idx) =>
      makeUmumDoc({
        classId: "cls-7",
        subjectId: "u1",
        studentId: st.id,
        tpScores: [{ tpId: "1", tpCode: "TP1", score: 75 + idx }],
        utsScore: 75 + idx,
        sasScore: 75 + idx
      })
    );

    const liveDataset = computeStudentRankings({
      academicYearId: "ay-2025",
      academicYearName: "2025/2026",
      semesterId: "sem-2025-1",
      semesterName: "Ganjil",
      scope: ADMIN_SCOPE,
      classes,
      students,
      subjects,
      umumAssessments: umumDocs,
      pondokAssessments: [],
      settings: DEFAULT_SETTINGS
    });

    const snap1 = buildRankingAnnouncementPayload(liveDataset, { uid: "u-admin", name: "Admin SIMAK" });
    const snap2 = buildRankingAnnouncementPayload(liveDataset, { uid: "u-admin", name: "Admin SIMAK" });

    assert.equal(snap1.contentHash, snap2.contentHash);
    assert.equal(snap1.umumByGrade.VII.topEntries.length, 10);
    // Privacy-safe: non-top-10 allEligibleEntries MUST be stripped
    assert.equal(snap1.umumByGrade.VII.allEligibleEntries.length, 0);
    assert.equal(snap1.umumByClass["cls-7"].allEligibleEntries.length, 0);
    assert.equal(snap1.juaraUmumUmum.length, 3);

    const guruScope = resolveRankingViewerScope({
      user: { uid: "u-guru", role: "guru", status: "Aktif" } as UserProfile,
      viewingRole: "guru",
      variant: "announcement"
    });

    // Matching active semester -> parses cleanly for Guru announcement
    const parsedMatch = parseRankingAnnouncementSnapshot(snap1, "ay-2025", "sem-2025-1", guruScope);
    assert.ok(parsedMatch);
    assert.equal(parsedMatch!.dataSource, "ANNOUNCEMENT");
    assert.equal(parsedMatch!.umumByGrade.VII.topEntries.length, 10);
    assert.equal(parsedMatch!.juaraUmumUmum.length, 3);
    assert.equal(parsedMatch!.publishedByName, "Admin SIMAK");

    // Different semester -> MUST return null so old semester ranking never bleeds into new semester!
    const parsedMismatch = parseRankingAnnouncementSnapshot(snap1, "ay-2025", "sem-2025-2", guruScope);
    assert.equal(parsedMismatch, null);
  });

  it("11. Enforces master subjectId/category classification (no name guessing), excludes extracurriculars & other semesters, and deduplicates docs", () => {
    // Subject named "Tahfidz" explicitly categorized UMUM in master -> UMUM (NOT name-guessed!)
    assert.equal(
      classifyMasterSubjectForRanking(makeSubject("sub-1", "Tahfidz", { subjectType: "UMUM", group: "A" })),
      "UMUM"
    );
    // Subject named "Matematika" explicitly categorized PONDOK in master -> PONDOK
    assert.equal(
      classifyMasterSubjectForRanking(makeSubject("sub-2", "Matematika", { subjectType: "PONDOK", group: "B" })),
      "PONDOK"
    );
    // Legacy master subject using categoryType "diniyah_pondok" or group "B" -> PONDOK
    assert.equal(
      classifyMasterSubjectForRanking(makeSubject("sub-2b", "Kajian Kitab", { subjectType: undefined, group: "B", categoryType: "diniyah_pondok" })),
      "PONDOK"
    );
    // Unclassified subject named "Tahfidz" (no subjectType, group, or categoryType) -> null (no name guessing!)
    assert.equal(
      classifyMasterSubjectForRanking(makeSubject("sub-unclass", "Tahfidz Al-Quran", { subjectType: undefined, group: undefined, categoryType: undefined })),
      null
    );
    // Extracurricular excluded
    assert.equal(
      classifyMasterSubjectForRanking(makeSubject("sub-ekskul", "Pramuka", { group: "EKSTRAKURIKULER" as any })),
      null
    );
    // Non-report-visible excluded
    assert.equal(
      classifyMasterSubjectForRanking(makeSubject("sub-hidden", "Upacara", { group: "A", subjectType: "UMUM", reportDisplay: "TIDAK_TAMPIL_RAPOR" })),
      null
    );

    const classes = [makeClass("cls-7", "VII", "VII")];
    const subjects = [
      makeSubject("u1", "Bahasa Arab (Master Umum)", { group: "A", subjectType: "UMUM" }),
      makeSubject("ekskul-1", "Pramuka", { group: "EKSTRAKURIKULER" as any })
    ];
    const students = [makeStudent("s1", "Santri Satu", "cls-7", "VII")];

    const umumDocs = [
      // Older duplicate doc (score 60) vs newer duplicate doc (score 92) -> MUST keep 92, never count twice
      makeUmumDoc({
        classId: "cls-7",
        subjectId: "u1",
        studentId: "s1",
        tpScores: [{ tpId: "1", tpCode: "TP1", score: 60 }],
        utsScore: 60,
        sasScore: 60,
        updatedAt: "2025-11-01T10:00:00.000Z"
      }),
      makeUmumDoc({
        classId: "cls-7",
        subjectId: "u1",
        studentId: "s1",
        tpScores: [{ tpId: "1", tpCode: "TP1", score: 92 }],
        utsScore: 92,
        sasScore: 92,
        updatedAt: "2025-12-05T10:00:00.000Z"
      }),
      // Different semester doc (score 100) -> MUST be ignored!
      makeUmumDoc({
        academicYearId: "ay-2025",
        semesterId: "sem-2025-2",
        classId: "cls-7",
        subjectId: "u1",
        studentId: "s1",
        tpScores: [{ tpId: "1", tpCode: "TP1", score: 100 }],
        utsScore: 100,
        sasScore: 100
      }),
      // Extracurricular doc -> MUST be ignored!
      makeUmumDoc({
        classId: "cls-7",
        subjectId: "ekskul-1",
        studentId: "s1",
        tpScores: [{ tpId: "1", tpCode: "TP1", score: 100 }],
        utsScore: 100,
        sasScore: 100
      })
    ];

    const res = computeStudentRankings({
      academicYearId: "ay-2025",
      semesterId: "sem-2025-1",
      scope: ADMIN_SCOPE,
      classes,
      students,
      subjects,
      umumAssessments: umumDocs,
      pondokAssessments: [],
      settings: DEFAULT_SETTINGS
    });

    assert.equal(res.umumByGrade.VII.topEntries.length, 1);
    assert.equal(res.umumByGrade.VII.topEntries[0].averageScore, 92);
    assert.equal(res.umumByGrade.VII.topEntries[0].evaluatedSubjectCount, 1);
  });
});

// ===========================================================================
// PART 2: LEGER SEMESTER MAPPING TESTS (Section D.2 — 6 Requirements)
// ===========================================================================

describe("Leger Grade-Aware Semester Mapping (SIMAK e-Rapor Leger)", () => {
  const makeAY = (id: string, year: string, startDate: string, endDate: string, isActive: boolean): AcademicYear => ({
    id,
    academicYearId: id,
    name: year,
    year,
    semester: "Ganjil",
    startDate,
    endDate,
    isActive,
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
    createdAt: "",
    updatedAt: "",
    createdBy: "admin",
    updatedBy: "admin",
    status: isActive ? "Aktif" : "Arsip"
  } as unknown as AcademicYear);

  const makeSem = (
    id: string,
    academicYearId: string,
    academicYearName: string,
    name: string,
    code: string,
    startDate: string,
    endDate: string,
    isActive: boolean
  ): Semester => ({
    id,
    semesterId: id,
    academicYearId,
    academicYearName,
    name,
    code,
    startDate,
    endDate,
    isActive,
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
    createdAt: "",
    updatedAt: "",
    createdBy: "admin",
    updatedBy: "admin",
    status: isActive ? "Aktif" : "Arsip"
  } as unknown as Semester);

  const singleAcademicYear: AcademicYear[] = [
    makeAY("ay-2025", "2025/2026", "2025-07-01", "2026-06-30", true)
  ];
  const singleYearSemesters: Semester[] = [
    makeSem("sem-2025-1", "ay-2025", "2025/2026", "Semester 1 (Ganjil)", "S1", "2025-07-01", "2025-12-31", true),
    makeSem("sem-2025-2", "ay-2025", "2025/2026", "Semester 2 (Genap)", "S2", "2026-01-01", "2026-06-30", false)
  ];

  const multiAcademicYears: AcademicYear[] = [
    makeAY("ay-2023", "2023/2024", "2023-07-01", "2024-06-30", false),
    makeAY("ay-2024", "2024/2025", "2024-07-01", "2025-06-30", false),
    makeAY("ay-2025", "2025/2026", "2025-07-01", "2026-06-30", true)
  ];
  const multiYearSemesters: Semester[] = [
    makeSem("sem-2023-1", "ay-2023", "2023/2024", "Ganjil", "S1", "2023-07-01", "2023-12-31", false),
    makeSem("sem-2023-2", "ay-2023", "2023/2024", "Genap", "S2", "2024-01-01", "2024-06-30", false),
    makeSem("sem-2024-1", "ay-2024", "2024/2025", "Ganjil", "S1", "2024-07-01", "2024-12-31", false),
    makeSem("sem-2024-2", "ay-2024", "2024/2025", "Genap", "S2", "2025-01-01", "2025-06-30", false),
    makeSem("sem-2025-1", "ay-2025", "2025/2026", "Ganjil", "S1", "2025-07-01", "2025-12-31", true),
    makeSem("sem-2025-2", "ay-2025", "2025/2026", "Genap", "S2", "2026-01-01", "2026-06-30", false)
  ];

  it("1. Kelas VII on active Ganjil maps to Semester 1 (and Genap -> Semester 2)", () => {
    assert.equal(getTargetSemesterSequenceForGrade("VII", "GANJIL"), 1);
    assert.equal(getTargetSemesterSequenceForGrade("VII", "GENAP"), 2);

    const cols = buildGradeAwareLegerColumns({
      gradeLevel: "VII",
      academicYears: singleAcademicYear,
      semesters: singleYearSemesters,
      anchorAcademicYearId: "ay-2025"
    });

    assert.equal(cols[0].sequence, 1);
    assert.equal(cols[0].academicYearId, "ay-2025");
    assert.equal(cols[0].semesterId, "sem-2025-1");
    assert.equal(cols[1].sequence, 2);
    assert.equal(cols[1].semesterId, "sem-2025-2");
    assert.equal(cols[2].academicYearId, undefined);
    assert.equal(cols[4].academicYearId, undefined);

    const defSeq = resolveDefaultLegerSequence({
      columns: cols,
      gradeLevel: "VII",
      academicYearId: "ay-2025",
      semester: singleYearSemesters[0]
    });
    assert.equal(defSeq, 1);
  });

  it("2. Kelas VIII on active Ganjil maps to Semester 3 (NOT Semester 1) and does NOT leak active Ganjil into Sem 1", () => {
    assert.equal(getTargetSemesterSequenceForGrade("VIII", "GANJIL"), 3);
    assert.equal(getTargetSemesterSequenceForGrade("VIII", "GENAP"), 4);

    const cols = buildGradeAwareLegerColumns({
      gradeLevel: "VIII",
      academicYears: singleAcademicYear,
      semesters: singleYearSemesters,
      anchorAcademicYearId: "ay-2025"
    });

    // Sem 1 & Sem 2 must NOT get ay-2025!
    assert.equal(cols[0].academicYearId, undefined);
    assert.equal(cols[0].semesterId, undefined);
    assert.equal(cols[1].academicYearId, undefined);

    // Sem 3 & Sem 4 MUST get ay-2025 Ganjil & Genap!
    assert.equal(cols[2].sequence, 3);
    assert.equal(cols[2].academicYearId, "ay-2025");
    assert.equal(cols[2].semesterId, "sem-2025-1");
    assert.equal(cols[3].sequence, 4);
    assert.equal(cols[3].academicYearId, "ay-2025");
    assert.equal(cols[3].semesterId, "sem-2025-2");

    const defSeq = resolveDefaultLegerSequence({
      columns: cols,
      gradeLevel: "VIII",
      academicYearId: "ay-2025",
      semester: singleYearSemesters[0]
    });
    assert.equal(defSeq, 3);
  });

  it("3. Kelas IX on active Ganjil maps to Semester 5 (NOT Semester 1) and does NOT leak active Ganjil into Sem 1-4", () => {
    assert.equal(getTargetSemesterSequenceForGrade("IX", "GANJIL"), 5);
    assert.equal(getTargetSemesterSequenceForGrade("IX", "GENAP"), 6);

    const cols = buildGradeAwareLegerColumns({
      gradeLevel: "IX",
      academicYears: singleAcademicYear,
      semesters: singleYearSemesters,
      anchorAcademicYearId: "ay-2025"
    });

    // Sem 1-4 must NOT receive ay-2025!
    assert.equal(cols[0].academicYearId, undefined);
    assert.equal(cols[1].academicYearId, undefined);
    assert.equal(cols[2].academicYearId, undefined);
    assert.equal(cols[3].academicYearId, undefined);

    // Sem 5 & Sem 6 MUST receive ay-2025 Ganjil & Genap!
    assert.equal(cols[4].sequence, 5);
    assert.equal(cols[4].academicYearId, "ay-2025");
    assert.equal(cols[4].semesterId, "sem-2025-1");
    assert.equal(cols[5].sequence, 6);
    assert.equal(cols[5].academicYearId, "ay-2025");
    assert.equal(cols[5].semesterId, "sem-2025-2");

    const defSeq = resolveDefaultLegerSequence({
      columns: cols,
      gradeLevel: "IX",
      academicYearId: "ay-2025",
      semester: singleYearSemesters[0]
    });
    assert.equal(defSeq, 5);
  });

  it("4. Switching between Kelas VII, VIII, IX with multi-year data aligns cohort history without cross-grade confusion", () => {
    const colsVII = buildGradeAwareLegerColumns({
      gradeLevel: "VII",
      academicYears: multiAcademicYears,
      semesters: multiYearSemesters,
      anchorAcademicYearId: "ay-2025"
    });
    const colsVIII = buildGradeAwareLegerColumns({
      gradeLevel: "VIII",
      academicYears: multiAcademicYears,
      semesters: multiYearSemesters,
      anchorAcademicYearId: "ay-2025"
    });
    const colsIX = buildGradeAwareLegerColumns({
      gradeLevel: "IX",
      academicYears: multiAcademicYears,
      semesters: multiYearSemesters,
      anchorAcademicYearId: "ay-2025"
    });

    // VII cohort in 2025/2026: Sem 1-2 = 2025/2026; Sem 3-6 = future (undefined)
    assert.equal(colsVII[0].academicYearId, "ay-2025");
    assert.equal(colsVII[2].academicYearId, undefined);

    // VIII cohort in 2025/2026: Sem 1-2 = 2024/2025, Sem 3-4 = 2025/2026, Sem 5-6 = future (undefined)
    assert.equal(colsVIII[0].academicYearId, "ay-2024");
    assert.equal(colsVIII[2].academicYearId, "ay-2025");
    assert.equal(colsVIII[4].academicYearId, undefined);

    // IX cohort in 2025/2026: Sem 1-2 = 2023/2024, Sem 3-4 = 2024/2025, Sem 5-6 = 2025/2026
    assert.equal(colsIX[0].academicYearId, "ay-2023");
    assert.equal(colsIX[2].academicYearId, "ay-2024");
    assert.equal(colsIX[4].academicYearId, "ay-2025");
  });

  it("5. Selecting another semester (e.g. Genap or prior AY) resolves that exact semester, not hardcoded active Ganjil", () => {
    const colsVIII = buildGradeAwareLegerColumns({
      gradeLevel: "VIII",
      academicYears: multiAcademicYears,
      semesters: multiYearSemesters,
      anchorAcademicYearId: "ay-2025"
    });

    // Choosing Genap on Kelas VIII -> Sem 4 (NOT Sem 3)
    const seqGenap = resolveDefaultLegerSequence({
      columns: colsVIII,
      gradeLevel: "VIII",
      academicYearId: "ay-2025",
      semester: multiYearSemesters.find((s) => s.id === "sem-2025-2")!
    });
    assert.equal(seqGenap, 4);

    // Choosing prior AY (2024/2025) Ganjil on Kelas VIII -> Sem 1
    const seqPrior = resolveDefaultLegerSequence({
      columns: colsVIII,
      gradeLevel: "VIII",
      academicYearId: "ay-2024",
      semester: multiYearSemesters.find((s) => s.id === "sem-2024-1")!
    });
    assert.equal(seqPrior, 1);
  });

  it("6. Deduplicates Leger assessment docs deterministically by latest updatedAt without double-counting", () => {
    const map = deduplicateAssessmentByKey(
      [
        { id: "old", key: "k1", score: 75, updatedAt: "2025-11-01T08:00:00.000Z" },
        { id: "new", key: "k1", score: 88, updatedAt: "2025-12-10T08:00:00.000Z" },
        { id: "other", key: "k2", score: 91, updatedAt: "2025-12-01T08:00:00.000Z" }
      ],
      (r) => r.key,
      (r) => r.score !== null
    );
    assert.equal(map.size, 2);
    assert.equal(map.get("k1")?.score, 88);
    assert.equal(map.get("k2")?.score, 91);
  });
});
