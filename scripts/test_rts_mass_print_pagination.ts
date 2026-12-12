/**
 * scripts/test_rts_mass_print_pagination.ts
 *
 * Verification suite for:
 * PERBAIKAN FINAL CETAK MASSAL RAPOR TENGAH SEMESTER (RTS) — PAGINATION PER SISWA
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
console.log("SUITE AUDIT CETAK MASSAL RTS — PAGINATION PER SISWA & PEMISAH HALAMAN");
console.log("================================================================================");

const mockStudents: MidtermReportStudent[] = [
  {
    studentId: "std-001",
    studentName: "Ahmad Fauzan",
    nis: "2024001",
    nisn: "0098765431",
    scores: [
      { studentId: "std-001", subjectId: "sbj-pai", subjectName: "PAI", subjectType: "UMUM", score: 85, status: "TERISI" },
      { studentId: "std-001", subjectId: "sbj-mtk", subjectName: "Matematika", subjectType: "UMUM", score: 90, status: "TERISI" },
      { studentId: "std-001", subjectId: "sbj-tahfidz", subjectName: "Tahfidz Al-Qur'an", subjectType: "PONDOK", score: 95, status: "TERISI" }
    ]
  },
  {
    studentId: "std-002",
    studentName: "Bilal Al-Ghifari",
    nis: "2024002",
    nisn: "0098765432",
    scores: [
      { studentId: "std-002", subjectId: "sbj-pai", subjectName: "PAI", subjectType: "UMUM", score: 88, status: "TERISI" },
      { studentId: "std-002", subjectId: "sbj-mtk", subjectName: "Matematika", subjectType: "UMUM", score: 82, status: "TERISI" },
      { studentId: "std-002", subjectId: "sbj-tahfidz", subjectName: "Tahfidz Al-Qur'an", subjectType: "PONDOK", score: 91, status: "TERISI" }
    ]
  }
];

const mockContext: MidtermReportContext = {
  academicYearId: "ay-2024-2025",
  academicYearName: "2024/2025",
  semesterId: "sem-1",
  semesterName: "Semester Ganjil",
  classId: "cls-7a",
  className: "Kelas 7A",
  reportType: "TERPADU",
  subjects: [
    { subjectId: "sbj-pai", subjectName: "PAI", subjectType: "UMUM", kkm: 75, hasUts: true },
    { subjectId: "sbj-mtk", subjectName: "Matematika", subjectType: "UMUM", kkm: 75, hasUts: true },
    { subjectId: "sbj-tahfidz", subjectName: "Tahfidz Al-Qur'an", subjectType: "PONDOK", kkm: 75, hasUts: true }
  ],
  students: mockStudents,
  generatedAt: new Date().toISOString()
};

// 1. Audit CSS Print Rules di MidtermReport.tsx untuk Cetak Massal
runTest(1, "CSS Print Rules: Isolasi halaman antar siswa dengan rts-student-page-break", () => {
  const pagePath = path.resolve(process.cwd(), "src/pages/MidtermReport.tsx");
  const content = fs.readFileSync(pagePath, "utf-8");

  assert(content.includes(".rts-student-page-break"), "Harus mendefinisikan class .rts-student-page-break");
  assert(content.includes("page-break-after: always !important"), "Harus menetapkan page-break-after: always !important");
  assert(content.includes("break-after: page !important"), "Harus menetapkan break-after: page !important");
});

runTest(2, "CSS Print Rules: Proteksi pemotongan elemen kritis (tr, header, evaluasi, tanda tangan)", () => {
  const pagePath = path.resolve(process.cwd(), "src/pages/MidtermReport.tsx");
  const content = fs.readFileSync(pagePath, "utf-8");

  assert(content.includes("tr {"), "Harus memiliki proteksi pemotongan pada baris tabel tr");
  assert(content.includes(".rts-header-block"), "Harus memproteksi header dari pemotongan halaman");
  assert(content.includes(".rts-signature-block"), "Harus memproteksi tanda tangan dari pemotongan");
  assert(content.includes(".rts-evaluation-block"), "Harus memproteksi catatan evaluasi dari pemotongan");
  assert(content.includes("page-break-inside: avoid !important"), "Harus menetapkan page-break-inside: avoid !important");
});

runTest(3, "CSS Print Rules: Mencegah orphan section header (Bagian A / Bagian B tertinggal sendirian)", () => {
  const pagePath = path.resolve(process.cwd(), "src/pages/MidtermReport.tsx");
  const content = fs.readFileSync(pagePath, "utf-8");

  assert(content.includes(".rts-section-heading"), "Harus memiliki class khusus untuk judul bagian tabel");
  assert(content.includes("break-after: avoid !important"), "Harus mencegah page break tepat setelah judul bagian");
});

// 2. Audit Batch Rendering di MidtermReport.tsx
runTest(4, "Batch Mapping: Siswa non-terakhir diberi class pemisah rts-student-page-break", () => {
  const pagePath = path.resolve(process.cwd(), "src/pages/MidtermReport.tsx");
  const content = fs.readFileSync(pagePath, "utf-8");

  assert(
    content.includes("!isLast ? \"rts-student-page-break\" : \"\""),
    "Siswa sebelum siswa terakhir harus menerima rts-student-page-break"
  );
  assert(
    content.includes("isSinglePage={!isLast}"),
    "Prop isSinglePage harus true untuk siswa sebelum terakhir dan false untuk siswa terakhir"
  );
});

// 3. Audit Format dan Urutan Dokumen Rapor Terpadu
runTest(5, "Format Terpadu: Memuat urutan lengkap Kop -> Judul -> Identitas -> Bagian A -> Bagian B -> Catatan -> Tanda Tangan", () => {
  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(MidtermStudentReportPrintable, {
      student: mockStudents[0],
      context: mockContext,
      reportType: "TERPADU",
      paperSize: "A4"
    })
  );

  const idxKop = html.indexOf("PONDOK PESANTREN QUR’AN DAN DAKWAH");
  const idxJudul = html.indexOf("LAPORAN HASIL BELAJAR TENGAH SEMESTER");
  const idxIdentitas = html.indexOf("Nama Peserta Didik");
  const idxBagianA = html.indexOf("Bagian A — Mata Pelajaran Umum");
  const idxBagianB = html.indexOf("Bagian B — Mata Pelajaran Pesantren / Diniyyah");
  const idxCatatan = html.indexOf("Catatan Evaluasi Tengah Semester");
  const idxTtd = html.indexOf("Mengetahui,");

  assert(idxKop !== -1, "Harus memuat Kop surat");
  assert(idxJudul !== -1, "Harus memuat Judul rapor");
  assert(idxIdentitas !== -1, "Harus memuat Identitas siswa");
  assert(idxBagianA !== -1, "Harus memuat Bagian A");
  assert(idxBagianB !== -1, "Harus memuat Bagian B");
  assert(idxCatatan !== -1, "Harus memuat Catatan evaluasi");
  assert(idxTtd !== -1, "Harus memuat Tanda tangan pengesahan");

  assert(idxKop < idxJudul, "Kop harus sebelum Judul");
  assert(idxJudul < idxIdentitas, "Judul harus sebelum Identitas");
  assert(idxIdentitas < idxBagianA, "Identitas harus sebelum Bagian A");
  assert(idxBagianA < idxBagianB, "Bagian A harus sebelum Bagian B");
  assert(idxBagianB < idxCatatan, "Bagian B harus sebelum Catatan");
  assert(idxCatatan < idxTtd, "Catatan harus sebelum Tanda Tangan");
});

runTest(6, "Desain Proporsional: Dimensi dan padding tabel proporsional untuk 1 halaman A4", () => {
  const printablePath = path.resolve(process.cwd(), "src/components/MidtermStudentReportPrintable.tsx");
  const content = fs.readFileSync(printablePath, "utf-8");

  assert(content.includes("py-1 px-1.5"), "Padding tabel nilai harus proporsional (py-1 px-1.5)");
  assert(content.includes("h-28"), "Area tanda tangan harus proporsional (h-28)");
  assert(content.includes("rts-signature-block"), "Blok tanda tangan memiliki penanda kelas proteksi");
  assert(content.includes("rts-evaluation-block"), "Blok evaluasi memiliki penanda kelas proteksi");
});

console.log("================================================================================");
console.log(`TOTAL TESTS: ${passed + failed}`);
console.log(`PASSED: ${passed}`);
console.log(`FAILED: ${failed}`);
console.log("================================================================================");

if (failed > 0) {
  process.exit(1);
} else {
  console.log("🎉 ALL RTS MASS PRINT PAGINATION TESTS PASSED!");
}
