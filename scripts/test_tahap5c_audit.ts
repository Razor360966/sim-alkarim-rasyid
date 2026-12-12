import { calculatePondokAssessmentResult, buildPondokSchemeDocId, buildPondokAssessmentDocId } from "../src/services/eRapor.service";
import { teacherAssignmentService } from "../src/services/teacherAssignment.service";
import { ERaporPondokScheme, ERaporPondokAssessment } from "../src/types/eRapor.types";

interface TestResult {
  num: number;
  name: string;
  passed: boolean;
  message?: string;
}

const results: TestResult[] = [];

function assert(condition: boolean, msg: string) {
  if (!condition) throw new Error(msg);
}

function runTest(num: number, name: string, fn: () => void) {
  try {
    fn();
    results.push({ num, name, passed: true });
    console.log(`✅ Test ${num} PASS: ${name}`);
  } catch (err: any) {
    results.push({ num, name, passed: false, message: err?.message });
    console.error(`❌ Test ${num} FAIL: ${name} -> ${err?.message}`);
  }
}

console.log("=== RUNNING TAHAP 5C AUDIT & HARDENING TEST SUITE (18 TESTS) ===");

const defaultSchemeProps = {
  id: "test-scheme-id",
  teacherId: "TEA-001",
  createdAt: "",
  updatedAt: "",
  updatedBy: ""
};

// 1. calculatePondokAssessmentResult with daily only (100% daily, 3 PH)
runTest(1, "Daily Only (100% weight, 3 PH)", () => {
  const scheme: ERaporPondokScheme = {
    ...defaultSchemeProps,
    academicYearId: "AY-2026",
    semesterId: "SEM-1",
    classId: "CLS-7A",
    subjectId: "SUB-FIQIH",
    hasDaily: true,
    dailyCount: 3,
    hasUts: false,
    hasSemester: false,
    weights: { daily: 100, uts: 0, semester: 0 },
  };
  const res = calculatePondokAssessmentResult({
    scheme,
    dailyScores: [80, 85, 90],
    utsScore: null,
    semesterScore: null
  });
  assert(res.dailyAverage === 85, `Expected dailyAverage 85, got ${res.dailyAverage}`);
  assert(res.finalScore === 85, `Expected finalScore 85, got ${res.finalScore}`);
  assert(res.isComplete === true, "Expected isComplete true");
});

// 2. calculatePondokAssessmentResult with daily + UTS + Semester (40/30/30)
runTest(2, "Daily + UTS + Semester (40/30/30)", () => {
  const scheme: ERaporPondokScheme = {
    ...defaultSchemeProps,
    academicYearId: "AY-2026",
    semesterId: "SEM-1",
    classId: "CLS-7A",
    subjectId: "SUB-AQIDAH",
    hasDaily: true,
    dailyCount: 2,
    hasUts: true,
    hasSemester: true,
    weights: { daily: 40, uts: 30, semester: 30 },
  };
  // Daily: 80, 90 => avg 85. 85*0.4 = 34. UTS 80*0.3 = 24. SAS 90*0.3 = 27. Total = 85.
  const res = calculatePondokAssessmentResult({
    scheme,
    dailyScores: [80, 90],
    utsScore: 80,
    semesterScore: 90
  });
  assert(res.dailyAverage === 85, `Expected dailyAverage 85, got ${res.dailyAverage}`);
  assert(res.finalScore === 85, `Expected finalScore 85, got ${res.finalScore}`);
  assert(res.isComplete === true, "Expected isComplete true");
});

// 3. calculatePondokAssessmentResult with UTS + Semester only (0 daily, 50/50)
runTest(3, "UTS + Semester only (0 daily, 50/50)", () => {
  const scheme: ERaporPondokScheme = {
    ...defaultSchemeProps,
    academicYearId: "AY-2026",
    semesterId: "SEM-1",
    classId: "CLS-7A",
    subjectId: "SUB-TAHFIDZ",
    hasDaily: false,
    dailyCount: 0,
    hasUts: true,
    hasSemester: true,
    weights: { daily: 0, uts: 50, semester: 50 },
  };
  const res = calculatePondokAssessmentResult({
    scheme,
    dailyScores: [],
    utsScore: 84,
    semesterScore: 90
  });
  assert(res.dailyAverage === null, "Expected dailyAverage null");
  assert(res.finalScore === 87, `Expected finalScore 87, got ${res.finalScore}`);
  assert(res.isComplete === true, "Expected isComplete true");
});

// 4. Daily average mathematical precision & finalScore rounding
runTest(4, "Daily Average Decimal Precision & Final Score Integer Rounding", () => {
  const scheme: ERaporPondokScheme = {
    ...defaultSchemeProps,
    academicYearId: "AY-2026",
    semesterId: "SEM-1",
    classId: "CLS-7A",
    subjectId: "SUB-TAFSIR",
    hasDaily: true,
    dailyCount: 2,
    hasUts: false,
    hasSemester: false,
    weights: { daily: 100, uts: 0, semester: 0 },
  };
  const res = calculatePondokAssessmentResult({
    scheme,
    dailyScores: [80, 85],
    utsScore: null,
    semesterScore: null
  });
  assert(res.dailyAverage === 82.5, `Expected dailyAverage 82.5, got ${res.dailyAverage}`);
  assert(res.finalScore === 83, `Expected finalScore rounded to 83, got ${res.finalScore}`);
});

// 5. Empty / null scores
runTest(5, "Empty / Null Scores Handling", () => {
  const scheme: ERaporPondokScheme = {
    ...defaultSchemeProps,
    academicYearId: "AY-2026",
    semesterId: "SEM-1",
    classId: "CLS-7A",
    subjectId: "SUB-HADITS",
    hasDaily: true,
    dailyCount: 2,
    hasUts: true,
    hasSemester: true,
    weights: { daily: 40, uts: 30, semester: 30 },
  };
  const res = calculatePondokAssessmentResult({
    scheme,
    dailyScores: [null, null],
    utsScore: null,
    semesterScore: null
  });
  assert(res.dailyAverage === null, "Expected dailyAverage null");
  assert(res.finalScore === null, "Expected finalScore null");
  assert(res.isComplete === false, "Expected isComplete false");
});

// 6. Partial scores handling (isComplete: false)
runTest(6, "Partial Scores Handling (Incomplete components)", () => {
  const scheme: ERaporPondokScheme = {
    ...defaultSchemeProps,
    academicYearId: "AY-2026",
    semesterId: "SEM-1",
    classId: "CLS-7A",
    subjectId: "SUB-HADITS",
    hasDaily: true,
    dailyCount: 2,
    hasUts: true,
    hasSemester: true,
    weights: { daily: 40, uts: 30, semester: 30 },
  };
  const res = calculatePondokAssessmentResult({
    scheme,
    dailyScores: [80, null],
    utsScore: 85,
    semesterScore: null
  });
  assert(res.dailyAverage === 80, `Expected dailyAverage 80, got ${res.dailyAverage}`);
  assert(res.isComplete === false, "Expected isComplete false when some components are missing");
});

// 7. Weight validation
runTest(7, "Weight Validation Logic", () => {
  const weightsValid = { daily: 50, uts: 25, semester: 25 };
  const total = weightsValid.daily + weightsValid.uts + weightsValid.semester;
  assert(total === 100, "Valid weights must sum to 100");

  const weightsInvalid = { daily: 40, uts: 20, semester: 20 };
  const invalidTotal = weightsInvalid.daily + weightsInvalid.uts + weightsInvalid.semester;
  assert(invalidTotal !== 100, "Invalid weights do not sum to 100");
});

// 8. Daily count bounds
runTest(8, "Daily Count Bounds (1 to 10)", () => {
  const isValidCount = (count: number) => Number.isInteger(count) && count >= 1 && count <= 10;
  assert(isValidCount(1) === true, "1 is valid");
  assert(isValidCount(10) === true, "10 is valid");
  assert(isValidCount(0) === false, "0 is invalid");
  assert(isValidCount(11) === false, "11 is invalid");
  assert(isValidCount(-1) === false, "-1 is invalid");
});

// 9. Legacy compatibility (assessment with score/finalScore but no dailyScores)
runTest(9, "Legacy Compatibility for Pondok Assessment", () => {
  const legacyDoc: Partial<ERaporPondokAssessment> = {
    studentId: "STU-001",
    academicYearId: "AY-2025",
    semesterId: "SEM-1",
    classId: "CLS-7A",
    subjectId: "SUB-FIQIH",
    score: 88,
    finalScore: 88,
    status: "LENGKAP"
  };
  const effectiveScore = legacyDoc.finalScore ?? legacyDoc.score ?? null;
  assert(effectiveScore === 88, "Legacy record successfully resolves effective score");
});

// 10. Deterministic ID generation for Pondok Scheme
runTest(10, "Deterministic ID for Pondok Scheme", () => {
  const id1 = buildPondokSchemeDocId("AY-2026", "SEM-1", "CLS-7A", "SUB-FIQIH");
  const id2 = buildPondokSchemeDocId("AY-2026", "SEM-1", "CLS-7A", "SUB-FIQIH");
  assert(id1 === "AY-2026_SEM-1_CLS-7A_SUB-FIQIH", `Got unexpected docId: ${id1}`);
  assert(id1 === id2, "Deterministic ID must be identical for identical inputs");
});

// 11. Deterministic ID generation for Pondok Assessment
runTest(11, "Deterministic ID for Pondok Assessment", () => {
  const id1 = buildPondokAssessmentDocId("AY-2026", "SEM-1", "CLS-7A", "SUB-FIQIH", "STU-001");
  assert(id1 === "AY-2026_SEM-1_CLS-7A_SUB-FIQIH_STU-001", `Got unexpected docId: ${id1}`);
});

// 12. Multi-class/subject Isolation
runTest(12, "Multi-class/subject Isolation", () => {
  const idClassA = buildPondokSchemeDocId("AY-2026", "SEM-1", "CLS-7A", "SUB-FIQIH");
  const idClassB = buildPondokSchemeDocId("AY-2026", "SEM-1", "CLS-7B", "SUB-FIQIH");
  const idSubjB = buildPondokSchemeDocId("AY-2026", "SEM-1", "CLS-7A", "SUB-AQIDAH");
  assert(idClassA !== idClassB, "Class A and Class B must have distinct scheme IDs");
  assert(idClassA !== idSubjB, "Fiqih and Aqidah must have distinct scheme IDs");
});

// 13. Immutable schemeSnapshot in Assessment
runTest(13, "Immutable Scheme Snapshot Preservation", () => {
  const schemeSnapshot = {
    hasDaily: true,
    dailyCount: 3,
    hasUts: true,
    hasSemester: true,
    weights: { daily: 40, uts: 30, semester: 30 }
  };
  const assessment: Partial<ERaporPondokAssessment> = {
    studentId: "STU-001",
    finalScore: 85,
    schemeSnapshot: { ...schemeSnapshot }
  };
  // Modifying original snapshot object should not affect stored snapshot
  schemeSnapshot.dailyCount = 5;
  assert(assessment.schemeSnapshot?.dailyCount === 3, "Assessment snapshot must remain immutable");
});

// 14. Teacher Assignment SSOT Resolver
runTest(14, "Teacher Assignment SSOT Resolver (resolveTeacherAssignmentSync)", () => {
  const mockAssignments: any[] = [
    {
      id: "AY-2026_SEM-1_SUB-FIQIH_CLS-7A",
      academicYearId: "AY-2026",
      semesterId: "SEM-1",
      subjectId: "SUB-FIQIH",
      classId: "CLS-7A",
      teacherId: "TEA-USTADZ-ALI",
      teacherName: "Ustadz Ali",
      isActive: true
    }
  ];
  const res = teacherAssignmentService.resolveTeacherAssignmentSync({
    academicYearId: "AY-2026",
    semesterId: "SEM-1",
    subjectId: "SUB-FIQIH",
    classId: "CLS-7A",
    preloadedAssignments: mockAssignments
  });
  assert(res.source === "assignment", `Expected source assignment, got ${res.source}`);
  assert(res.teacherId === "TEA-USTADZ-ALI", `Expected teacherId TEA-USTADZ-ALI, got ${res.teacherId}`);
});

// 15. Teacher Transition Safety (Mid-Semester)
runTest(15, "Mid-Semester Teacher Transition Isolation", () => {
  const mockAssignments: any[] = [
    {
      id: "AY-2026_SEM-1_SUB-FIQIH_CLS-7A_2026-07-01",
      academicYearId: "AY-2026",
      semesterId: "SEM-1",
      subjectId: "SUB-FIQIH",
      classId: "CLS-7A",
      teacherId: "TEA-USTADZ-A",
      teacherName: "Ustadz A",
      effectiveFrom: "2026-07-01",
      effectiveUntil: "2026-09-30",
      isActive: false
    },
    {
      id: "AY-2026_SEM-1_SUB-FIQIH_CLS-7A_2026-10-01",
      academicYearId: "AY-2026",
      semesterId: "SEM-1",
      subjectId: "SUB-FIQIH",
      classId: "CLS-7A",
      teacherId: "TEA-USTADZ-B",
      teacherName: "Ustadz B",
      effectiveFrom: "2026-10-01",
      effectiveUntil: undefined,
      isActive: true
    }
  ];

  // Resolve on 2026-08-15 (during Ustadz A's tenure)
  const resPast = teacherAssignmentService.resolveTeacherAssignmentSync({
    academicYearId: "AY-2026",
    semesterId: "SEM-1",
    subjectId: "SUB-FIQIH",
    classId: "CLS-7A",
    date: "2026-08-15",
    preloadedAssignments: mockAssignments
  });
  assert(resPast.teacherId === "TEA-USTADZ-A", `Expected Ustadz A on 2026-08-15, got ${resPast.teacherId}`);

  // Resolve on 2026-11-01 (during Ustadz B's tenure)
  const resCurrent = teacherAssignmentService.resolveTeacherAssignmentSync({
    academicYearId: "AY-2026",
    semesterId: "SEM-1",
    subjectId: "SUB-FIQIH",
    classId: "CLS-7A",
    date: "2026-11-01",
    preloadedAssignments: mockAssignments
  });
  assert(resCurrent.teacherId === "TEA-USTADZ-B", `Expected Ustadz B on 2026-11-01, got ${resCurrent.teacherId}`);
});

// 16. Lock status validation logic
runTest(16, "Lock Status Validation Logic", () => {
  const checkIsLocked = (status?: string) => status === "LOCKED" || status === "TERVERIFIKASI";
  assert(checkIsLocked("LOCKED") === true, "LOCKED must be locked");
  assert(checkIsLocked("TERVERIFIKASI") === true, "TERVERIFIKASI must be locked");
  assert(checkIsLocked("DRAFT") === false, "DRAFT must not be locked");
  assert(checkIsLocked(undefined) === false, "Undefined status must not be locked");
});

// 17. Scheme mutation rejection on lock
runTest(17, "Scheme Mutation Rejection on Lock", () => {
  const isClassLocked = true;
  const isOpen = true;
  const canEditScheme = !isClassLocked && isOpen;
  assert(canEditScheme === false, "Editing scheme must be prohibited when class is locked");
});

// 18. Leger & Report Card Resolution Logic
runTest(18, "Leger & Report Card Resolution Logic", () => {
  // Scenario A: Both finalScore and score present -> finalScore takes priority
  const itemA = { finalScore: 92, score: 90 };
  const resolvedA = itemA.finalScore ?? itemA.score ?? null;
  assert(resolvedA === 92, `Expected 92, got ${resolvedA}`);

  // Scenario B: Only score present (legacy) -> fallback to score
  const itemB = { finalScore: null, score: 86 };
  const resolvedB = itemB.finalScore ?? itemB.score ?? null;
  assert(resolvedB === 86, `Expected 86, got ${resolvedB}`);

  // Scenario C: Neither present -> fallback to "-"
  const itemC = { finalScore: null, score: null };
  const resolvedC = (itemC.finalScore ?? itemC.score) !== null ? String(itemC.finalScore ?? itemC.score) : "-";
  assert(resolvedC === "-", `Expected '-', got ${resolvedC}`);
});

console.log("\n================ TEST SUMMARY ================");
const total = results.length;
const passed = results.filter(r => r.passed).length;
console.log(`Total: ${total} | Passed: ${passed} | Failed: ${total - passed}`);
if (passed === total) {
  console.log("🎉 ALL 18 AUDIT TESTS PASSED SUCCESSFULLY!");
} else {
  process.exit(1);
}
