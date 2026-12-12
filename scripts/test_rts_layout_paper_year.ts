/**
 * scripts/test_rts_layout_paper_year.ts
 *
 * Verification suite for:
 * PATCH MINIMAL — PERBAIKAN LAYOUT, UKURAN KERTAS, TAHUN PELAJARAN, DAN SEMESTER CETAK RTS
 * SIMAK SMP ALKARIM RASYID
 */

import React from "react";
import ReactDOMServer from "react-dom/server";
import fs from "fs";
import path from "path";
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
console.log("SUITE AUDIT LAYOUT, UKURAN KERTAS, TAHUN PELAJARAN & SEMESTER CETAK RTS");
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

// 1. Uji Resolusi Tahun Pelajaran dan Semester
runTest(1, "Tahun Pelajaran & Semester: Menggunakan academicYearName dan semesterName jika tersedia", () => {
  const context: MidtermReportContext = {
    academicYearId: "ay-doc-uuid-999",
    academicYearName: "2025/2026",
    semesterId: "sem-doc-uuid-888",
    semesterName: "Semester Genap",
    classId: "cls-7a",
    className: "Kelas 7A",
    reportType: "TERPADU",
    subjects: [],
    students: [mockStudent],
    generatedAt: new Date().toISOString()
  };

  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(MidtermStudentReportPrintable, {
      student: mockStudent,
      context,
      reportType: "TERPADU"
    })
  );

  assert(html.includes("Tahun Pelajaran 2025/2026"), "Harus menampilkan Tahun Pelajaran 2025/2026");
  assert(html.includes("Semester Genap"), "Harus menampilkan Semester Genap");
  assert(!html.includes("ay-doc-uuid-999"), "Tidak boleh menampilkan document ID academicYear");
  assert(!html.includes("sem-doc-uuid-888"), "Tidak boleh menampilkan document ID semester");
});

runTest(2, "Tahun Pelajaran & Semester: Normalisasi rapi dari ID fallback (tanpa hardcode mentah)", () => {
  const context: MidtermReportContext = {
    academicYearId: "ay-2024-2025",
    semesterId: "sem-1",
    classId: "cls-7a",
    className: "Kelas 7A",
    reportType: "UMUM",
    subjects: [],
    students: [mockStudent],
    generatedAt: new Date().toISOString()
  };

  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(MidtermStudentReportPrintable, {
      student: mockStudent,
      context,
      reportType: "UMUM"
    })
  );

  assert(html.includes("Tahun Pelajaran 2024/2025"), "Harus menormalisasi ay-2024-2025 menjadi 2024/2025");
  assert(html.includes("Semester Ganjil"), "Harus menormalisasi sem-1 menjadi Semester Ganjil");
});

runTest(3, "Tahun Pelajaran & Semester: Semester 2 dinormalisasi menjadi Semester Genap", () => {
  const context: MidtermReportContext = {
    academicYearId: "2026/2027",
    semesterId: "sem-2",
    classId: "cls-7a",
    className: "Kelas 7A",
    reportType: "PONDOK",
    subjects: [],
    students: [mockStudent],
    generatedAt: new Date().toISOString()
  };

  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(MidtermStudentReportPrintable, {
      student: mockStudent,
      context,
      reportType: "PONDOK"
    })
  );

  assert(html.includes("Tahun Pelajaran 2026/2027"), "Harus menampilkan Tahun Pelajaran 2026/2027");
  assert(html.includes("Semester Genap"), "Harus menampilkan Semester Genap");
});

// 2. Uji Ukuran Kertas A4 & F4 pada Komponen Cetak
runTest(4, "Ukuran Kertas A4: Menggunakan dimensi dan batas layout kertas A4 (210 x 297 mm)", () => {
  const context: MidtermReportContext = {
    academicYearId: "2024/2025",
    academicYearName: "2024/2025",
    semesterId: "sem-1",
    semesterName: "Semester Ganjil",
    classId: "cls-7a",
    className: "Kelas 7A",
    reportType: "TERPADU",
    subjects: [],
    students: [mockStudent],
    generatedAt: new Date().toISOString()
  };

  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(MidtermStudentReportPrintable, {
      student: mockStudent,
      context,
      reportType: "TERPADU",
      paperSize: "A4"
    })
  );

  assert(html.includes("max-width:210mm"), "Harus menerapkan maxWidth 210mm untuk kertas A4");
  assert(html.includes("min-height:297mm"), "Harus menerapkan minHeight 297mm untuk kertas A4");
  assert(html.includes("padding:10mm 15mm"), "Harus menerapkan padding margin seimbang 10mm 15mm");
});

runTest(5, "Ukuran Kertas F4: Menggunakan dimensi dan batas layout kertas F4 (215 x 330 mm)", () => {
  const context: MidtermReportContext = {
    academicYearId: "2024/2025",
    academicYearName: "2024/2025",
    semesterId: "sem-1",
    semesterName: "Semester Ganjil",
    classId: "cls-7a",
    className: "Kelas 7A",
    reportType: "TERPADU",
    subjects: [],
    students: [mockStudent],
    generatedAt: new Date().toISOString()
  };

  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(MidtermStudentReportPrintable, {
      student: mockStudent,
      context,
      reportType: "TERPADU",
      paperSize: "F4"
    })
  );

  assert(html.includes("max-width:215mm"), "Harus menerapkan maxWidth 215mm untuk kertas F4");
  assert(html.includes("min-height:330mm"), "Harus menerapkan minHeight 330mm untuk kertas F4");
});

// 3. Uji CSS Print di MidtermReport.tsx
runTest(6, "CSS Print Rules: @page menggunakan 210mm 297mm untuk A4 dan margin seimbang", () => {
  const pagePath = path.resolve(process.cwd(), "src/pages/MidtermReport.tsx");
  const content = fs.readFileSync(pagePath, "utf-8");

  assert(content.includes('210mm 297mm'), "CSS @page harus menetapkan dimensi 210mm 297mm untuk A4");
  assert(content.includes('margin: 10mm 15mm'), "CSS @page harus menetapkan margin seimbang 10mm 15mm");
  assert(content.includes('215mm 330mm'), "CSS @page harus menetapkan 215mm 330mm untuk F4");
});

runTest(7, "CSS Print Rules: Tidak ada overflow horizontal atau pembatasan sempit yang memotong dokumen", () => {
  const pagePath = path.resolve(process.cwd(), "src/pages/MidtermReport.tsx");
  const content = fs.readFileSync(pagePath, "utf-8");

  assert(content.includes("print-batch-wrapper"), "Harus memiliki reset CSS untuk print-batch-wrapper");
  assert(content.includes(".student-report-card"), "Harus memiliki aturan khusus untuk .student-report-card");
  assert(content.includes("max-width: 100% !important"), "Harus mereset max-width agar memenuhi area cetak tanpa terpotong");
});

// 4. Uji Keseimbangan Elemen (Kop, Judul, Identitas, Tabel, Evaluasi, Tanda Tangan)
runTest(8, "Keseimbangan Area Cetak: Semua section memiliki lebar konsisten w-full tanpa overflow", () => {
  const printablePath = path.resolve(process.cwd(), "src/components/MidtermStudentReportPrintable.tsx");
  const content = fs.readFileSync(printablePath, "utf-8");

  assert(content.includes("w-[22mm] sm:w-[24mm] shrink-0"), "Logo KOP kiri dan kanan harus simetris");
  assert(content.includes("border-b-[3px] border-[#064e3b] w-full"), "Garis pembatas KOP harus memenuhi 100% lebar dokumen");
  assert(content.includes("w-full text-xs font-sans pt-1"), "Blok tanda tangan harus memenuhi 100% lebar dokumen");
});

console.log("================================================================================");
console.log(`TOTAL TESTS: ${passed + failed}`);
console.log(`PASSED: ${passed}`);
console.log(`FAILED: ${failed}`);
console.log("================================================================================");

if (failed > 0) {
  process.exit(1);
} else {
  console.log("🎉 ALL RTS PRINT LAYOUT & YEAR/SEMESTER TESTS PASSED!");
}
