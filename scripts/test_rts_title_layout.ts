/**
 * scripts/test_rts_title_layout.ts
 *
 * Verification suite for:
 * PATCH MINIMAL — RAPIKAN JUDUL CETAK RAPOR TENGAH SEMESTER (RTS)
 * SIMAK SMP ALKARIM RASYID
 */

import React from "react";
import ReactDOMServer from "react-dom/server";
import { MidtermStudentReportPrintable } from "../src/components/MidtermStudentReportPrintable";
import {
  MidtermReportStudent,
  MidtermReportContext
} from "../src/types/midtermReport.types";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
}

let passed = 0;
let failed = 0;

function runTest(num: number, desc: string, fn: () => void) {
  try {
    fn();
    console.log(`[PASS] Test ${num}: ${desc}`);
    passed++;
  } catch (err: any) {
    console.error(`[FAIL] Test ${num}: ${desc}`);
    console.error(`       ${err.message}`);
    failed++;
  }
}

console.log("================================================================================");
console.log("SUITE AUDIT TATA LETAK JUDUL DUA BARIS CETAK RTS");
console.log("================================================================================");

const mockStudent: MidtermReportStudent = {
  studentId: "std-001",
  studentName: "Muhammad Farhan",
  nis: "2024001",
  nisn: "0098765432",
  scores: [
    {
      studentId: "std-001",
      subjectId: "sbj-mtk",
      subjectName: "Matematika",
      subjectType: "UMUM",
      score: 88,
      status: "TERISI"
    }
  ]
};

const mockContext: MidtermReportContext = {
  academicYearId: "2024/2025",
  academicYearName: "2024/2025",
  semesterId: "sem-1",
  semesterName: "Semester Ganjil",
  classId: "cls-7a",
  className: "Kelas 7A",
  reportType: "TERPADU",
  subjects: [
    {
      subjectId: "sbj-mtk",
      subjectName: "Matematika",
      subjectType: "UMUM",
      kkm: 75,
      hasUts: true
    }
  ],
  students: [mockStudent],
  generatedAt: new Date().toISOString()
};

const renderedHtml = ReactDOMServer.renderToStaticMarkup(
  React.createElement(MidtermStudentReportPrintable, {
    student: mockStudent,
    context: mockContext,
    reportType: "TERPADU",
    paperSize: "A4"
  })
);

// 1. Uji Baris Pertama Judul
runTest(1, "Baris Pertama: Menampilkan 'LAPORAN HASIL BELAJAR TENGAH SEMESTER'", () => {
  assert(
    renderedHtml.includes("LAPORAN HASIL BELAJAR TENGAH SEMESTER"),
    "Judul baris pertama harus memuat 'LAPORAN HASIL BELAJAR TENGAH SEMESTER'"
  );
});

// 2. Uji Pemisah Baris Eksplisit
runTest(2, "Pemisah Baris: Memiliki tag pemisah <br/> antar baris", () => {
  assert(
    renderedHtml.includes("LAPORAN HASIL BELAJAR TENGAH SEMESTER</span><br/><span"),
    "Harus ada tag pemisah <br/> eksplisit antara baris pertama dan baris kedua"
  );
});

// 3. Uji Baris Kedua dan Proteksi Frasa Utuh
runTest(3, "Baris Kedua: Menampilkan '(RAPOR BAYANGAN)' secara utuh tanpa pemotongan", () => {
  assert(
    renderedHtml.includes("(RAPOR BAYANGAN)"),
    "Judul baris kedua harus memuat '(RAPOR BAYANGAN)' secara lengkap"
  );
  assert(
    renderedHtml.includes('class="whitespace-nowrap">(RAPOR BAYANGAN)'),
    "Frasa '(RAPOR BAYANGAN)' harus dilindungi dengan class whitespace-nowrap agar tidak terpisah"
  );
});

// 4. Uji Tipografi & Penataan
runTest(4, "Tipografi: Mempertahankan gaya huruf, ketebalan, underline, dan perataan tengah", () => {
  assert(
    renderedHtml.includes("font-extrabold"),
    "Judul harus mempertahankan font-extrabold"
  );
  assert(
    renderedHtml.includes("uppercase"),
    "Judul harus mempertahankan uppercase"
  );
  assert(
    renderedHtml.includes("underline"),
    "Judul harus mempertahankan underline"
  );
  assert(
    renderedHtml.includes("text-center"),
    "Judul harus berada dalam penataan tengah (text-center)"
  );
});

// 5. Uji Kerapian dan Proporsi Spacing
runTest(5, "Proporsi: Leading-tight dan margin kompak (mb-2)", () => {
  assert(
    renderedHtml.includes("leading-tight"),
    "Judul harus menggunakan leading-tight agar jarak antarkedua baris rapat dan rapi"
  );
  assert(
    renderedHtml.includes("mb-2"),
    "Kontainer judul harus menggunakan mb-2 agar dokumen tetap ringkas pada lembar A4"
  );
});

console.log("================================================================================");
console.log(`TOTAL TESTS: ${passed + failed}`);
console.log(`PASSED: ${passed}`);
console.log(`FAILED: ${failed}`);
console.log("================================================================================");

if (failed > 0) {
  process.exit(1);
} else {
  console.log("🎉 ALL RTS TITLE LAYOUT TESTS PASSED!");
}
