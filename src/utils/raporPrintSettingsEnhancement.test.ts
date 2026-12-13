import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ERaporReportSheet,
  ERaporStudentPrintPayload,
  resolveERaporSheetModel
} from "../components/ERaporPrintable";
import { DEFAULT_RAPOR_SETTINGS } from "../services/eRapor.service";
import { APP_CONFIG, AppConfig } from "../config/appConfig";
import { Student } from "../types";
import { ERaporSettingsConfig } from "../types/eRapor.types";
import { buildRaporPdfDocument } from "./raporPdfGenerator";
import {
  formatIndonesianReportDate,
  formatRaporNipNiy,
  formatReportPlaceAndDate,
  MAX_RAPOR_SIGNATURE_FILE_BYTES,
  resolveHomeroomSignatoryForClass,
  resolveReportDateString,
  resolveReportPlaceName,
  validateSignatureImageFile
} from "./raporPrintConfigHelper";

// 1x1 tiny PNGs with distinct bytes so each class signature is distinguishable
const SIG_PNG_VII =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const SIG_PNG_VIII =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR42mP8z8BQz0AEYBxVSF8ABgwCAW1n7t8AAAAASUVORK5CYII=";
const SIG_PNG_IX =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAYAAABWKLW/AAAAF0lEQVR42mNkYGBg+M+ABYwMjIyMUA4ADQkBAW7H+q8AAAAASUVORK5CYII=";

const BASE_IDENTITY: AppConfig = {
  ...APP_CONFIG,
  schoolName: "SMP ALKARIM RASYID",
  address: "Jl. Raya Solok No. 1",
  principalName: "H. Abdullah, M.Pd.",
  principalNipNiy: "202001001",
  pimpinanPondokTitle: "Pimpinan Pondok",
  pimpinanPondokName: "Ustadz Ahmad, Lc."
};

function makeStudent(id: string, name: string, classId: string, className: string): Student {
  return {
    id,
    name,
    nis: `2026${id}`,
    nisn: `0099${id}`,
    classId,
    className,
    gender: "L",
    status: "Aktif"
  } as Student;
}

function makeBasePayload(params: {
  student: Student;
  classId: string;
  className: string;
  gradeLevel: string;
  homeroomTeacherName: string;
  homeroomTeacherNiy?: string;
  printConfig: ERaporSettingsConfig;
  identity?: AppConfig | null;
}): ERaporStudentPrintPayload {
  return {
    student: params.student,
    classId: params.classId,
    className: params.className,
    gradeLevel: params.gradeLevel,
    homeroomTeacherName: params.homeroomTeacherName,
    homeroomTeacherNiy: params.homeroomTeacherNiy,
    identity: params.identity !== undefined ? params.identity : BASE_IDENTITY,
    academicYear: "2026/2027",
    semester: "Ganjil",
    umumSubjects: [
      {
        subjectId: "mat",
        subjectName: "Matematika",
        group: "A",
        finalScore: 88,
        description: "Mampu memahami materi aljabar dengan sangat baik."
      }
    ],
    pondokSubjects: [
      {
        subjectId: "fiqih",
        subjectName: "Fiqih Ibadah",
        finalScore: 90,
        ketercapaian: "Memahami tata cara thaharah dan shalat dengan baik."
      }
    ],
    extracurriculars: [],
    homeroomNote: {
      studentId: params.student.id || "",
      studentName: params.student.name,
      classId: params.classId,
      academicYearId: "ay-1",
      semesterId: "sem-1",
      note: "Tetap semangat belajar."
    },
    musrifDevelopment: {
      studentId: params.student.id || "",
      studentName: params.student.name,
      classId: params.classId,
      academicYearId: "ay-1",
      semesterId: "sem-1",
      quranProgress: {
        tahfidzAchievement: "Juz 30",
        tilawahLevel: "Tartil",
        description: "Setoran terjaga."
      },
      dailyWorship: { description: "Shalat berjamaah tertib." },
      characterAndAttitude: { description: "Sopan dan disiplin." },
      completenessStatus: "LENGKAP",
      filledAspectCount: 3
    },
    verification: null,
    printConfig: params.printConfig
  };
}

function extractReadableTextFromPdf(arrayBuffer: ArrayBuffer): string {
  const buf = Buffer.from(arrayBuffer);
  const rawLatin = buf.toString("latin1");
  const chunks: string[] = [rawLatin];

  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(rawLatin)) !== null) {
    const startOffset = match.index + match[0].indexOf(match[1]);
    const endOffset = startOffset + match[1].length;
    const rawSlice = buf.subarray(startOffset, endOffset);
    try {
      const inflated = zlib.inflateSync(rawSlice).toString("latin1");
      chunks.push(inflated);
    } catch {
      // Non-deflate or image XObject stream
    }
  }
  return chunks.join("\n");
}

test("1. Tanggal Rapor Umum dan Pondok independen & tidak memakai tanggal komputer otomatis", () => {
  assert.equal(formatIndonesianReportDate("2026-12-19"), "19 Desember 2026");
  assert.equal(formatIndonesianReportDate("2026-06-21"), "21 Juni 2026");
  assert.equal(formatIndonesianReportDate(""), "");
  assert.equal(formatIndonesianReportDate(undefined), "");
  assert.equal(formatIndonesianReportDate(null), "");

  const cfg: ERaporSettingsConfig = {
    ...DEFAULT_RAPOR_SETTINGS,
    generalReportDate: "2026-12-18",
    pesantrenReportDate: "2026-12-22"
  };

  assert.equal(
    resolveReportDateString({ reportType: "UMUM", printConfig: cfg }),
    "18 Desember 2026"
  );
  assert.equal(
    resolveReportDateString({ reportType: "PONDOK", printConfig: cfg }),
    "22 Desember 2026"
  );

  // Mengubah tanggal umum tidak mengubah tanggal pondok dan sebaliknya
  const onlyPondok: ERaporSettingsConfig = {
    ...cfg,
    generalReportDate: ""
  };
  assert.equal(resolveReportDateString({ reportType: "UMUM", printConfig: onlyPondok }), "");
  assert.equal(
    resolveReportDateString({ reportType: "PONDOK", printConfig: onlyPondok }),
    "22 Desember 2026"
  );

  // Ketika kedua tanggal kosong, tidak boleh menghasilkan tanggal komputer hari ini
  const emptyDates: ERaporSettingsConfig = {
    ...DEFAULT_RAPOR_SETTINGS,
    generalReportDate: "",
    pesantrenReportDate: ""
  };
  const todayFormatted = new Date().toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric"
  });
  const modelUmum = resolveERaporSheetModel(
    makeBasePayload({
      student: makeStudent("1", "Santri A", "cls-7", "VII"),
      classId: "cls-7",
      className: "VII",
      gradeLevel: "VII",
      homeroomTeacherName: "Ustadz Tujuh",
      printConfig: emptyDates
    }),
    "UMUM"
  );
  const modelPondok = resolveERaporSheetModel(
    makeBasePayload({
      student: makeStudent("1", "Santri A", "cls-7", "VII"),
      classId: "cls-7",
      className: "VII",
      gradeLevel: "VII",
      homeroomTeacherName: "Ustadz Tujuh",
      printConfig: emptyDates
    }),
    "PONDOK"
  );

  assert.equal(modelUmum?.printDate, "");
  assert.equal(modelPondok?.printDate, "");
  assert.notEqual(modelUmum?.printDate, todayFormatted);
  assert.notEqual(modelPondok?.printDate, todayFormatted);
});

test("2. Tanggal Rapor Umum & Pondok tampil sesuai jenis rapor di HTML & PDF dan aman bila kosong", async () => {
  const cfg: ERaporSettingsConfig = {
    ...DEFAULT_RAPOR_SETTINGS,
    generalReportDate: "2026-12-18",
    pesantrenReportDate: "2026-12-25"
  };

  const payload = makeBasePayload({
    student: makeStudent("10", "Fulan", "cls-7", "VII A"),
    classId: "cls-7",
    className: "VII A",
    gradeLevel: "VII",
    homeroomTeacherName: "Ustadzah Aisyah",
    printConfig: cfg,
    identity: {
      ...BASE_IDENTITY,
      regency: "Kabupaten Pesawaran"
    }
  });

  const htmlUmum = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, { ...payload, reportType: "UMUM" })
  );
  const htmlPondok = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, { ...payload, reportType: "PONDOK" })
  );

  assert.ok(htmlUmum.includes("Kabupaten Pesawaran, 18 Desember 2026"));
  assert.ok(!htmlUmum.includes("Solok, 18 Desember 2026"));
  assert.ok(!htmlUmum.includes("25 Desember 2026"));
  assert.ok(htmlPondok.includes("Kabupaten Pesawaran, 25 Desember 2026"));
  assert.ok(!htmlPondok.includes("Solok, 25 Desember 2026"));
  assert.ok(!htmlPondok.includes("18 Desember 2026"));

  const pdfUmum = await buildRaporPdfDocument({
    reports: [payload],
    reportType: "UMUM",
    scope: "SINGLE",
    className: "VII A",
    semester: "Ganjil",
    academicYear: "2026/2027"
  });
  const pdfPondok = await buildRaporPdfDocument({
    reports: [payload],
    reportType: "PONDOK",
    scope: "SINGLE",
    className: "VII A",
    semester: "Ganjil",
    academicYear: "2026/2027"
  });

  const umumText = extractReadableTextFromPdf(pdfUmum.arrayBuffer);
  const pondokText = extractReadableTextFromPdf(pdfPondok.arrayBuffer);
  assert.ok(umumText.includes("Kabupaten Pesawaran, 18 Desember 2026"));
  assert.ok(!umumText.includes("Solok, 18 Desember 2026"));
  assert.ok(!umumText.includes("25 Desember 2026"));
  assert.ok(pondokText.includes("Kabupaten Pesawaran, 25 Desember 2026"));
  assert.ok(!pondokText.includes("Solok, 25 Desember 2026"));
  assert.ok(!pondokText.includes("18 Desember 2026"));

  // Kosong tanggal & kosong kabupaten -> tidak gagal cetak/ekspor dan tidak memunculkan "Solok,"
  const emptyPayload = makeBasePayload({
    student: makeStudent("10", "Fulan", "cls-7", "VII A"),
    classId: "cls-7",
    className: "VII A",
    gradeLevel: "VII",
    homeroomTeacherName: "Ustadzah Aisyah",
    printConfig: { ...DEFAULT_RAPOR_SETTINGS, generalReportDate: "", pesantrenReportDate: "" },
    identity: {
      ...BASE_IDENTITY,
      address: "Jl. Raya Pesawaran No. 1",
      regency: ""
    }
  });
  const htmlEmptyUmum = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, { ...emptyPayload, reportType: "UMUM" })
  );
  const htmlEmptyPondok = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, { ...emptyPayload, reportType: "PONDOK" })
  );
  assert.ok(!htmlEmptyUmum.includes("Solok"));
  assert.ok(!htmlEmptyPondok.includes("Solok"));
  assert.ok(!htmlEmptyUmum.includes("undefined"));
  assert.ok(!htmlEmptyUmum.includes("null"));
  assert.ok(!htmlEmptyPondok.includes("undefined"));
  assert.ok(!htmlEmptyPondok.includes("null"));

  const pdfEmptyUmum = await buildRaporPdfDocument({
    reports: [emptyPayload],
    reportType: "UMUM",
    scope: "SINGLE",
    className: "VII A",
    semester: "Ganjil",
    academicYear: "2026/2027"
  });
  const pdfEmptyText = extractReadableTextFromPdf(pdfEmptyUmum.arrayBuffer);
  assert.ok(pdfEmptyText.startsWith("%PDF-"));
  assert.ok(!pdfEmptyText.includes("Solok"));
});

test("3. Validasi ukuran & tipe file tanda tangan (PNG/JPG/JPEG <= 2MB)", () => {
  assert.equal(validateSignatureImageFile({ type: "image/png", name: "ttd.png", size: 10240 }).valid, true);
  assert.equal(validateSignatureImageFile({ type: "image/jpeg", name: "ttd.jpg", size: 50000 }).valid, true);
  assert.equal(validateSignatureImageFile({ type: "", name: "ttd.JPEG", size: 12000 }).valid, true);

  const badType = validateSignatureImageFile({ type: "application/pdf", name: "ttd.pdf", size: 10240 });
  assert.equal(badType.valid, false);
  assert.ok(badType.error?.includes("PNG, JPG, atau JPEG"));

  const svgType = validateSignatureImageFile({ type: "image/svg+xml", name: "ttd.svg", size: 10240 });
  assert.equal(svgType.valid, false);

  const tooBig = validateSignatureImageFile({
    type: "image/png",
    name: "ttd.png",
    size: MAX_RAPOR_SIGNATURE_FILE_BYTES + 1
  });
  assert.equal(tooBig.valid, false);
  assert.ok(tooBig.error?.includes("2MB"));

  const emptyFile = validateSignatureImageFile({ type: "image/png", name: "ttd.png", size: 0 });
  assert.equal(emptyFile.valid, false);
});

test("4. Isolasi ketat tanda tangan & NIY wali kelas VII, VIII, dan IX di HTML dan PDF", async () => {
  const cfg: ERaporSettingsConfig = {
    ...DEFAULT_RAPOR_SETTINGS,
    generalReportDate: "2026-12-20",
    headmasterNipNiy: "NIY. 19800101",
    homeroomPrintSettings: {
      "cls-7": {
        classId: "cls-7",
        className: "VII",
        gradeLevel: "VII",
        homeroomTeacherName: "Ustadz Wali VII",
        niy: "700001",
        signatureUrl: SIG_PNG_VII
      },
      "cls-8": {
        classId: "cls-8",
        className: "VIII",
        gradeLevel: "VIII",
        homeroomTeacherName: "Ustadz Wali VIII",
        niy: "800002",
        signatureUrl: SIG_PNG_VIII
      },
      "cls-9": {
        classId: "cls-9",
        className: "IX",
        gradeLevel: "IX",
        homeroomTeacherName: "Ustadz Wali IX",
        niy: "900003",
        signatureUrl: SIG_PNG_IX
      }
    }
  };

  // Resolver strictly scopes by classId
  const res7 = resolveHomeroomSignatoryForClass({
    classId: "cls-7",
    printConfig: cfg,
    homeroomTeacherName: "Ustadz Wali VII"
  });
  const res8 = resolveHomeroomSignatoryForClass({
    classId: "cls-8",
    printConfig: cfg,
    homeroomTeacherName: "Ustadz Wali VIII"
  });
  const res9 = resolveHomeroomSignatoryForClass({
    classId: "cls-9",
    printConfig: cfg,
    homeroomTeacherName: "Ustadz Wali IX"
  });
  const resOther = resolveHomeroomSignatoryForClass({
    classId: "cls-unknown",
    printConfig: cfg,
    homeroomTeacherName: "Wali Lain"
  });

  assert.equal(res7.homeroomSignatureUrl, SIG_PNG_VII);
  assert.equal(res7.homeroomNipNiy, "NIY. 700001");
  assert.equal(res8.homeroomSignatureUrl, SIG_PNG_VIII);
  assert.equal(res8.homeroomNipNiy, "NIY. 800002");
  assert.equal(res9.homeroomSignatureUrl, SIG_PNG_IX);
  assert.equal(res9.homeroomNipNiy, "NIY. 900003");
  assert.equal(resOther.homeroomSignatureUrl, "");
  assert.equal(resOther.homeroomNipNiy, "");

  // HTML render isolation check across VII, VIII, IX
  const p7 = makeBasePayload({
    student: makeStudent("7", "Santri VII", "cls-7", "VII"),
    classId: "cls-7",
    className: "VII",
    gradeLevel: "VII",
    homeroomTeacherName: "Ustadz Wali VII",
    printConfig: cfg
  });
  const p8 = makeBasePayload({
    student: makeStudent("8", "Santri VIII", "cls-8", "VIII"),
    classId: "cls-8",
    className: "VIII",
    gradeLevel: "VIII",
    homeroomTeacherName: "Ustadz Wali VIII",
    printConfig: cfg
  });
  const p9 = makeBasePayload({
    student: makeStudent("9", "Santri IX", "cls-9", "IX"),
    classId: "cls-9",
    className: "IX",
    gradeLevel: "IX",
    homeroomTeacherName: "Ustadz Wali IX",
    printConfig: cfg
  });

  const html7 = renderToStaticMarkup(React.createElement(ERaporReportSheet, { ...p7, reportType: "UMUM" }));
  const html8 = renderToStaticMarkup(React.createElement(ERaporReportSheet, { ...p8, reportType: "UMUM" }));
  const html9 = renderToStaticMarkup(React.createElement(ERaporReportSheet, { ...p9, reportType: "UMUM" }));

  assert.ok(html7.includes(SIG_PNG_VII));
  assert.ok(html7.includes("NIY. 700001"));
  assert.ok(!html7.includes(SIG_PNG_VIII) && !html7.includes(SIG_PNG_IX));
  assert.ok(!html7.includes("800002") && !html7.includes("900003"));

  assert.ok(html8.includes(SIG_PNG_VIII));
  assert.ok(html8.includes("NIY. 800002"));
  assert.ok(!html8.includes(SIG_PNG_VII) && !html8.includes(SIG_PNG_IX));
  assert.ok(!html8.includes("700001") && !html8.includes("900003"));

  assert.ok(html9.includes(SIG_PNG_IX));
  assert.ok(html9.includes("NIY. 900003"));
  assert.ok(!html9.includes(SIG_PNG_VII) && !html9.includes(SIG_PNG_VIII));
  assert.ok(!html9.includes("700001") && !html9.includes("800002"));

  // PDF generation embeds the exact class signature image and NIY without leaking other classes
  const pdf7 = await buildRaporPdfDocument({
    reports: [p7],
    reportType: "UMUM",
    scope: "SINGLE",
    className: "VII",
    semester: "Ganjil",
    academicYear: "2026/2027"
  });
  const text7 = extractReadableTextFromPdf(pdf7.arrayBuffer);
  assert.ok(text7.includes("NIY. 700001"));
  assert.ok(!text7.includes("800002"));
  assert.ok(!text7.includes("900003"));
  assert.ok(text7.includes("/Subtype /Image"), "PDF embeds homeroom signature image XObject");
});

test("5. NIY opsional (Wali Kelas, Kepala Sekolah, Pimpinan Pondok) tidak wajib & bebas undefined/null", async () => {
  assert.equal(formatRaporNipNiy(undefined), "");
  assert.equal(formatRaporNipNiy(null), "");
  assert.equal(formatRaporNipNiy(""), "");
  assert.equal(formatRaporNipNiy("   "), "");
  assert.equal(formatRaporNipNiy("-"), "");
  assert.equal(formatRaporNipNiy("NIY. -"), "");
  assert.equal(formatRaporNipNiy("123456"), "NIY. 123456");
  assert.equal(formatRaporNipNiy("NIY. 123456"), "NIY. 123456");
  assert.equal(formatRaporNipNiy("NIP. 198501012010011001"), "NIP. 198501012010011001");

  // Explicitly empty NIYs across all 3 officials + no signature images
  const emptyNiyCfg: ERaporSettingsConfig = {
    ...DEFAULT_RAPOR_SETTINGS,
    generalReportDate: "2026-12-20",
    pesantrenReportDate: "2026-12-20",
    headmasterName: "H. Abdullah, M.Pd.",
    headmasterNipNiy: "",
    headmasterSignatureUrl: "",
    pimpinanPondokName: "Ustadz Ahmad, Lc.",
    pimpinanPondokNipNiy: "",
    pimpinanPondokSignatureUrl: "",
    homeroomPrintSettings: {
      "cls-8": {
        classId: "cls-8",
        className: "VIII",
        gradeLevel: "VIII",
        homeroomTeacherName: "Ustadzah Fatimah",
        niy: "",
        signatureUrl: ""
      }
    }
  };

  // Even when master teacher & school identity hold legacy NIP/NIY, explicit empty setting stays empty
  const payload = makeBasePayload({
    student: makeStudent("20", "Zaid", "cls-8", "VIII"),
    classId: "cls-8",
    className: "VIII",
    gradeLevel: "VIII",
    homeroomTeacherName: "Ustadzah Fatimah",
    homeroomTeacherNiy: "MASTER-999",
    printConfig: emptyNiyCfg,
    identity: {
      ...BASE_IDENTITY,
      principalNipNiy: "LEGACY-KEPSEK-111",
      pimpinanPondokNipNiy: "LEGACY-PIMPINAN-222"
    }
  });

  const htmlUmum = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, { ...payload, reportType: "UMUM" })
  );
  const htmlPondok = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, { ...payload, reportType: "PONDOK" })
  );

  for (const html of [htmlUmum, htmlPondok]) {
    assert.ok(!html.includes("undefined"));
    assert.ok(!html.includes("null"));
    assert.ok(!html.includes("NIY. -"));
    assert.ok(!html.includes("MASTER-999"));
    assert.ok(!html.includes("LEGACY-KEPSEK-111"));
    assert.ok(!html.includes("LEGACY-PIMPINAN-222"));
  }

  const pdfUmum = await buildRaporPdfDocument({
    reports: [payload],
    reportType: "UMUM",
    scope: "SINGLE",
    className: "VIII",
    semester: "Ganjil",
    academicYear: "2026/2027"
  });
  const pdfPondok = await buildRaporPdfDocument({
    reports: [payload],
    reportType: "PONDOK",
    scope: "SINGLE",
    className: "VIII",
    semester: "Ganjil",
    academicYear: "2026/2027"
  });

  for (const res of [pdfUmum, pdfPondok]) {
    const txt = extractReadableTextFromPdf(res.arrayBuffer);
    assert.ok(txt.startsWith("%PDF-"));
    assert.ok(!txt.includes("NIY. -"));
    assert.ok(!txt.includes("undefined"));
  }

  // Fallback to master teacher NIY when homeroomPrintSettings has not overridden NIY (niy === undefined)
  const fallbackSignatory = resolveHomeroomSignatoryForClass({
    classId: "cls-9",
    printConfig: emptyNiyCfg,
    homeroomTeacherName: "Ustadz Ali",
    homeroomTeacherNiy: "MASTER-999"
  });
  assert.equal(fallbackSignatory.homeroomNipNiy, "NIY. MASTER-999");

  // Filled Kepsek + Pimpinan Pondok NIY renders properly on Pondok & Umum
  const filledNiyCfg: ERaporSettingsConfig = {
    ...emptyNiyCfg,
    headmasterNipNiy: "19770505",
    pimpinanPondokNipNiy: "NIY. 19690101"
  };
  const pondokFilledHtml = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, {
      ...makeBasePayload({
        student: makeStudent("21", "Umar", "cls-8", "VIII"),
        classId: "cls-8",
        className: "VIII",
        gradeLevel: "VIII",
        homeroomTeacherName: "Ustadzah Fatimah",
        printConfig: filledNiyCfg
      }),
      reportType: "PONDOK"
    })
  );
  assert.ok(pondokFilledHtml.includes("NIY. 19770505"));
  assert.ok(pondokFilledHtml.includes("NIY. 19690101"));
  assert.ok(!pondokFilledHtml.includes("NIY. NIY."));
});

test("6. Kompatibilitas mundur dengan data pengaturan lama tanpa field baru", async () => {
  const legacyCfg: ERaporSettingsConfig = {
    tpWeight: 60,
    utsWeight: 20,
    sasWeight: 20,
    isOpen: true,
    generalReport: { paperSize: "A4", orientation: "portrait" },
    pesantrenReport: { paperSize: "A4", orientation: "portrait" },
    headmasterName: "H. Abdullah, M.Pd."
  };

  const payload: ERaporStudentPrintPayload = {
    student: makeStudent("30", "Bilal", "cls-legacy", "IX A"),
    className: "IX A",
    homeroomTeacherName: "Ustadz Hasan",
    identity: BASE_IDENTITY,
    academicYear: "2026/2027",
    semester: "Genap",
    umumSubjects: [],
    pondokSubjects: [],
    verification: null,
    printDate: "20 Juni 2026",
    printConfig: legacyCfg
  };

  const modelUmum = resolveERaporSheetModel(payload, "UMUM");
  assert.equal(modelUmum?.printDate, "20 Juni 2026");
  assert.equal(modelUmum?.headmasterNipNiy, "NIY. 202001001");
  assert.equal(modelUmum?.homeroomSignatureUrl, "");
  assert.equal(modelUmum?.homeroomNipNiy, "");

  const pdfRes = await buildRaporPdfDocument({
    reports: [payload],
    reportType: "UMUM",
    scope: "SINGLE",
    className: "IX A",
    semester: "Genap",
    academicYear: "2026/2027"
  });
  assert.equal(pdfRes.renderedCount, 1);
  assert.equal(pdfRes.failedStudents.length, 0);
});

test("7. Keterhubungan komponen UI Pengaturan Cetak Rapor, Pratinjau Modal, dan Service tanpa ubah Firestore Rules", () => {
  const panelSource = fs.readFileSync(
    path.resolve("src/components/ERaporPrintSettingsPanel.tsx"),
    "utf8"
  );
  assert.ok(panelSource.includes("generalReportDate"));
  assert.ok(panelSource.includes("pesantrenReportDate"));
  assert.ok(panelSource.includes("headmasterNipNiy"));
  assert.ok(panelSource.includes("pimpinanPondokNipNiy"));
  assert.ok(panelSource.includes("homeroomPrintSettings"));
  assert.ok(panelSource.includes('type="date"'));
  assert.ok(panelSource.includes('accept="image/png, image/jpeg, image/jpg"'));
  assert.ok(panelSource.includes("validateSignatureImageFile"));
  assert.ok(panelSource.includes('GRADE_LEVEL_ORDER: ValidGradeLevel[] = ["VII", "VIII", "IX"]'));

  const modalSource = fs.readFileSync(
    path.resolve("src/components/ERaporPrintPreviewModal.tsx"),
    "utf8"
  );
  assert.ok(modalSource.includes("classId={entry.classId}"));
  assert.ok(modalSource.includes("homeroomTeacherNiy={entry.homeroomTeacherNiy}"));

  const serviceSource = fs.readFileSync(
    path.resolve("src/services/eRapor.service.ts"),
    "utf8"
  );
  assert.ok(serviceSource.includes("generalReportDate"));
  assert.ok(serviceSource.includes("pesantrenReportDate"));
  assert.ok(serviceSource.includes("headmasterNipNiy"));
  assert.ok(serviceSource.includes("homeroomPrintSettings"));
  assert.ok(serviceSource.includes("homeroomTeacherNiy"));
});

test("8. Integrasi Nama Kabupaten/Kota pada Rapor Umum & Rapor Pondok tanpa teks hardcoded Solok", async () => {
  // Helper tempat & format tanggal
  assert.equal(resolveReportPlaceName({ regency: "  Kota Padang  " }), "Kota Padang");
  assert.equal(resolveReportPlaceName({ regency: "" }), "");
  assert.equal(resolveReportPlaceName({ regency: "   " }), "");
  assert.equal(resolveReportPlaceName({ regency: "-" }), "");
  assert.equal(resolveReportPlaceName({ regency: "undefined" }), "");
  assert.equal(resolveReportPlaceName(null), "");

  assert.equal(
    formatReportPlaceAndDate("Kota Padang", "20 Desember 2026"),
    "Kota Padang, 20 Desember 2026"
  );
  assert.equal(formatReportPlaceAndDate("", "20 Desember 2026"), "20 Desember 2026");
  assert.equal(formatReportPlaceAndDate("Kota Padang", ""), "Kota Padang,");
  assert.equal(formatReportPlaceAndDate("", ""), "");

  const cfg: ERaporSettingsConfig = {
    ...DEFAULT_RAPOR_SETTINGS,
    generalReportDate: "2026-12-19",
    pesantrenReportDate: "2026-12-23"
  };

  // Saat Admin mengubah nama kabupaten/kota menjadi "Kota Bukittinggi", HTML & PDF langsung mengikuti
  const bukittinggiPayload = makeBasePayload({
    student: makeStudent("50", "Hasan", "cls-7", "VII B"),
    classId: "cls-7",
    className: "VII B",
    gradeLevel: "VII",
    homeroomTeacherName: "Ustadz Ridwan",
    printConfig: cfg,
    identity: {
      ...BASE_IDENTITY,
      address: "Jl. Pendidikan No. 8",
      regency: "Kota Bukittinggi"
    }
  });

  const htmlUmum = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, { ...bukittinggiPayload, reportType: "UMUM" })
  );
  const htmlPondok = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, { ...bukittinggiPayload, reportType: "PONDOK" })
  );
  assert.ok(htmlUmum.includes("Kota Bukittinggi, 19 Desember 2026"));
  assert.ok(!htmlUmum.includes("Solok"));
  assert.ok(htmlPondok.includes("Kota Bukittinggi, 23 Desember 2026"));
  assert.ok(!htmlPondok.includes("Solok"));

  const pdfUmum = await buildRaporPdfDocument({
    reports: [bukittinggiPayload],
    reportType: "UMUM",
    scope: "SINGLE",
    className: "VII B",
    semester: "Ganjil",
    academicYear: "2026/2027"
  });
  const pdfPondok = await buildRaporPdfDocument({
    reports: [bukittinggiPayload],
    reportType: "PONDOK",
    scope: "SINGLE",
    className: "VII B",
    semester: "Ganjil",
    academicYear: "2026/2027"
  });
  const pdfUmumText = extractReadableTextFromPdf(pdfUmum.arrayBuffer);
  const pdfPondokText = extractReadableTextFromPdf(pdfPondok.arrayBuffer);
  assert.ok(pdfUmumText.includes("Kota Bukittinggi, 19 Desember 2026"));
  assert.ok(!pdfUmumText.includes("Solok"));
  assert.ok(pdfPondokText.includes("Kota Bukittinggi, 23 Desember 2026"));
  assert.ok(!pdfPondokText.includes("Solok"));

  // Saat kabupaten kosong tetapi tanggal terisi, hanya menampilkan tanggal tanpa memunculkan "Solok"
  const noPlacePayload = makeBasePayload({
    student: makeStudent("51", "Husein", "cls-7", "VII B"),
    classId: "cls-7",
    className: "VII B",
    gradeLevel: "VII",
    homeroomTeacherName: "Ustadz Ridwan",
    printConfig: cfg,
    identity: {
      ...BASE_IDENTITY,
      address: "Jl. Pendidikan No. 8",
      regency: ""
    }
  });
  const htmlNoPlaceUmum = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, { ...noPlacePayload, reportType: "UMUM" })
  );
  const htmlNoPlacePondok = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, { ...noPlacePayload, reportType: "PONDOK" })
  );
  assert.ok(htmlNoPlaceUmum.includes(">19 Desember 2026<"));
  assert.ok(!htmlNoPlaceUmum.includes("Solok"));
  assert.ok(htmlNoPlacePondok.includes(">23 Desember 2026<"));
  assert.ok(!htmlNoPlacePondok.includes("Solok"));

  // Pastikan komponen cetak & PDF tidak lagi mengandung teks hardcoded "Solok"
  const printableSource = fs.readFileSync(
    path.resolve("src/components/ERaporPrintable.tsx"),
    "utf8"
  );
  const pdfGenSource = fs.readFileSync(
    path.resolve("src/utils/raporPdfGenerator.ts"),
    "utf8"
  );
  assert.ok(!printableSource.includes("Solok"), "ERaporPrintable.tsx must not hardcode Solok");
  assert.ok(!pdfGenSource.includes("Solok"), "raporPdfGenerator.ts must not hardcode Solok");

  // Pastikan partial updateIdentity tidak menimpa field regency dengan APP_CONFIG
  const identitySvcSource = fs.readFileSync(
    path.resolve("src/services/schoolIdentity.service.ts"),
    "utf8"
  );
  assert.ok(identitySvcSource.includes("snap.exists()"));
});
