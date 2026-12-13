import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  isLegacyExtracurricularAssessment,
  isValidExtracurricularLetterGrade,
  resolveExtracurricularDisplayGrade,
  validateExtracurricularLetterGrade
} from "./extracurricularHelper";
import { ERaporReportSheet, ERaporStudentPrintPayload } from "../components/ERaporPrintable";
import { buildRaporPdfDocument } from "./raporPdfGenerator";
import fs from "node:fs";
import path from "node:path";
import { isWakasisManagerRole } from "./raporAccess";
import {
  formatExtracurricularUiError,
  isPermissionDeniedError,
  isUserAssignedToExtracurricular
} from "../services/extracurricular.service";
import { getPrimaryRole } from "../services/user.service";
import { Student } from "../types";
import { ERaporExtracurricular, ERaporSettingsConfig } from "../types/eRapor.types";

const baseStudent: Student = {
  id: "st_ekskul_1",
  nis: "2026001",
  nisn: "0091234567",
  name: "Muhammad Rizky",
  classId: "cls_7a",
  className: "VII-A",
  gender: "L",
  status: "Aktif"
} as Student;

const basePrintConfig: ERaporSettingsConfig = {
  isOpen: true,
  tpWeight: 60,
  utsWeight: 20,
  sasWeight: 20,
  generalReportDate: "2025-12-20",
  pesantrenReportDate: "2025-12-21",
  subjectOrderUmum: ["subj_ipa", "subj_mtk"],
  subjectOrderPondok: ["p_fiqih", "p_tahfidz"],
  headmasterName: "Dr. H. Ahmad Fauzi, M.Pd.",
  headmasterNipNiy: "NIY. 198001012010011001",
  pimpinanPondokName: "KH. Zainal Abidin",
  pimpinanPondokNipNiy: "NIY. 197505052005011002",
  homeroomPrintSettings: {
    cls_7a: {
      classId: "cls_7a",
      className: "VII-A",
      homeroomTeacherName: "Ustadzah Aisyah, S.Pd.",
      niy: "199002022015032001",
      signatureUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    }
  }
};

function makePayload(
  extracurriculars: ERaporStudentPrintPayload["extracurriculars"]
): ERaporStudentPrintPayload {
  return {
    student: baseStudent,
    classId: "cls_7a",
    className: "VII-A",
    gradeLevel: "7",
    homeroomTeacherName: "Ustadzah Aisyah, S.Pd.",
    identity: {
      schoolName: "SMP ALKARIM RASYID",
      address: "Jl. Pendidikan No. 1, Pesawaran"
    } as any,
    academicYear: "2025/2026",
    semester: "Ganjil",
    generalSubjects: [
      { subjectId: "subj_mtk", subjectName: "Matematika", group: "A", finalScore: 88, kkm: 75, description: "Baik dalam aljabar." },
      { subjectId: "subj_ipa", subjectName: "IPA Terpadu", group: "A", finalScore: 91, kkm: 75, description: "Sangat baik dalam eksperimen." }
    ],
    pondokSubjects: [
      { subjectId: "p_tahfidz", subjectName: "Tahfidz Al-Qur'an", finalScore: 93, ketercapaian: "Mutqin Juz 30." },
      { subjectId: "p_fiqih", subjectName: "Fiqih Ibadah", finalScore: 87, ketercapaian: "Tertib thaharah dan shalat." }
    ],
    extracurriculars,
    homeroomNote: {
      academicYearId: "ay_1",
      semesterId: "sem_1",
      classId: "cls_7a",
      studentId: "st_ekskul_1",
      studentName: "Muhammad Rizky",
      note: "Pertahankan kedisiplinan belajar."
    },
    verification: null,
    printConfig: basePrintConfig
  };
}

function extractEkskulSectionHtml(fullHtml: string): string {
  const start = fullHtml.indexOf("B. Kegiatan Ekstrakurikuler");
  const end = fullHtml.indexOf("C. Ketidakhadiran");
  assert.ok(start !== -1 && end !== -1 && end > start, "Must locate Section B table boundaries");
  return fullHtml.slice(start, end);
}

// 1 & 2. Validasi input nilai huruf pengampu & kesesuaian nilai tersimpan
test("1-2. Pengampu inputs letter grades verbatim and rejects numbers, prose descriptions, and empty values", () => {
  for (const validGrade of ["A", "B", "C", "A+", "B-", "AB", "SB", " a "]) {
    const res = validateExtracurricularLetterGrade(validGrade, { allowEmpty: false });
    assert.equal(res.valid, true, `Expected '${validGrade}' to be valid`);
    assert.equal(res.normalized, validGrade.trim(), "Must preserve exact trimmed letter grade without altering case or description");
  }

  for (const invalidInput of ["", "   ", "85", "92.5", "A1", "-", "Sangat Aktif", "Baik sekali mengikuti latihan"]) {
    const res = validateExtracurricularLetterGrade(invalidInput, { allowEmpty: false });
    assert.equal(res.valid, false, `Expected '${invalidInput}' to be rejected`);
    assert.ok(res.error && res.error.length > 0);
  }

  const draftParticipantInit = validateExtracurricularLetterGrade("", { allowEmpty: true });
  assert.equal(draftParticipantInit.valid, true);
  assert.equal(draftParticipantInit.normalized, "");
});

// 3, 4, 5, 6, 7. Tabel rapor 3 kolom (No., Jenis Ekstrakurikuler, Nilai), dinamis (2 vs 4 baris), penomoran, pairing, tanpa baris kosong tetap
test("3-7. HTML report card renders 3 columns (No., Jenis Ekstrakurikuler, Nilai) dynamically for 2 and 4 extracurriculars with auto-numbering and no fixed blank rows", () => {
  // Case A: 2 extracurriculars
  const twoItems = [
    { id: "ek1", extracurricularName: "Pramuka", grade: "A", progress: "Deskripsi lama tidak boleh muncul", participationStatus: "Sangat Aktif", validationStatus: "TERVALIDASI" },
    { id: "ek2", extracurricularName: "Panahan", grade: "B+", progress: "Fokus latihan", participationStatus: "Aktif", validationStatus: "TERVALIDASI" }
  ];
  const htmlTwo = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, { ...makePayload(twoItems), reportType: "UMUM" })
  );
  const secTwo = extractEkskulSectionHtml(htmlTwo);

  assert.ok(secTwo.includes(">No.<"));
  assert.ok(secTwo.includes(">Jenis Ekstrakurikuler<"));
  assert.ok(secTwo.includes(">Nilai<"));
  assert.ok(!secTwo.includes(">Keterangan<"), "Old Keterangan column header must be removed");
  assert.ok(!secTwo.includes(">Kegiatan Ekstrakurikuler<"), "Old Kegiatan Ekstrakurikuler column header must be replaced");
  assert.ok(!secTwo.includes("Deskripsi lama tidak boleh muncul"), "Old progress text must not render on report");
  assert.ok(!secTwo.includes("Sangat Aktif"), "Old participationStatus must not render on report");

  const tbodyTwoMatch = secTwo.match(/<tbody>([\s\S]*?)<\/tbody>/);
  assert.ok(tbodyTwoMatch);
  const rowsTwo = tbodyTwoMatch![1].match(/<tr\b/g) || [];
  assert.equal(rowsTwo.length, 2, "Student with 2 extracurriculars must have exactly 2 table rows (no fixed blank rows)");
  assert.ok(tbodyTwoMatch![1].includes(">1<") && tbodyTwoMatch![1].includes(">Pramuka<") && tbodyTwoMatch![1].includes(">A<"));
  assert.ok(tbodyTwoMatch![1].includes(">2<") && tbodyTwoMatch![1].includes(">Panahan<") && tbodyTwoMatch![1].includes(">B+<"));

  // Case B: 4 extracurriculars
  const fourItems = [
    { id: "ek1", extracurricularName: "Futsal", grade: "B", validationStatus: "TERVALIDASI" },
    { id: "ek2", extracurricularName: "Kaligrafi", grade: "A-", validationStatus: "TERVALIDASI" },
    { id: "ek3", extracurricularName: "Panahan", grade: "A", validationStatus: "TERVALIDASI" },
    { id: "ek4", extracurricularName: "Pramuka", grade: "AB", validationStatus: "TERVALIDASI" }
  ];
  const htmlFour = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, { ...makePayload(fourItems), reportType: "UMUM" })
  );
  const secFour = extractEkskulSectionHtml(htmlFour);
  const tbodyFourMatch = secFour.match(/<tbody>([\s\S]*?)<\/tbody>/);
  assert.ok(tbodyFourMatch);
  const rowsFour = tbodyFourMatch![1].match(/<tr\b/g) || [];
  assert.equal(rowsFour.length, 4, "Student with 4 extracurriculars must have exactly 4 table rows");

  // Strict row-by-row pairing check
  const trBlocks = [...tbodyFourMatch![1].matchAll(/<tr\b[\s\S]*?>([\s\S]*?)<\/tr>/g)].map((m) => m[1]);
  assert.equal(trBlocks.length, 4);
  assert.ok(trBlocks[0].includes(">1<") && trBlocks[0].includes("Futsal") && trBlocks[0].includes(">B<"));
  assert.ok(trBlocks[1].includes(">2<") && trBlocks[1].includes("Kaligrafi") && trBlocks[1].includes(">A-<"));
  assert.ok(trBlocks[2].includes(">3<") && trBlocks[2].includes("Panahan") && trBlocks[2].includes(">A<"));
  assert.ok(trBlocks[3].includes(">4<") && trBlocks[3].includes("Pramuka") && trBlocks[3].includes(">AB<"));
});

// 8. Santri dengan 0 ekstrakurikuler
test("8. Student with 0 extracurriculars displays clean empty state without breaking HTML or PDF layout", async () => {
  const payload = makePayload([]);
  const htmlZero = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, { ...payload, reportType: "UMUM" })
  );
  const secZero = extractEkskulSectionHtml(htmlZero);
  assert.ok(secZero.includes("Belum mengikuti kegiatan ekstrakurikuler"));
  assert.ok(secZero.includes('colSpan="3"') || secZero.includes('colspan="3"'));

  const pdfZero = await buildRaporPdfDocument({
    reports: [payload],
    reportType: "UMUM",
    scope: "SINGLE",
    className: "VII-A",
    semester: "Ganjil",
    academicYear: "2025/2026"
  });
  assert.equal(Buffer.from(pdfZero.arrayBuffer).subarray(0, 5).toString("ascii"), "%PDF-");
  assert.equal(pdfZero.renderedCount, 1);
  assert.equal(pdfZero.failedStudents.length, 0);
});

// 9. Kompatibilitas data lama (deskripsi tanpa grade tidak tampil sebagai nilai huruf & terdeteksi aman)
test("9. Legacy description-only records stay intact, are flagged for input, and NEVER display descriptions or participationStatus as letter grades", () => {
  const legacyItem = {
    id: "legacy_1",
    extracurricularName: "Paskibra",
    participationStatus: "Sangat Aktif",
    progress: "Aktif memimpin baris-berbaris dan upacara bendera.",
    notes: "Disiplin tinggi",
    grade: "",
    validationStatus: "TERVALIDASI"
  };

  assert.equal(isLegacyExtracurricularAssessment(legacyItem), true);
  assert.equal(isValidExtracurricularLetterGrade(legacyItem.grade), false);
  assert.equal(resolveExtracurricularDisplayGrade(legacyItem), "-", "Legacy description without letter grade must resolve to '-'");

  const htmlLegacy = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, { ...makePayload([legacyItem]), reportType: "UMUM" })
  );
  const secLegacy = extractEkskulSectionHtml(htmlLegacy);
  assert.ok(secLegacy.includes("Paskibra"));
  assert.ok(secLegacy.includes(">-<"));
  assert.ok(!secLegacy.includes("Aktif memimpin baris-berbaris"), "Legacy description must not appear in Nilai column");
  assert.ok(!secLegacy.includes("Sangat Aktif"), "Legacy participationStatus must not appear in Nilai column");
  assert.ok(!secLegacy.includes("Disiplin tinggi"), "Legacy notes must not appear in Nilai column");
});

// 10 & 11. Cetak langsung / PDF generation & stabilitas fitur lain (urutan mapel, tanggal, NIY, TTD)
test("10-11. Generates valid A4 PDF with letter-grade extracurriculars while keeping subject ordering, dates, signatures, and NIY intact", async () => {
  const payload = makePayload([
    { id: "ek1", extracurricularName: "Pramuka", grade: "A", validationStatus: "TERVALIDASI" },
    { id: "ek2", extracurricularName: "Panahan", grade: "B+", validationStatus: "TERVALIDASI" }
  ]);

  const html = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, { ...payload, reportType: "UMUM" })
  );

  // Subject order preserved: IPA Terpadu before Matematika per subjectOrderUmum: ["subj_ipa", "subj_mtk"]
  assert.ok(html.indexOf("IPA Terpadu") < html.indexOf("Matematika"), "Custom subject order must stay intact");
  // Report date, homeroom signature, NIY preserved
  assert.ok(html.includes("20 Desember 2025"), "Report date Umum must stay intact");
  assert.ok(html.includes("199002022015032001"), "Homeroom NIY must stay intact");
  assert.ok(html.includes("data:image/png;base64,"), "Homeroom signature must stay intact");

  const pdf = await buildRaporPdfDocument({
    reports: [payload],
    reportType: "UMUM",
    scope: "SINGLE",
    className: "VII-A",
    semester: "Ganjil",
    academicYear: "2025/2026"
  });
  assert.equal(Buffer.from(pdf.arrayBuffer).subarray(0, 5).toString("ascii"), "%PDF-");
  assert.equal(pdf.pageCount, 1);
  assert.equal(pdf.renderedCount, 1);
});

// 12. Hak akses pengguna tetap terjaga
test("12. Access control helpers preserve Penanggung Jawab assignment and Wakasis/Admin privilege boundaries", () => {
  const ekskul: ERaporExtracurricular = {
    id: "eks_panahan",
    name: "Panahan",
    pembinaId: "teacher_pj_1",
    pembinaName: "Ustadz Farhan",
    penanggungJawabId: "teacher_pj_1",
    penanggungJawabUid: "uid_pj_1",
    active: true
  };

  assert.equal(isUserAssignedToExtracurricular(ekskul, { uid: "uid_pj_1" }), true);
  assert.equal(isUserAssignedToExtracurricular(ekskul, { userId: "teacher_pj_1" }), true);
  assert.equal(isUserAssignedToExtracurricular(ekskul, { uid: "uid_other", userId: "other_teacher" }), false);

  assert.equal(isWakasisManagerRole({ role: "Wakil Kepala Sekolah" } as any, "Wakasis"), true);
  assert.equal(isWakasisManagerRole({ role: "Guru" } as any, "Guru"), false);
});

// 13. Format pesan error terstruktur Firestore agar ramah pengguna di UI
test("13. formatExtracurricularUiError parses FirestoreErrorInfo JSON permission/offline errors and preserves domain validation messages", () => {
  const permJson = JSON.stringify({
    error: "Missing or insufficient permissions.",
    operationType: "list",
    path: "e_rapor_extracurricular_assessments?extracurricularId=eks_1",
    authInfo: { userId: "uid_1" }
  });
  const permErr = new Error(permJson);
  assert.equal(isPermissionDeniedError(permErr), true);
  const formattedPerm = formatExtracurricularUiError(permErr, "Fallback");
  assert.ok(formattedPerm.includes("Missing or insufficient permissions"));
  assert.ok(formattedPerm.includes("Wakasis/Admin atau Penanggung Jawab"));
  assert.ok(!formattedPerm.includes("authInfo"), "Must not leak raw FirestoreErrorInfo JSON to toast/UI");

  const offlineJson = JSON.stringify({
    error: "Failed to get document because the client is offline (unavailable).",
    operationType: "list",
    path: "e_rapor_extracurricular_assessments"
  });
  const formattedOffline = formatExtracurricularUiError(new Error(offlineJson), "Fallback");
  assert.ok(formattedOffline.includes("Koneksi ke database sedang terganggu"));

  const domainErr = new Error("Nilai huruf santri wajib diisi sebelum diajukan untuk validasi.");
  assert.equal(formatExtracurricularUiError(domainErr, "Fallback"), domainErr.message);
  assert.equal(formatExtracurricularUiError(null, "Fallback"), "Fallback");
});

// 14. Sinkronisasi role Wakasis / Kesiswaan / Superadmin pada getPrimaryRole & isWakasisManagerRole
test("14. getPrimaryRole and isWakasisManagerRole recognize Waka Kesiswaan, Kesiswaan, WAKASIS, and Super Admin consistently", () => {
  assert.equal(getPrimaryRole(["guru", "waka kesiswaan"]), "waka kesiswaan");
  assert.equal(getPrimaryRole(["guru", "kesiswaan"]), "kesiswaan");
  assert.equal(getPrimaryRole(["guru", "WAKASIS"]), "wakasis");
  assert.equal(getPrimaryRole(["Super Admin"]), "super admin");

  assert.equal(isWakasisManagerRole({ role: "Waka Kesiswaan" } as any), true);
  assert.equal(isWakasisManagerRole({ role: "kesiswaan" } as any), true);
  assert.equal(isWakasisManagerRole({ role: "WAKASIS" } as any), true);
  assert.equal(isWakasisManagerRole({ role: "Super Admin" } as any), true);
});

// 15. Whitespace trimming pada assignment penanggung jawab ekskul
test("15. isUserAssignedToExtracurricular trims leading/trailing spaces across UID, userId, and pembinaId", () => {
  const ekskulWithSpaces: ERaporExtracurricular = {
    id: "eks_pramuka",
    name: "Pramuka",
    pembinaId: "  teacher_pramuka_1 ",
    pembinaName: "Ustadz Budi",
    penanggungJawabId: "  teacher_pramuka_1  ",
    penanggungJawabUid: " uid_pramuka_1 ",
    active: true
  };

  assert.equal(isUserAssignedToExtracurricular(ekskulWithSpaces, { uid: "uid_pramuka_1 " }), true);
  assert.equal(isUserAssignedToExtracurricular(ekskulWithSpaces, { userId: " teacher_pramuka_1" }), true);
  assert.equal(isUserAssignedToExtracurricular(ekskulWithSpaces, { teacherId: "teacher_pramuka_1 " }), true);
  assert.equal(isUserAssignedToExtracurricular(ekskulWithSpaces, { uid: "uid_wrong" }), false);
});

// 16. Audit aturan keamanan Firestore untuk e_rapor_extracurricular_assessments
test("16. firestore.rules keeps Wakasis/Kesiswaan/Superadmin synced and avoids lookup-limit exhaustion on assessment list queries", () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), "firestore.rules"), "utf8");

  const adminFnMatch = rulesText.match(/function isAdminOrOperator\(\) \{[\s\S]*?\n    \}/);
  assert.ok(adminFnMatch, "isAdminOrOperator must exist in firestore.rules");
  for (const roleToken of ["'kesiswaan'", "'waka kesiswaan'", "'wakil kesiswaan'", "'superadmin'", "'super admin'"]) {
    assert.ok(adminFnMatch[0].includes(roleToken), `isAdminOrOperator must recognize ${roleToken}`);
  }

  const privFnMatch = rulesText.match(/function isUserDocPrivilegedRapor\(\) \{[\s\S]*?\n    \}/);
  assert.ok(privFnMatch, "isUserDocPrivilegedRapor must exist in firestore.rules");
  for (const roleToken of ["'kesiswaan'", "'waka kesiswaan'", "'wakil kesiswaan'", "'superadmin'", "'super admin'"]) {
    assert.ok(privFnMatch[0].includes(roleToken), `isUserDocPrivilegedRapor must recognize ${roleToken}`);
  }

  const pjFnMatch = rulesText.match(/function isAssignedExtracurricularPjMatched\(ekskulId\) \{[\s\S]*?\n    \}/);
  assert.ok(pjFnMatch, "isAssignedExtracurricularPjMatched must exist in firestore.rules");
  assert.ok(pjFnMatch[0].includes("getUserUidField()"), "PJ matcher must compare against users.uid field");

  const pjWrapperMatch = rulesText.match(/function isAssignedExtracurricularPj\(ekskulId\) \{[\s\S]*?\n    \}/);
  assert.ok(pjWrapperMatch && pjWrapperMatch[0].includes("isUserDocActive()"), "PJ wrapper must enforce active user status");

  const assessMatch = rulesText.match(/match \/e_rapor_extracurricular_assessments\/\{docId\} \{[\s\S]*?\n    \}/);
  assert.ok(assessMatch, "match /e_rapor_extracurricular_assessments/{docId} must exist");
  const listMatch = assessMatch[0].match(/allow list:[\s\S]*?;/);
  assert.ok(listMatch, "allow list rule must exist on e_rapor_extracurricular_assessments");

  const listRule = listMatch[0];
  const idxPriv = listRule.indexOf("isPrivilegedRapor()");
  const idxCanonical = listRule.indexOf("isCanonicalHomeroomClass");
  const idxPjUid = listRule.indexOf("penanggungJawabUid");
  const idxPj = listRule.indexOf("isAssignedExtracurricularPj");
  const idxHomeroom = listRule.indexOf("isHomeroomOfClass");

  assert.ok(idxPriv !== -1 && idxCanonical !== -1 && idxPjUid !== -1 && idxPj !== -1 && idxHomeroom !== -1);
  assert.ok(
    idxPriv < idxHomeroom && idxCanonical < idxHomeroom && idxPjUid < idxHomeroom && idxPj < idxHomeroom,
    "allow list must evaluate privileged, canonical homeroom, direct PJ UID, and assigned PJ BEFORE generic isHomeroomOfClass doc lookups"
  );
});

