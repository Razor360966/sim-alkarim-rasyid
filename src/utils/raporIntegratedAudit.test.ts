import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildRaporPdfFilename,
  resolveScopedStudents,
  transitionSelectionOnClassChange,
  transitionSelectionOnScopeChange
} from "./raporPrintScopeHelper";
import { buildRaporPdfDocument } from "./raporPdfGenerator";
import {
  generateCompetencyDescription,
  resolvePondokKetercapaianDescription,
  resolveReportCompetencyDescription
} from "./raporDescriptionHelper";
import {
  ERaporPrintStyleTag,
  ERaporReportSheet,
  ERaporStudentPrintPayload,
  resolveERaporPaperSpec
} from "../components/ERaporPrintable";
import { APP_CONFIG } from "../config/appConfig";
import { Student } from "../types";
import { ERaporSettingsConfig } from "../types/eRapor.types";

const sampleStudentsClass7A: Student[] = [
  {
    id: "st_03",
    nis: "2026003",
    nisn: "0091110003",
    name: "Zaid Abdullah",
    classId: "cls_7a",
    className: "VII-A",
    gender: "L",
    status: "Aktif"
  } as Student,
  {
    id: "st_01",
    nis: "2026001",
    nisn: "0091110001",
    name: "Ahmad Fauzan",
    classId: "cls_7a",
    className: "VII-A",
    gender: "L",
    status: "Aktif"
  } as Student,
  {
    id: "st_02",
    nis: "2026002",
    nisn: "0091110002",
    name: "Bilal Al Fatih",
    classId: "cls_7a",
    className: "VII-A",
    gender: "L",
    status: "Aktif"
  } as Student,
  {
    id: "st_other_class",
    nis: "2026099",
    nisn: "0099999999",
    name: "Siswa Kelas Lain",
    classId: "cls_8b",
    className: "VIII-B",
    gender: "L",
    status: "Aktif"
  } as Student
];

const mockPrintConfig: ERaporSettingsConfig = {
  tpWeight: 60,
  utsWeight: 20,
  sasWeight: 20,
  isOpen: true,
  generalReport: { paperSize: "A4", orientation: "portrait" },
  pesantrenReport: { paperSize: "A4", orientation: "portrait" },
  headmasterName: "H. Abdullah, M.Pd.",
  pimpinanPondokName: "K.H. Ahmad Fauzan, Lc., M.A.",
  pimpinanPondokTitle: "Pimpinan Pondok",
  pimpinanPondokNipNiy: "NIY. 198001012005",
  generalReportHeader: {
    institutionName: "SMP ALKARIM RASYID",
    address: "Jl. Pendidikan Pesawaran No. 1, Lampung"
  },
  pesantrenReportHeader: {
    institutionName: "PONDOK PESANTREN ALKARIM RASYID",
    address: "Komplek Asrama Pondok Alkarim Rasyid, Pesawaran"
  }
};

function buildMockPayload(student: Student): ERaporStudentPrintPayload {
  return {
    student,
    className: "VII-A",
    gradeLevel: "VII",
    homeroomTeacherName: "Mahfudziah, S.Pd.",
    identity: APP_CONFIG,
    academicYear: "2025/2026",
    semester: "Ganjil",
    generalSubjects: [
      {
        subjectId: "subj_koding",
        subjectName: "Koding & Informatika",
        group: "A",
        kkm: 75,
        finalScore: 72,
        description: generateCompetencyDescription({
          subjectId: "subj_koding",
          subjectName: "Koding & Informatika",
          finalScore: 72,
          kkm: 75
        })
      },
      {
        subjectId: "subj_mat",
        subjectName: "Matematika",
        group: "A",
        kkm: 75,
        finalScore: 75,
        description: generateCompetencyDescription({
          subjectId: "subj_mat",
          subjectName: "Matematika",
          finalScore: 75,
          kkm: 75
        })
      },
      {
        subjectId: "subj_pai",
        subjectName: "Pendidikan Agama Islam",
        group: "A",
        kkm: 75,
        finalScore: 91,
        description: generateCompetencyDescription({
          subjectId: "subj_pai",
          subjectName: "Pendidikan Agama Islam",
          finalScore: 91,
          kkm: 75,
          tpScores: [
            { tpId: "tp_1", tpCode: "TP 1", tpTitle: "Memahami hukum tajwid nun sukun", score: 92 },
            { tpId: "tp_2", tpCode: "TP 2", tpTitle: "Menerapkan adab membaca Al-Qur'an", score: 90 }
          ]
        })
      }
    ],
    pondokSubjects: [
      {
        subjectId: "p_tahfidz",
        subjectName: "Tahfidz Al-Qur'an",
        finalScore: 94,
        score: 94,
        ketercapaian: resolvePondokKetercapaianDescription({
          storedKetercapaian: "Lancar menyetorkan hafalan Juz 30 dengan makhraj yang baik.",
          subjectId: "p_tahfidz",
          subjectName: "Tahfidz Al-Qur'an",
          finalScore: 94
        })
      },
      {
        subjectId: "p_fiqih",
        subjectName: "Fiqih Ibadah",
        finalScore: 86,
        score: 86,
        ketercapaian: resolvePondokKetercapaianDescription({
          storedKetercapaian: "Memahami tata cara thaharah dan shalat wajib dengan tertib.",
          subjectId: "p_fiqih",
          subjectName: "Fiqih Ibadah",
          finalScore: 86
        })
      }
    ],
    extracurriculars: [
      {
        id: "ek_1",
        extracurricularName: "Panahan",
        grade: "A",
        participationStatus: "Aktif",
        progress: "Menunjukkan fokus dan kedisiplinan latihan yang baik.",
        validationStatus: "TERVALIDASI"
      }
    ],
    homeroomNote: {
      academicYearId: "ay_1",
      semesterId: "sem_1",
      classId: "cls_7a",
      studentId: student.id!,
      studentName: student.name,
      note: "Ananda menunjukkan perkembangan belajar yang positif dan disiplin."
    },
    musrifDevelopment: {
      academicYearId: "ay_1",
      semesterId: "sem_1",
      classId: "cls_7a",
      studentId: student.id!,
      studentName: student.name,
      quranProgress: {
        tahfidzAchievement: "Juz 30 (An-Naba - An-Nas)",
        tilawahLevel: "Tartil",
        description: "Konsisten murojaah setiap ba'da Maghrib."
      },
      dailyWorship: { description: "Tertib melaksanakan shalat berjamaah lima waktu." },
      characterAndAttitude: { description: "Sopan kepada guru dan teman sebaya." },
      completenessStatus: "LENGKAP",
      filledAspectCount: 3
    },
    verification: null,
    printDate: "20 Desember 2025",
    printConfig: mockPrintConfig
  };
}

// ============================================================================
// H.1 — SIMILAR SUBJECT NAMES WITH DISTINCT IDs & ZERO CONTAMINATION
// ============================================================================
test("H.1: Subjects with similar names but distinct Firestore IDs map strictly by subjectId without mixing KKM or TPs", () => {
  const subjectsById = new Map([
    ["subj_bahasa_id", { name: "Bahasa Indonesia", kkm: 78 }],
    ["subj_bahasa_en", { name: "Bahasa Inggris", kkm: 70 }],
    ["subj_bahasa_ar", { name: "Bahasa Arab", kkm: 75 }]
  ]);

  const descId = resolveReportCompetencyDescription({
    subjectId: "subj_bahasa_id",
    subjectName: subjectsById.get("subj_bahasa_id")!.name,
    finalScore: 76, // < 78
    kkm: subjectsById.get("subj_bahasa_id")!.kkm,
    validTpIds: ["tp_bi_1"],
    tpScores: [
      { tpId: "tp_bi_1", tpCode: "TP 1", tpTitle: "Menulis paragraf argumentasi", score: 74 },
      { tpId: "tp_en_1", tpCode: "TP 1", tpTitle: "Simple present tense", score: 95 }
    ]
  });

  const descEn = resolveReportCompetencyDescription({
    subjectId: "subj_bahasa_en",
    subjectName: subjectsById.get("subj_bahasa_en")!.name,
    finalScore: 76, // > 70
    kkm: subjectsById.get("subj_bahasa_en")!.kkm,
    validTpIds: ["tp_en_1"],
    tpScores: [
      { tpId: "tp_en_1", tpCode: "TP 1", tpTitle: "Simple present tense", score: 80 }
    ]
  });

  assert.ok(descId.startsWith("Perlu meningkatkan pemahaman dan penguasaan kompetensi pada pembelajaran Bahasa Indonesia"));
  assert.ok(!descId.includes("Simple present tense"), "English TP must not bleed into Bahasa Indonesia");
  assert.ok(!/sangat baik/i.test(descId));

  assert.ok(descEn.startsWith("Menunjukkan penguasaan kompetensi yang sangat baik dalam pembelajaran Bahasa Inggris"));
  assert.ok(descEn.includes("simple present tense"));
});

// ============================================================================
// H.2 — SCOPE SELECTION, CLASS CHANGE RESET & ZERO CROSS-CLASS LEAKAGE
// ============================================================================
test("H.2: Scope helper filters strictly by classId, sorts deterministically, and resets student on class change", () => {
  const allResult = resolveScopedStudents(sampleStudentsClass7A, "cls_7a", "ALL");
  assert.equal(allResult.error, null);
  assert.deepEqual(
    allResult.students.map((s) => s.id),
    ["st_01", "st_02", "st_03"],
    "ALL scope must include only cls_7a students sorted alphabetically and exclude cls_8b"
  );

  const singleMissing = resolveScopedStudents(sampleStudentsClass7A, "cls_7a", "SINGLE", "");
  assert.ok(singleMissing.error !== null);
  assert.equal(singleMissing.students.length, 0);

  const singleCrossClass = resolveScopedStudents(
    sampleStudentsClass7A,
    "cls_7a",
    "SINGLE",
    "st_other_class"
  );
  assert.ok(singleCrossClass.error !== null, "Must reject student belonging to another class");
  assert.equal(singleCrossClass.students.length, 0);

  const singleValid = resolveScopedStudents(sampleStudentsClass7A, "cls_7a", "SINGLE", "st_02");
  assert.equal(singleValid.error, null);
  assert.deepEqual(singleValid.students.map((s) => s.id), ["st_02"]);

  // Class change resets selectedStudentId
  const afterClassSwitch = transitionSelectionOnClassChange(
    { reportType: "UMUM", classId: "cls_7a", scope: "SINGLE", selectedStudentId: "st_02" },
    "cls_8b"
  );
  assert.equal(afterClassSwitch.classId, "cls_8b");
  assert.equal(afterClassSwitch.selectedStudentId, "");

  // Switching to ALL clears selectedStudentId
  const afterScopeSwitch = transitionSelectionOnScopeChange(
    { reportType: "PONDOK", classId: "cls_7a", scope: "SINGLE", selectedStudentId: "st_02" },
    "ALL"
  );
  assert.equal(afterScopeSwitch.scope, "ALL");
  assert.equal(afterScopeSwitch.selectedStudentId, "");
});

// ============================================================================
// H.3 — MULTI-STUDENT HTML SHEET RENDERING & ZERO TRAILING BLANK PAGE CSS
// ============================================================================
test("H.3: Multi-student ERaporReportSheet renders distinct identities per student under single A4 @page style", () => {
  const scoped = resolveScopedStudents(sampleStudentsClass7A, "cls_7a", "ALL").students;
  const paper = resolveERaporPaperSpec(mockPrintConfig, "UMUM");

  const markup = renderToStaticMarkup(
    React.createElement(
      "div",
      { className: "erapor-print-sheets-container" },
      React.createElement(ERaporPrintStyleTag, { paper }),
      scoped.map((st) =>
        React.createElement(
          "div",
          { key: st.id, className: "erapor-student-sheet" },
          React.createElement(ERaporReportSheet, {
            ...buildMockPayload(st),
            reportType: "UMUM"
          })
        )
      )
    )
  );

  // Exactly one <style> tag for all N students
  const styleTagMatches = markup.match(/<style>/g) || [];
  assert.equal(styleTagMatches.length, 1, "Must inject exactly one shared print stylesheet");

  // All 3 students' identities rendered cleanly
  assert.ok(markup.includes("Ahmad Fauzan") && markup.includes("0091110001"));
  assert.ok(markup.includes("Bilal Al Fatih") && markup.includes("0091110002"));
  assert.ok(markup.includes("Zaid Abdullah") && markup.includes("0091110003"));
  assert.ok(!markup.includes("Siswa Kelas Lain"), "Other class student must never appear");

  // Page break rule only between adjacent student sheets (zero trailing blank page)
  assert.ok(markup.includes(".erapor-student-sheet + .erapor-student-sheet"));
  assert.ok(!markup.includes("break-after: page"), "Must not use break-after: page which causes trailing blank page");
});

// ============================================================================
// H.4 — ACTUAL PDF BINARY GENERATION (SINGLE & BULK, UMUM & PONDOK, 30+ STRESS)
// ============================================================================
test("H.4a: Generates valid single-student and bulk Rapor Umum A4 PDFs with informative filenames", async () => {
  const scoped = resolveScopedStudents(sampleStudentsClass7A, "cls_7a", "ALL").students;
  const payloads = scoped.map(buildMockPayload);

  // Single student PDF
  const singleRes = await buildRaporPdfDocument({
    reports: [payloads[0]],
    reportType: "UMUM",
    scope: "SINGLE",
    className: "VII-A",
    semester: "Ganjil",
    academicYear: "2025/2026"
  });

  const singleHeader = Buffer.from(singleRes.arrayBuffer).subarray(0, 5).toString("ascii");
  assert.equal(singleHeader, "%PDF-", "Single Rapor Umum PDF must have valid %PDF- binary header");
  assert.equal(singleRes.renderedCount, 1);
  assert.equal(singleRes.failedStudents.length, 0);
  assert.ok(singleRes.pageCount >= 1);
  assert.equal(
    singleRes.filename,
    "Rapor_Umum_Ahmad_Fauzan_Kelas_VII-A_Semester_Ganjil_2025-2026.pdf"
  );

  // All students merged PDF
  const progressEvents: number[] = [];
  const bulkRes = await buildRaporPdfDocument({
    reports: payloads,
    reportType: "UMUM",
    scope: "ALL",
    className: "VII-A",
    semester: "Ganjil",
    academicYear: "2025/2026",
    onProgress: (cur) => progressEvents.push(cur)
  });

  const bulkHeader = Buffer.from(bulkRes.arrayBuffer).subarray(0, 5).toString("ascii");
  assert.equal(bulkHeader, "%PDF-", "Bulk Rapor Umum PDF must have valid %PDF- binary header");
  assert.equal(bulkRes.renderedCount, 3);
  assert.equal(bulkRes.failedStudents.length, 0);
  assert.equal(bulkRes.pageCount, 3, "3 concise A4 student reports should produce exactly 3 pages with zero blank trailing page");
  assert.deepEqual(progressEvents, [1, 2, 3]);
  assert.equal(
    bulkRes.filename,
    "Rapor_Umum_Kelas_VII-A_Semester_Ganjil_2025-2026.pdf"
  );
});

test("H.4b: Generates valid single-student and bulk Rapor Pondok A4 PDFs and handles 32-student bulk load cleanly", async () => {
  const manyStudents: Student[] = Array.from({ length: 32 }, (_, idx) => ({
    id: `st_bulk_${idx + 1}`,
    nis: `2026${String(idx + 1).padStart(3, "0")}`,
    nisn: `00920000${String(idx + 1).padStart(2, "0")}`,
    name: `Santri Pondok ${String(idx + 1).padStart(2, "0")}`,
    classId: "cls_7a",
    className: "VII-A",
    gender: "L",
    status: "Aktif"
  })) as Student[];

  const payloads = manyStudents.map(buildMockPayload);

  const pondokBulk = await buildRaporPdfDocument({
    reports: payloads,
    reportType: "PONDOK",
    scope: "ALL",
    className: "VII-A",
    semester: "Genap",
    academicYear: "2025/2026"
  });

  const header = Buffer.from(pondokBulk.arrayBuffer).subarray(0, 5).toString("ascii");
  assert.equal(header, "%PDF-");
  assert.equal(pondokBulk.renderedCount, 32);
  assert.equal(pondokBulk.failedStudents.length, 0);
  assert.equal(pondokBulk.pageCount, 32, "32 single-page Pondok reports must equal exactly 32 pages");
  assert.equal(
    pondokBulk.filename,
    "Rapor_Pondok_Kelas_VII-A_Semester_Genap_2025-2026.pdf"
  );
});

test("H.4c: Explicitly reports per-student PDF failures instead of silently skipping", async () => {
  const validPayload = buildMockPayload(sampleStudentsClass7A[1]);
  const invalidPayload: ERaporStudentPrintPayload = {
    ...validPayload,
    student: null
  };

  const res = await buildRaporPdfDocument({
    reports: [validPayload, invalidPayload],
    reportType: "UMUM",
    scope: "ALL",
    className: "VII-A",
    semester: "Ganjil",
    academicYear: "2025/2026"
  });

  assert.equal(res.renderedCount, 1);
  assert.equal(res.failedStudents.length, 1);
  assert.ok(res.failedStudents[0].reason.includes("kosong"));
  assert.equal(
    buildRaporPdfFilename({
      reportType: "PONDOK",
      scope: "SINGLE",
      className: "Kelas VIII/B",
      semester: "Semester 1 (Ganjil)",
      academicYear: "2025/2026",
      studentName: "Ahmad / Fauzan"
    }),
    "Rapor_Pondok_Ahmad_-_Fauzan_Kelas_VIII-B_Semester_1_(Ganjil)_2025-2026.pdf"
  );
});
