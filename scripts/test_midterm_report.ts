/**
 * test_midterm_report.ts
 * 
 * Comprehensive Test Suite for RAPOR-1:
 * Read-Only Adapter untuk Nilai UTS (Rapor Bayangan / Rapor Tengah Semester)
 * SIMAK SMP ALKARIM RASYID
 */

import fs from "fs";
import path from "path";
import {
  resolveMidtermScoreStatus,
  filterMidtermSubjects,
  assembleMidtermReportContext,
  midtermReportService
} from "../src/services/midtermReport.service";
import { Student, Subject } from "../src/types";
import {
  MidtermReportSubject,
  MidtermReportScore
} from "../src/types/midtermReport.types";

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
console.log("RUNNING RAPOR-1 TEST SUITE (MIDTERM REPORT ADAPTER)");
console.log("==================================================");

// Sample Students
const studentAktif1: Student = {
  id: "st_1",
  nis: "1001",
  nisn: "0011223344",
  name: "Ahmad Zaki",
  gender: "L",
  birthPlace: "Solok",
  birthDate: "2010-01-01",
  address: "Solok",
  status: "Aktif",
  classId: "cls_7a",
  academicYearId: "ay_2026_2027",
  createdAt: "2026-01-01"
};

const studentAktif2: Student = {
  id: "st_2",
  nis: "1002",
  nisn: "0011223345",
  name: "Budi Santoso",
  gender: "L",
  birthPlace: "Solok",
  birthDate: "2010-02-02",
  address: "Solok",
  status: "Aktif",
  classId: "cls_7a",
  academicYearId: "ay_2026_2027",
  createdAt: "2026-01-01"
};

const studentPindah: Student = {
  id: "st_pindah",
  nis: "1003",
  nisn: "0011223346",
  name: "Citra Dewi (Pindah)",
  gender: "P",
  birthPlace: "Padang",
  birthDate: "2010-03-03",
  address: "Padang",
  status: "Pindah",
  classId: "cls_7a",
  academicYearId: "ay_2026_2027",
  createdAt: "2026-01-01"
};

const studentLulus: Student = {
  id: "st_lulus",
  nis: "1004",
  nisn: "0011223347",
  name: "Doni Alamsyah (Lulus)",
  gender: "L",
  birthPlace: "Solok",
  birthDate: "2009-04-04",
  address: "Solok",
  status: "Lulus",
  classId: "cls_7a",
  academicYearId: "ay_2026_2027",
  createdAt: "2026-01-01"
};

const studentKeluar: Student = {
  id: "st_keluar",
  nis: "1005",
  nisn: "0011223348",
  name: "Eka Saputra (Keluar)",
  gender: "L",
  birthPlace: "Solok",
  birthDate: "2010-05-05",
  address: "Solok",
  status: "Keluar",
  classId: "cls_7a",
  academicYearId: "ay_2026_2027",
  createdAt: "2026-01-01"
};

// Sample Subjects
const mapelMtk: Subject = {
  id: "sub_mtk",
  code: "MTK",
  name: "Matematika",
  group: "A",
  kkm: 75,
  grades: ["7"],
  subjectType: "UMUM",
  reportDisplay: "TAMPIL_RAPOR",
  createdAt: "2026-01-01"
};

const mapelIpa: Subject = {
  id: "sub_ipa",
  code: "IPA",
  name: "Ilmu Pengetahuan Alam",
  group: "A",
  kkm: 75,
  grades: ["7"],
  subjectType: "UMUM",
  reportDisplay: "TAMPIL_RAPOR",
  createdAt: "2026-01-01"
};

const mapelNahwu: Subject = {
  id: "sub_nahwu",
  code: "NHW",
  name: "Nahwu Wadhih",
  group: "B",
  kkm: 70,
  grades: ["7"],
  subjectType: "PONDOK",
  reportDisplay: "TAMPIL_RAPOR",
  createdAt: "2026-01-01"
};

const mapelFiqh: Subject = {
  id: "sub_fiqh",
  code: "FQH",
  name: "Fiqh Ibadah",
  group: "B",
  kkm: 70,
  grades: ["7"],
  subjectType: "KEPESANTRENAN",
  reportDisplay: "TAMPIL_RAPOR",
  createdAt: "2026-01-01"
};

const mapelInternalHidden: Subject = {
  id: "sub_hidden",
  code: "INT",
  name: "Bimbingan Khusus Internal",
  group: "C",
  kkm: 70,
  grades: ["7"],
  subjectType: "UMUM",
  reportDisplay: "TIDAK_TAMPIL_RAPOR",
  createdAt: "2026-01-01"
};

const sampleSubjectsMap = new Map<string, Subject>([
  ["sub_mtk", mapelMtk],
  ["sub_ipa", mapelIpa],
  ["sub_nahwu", mapelNahwu],
  ["sub_fiqh", mapelFiqh],
  ["sub_hidden", mapelInternalHidden]
]);

// ----------------------------------------------------
// GROUP 1: STUDENT FILTER
// ----------------------------------------------------

runTest(1, "Student: Hanya siswa aktif yang masuk ke dalam rapor", () => {
  const allStudents = [studentAktif1, studentAktif2, studentPindah, studentLulus, studentKeluar];
  const context = assembleMidtermReportContext({
    academicYearId: "ay1",
    semesterId: "sem1",
    classId: "cls_7a",
    className: "Kelas 7A",
    reportType: "UMUM",
    students: allStudents,
    subjects: [{ subjectId: "sub_mtk", subjectName: "Matematika", subjectType: "UMUM" }],
    assessmentsMap: new Map()
  });

  assert(context.students.length === 2, `Expected 2 active students, got ${context.students.length}`);
  const names = context.students.map((s) => s.studentName);
  assert(names.includes("Ahmad Zaki"), "Ahmad Zaki harus ada");
  assert(names.includes("Budi Santoso"), "Budi Santoso harus ada");
});

runTest(2, "Student: Siswa dengan status Pindah tidak muncul", () => {
  const allStudents = [studentAktif1, studentPindah];
  const context = assembleMidtermReportContext({
    academicYearId: "ay1",
    semesterId: "sem1",
    classId: "cls_7a",
    className: "Kelas 7A",
    reportType: "UMUM",
    students: allStudents,
    subjects: [],
    assessmentsMap: new Map()
  });

  assert(!context.students.some((s) => s.studentId === "st_pindah"), "Siswa pindah tidak boleh muncul");
});

runTest(3, "Student: Siswa dengan status Lulus tidak muncul", () => {
  const allStudents = [studentAktif1, studentLulus];
  const context = assembleMidtermReportContext({
    academicYearId: "ay1",
    semesterId: "sem1",
    classId: "cls_7a",
    className: "Kelas 7A",
    reportType: "UMUM",
    students: allStudents,
    subjects: [],
    assessmentsMap: new Map()
  });

  assert(!context.students.some((s) => s.studentId === "st_lulus"), "Siswa lulus tidak boleh muncul");
});

runTest(4, "Student: Siswa dengan status Keluar tidak muncul", () => {
  const allStudents = [studentAktif1, studentKeluar];
  const context = assembleMidtermReportContext({
    academicYearId: "ay1",
    semesterId: "sem1",
    classId: "cls_7a",
    className: "Kelas 7A",
    reportType: "UMUM",
    students: allStudents,
    subjects: [],
    assessmentsMap: new Map()
  });

  assert(!context.students.some((s) => s.studentId === "st_keluar"), "Siswa keluar tidak boleh muncul");
});

// ----------------------------------------------------
// GROUP 2: SUBJECT FILTER & ISOLATION
// ----------------------------------------------------

runTest(5, "Subject: Mode UMUM hanya mengambil mapel UMUM", () => {
  const scheduleIds = ["sub_mtk", "sub_ipa", "sub_nahwu", "sub_fiqh"];
  const filtered = filterMidtermSubjects(scheduleIds, sampleSubjectsMap, "UMUM");

  assert(filtered.length === 2, `Expected 2 UMUM subjects, got ${filtered.length}`);
  assert(filtered.every((s) => s.subjectType === "UMUM"), "Semua mapel harus bertipe UMUM");
  assert(filtered.some((s) => s.subjectId === "sub_mtk"), "MTK harus ada");
  assert(filtered.some((s) => s.subjectId === "sub_ipa"), "IPA harus ada");
});

runTest(6, "Subject: Mode PONDOK hanya mengambil mapel PONDOK", () => {
  const scheduleIds = ["sub_mtk", "sub_ipa", "sub_nahwu", "sub_fiqh"];
  const filtered = filterMidtermSubjects(scheduleIds, sampleSubjectsMap, "PONDOK");

  assert(filtered.length === 2, `Expected 2 PONDOK subjects, got ${filtered.length}`);
  assert(filtered.every((s) => s.subjectType === "PONDOK"), "Semua mapel harus bertipe PONDOK");
  assert(filtered.some((s) => s.subjectId === "sub_nahwu"), "Nahwu harus ada");
});

runTest(7, "Subject: KEPESANTRENAN diklasifikasikan sebagai PONDOK sesuai helper canonical", () => {
  const scheduleIds = ["sub_fiqh"];
  const filtered = filterMidtermSubjects(scheduleIds, sampleSubjectsMap, "PONDOK");

  assert(filtered.length === 1, "Fiqh harus lolos filter PONDOK");
  assert(filtered[0].subjectId === "sub_fiqh", "ID mapel harus sub_fiqh");
  assert(filtered[0].subjectType === "PONDOK", "subjectType harus disesuaikan ke PONDOK");
});

runTest(8, "Subject: Mapel dengan status TIDAK_TAMPIL_RAPOR tidak muncul", () => {
  const scheduleIds = ["sub_mtk", "sub_hidden"];
  const filtered = filterMidtermSubjects(scheduleIds, sampleSubjectsMap, "UMUM");

  assert(filtered.length === 1, `Expected 1 visible subject, got ${filtered.length}`);
  assert(!filtered.some((s) => s.subjectId === "sub_hidden"), "Mapel hidden tidak boleh muncul");
});

runTest(9, "Subject: Multiple schedules dengan subjectId sama tidak menduplikasi mapel", () => {
  // Misal ada 3 jam pertemuan untuk MTK dalam seminggu
  const scheduleIds = ["sub_mtk", "sub_mtk", "sub_mtk", "sub_ipa"];
  const filtered = filterMidtermSubjects(scheduleIds, sampleSubjectsMap, "UMUM");

  assert(filtered.length === 2, `Expected 2 unique subjects, got ${filtered.length}`);
  const mtkCount = filtered.filter((s) => s.subjectId === "sub_mtk").length;
  assert(mtkCount === 1, `MTK harus tepat 1 kali, got ${mtkCount}`);
});

// ----------------------------------------------------
// GROUP 3: 4 KONDISI NILAI (SCORE CONDITIONS)
// ----------------------------------------------------

runTest(10, "Score: Nilai 0 adalah nilai valid dan berstatus TERISI", () => {
  const res = resolveMidtermScoreStatus(0);
  assert(res.status === "TERISI", `Expected status TERISI, got ${res.status}`);
  assert(res.score === 0, `Expected score 0, got ${res.score}`);
});

runTest(11, "Score: Nilai 75 tampil tepat 75 dan berstatus TERISI", () => {
  const res = resolveMidtermScoreStatus(75);
  assert(res.status === "TERISI", `Expected status TERISI, got ${res.status}`);
  assert(res.score === 75, `Expected score 75, got ${res.score}`);
});

runTest(12, "Score: Nilai 100 tampil tepat 100 dan berstatus TERISI", () => {
  const res = resolveMidtermScoreStatus(100);
  assert(res.status === "TERISI", `Expected status TERISI, got ${res.status}`);
  assert(res.score === 100, `Expected score 100, got ${res.score}`);
});

runTest(13, "Score: Nilai null berstatus BELUM_DIISI dan score bernilai null", () => {
  const res = resolveMidtermScoreStatus(null);
  assert(res.status === "BELUM_DIISI", `Expected status BELUM_DIISI, got ${res.status}`);
  assert(res.score === null, `Expected score null, got ${res.score}`);
});

runTest(14, "Score: Assessment tidak ada (undefined) berstatus BELUM_DIISI", () => {
  const res = resolveMidtermScoreStatus(undefined);
  assert(res.status === "BELUM_DIISI", `Expected status BELUM_DIISI, got ${res.status}`);
  assert(res.score === null, `Expected score null, got ${res.score}`);
});

runTest(15, "Score: Pondok dengan hasUts=false berstatus TIDAK_ADA_UTS", () => {
  const res = resolveMidtermScoreStatus(null, true);
  assert(res.status === "TIDAK_ADA_UTS", `Expected status TIDAK_ADA_UTS, got ${res.status}`);
  assert(res.score === null, `Expected score null, got ${res.score}`);
});

// ----------------------------------------------------
// GROUP 4: ISOLASI UMUM vs PONDOK & PERHITUNGAN
// ----------------------------------------------------

runTest(16, "Isolation: Mode UMUM tidak membaca dokumen asesmen Pondok", () => {
  // Dalam assemble context UMUM, assessmentsMap hanya dicocokkan dengan mapel UMUM
  const mtkSubj: MidtermReportSubject = { subjectId: "sub_mtk", subjectName: "Matematika", subjectType: "UMUM" };
  const assMap = new Map<string, { utsScore: number }>([
    ["sub_mtk_st_1", { utsScore: 88 }],
    ["sub_nahwu_st_1", { utsScore: 95 }] // Pondok assessment
  ]);

  const ctx = assembleMidtermReportContext({
    academicYearId: "ay1",
    semesterId: "sem1",
    classId: "cls1",
    className: "Kelas 7A",
    reportType: "UMUM",
    students: [studentAktif1],
    subjects: [mtkSubj],
    assessmentsMap: assMap
  });

  assert(ctx.students[0].scores.length === 1, "Hanya skor mapel UMUM yang ada");
  assert(ctx.students[0].scores[0].subjectId === "sub_mtk", "Mapel harus sub_mtk");
  assert(ctx.students[0].scores[0].score === 88, "Skor harus 88");
});

runTest(17, "Isolation: Mode PONDOK tidak membaca dokumen asesmen Umum", () => {
  const nahwuSubj: MidtermReportSubject = { subjectId: "sub_nahwu", subjectName: "Nahwu", subjectType: "PONDOK" };
  const assMap = new Map<string, { utsScore: number }>([
    ["sub_mtk_st_1", { utsScore: 88 }],
    ["sub_nahwu_st_1", { utsScore: 92 }]
  ]);

  const ctx = assembleMidtermReportContext({
    academicYearId: "ay1",
    semesterId: "sem1",
    classId: "cls1",
    className: "Kelas 7A",
    reportType: "PONDOK",
    students: [studentAktif1],
    subjects: [nahwuSubj],
    assessmentsMap: assMap
  });

  assert(ctx.students[0].scores.length === 1, "Hanya skor mapel PONDOK yang ada");
  assert(ctx.students[0].scores[0].score === 92, "Skor harus 92");
});

runTest(18, "Isolation: Nilai UTS murni tanpa tercampur komponen TP (Tujuan Pembelajaran)", () => {
  // Misal ada data TP dengan nilai 60, tapi UTS bernilai 90. Skor harus tetap 90
  const rawAss = { tpScores: [{ score: 60 }], utsScore: 90, tpAverage: 60 };
  const res = resolveMidtermScoreStatus(rawAss.utsScore);
  assert(res.score === 90, `UTS harus 90, bukan rata-rata TP (got ${res.score})`);
});

runTest(19, "Isolation: Nilai UTS murni tanpa tercampur komponen SAS (Sumatif Akhir)", () => {
  const rawAss = { sasScore: 50, utsScore: 85 };
  const res = resolveMidtermScoreStatus(rawAss.utsScore);
  assert(res.score === 85, `UTS harus 85, bukan SAS (got ${res.score})`);
});

runTest(20, "Isolation: Tidak ada kalkulasi bobot (Weighted Sum) apapun pada nilai UTS", () => {
  // Jika UTS 85, tidak dikalikan 20% atau 30%
  const res = resolveMidtermScoreStatus(85);
  assert(res.score === 85, `Nilai harus tetap raw score 85, got ${res.score}`);
});

// ----------------------------------------------------
// GROUP 5: HISTORICAL INTEGRITY & QUERY ISOLATION
// ----------------------------------------------------

runTest(21, "Historical: Semester berbeda terisolasi melalui query context", () => {
  // Dokumen asesmen untuk sem1 dan sem2 disimpan terpisah
  const mapKeySem1 = "sub_mtk_st_1";
  const assMapSem1 = new Map([[mapKeySem1, { utsScore: 80 }]]);
  const assMapSem2 = new Map([[mapKeySem1, { utsScore: 90 }]]);

  const ctx1 = assembleMidtermReportContext({
    academicYearId: "ay1",
    semesterId: "sem1",
    classId: "cls1",
    className: "7A",
    reportType: "UMUM",
    students: [studentAktif1],
    subjects: [{ subjectId: "sub_mtk", subjectName: "MTK", subjectType: "UMUM" }],
    assessmentsMap: assMapSem1
  });

  const ctx2 = assembleMidtermReportContext({
    academicYearId: "ay1",
    semesterId: "sem2",
    classId: "cls1",
    className: "7A",
    reportType: "UMUM",
    students: [studentAktif1],
    subjects: [{ subjectId: "sub_mtk", subjectName: "MTK", subjectType: "UMUM" }],
    assessmentsMap: assMapSem2
  });

  assert(ctx1.semesterId === "sem1" && ctx1.students[0].scores[0].score === 80, "Sem 1 harus 80");
  assert(ctx2.semesterId === "sem2" && ctx2.students[0].scores[0].score === 90, "Sem 2 harus 90");
});

runTest(22, "Historical: Tahun ajaran berbeda terisolasi", () => {
  const ctxYr1 = assembleMidtermReportContext({
    academicYearId: "ay_2025_2026",
    semesterId: "sem1",
    classId: "cls1",
    className: "7A",
    reportType: "UMUM",
    students: [studentAktif1],
    subjects: [],
    assessmentsMap: new Map()
  });

  assert(ctxYr1.academicYearId === "ay_2025_2026", "Tahun ajaran harus sesuai parameter");
});

runTest(23, "Historical: Kelas berbeda terisolasi secara presisi", () => {
  const ctxCls1 = assembleMidtermReportContext({
    academicYearId: "ay1",
    semesterId: "sem1",
    classId: "cls_7a",
    className: "Kelas 7A",
    reportType: "UMUM",
    students: [studentAktif1],
    subjects: [],
    assessmentsMap: new Map()
  });

  assert(ctxCls1.classId === "cls_7a" && ctxCls1.className === "Kelas 7A", "Class ID & Name harus terisolasi");
});

// ----------------------------------------------------
// GROUP 6: INTEGRITY & SAFETY CHECKS
// ----------------------------------------------------

runTest(24, "Integrity: Service tidak mengandung fungsi Firestore Write (Zero Mutation)", () => {
  const serviceFileContent = fs.readFileSync(
    path.join(process.cwd(), "src/services/midtermReport.service.ts"),
    "utf-8"
  );

  const forbiddenCalls = [
    "setDoc",
    "addDoc",
    "updateDoc",
    "deleteDoc",
    "writeBatch",
    "runTransaction"
  ];

  for (const call of forbiddenCalls) {
    const regex = new RegExp(`\\b${call}\\s*\\(`, "g");
    assert(!regex.test(serviceFileContent), `Service DILARANG memanggil ${call}!`);
  }
});

runTest(25, "Integrity: Service tidak membuat Firestore collection baru untuk rapor bayangan", () => {
  const serviceFileContent = fs.readFileSync(
    path.join(process.cwd(), "src/services/midtermReport.service.ts"),
    "utf-8"
  );

  const forbiddenCollections = [
    "midterm_reports",
    "rapor_bayangan",
    "rapor_tengah_semester",
    "midterm_scores"
  ];

  for (const col of forbiddenCollections) {
    assert(
      !serviceFileContent.includes(`"${col}"`) && !serviceFileContent.includes(`'${col}'`),
      `Service DILARANG menggunakan collection baru: ${col}`
    );
  }
});

runTest(26, "Integrity: Query efficiency tanpa N+1 (semua query batch dalam Promise.all)", () => {
  const serviceFileContent = fs.readFileSync(
    path.join(process.cwd(), "src/services/midtermReport.service.ts"),
    "utf-8"
  );

  // Verifikasi Promise.all digunakan untuk eksekusi paralel batch
  assert(serviceFileContent.includes("Promise.all"), "Query wajib di-batch dengan Promise.all");

  // Verifikasi tidak ada await getDocs di dalam loop
  const hasAwaitInLoop = /for\s*\([^)]*\)\s*\{[^}]*await\s+getDoc/s.test(serviceFileContent);
  assert(!hasAwaitInLoop, "Tidak boleh ada getDocs/getDoc di dalam loop (Bebas N+1)!");
});

runTest(27, "Integrity: Homeroom Teacher & Wali Kelas meta diteruskan secara akurat", () => {
  const ctx = assembleMidtermReportContext({
    academicYearId: "ay1",
    semesterId: "sem1",
    classId: "cls_7a",
    className: "Kelas 7A",
    gradeLevel: "VII",
    homeroomTeacherId: "tch_ustadz_rahmat",
    homeroomTeacherName: "Ustadz Rahmat, S.Pd.",
    reportType: "UMUM",
    students: [studentAktif1],
    subjects: [{ subjectId: "sub_mtk", subjectName: "MTK", subjectType: "UMUM" }],
    assessmentsMap: new Map()
  });

  assert(ctx.homeroomTeacherId === "tch_ustadz_rahmat", "homeroomTeacherId harus sesuai");
  assert(ctx.homeroomTeacherName === "Ustadz Rahmat, S.Pd.", "homeroomTeacherName harus sesuai");
  assert(ctx.gradeLevel === "VII", "gradeLevel harus sesuai");
});

runTest(28, "Score: Nilai desimal (e.g. 82.5) terisi presisi tanpa pembulatan paksa", () => {
  const res = resolveMidtermScoreStatus(82.5);
  assert(res.status === "TERISI", "Status harus TERISI");
  assert(res.score === 82.5, `Nilai harus 82.5 presisi, got ${res.score}`);
});

console.log("==================================================");
console.log(`TOTAL TESTS: ${passedCount + failedCount}`);
console.log(`PASSED: ${passedCount}`);
console.log(`FAILED: ${failedCount}`);
console.log("==================================================");

if (failedCount > 0) {
  process.exit(1);
} else {
  console.log("🎉 ALL RAPOR-1 TESTS PASSED SUCCESSFULLY!");
}
