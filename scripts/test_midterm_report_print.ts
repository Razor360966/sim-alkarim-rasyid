/**
 * test_midterm_report_print.ts
 *
 * Comprehensive Test & Verification Suite for RAPOR-2.1:
 * Format Cetak Rapor Tengah Semester Per Siswa (1 Siswa = 1 Rapor)
 * SIMAK SMP ALKARIM RASYID
 */

import fs from "fs";
import path from "path";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
}

let passedCount = 0;
let failedCount = 0;

function runTest(testNum: number, title: string, fn: () => void) {
  try {
    fn();
    console.log(`✅ Test ${testNum} PASS: ${title}`);
    passedCount++;
  } catch (err: any) {
    console.error(`❌ Test ${testNum} FAIL: ${title}`);
    console.error(`   Error: ${err.message}`);
    failedCount++;
  }
}

console.log("==================================================");
console.log("RUNNING RAPOR-2.1 TEST SUITE (PER-STUDENT PRINT)");
console.log("==================================================");

const midtermPrintablePath = path.resolve(
  process.cwd(),
  "src/components/MidtermStudentReportPrintable.tsx"
);
const midtermPagePath = path.resolve(process.cwd(), "src/pages/MidtermReport.tsx");

// 1. File existence
runTest(1, "Component Existence: MidtermStudentReportPrintable.tsx exists", () => {
  assert(fs.existsSync(midtermPrintablePath), "MidtermStudentReportPrintable.tsx does not exist");
});

const printableContent = fs.readFileSync(midtermPrintablePath, "utf-8");
const pageContent = fs.readFileSync(midtermPagePath, "utf-8");

// 2. Integration in MidtermReport.tsx
runTest(2, "Integration: MidtermReport imports and uses MidtermStudentReportPrintable", () => {
  assert(
    pageContent.includes("MidtermStudentReportPrintable"),
    "MidtermReport must import MidtermStudentReportPrintable"
  );
  assert(
    pageContent.includes("<MidtermStudentReportPrintable"),
    "MidtermReport must render MidtermStudentReportPrintable"
  );
});

// 3. 1 Siswa = 1 Rapor architecture
runTest(3, "Architecture: 1 Siswa = 1 Rapor structure in MidtermStudentReportPrintable", () => {
  assert(
    printableContent.includes("student-report-card"),
    "Must have student-report-card container"
  );
  assert(
    printableContent.includes("student.studentName"),
    "Must render individual student name"
  );
  assert(
    printableContent.includes("student.nis"),
    "Must render individual student NIS"
  );
});

// 4. Separation of UMUM vs PONDOK modes
runTest(4, "Separation: Supports UMUM and PONDOK distinct report types", () => {
  assert(
    printableContent.includes('isPondok = reportType === "PONDOK"'),
    "Must distinguish PONDOK from UMUM"
  );
  assert(
    printableContent.includes("SMP ALKARIM RASYID"),
    "Must have header fallback for UMUM"
  );
  assert(
    printableContent.includes("PONDOK PESANTREN ALKARIM RASYID"),
    "Must have header fallback for PONDOK"
  );
});

// 5. Official Document Layout & Elements
runTest(5, "Official Document: Contains complete official school report elements", () => {
  assert(
    printableContent.includes("LAPORAN HASIL BELAJAR TENGAH SEMESTER") &&
    printableContent.includes("(RAPOR BAYANGAN)"),
    "Must contain standard document title in two rows"
  );
  assert(
    printableContent.includes("Nama Peserta Didik"),
    "Must contain student name label"
  );
  assert(
    printableContent.includes("Kelas / Rombel"),
    "Must contain class label"
  );
  assert(
    printableContent.includes("Wali Kelas"),
    "Must contain homeroom teacher label"
  );
  assert(
    printableContent.includes("Mata Pelajaran"),
    "Must contain subject column"
  );
  assert(
    printableContent.includes("Nilai UTS"),
    "Must contain UTS score column"
  );
  assert(
    printableContent.includes("Catatan Evaluasi Tengah Semester"),
    "Must contain midterm evaluation note box"
  );
});

// 6. Official 3-Column Signatures
runTest(6, "Signatures: Contains official 3-column signature block", () => {
  assert(
    printableContent.includes("Orang Tua / Wali Santri"),
    "Must contain parent signature column"
  );
  assert(
    printableContent.includes("Wali Kelas"),
    "Must contain homeroom teacher signature column"
  );
  assert(
    printableContent.includes("Kepala Sekolah") || printableContent.includes("Pimpinan Pondok Pesantren"),
    "Must contain principal / headmaster signature column"
  );
});

// 7. Page break rules for Batch printing
runTest(7, "Print Formatting: Page break rules ensure 1 page per student", () => {
  assert(
    pageContent.includes("break-after: page") || pageContent.includes("page-break-after: always"),
    "Page CSS must include page-break-after for batch printing"
  );
  assert(
    printableContent.includes("break-after-page") || printableContent.includes("break-after"),
    "Printable component must support single-page break"
  );
});

// 8. Individual student print action in Monitoring Table
runTest(8, "Table Actions: Monitoring table has dedicated Per-Student Print buttons", () => {
  assert(
    pageContent.includes("handleOpenSingleStudentPrint"),
    "MidtermReport must have handleOpenSingleStudentPrint handler"
  );
  assert(
    pageContent.includes("Cetak Rapor"),
    "Must have 'Cetak Rapor' action button on student rows"
  );
});

// 9. Batch Print action
runTest(9, "Batch Print: Has batch print action for printing all students at once", () => {
  assert(
    pageContent.includes("handleOpenBatchPrint"),
    "MidtermReport must have handleOpenBatchPrint handler"
  );
  assert(
    pageContent.includes('mode === "BATCH"') || pageContent.includes("BATCH"),
    "Modal must support BATCH mode"
  );
});

// 10. Paper Size Options (A4 and F4)
runTest(10, "Paper Size: Supports both A4 and F4 standards", () => {
  assert(
    pageContent.includes('"A4"') && pageContent.includes('"F4"'),
    "Modal must support switching between A4 and F4"
  );
  assert(
    printableContent.includes('"A4"') && printableContent.includes('"F4"'),
    "Component must handle A4 and F4 dimensions"
  );
});

// 11. Raw UTS values without recalculation
runTest(11, "Integrity: Strictly uses raw UTS scores without recalculation", () => {
  // Ensure no weighted sums, SAS averages, or grading engine
  assert(
    !printableContent.includes("finalScore ="),
    "Must not compute finalScore in printable"
  );
  assert(
    !printableContent.includes("sasScore"),
    "Must not read or include SAS score in midterm report"
  );
  assert(
    !printableContent.includes("tpAverage"),
    "Must not calculate tpAverage in midterm report"
  );
});

// 12. Zero Mutation
runTest(12, "Zero Mutation: No Firestore write operations in report component or page", () => {
  const forbiddenMutations = [
    "setDoc(",
    "addDoc(",
    "updateDoc(",
    "deleteDoc(",
    "writeBatch(",
    "runTransaction("
  ];
  for (const op of forbiddenMutations) {
    assert(!printableContent.includes(op), `MidtermStudentReportPrintable must not call ${op}`);
    assert(!pageContent.includes(op), `MidtermReport must not call ${op}`);
  }
});

console.log("==================================================");
console.log(`TOTAL TESTS: ${passedCount + failedCount}`);
console.log(`PASSED: ${passedCount}`);
console.log(`FAILED: ${failedCount}`);
console.log("==================================================");

if (failedCount > 0) {
  process.exit(1);
} else {
  console.log("🎉 ALL RAPOR-2.1 TESTS PASSED SUCCESSFULLY!");
}
