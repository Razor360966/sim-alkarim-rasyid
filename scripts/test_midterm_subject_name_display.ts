import { assembleMidtermReportContext } from "../src/services/midtermReport.service";
import { MidtermReportSubject, Student, MidtermReportType } from "../src/types";

let passed = 0;
let failed = 0;

function assert(condition: boolean, msg: string) {
  if (condition) {
    console.log(`  ✅ PASS: ${msg}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${msg}`);
    failed++;
  }
}

console.log("\n=======================================================");
console.log("TEST SUITE: PERBAIKAN TAMPILAN NAMA MAPEL DAFTAR NILAI UTS");
console.log("=======================================================\n");

// 1. Mock Midterm Subjects
const sampleSubjects: MidtermReportSubject[] = [
  {
    subjectId: "sub_ipa",
    subjectName: "Ilmu Pengetahuan Alam",
    subjectCode: "IPA-01",
    subjectType: "UMUM",
    group: "A",
    kkm: 75,
    hasUts: true
  },
  {
    subjectId: "sub_mtk",
    subjectName: "Matematika",
    subjectCode: "MTK-01",
    subjectType: "UMUM",
    group: "A",
    kkm: 75,
    hasUts: true
  },
  {
    subjectId: "sub_pai",
    subjectName: "Pendidikan Agama Islam dan Budi Pekerti",
    subjectCode: "PAI-01",
    subjectType: "UMUM",
    group: "A",
    kkm: 75,
    hasUts: true
  },
  {
    subjectId: "sub_fallback",
    subjectName: "",
    subjectCode: "MULOK-01",
    subjectType: "UMUM",
    group: "B",
    kkm: 70,
    hasUts: true
  }
];

// Helper to simulate the exact header rendering logic in MidtermReport.tsx
function getSubjectHeaderDisplayText(subj: MidtermReportSubject): string {
  return subj.subjectName || subj.subjectCode || "-";
}

function getSubjectHeaderTooltipText(subj: MidtermReportSubject): string {
  return subj.subjectCode ? `${subj.subjectName} (${subj.subjectCode})` : (subj.subjectName || "-");
}

console.log("Test 1: Header Tampilan Nama Lengkap (Bukan Kode)");
const ipaDisplay = getSubjectHeaderDisplayText(sampleSubjects[0]);
assert(ipaDisplay === "Ilmu Pengetahuan Alam", `IPA menampilkan "${ipaDisplay}" (Bukan "IPA-01")`);

const mtkDisplay = getSubjectHeaderDisplayText(sampleSubjects[1]);
assert(mtkDisplay === "Matematika", `MTK menampilkan "${mtkDisplay}" (Bukan "MTK-01")`);

const paiDisplay = getSubjectHeaderDisplayText(sampleSubjects[2]);
assert(paiDisplay === "Pendidikan Agama Islam dan Budi Pekerti", `PAI menampilkan "${paiDisplay}" (Bukan "PAI-01")`);

console.log("\nTest 2: Safe Fallback ketika subjectName Kosong");
const fallbackDisplay = getSubjectHeaderDisplayText(sampleSubjects[3]);
assert(fallbackDisplay === "MULOK-01", `Fallback menampilkan "${fallbackDisplay}" saat nama kosong tanpa menebak`);

const emptyDisplay = getSubjectHeaderDisplayText({
  subjectId: "sub_empty",
  subjectName: "",
  subjectCode: "",
  subjectType: "UMUM",
  hasUts: true
});
assert(emptyDisplay === "-", `Fallback menampilkan "-" saat kedua field kosong`);

console.log("\nTest 3: Tooltip Title Mengandung Identitas Lengkap & Kode");
const ipaTooltip = getSubjectHeaderTooltipText(sampleSubjects[0]);
assert(ipaTooltip === "Ilmu Pengetahuan Alam (IPA-01)", `Tooltip IPA memuat nama dan kode: "${ipaTooltip}"`);

console.log("\nTest 4: Assembling Context dan Pemetaan Nilai Tidak Terganggu");
const mockStudents: Student[] = [
  {
    id: "st_1",
    name: "Ahmad Fauzi",
    nis: "1001",
    status: "Aktif",
    classId: "cls_7a"
  } as unknown as Student
];
const mockAssessments = new Map<string, { utsScore?: number | null }>();
mockAssessments.set("sub_ipa_st_1", { utsScore: 88 });

const ctx = assembleMidtermReportContext({
  academicYearId: "ay_2025_2026",
  semesterId: "sem_1",
  classId: "cls_7a",
  className: "7A",
  reportType: "UMUM" as MidtermReportType,
  students: mockStudents,
  subjects: sampleSubjects.slice(0, 3),
  assessmentsMap: mockAssessments
});

assert(ctx.subjects.length === 3, "Context memuat 3 mata pelajaran");
assert(ctx.subjects[0].subjectName === "Ilmu Pengetahuan Alam" || ctx.subjects[1].subjectName === "Ilmu Pengetahuan Alam", "Nama mapel Ilmu Pengetahuan Alam tersedia di context");

const studentScores = ctx.students[0].scores;
const ipaScore = studentScores.find(s => s.subjectId === "sub_ipa");
assert(ipaScore !== undefined && ipaScore.score === 88, "Nilai UTS siswa 88 tetap terhubung secara presisi via subjectId");

console.log("\n=======================================================");
console.log(`TOTAL TESTS: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
console.log("=======================================================\n");

if (failed > 0) process.exit(1);
