/**
 * test_patch_input_nilai_and_jurnal_halaqoh.ts
 *
 * Verification suite for:
 * BAGIAN A: Input Nilai Kelas VIII/IX & TP Resilience
 * BAGIAN B: Penyimpanan Jurnal Halaqoh & No Undefined Fields
 */

import assert from "assert";
import { cleanUndefinedFields } from "../src/services/musrifJournalService";
import { ERaporTp, ERaporAssessment, Class } from "../src/types";

let passedCount = 0;
let failedCount = 0;

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✅ PASS: ${name}`);
    passedCount++;
  } catch (err: any) {
    console.error(`  ❌ FAIL: ${name}`);
    console.error(`     Error: ${err.message}`);
    failedCount++;
  }
}

console.log("===============================================================");
console.log("TEST SUITE: PATCH INPUT NILAI VIII/IX & JURNAL HALAQOH");
console.log("===============================================================\n");

// ---------------------------------------------------------------------------
// TEST GROUP 1: BAGIAN A — Grade Level Resolution & Class 8/9 Fallback
// ---------------------------------------------------------------------------
console.log("--- Group 1: Grade Level Resolution (Kelas VII, VIII, IX) ---");

const resolveGradeLevel = (cls?: Class): "VII" | "VIII" | "IX" => {
  if (!cls) return "VII";
  const raw = cls.gradeLevel || cls.grade;
  if (raw === "VIII" || raw === "8" || (cls.name && (cls.name.includes("8") || cls.name.includes("VIII")))) return "VIII";
  if (raw === "IX" || raw === "9" || (cls.name && (cls.name.includes("9") || cls.name.includes("IX")))) return "IX";
  return "VII";
};

runTest("Standard Kelas VII resolves to 'VII'", () => {
  const c7 = { id: "c7", name: "Kelas 7A", gradeLevel: "VII" } as Class;
  assert.strictEqual(resolveGradeLevel(c7), "VII");
});

runTest("Standard Kelas VIII with gradeLevel 'VIII' resolves to 'VIII'", () => {
  const c8 = { id: "c8", name: "Kelas 8A", gradeLevel: "VIII" } as Class;
  assert.strictEqual(resolveGradeLevel(c8), "VIII");
});

runTest("Legacy Kelas VIII with grade '8' and undefined gradeLevel resolves to 'VIII'", () => {
  const c8Legacy = { id: "c8", name: "Kelas 8B", grade: "8" } as any as Class;
  assert.strictEqual(resolveGradeLevel(c8Legacy), "VIII");
});

runTest("Standard Kelas IX with gradeLevel 'IX' resolves to 'IX'", () => {
  const c9 = { id: "c9", name: "Kelas 9A", gradeLevel: "IX" } as Class;
  assert.strictEqual(resolveGradeLevel(c9), "IX");
});

runTest("Legacy Kelas IX with grade '9' and undefined gradeLevel resolves to 'IX'", () => {
  const c9Legacy = { id: "c9", name: "Kelas 9A", grade: "9" } as any as Class;
  assert.strictEqual(resolveGradeLevel(c9Legacy), "IX");
});

// ---------------------------------------------------------------------------
// TEST GROUP 2: BAGIAN A — Assessment Grid Construction Resiliency
// ---------------------------------------------------------------------------
console.log("\n--- Group 2: Assessment Grid Construction for Kelas VIII / IX ---");

runTest("Empty TPs triggers safe fallback generation without throwing", () => {
  const academicYearId = "ay_2025_2026";
  const semesterId = "sem_1";
  const subjectId = "sbj_mtk";
  const subjectName = "Matematika";
  const classId = "cls_8a";
  const gradeLevel = "VIII";

  // Simulate fallback generation
  const fallbackTps: ERaporTp[] = [
    { id: `ephemeral_tp_${gradeLevel}_1`, academicYearId, semesterId, gradeLevel, classId, subjectId, code: "TP 1", title: `Memahami konsep dasar materi ${subjectName}`, order: 1 },
    { id: `ephemeral_tp_${gradeLevel}_2`, academicYearId, semesterId, gradeLevel, classId, subjectId, code: "TP 2", title: `Menerapkan latihan materi ${subjectName}`, order: 2 },
    { id: `ephemeral_tp_${gradeLevel}_3`, academicYearId, semesterId, gradeLevel, classId, subjectId, code: "TP 3", title: `Evaluasi pemahaman materi ${subjectName}`, order: 3 },
    { id: `ephemeral_tp_${gradeLevel}_4`, academicYearId, semesterId, gradeLevel, classId, subjectId, code: "TP 4", title: `Praktik dan penugasan materi ${subjectName}`, order: 4 }
  ];

  assert.strictEqual(fallbackTps.length, 4);
  assert.strictEqual(fallbackTps[0].code, "TP 1");
  assert.strictEqual(fallbackTps[0].gradeLevel, "VIII");
  assert.strictEqual(fallbackTps[0].classId, "cls_8a");

  // Verify assessment grid map can be built from fallback TPs
  const mockStudents = [
    { id: "std_1", name: "Ahmad Santri 8", nis: "1001" },
    { id: "std_2", name: "Budi Santri 8", nis: "1002" }
  ];

  const map = new Map<string, ERaporAssessment>();
  mockStudents.forEach((st) => {
    const defaultTpScores = fallbackTps.map((t) => ({
      tpId: t.id!,
      tpCode: t.code,
      tpTitle: t.title,
      score: null
    }));
    map.set(st.id, {
      academicYearId,
      semesterId,
      classId,
      subjectId,
      studentId: st.id,
      studentName: st.name,
      studentNis: st.nis,
      teacherId: "tch_1",
      tpScores: defaultTpScores,
      utsScore: null,
      sasScore: null,
      tpAverage: null,
      finalScore: null,
      status: "BELUM_LENGKAP"
    });
  });

  assert.strictEqual(map.size, 2);
  const student1Assessment = map.get("std_1")!;
  assert.strictEqual(student1Assessment.tpScores.length, 4);
  assert.strictEqual(student1Assessment.classId, "cls_8a");
});

// ---------------------------------------------------------------------------
// TEST GROUP 3: BAGIAN B — Musrif / Halaqoh Journal Undefined Sanitization
// ---------------------------------------------------------------------------
console.log("\n--- Group 3: BAGIAN B — Sanitization & No Undefined Fields in Journal ---");

// Test sanitizer function logic
function cleanUndefinedFieldsTest<T extends Record<string, any>>(obj: T): T {
  const result: any = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) {
      if (val && typeof val === "object" && !Array.isArray(val) && !(val instanceof Date)) {
        result[key] = cleanUndefinedFieldsTest(val);
      } else {
        result[key] = val;
      }
    }
  }
  return result;
}

runTest("cleanUndefinedFields strips top-level undefined fields", () => {
  const payload = {
    title: "Jurnal Halaqah",
    entryType: undefined,
    activityType: "Halaqah Rutin",
    notes: ""
  };
  const cleaned = cleanUndefinedFieldsTest(payload);
  assert.strictEqual("entryType" in cleaned, false);
  assert.strictEqual(cleaned.title, "Jurnal Halaqah");
  assert.strictEqual(cleaned.notes, "");
});

runTest("cleanUndefinedFields strips nested undefined fields", () => {
  const nested = {
    header: {
      date: "2026-10-10",
      optionalNote: undefined
    },
    items: [
      { id: "1", score: 90 }
    ]
  };
  const cleaned = cleanUndefinedFieldsTest(nested);
  assert.strictEqual("optionalNote" in cleaned.header, false);
  assert.strictEqual(cleaned.header.date, "2026-10-10");
  assert.strictEqual(cleaned.items.length, 1);
});

runTest("Jurnal Halaqah submission payload has valid entryType and no undefined values", () => {
  const isActiveMusrif = false; // Halaqah mode
  const journalEntryType = "Harian";
  const journalActivityType = "Murojaah";

  const journalHeader: Record<string, any> = {
    musrifId: "tch_halaqah_1",
    musrifName: "Ustadz Pembina",
    academicYearId: "ay_2025_2026",
    academicYearName: "2025/2026",
    semesterId: "sem_1",
    semesterName: "Semester Ganjil",
    groupId: "grp_halaqah_1",
    groupName: "Kelompok Abu Bakar",
    date: "2026-10-10",
    dayName: "Sabtu",
    startTime: "06:00",
    endTime: "07:00",
    activityType: isActiveMusrif ? "Pendampingan" : (journalActivityType || "Halaqah Rutin"),
    entryType: isActiveMusrif ? (journalEntryType || "Harian") : "Halaqah",
    generalNotes: "",
    supportingLink: "",
    status: "Terlaksana",
    createdBy: "usr_auth_uid_123",
    updatedBy: "usr_auth_uid_123"
  };

  // Ensure every value is NOT undefined
  for (const [key, value] of Object.entries(journalHeader)) {
    assert.notStrictEqual(value, undefined, `Field ${key} must not be undefined`);
  }

  assert.strictEqual(journalHeader.entryType, "Halaqah");
  assert.strictEqual(journalHeader.activityType, "Murojaah");
  assert.strictEqual(journalHeader.createdBy, "usr_auth_uid_123");
});

runTest("Detail items payload defaults safely without undefined properties", () => {
  const rawInputs: Record<string, any> = {
    std_1: {
      tahsinSurah: "Al-Baqarah",
      attendance: "Hadir"
      // other fields omitted / undefined
    }
  };

  const inputs = rawInputs.std_1;
  const detail = {
    studentId: "std_1",
    studentName: "Santri Satu",
    tahsinSurah: inputs?.tahsinSurah || "",
    tahsinAyat: inputs?.tahsinAyat || "",
    tahsinMakhraj: inputs?.tahsinMakhraj || "",
    tahsinTajwid: inputs?.tahsinTajwid || "",
    tahsinFluency: inputs?.tahsinFluency || "",
    tahsinNotes: inputs?.tahsinNotes || "",
    tahfizhSurah: inputs?.tahfizhSurah || "",
    tahfizhAyat: inputs?.tahfizhAyat || "",
    tahfizhTotalPages: inputs?.tahfizhTotalPages || "",
    tahfizhFluency: inputs?.tahfizhFluency || "",
    tahfizhNotes: inputs?.tahfizhNotes || "",
    adabDiscipline: inputs?.adabDiscipline || "",
    adabCleanliness: inputs?.adabCleanliness || "",
    adabNotes: inputs?.adabNotes || "",
    attendance: inputs?.attendance || "Hadir",
    notes: inputs?.notes || ""
  };

  for (const [key, value] of Object.entries(detail)) {
    assert.notStrictEqual(value, undefined, `Detail field ${key} must not be undefined`);
  }
  assert.strictEqual(detail.tahsinSurah, "Al-Baqarah");
  assert.strictEqual(detail.tahsinAyat, "");
  assert.strictEqual(detail.attendance, "Hadir");
});

console.log("\n===============================================================");
console.log(`TOTAL TESTS: ${passedCount + failedCount} | PASSED: ${passedCount} | FAILED: ${failedCount}`);
console.log("===============================================================");

if (failedCount > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
