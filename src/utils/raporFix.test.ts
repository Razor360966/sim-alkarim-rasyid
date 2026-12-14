import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  classifyScoreByKkm,
  doesDescriptionContradictCategory,
  generateCompetencyDescription,
  isCorruptedOrLegacyReportDescription,
  looksLikeTechnicalIdentifier,
  resolveEffectiveKkm,
  resolvePondokKetercapaianDescription,
  resolveReportCompetencyDescription,
  sanitizeSubjectDisplayName
} from "./raporDescriptionHelper";
import {
  applySubjectOrder,
  mergeActiveSubjectsForOrdering,
  moveSubjectInList
} from "./subjectOrderHelper";
import { ERaporPrintable } from "../components/ERaporPrintable";
import { APP_CONFIG } from "../config/appConfig";
import { Student } from "../types";
import { ERaporSettingsConfig } from "../types/eRapor.types";

// ============================================================================
// 1. REDAKSIONAL CAPAIAN KOMPETENSI BERBASIS KKM & ANTI-ID LEAK
// ============================================================================

test("KKM classification distinguishes < KKM, == KKM, > KKM, empty score, and empty KKM accurately", () => {
  assert.equal(classifyScoreByKkm(74, 75), "PERLU_PENINGKATAN");
  assert.equal(classifyScoreByKkm(75, 75), "BAIK");
  assert.equal(classifyScoreByKkm(76, 75), "SANGAT_BAIK");
  assert.equal(classifyScoreByKkm(69, 70), "PERLU_PENINGKATAN");
  assert.equal(classifyScoreByKkm(70, 70), "BAIK");
  assert.equal(classifyScoreByKkm(71, 70), "SANGAT_BAIK");
  assert.equal(classifyScoreByKkm(null, 75), "BELUM_DINILAI");
  assert.equal(classifyScoreByKkm(85, null), "KKM_TIDAK_TERSEDIA");
  assert.equal(resolveEffectiveKkm(undefined), null);
  assert.equal(resolveEffectiveKkm(""), null);
  assert.equal(resolveEffectiveKkm(78), 78);
});

test("Generates exact formal Indonesian competency description for < KKM, == KKM, and > KKM without TPs", () => {
  const below = generateCompetencyDescription({
    subjectId: "9gX7bK2mLpQ4wR8vT1yZ",
    subjectName: "Koding dan Kecerdasan Artifisial",
    finalScore: 72,
    kkm: 75,
    tpScores: []
  });
  assert.equal(
    below,
    "Perlu meningkatkan pemahaman dan penguasaan kompetensi pada pembelajaran Koding dan Kecerdasan Artifisial."
  );
  assert.ok(!/sangat baik/i.test(below));

  const equal = generateCompetencyDescription({
    subjectId: "subj_mat_01",
    subjectName: "Matematika",
    finalScore: 75,
    kkm: 75,
    tpScores: []
  });
  assert.equal(
    equal,
    "Telah menunjukkan pemahaman yang baik dalam pembelajaran Matematika."
  );
  assert.ok(!/sangat baik/i.test(equal));

  const above = generateCompetencyDescription({
    subjectId: "subj_ipa_01",
    subjectName: "Ilmu Pengetahuan Alam",
    finalScore: 88,
    kkm: 75,
    tpScores: []
  });
  assert.equal(
    above,
    "Menunjukkan penguasaan kompetensi yang sangat baik dalam pembelajaran Ilmu Pengetahuan Alam."
  );
});

test("Handles missing KKM safely without fabricating misleading competency predicate", () => {
  const missingKkmDesc = generateCompetencyDescription({
    subjectId: "subj_koding",
    subjectName: "Informatika",
    finalScore: 72,
    kkm: null,
    tpScores: []
  });
  assert.ok(missingKkmDesc.includes("KKM belum tersedia"));
  assert.ok(!/sangat baik/i.test(missingKkmDesc));
  assert.ok(!/perlu meningkatkan/i.test(missingKkmDesc));
});

test("Integrates valid subject-owned TP descriptions cleanly and filters out cross-subject TPs & IDs", () => {
  const desc = generateCompetencyDescription({
    subjectId: "subj_bindo_123",
    subjectName: "Bahasa Indonesia",
    finalScore: 90,
    kkm: 75,
    validTpIds: ["tp_real_1", "tp_real_2", "tp_real_3"],
    tpScores: [
      { tpId: "tp_real_1", tpCode: "TP 1", tpTitle: "Menyusun teks laporan hasil observasi", score: 92 },
      { tpId: "tp_real_2", tpCode: "TP 2", tpTitle: "Menyusun teks laporan hasil observasi", score: 88 }, // duplicate
      { tpId: "tp_real_3", tpCode: "TP 3", tpTitle: "Memahami struktur teks deskripsi", score: 90 },
      { tpId: "tp_other_subject", tpCode: "TP 9", tpTitle: "Aljabar linear dari mapel Matematika", score: 95 },
      { tpId: "ephemeral_tp_0", tpCode: "TP 4", tpTitle: "Memahami konsep dasar materi Bahasa Indonesia", score: 85 }
    ]
  });

  assert.ok(
    desc.startsWith(
      "Menunjukkan penguasaan kompetensi yang sangat baik dalam pembelajaran Bahasa Indonesia"
    )
  );
  assert.ok(desc.includes("menyusun teks laporan hasil observasi"));
  assert.ok(desc.includes("memahami struktur teks deskripsi"));
  assert.ok(!desc.includes("Aljabar linear"), "Cross-subject TP must never leak");
  assert.ok(!desc.includes("ephemeral_tp_0"));
  assert.ok(!desc.includes("tp_real_1"));
  assert.ok(!desc.includes("Memahami konsep dasar materi"));
});

test("Never leaks Firestore document IDs, subjectIds, UIDs, or raw TP codes into descriptions", () => {
  assert.equal(looksLikeTechnicalIdentifier("9gX7bK2mLpQ4wR8vT1yZ"), true);
  assert.equal(looksLikeTechnicalIdentifier("ephemeral_tp_2"), true);
  assert.equal(looksLikeTechnicalIdentifier("TP 1"), true);
  assert.equal(looksLikeTechnicalIdentifier("Pendidikan Pancasila"), false);
  assert.equal(sanitizeSubjectDisplayName("9gX7bK2mLpQ4wR8vT1yZ", "9gX7bK2mLpQ4wR8vT1yZ"), "mata pelajaran terkait");

  const desc = generateCompetencyDescription({
    subjectId: "H4kL9pQ2xV8nM3rT6wYz",
    subjectName: "H4kL9pQ2xV8nM3rT6wYz",
    finalScore: 84,
    kkm: 75,
    tpScores: [
      { tpId: "abc123XYZ789qweR", tpCode: "TP 1", tpTitle: "abc123XYZ789qweR", score: 84 },
      { tpId: "tp_2", tpCode: "TP 2", tpTitle: "TP 2", score: 84 }
    ]
  });

  assert.ok(!desc.includes("H4kL9pQ2xV8nM3rT6wYz"));
  assert.ok(!desc.includes("abc123XYZ789qweR"));
  assert.ok(!desc.includes("TP 2"));
  assert.equal(
    desc,
    "Menunjukkan penguasaan kompetensi yang sangat baik dalam pembelajaran mata pelajaran ini."
  );
});

test("Repairs legacy, ID-leaking, and KKM-contradictory stored descriptions while keeping consistent custom prose", () => {
  assert.equal(
    isCorruptedOrLegacyReportDescription("Telah mengikuti pembelajaran 9gX7bK2mLpQ4wR8vT1yZ."),
    true
  );
  assert.equal(
    isCorruptedOrLegacyReportDescription("Menunjukkan penguasaan yang SANGAT BAIK dalam materi A."),
    true
  );
  assert.equal(
    doesDescriptionContradictCategory(
      "Siswa sangat baik dalam pembelajaran Koding.",
      "PERLU_PENINGKATAN"
    ),
    true
  );

  // Historical bug regression: score 72 < KKM 75 on KODING with stale "Sangat baik" stored description
  const repairedContradiction = resolveReportCompetencyDescription({
    storedDescription: "Menunjukkan capaian yang sangat baik dalam Koding.",
    subjectId: "subj_koding",
    subjectName: "Koding",
    finalScore: 72,
    kkm: 75,
    tpScores: []
  });
  assert.equal(
    repairedContradiction,
    "Perlu meningkatkan pemahaman dan penguasaan kompetensi pada pembelajaran Koding."
  );
  assert.ok(!/sangat baik/i.test(repairedContradiction));

  const repairedLegacy = resolveReportCompetencyDescription({
    storedDescription: "Telah mengikuti pembelajaran 9gX7bK2mLpQ4wR8vT1yZ.",
    subjectId: "9gX7bK2mLpQ4wR8vT1yZ",
    subjectName: "Informatika",
    finalScore: 78,
    kkm: 75,
    tpScores: []
  });
  assert.equal(
    repairedLegacy,
    "Menunjukkan penguasaan kompetensi yang sangat baik dalam pembelajaran Informatika."
  );

  // Valid, non-contradictory custom teacher note is preserved
  const custom = resolveReportCompetencyDescription({
    storedDescription: "Aktif dalam diskusi kelas dan mampu menyelesaikan proyek desain dengan rapi.",
    subjectId: "subj_seni",
    subjectName: "Seni Budaya",
    finalScore: 89,
    kkm: 75
  });
  assert.equal(
    custom,
    "Aktif dalam diskusi kelas dan mampu menyelesaikan proyek desain dengan rapi."
  );

  // Rapor Pondok ketercapaian is strictly isolated from Rapor Umum KKM rules
  const pondokDesc = resolvePondokKetercapaianDescription({
    storedKetercapaian: "Mampu menghafal dan mempraktikkan kaidah dasar nahwu dengan tertib.",
    subjectId: "subj_nahwu",
    subjectName: "Nahwu Sharaf",
    finalScore: 72
  });
  assert.equal(
    pondokDesc,
    "Mampu menghafal dan mempraktikkan kaidah dasar nahwu dengan tertib."
  );

  // Regression: Kelas 8 Pendidikan Pancasila saved empty first ("Belum ada penilaian."), then scores filled later
  const repairedStaleUnassessedHigh = resolveReportCompetencyDescription({
    storedDescription: "Belum ada penilaian.",
    subjectId: "subj_pancasila_8",
    subjectName: "Pendidikan Pancasila",
    finalScore: 86,
    kkm: 75,
    tpScores: [
      { tpId: "tp_pp_1", tpCode: "TP 1", tpTitle: "Memahami kedudukan dan fungsi Pancasila", score: 88 }
    ]
  });
  assert.ok(!/belum ada penilaian/i.test(repairedStaleUnassessedHigh));
  assert.ok(
    repairedStaleUnassessedHigh.startsWith(
      "Menunjukkan penguasaan kompetensi yang sangat baik dalam pembelajaran Pendidikan Pancasila"
    )
  );
  assert.ok(repairedStaleUnassessedHigh.includes("memahami kedudukan dan fungsi Pancasila"));

  const repairedStaleUnassessedEqual = resolveReportCompetencyDescription({
    storedDescription: "Belum ada penilaian",
    subjectId: "subj_pancasila_8",
    subjectName: "Pendidikan Pancasila",
    finalScore: 75,
    kkm: 75,
    tpScores: []
  });
  assert.equal(
    repairedStaleUnassessedEqual,
    "Telah menunjukkan pemahaman yang baik dalam pembelajaran Pendidikan Pancasila."
  );

  const repairedStaleUnassessedLow = resolveReportCompetencyDescription({
    storedDescription: "Belum ada penilaian.",
    subjectId: "subj_pancasila_8",
    subjectName: "Pendidikan Pancasila",
    finalScore: 70,
    kkm: 75,
    tpScores: []
  });
  assert.equal(
    repairedStaleUnassessedLow,
    "Perlu meningkatkan pemahaman dan penguasaan kompetensi pada pembelajaran Pendidikan Pancasila."
  );

  const repairedStaleMissingKkm = resolveReportCompetencyDescription({
    storedDescription:
      "Capaian kompetensi pada pembelajaran Pendidikan Pancasila belum dapat ditentukan karena KKM belum tersedia.",
    subjectId: "subj_pancasila_8",
    subjectName: "Pendidikan Pancasila",
    finalScore: 84,
    kkm: 75,
    tpScores: []
  });
  assert.equal(
    repairedStaleMissingKkm,
    "Menunjukkan penguasaan kompetensi yang sangat baik dalam pembelajaran Pendidikan Pancasila."
  );

  // Genuinely unassessed student (finalScore === null) still displays "Belum ada penilaian."
  const stillUnassessed = resolveReportCompetencyDescription({
    storedDescription: "Belum ada penilaian.",
    subjectId: "subj_pancasila_8",
    subjectName: "Pendidikan Pancasila",
    finalScore: null,
    kkm: 75,
    tpScores: []
  });
  assert.equal(stillUnassessed, "Belum ada penilaian.");
});

// ============================================================================
// 2. PENGATURAN URUTAN MATA PELAJARAN RAPOR (ADMIN)
// ============================================================================

test("Subject order helper respects Admin custom order, handles new/deleted subjects gracefully, and moves items cleanly", () => {
  const subjects = [
    { subjectId: "s_ipa", subjectName: "IPA", finalScore: 85 },
    { subjectId: "s_pai", subjectName: "PAI", finalScore: 90 },
    { subjectId: "s_mat", subjectName: "Matematika", finalScore: 80 },
    { subjectId: "s_new", subjectName: "Informatika", finalScore: 88 }
  ];

  const ordered = applySubjectOrder(subjects, ["s_pai", "s_deleted_id", "s_mat", "s_ipa"]);
  assert.deepEqual(
    ordered.map((s) => s.subjectId),
    ["s_pai", "s_mat", "s_ipa", "s_new"]
  );

  const merged = mergeActiveSubjectsForOrdering(
    [
      { id: "s_ipa", name: "IPA", group: "A" } as any,
      { id: "s_pai", name: "PAI", group: "A" } as any,
      { id: "s_mat", name: "Matematika", group: "A" } as any
    ],
    ["s_pai", "s_ipa", "s_mat"]
  );
  assert.deepEqual(
    merged.map((s) => s.id),
    ["s_pai", "s_ipa", "s_mat"]
  );

  const movedUp = moveSubjectInList(["s_pai", "s_ipa", "s_mat"], 2, "UP");
  assert.deepEqual(movedUp, ["s_pai", "s_mat", "s_ipa"]);

  const movedDown = moveSubjectInList(movedUp, 0, "DOWN");
  assert.deepEqual(movedDown, ["s_mat", "s_pai", "s_ipa"]);
});

// ============================================================================
// 3. FORMAT CETAK A4 SKALA 100% & INTEGRASI URUTAN MAPEL DI ERaporPrintable
// ============================================================================

test("A4 Print & Subject Order Integration: ERaporPrintable emits 210mm 297mm A4 CSS without negative zoom/transform and respects Admin order", () => {
  const mockStudent: Student = {
    id: "st_1",
    nis: "2026001",
    nisn: "0099887766",
    name: "Ahmad Fauzan",
    classId: "cls_7a",
    className: "VII-A",
    gender: "L",
    status: "Aktif"
  } as Student;

  const mockConfig: ERaporSettingsConfig = {
    tpWeight: 60,
    utsWeight: 20,
    sasWeight: 20,
    isOpen: true,
    generalReport: { paperSize: "A4", orientation: "portrait" },
    pesantrenReport: { paperSize: "A4", orientation: "portrait" },
    subjectOrderUmum: ["s_pai", "s_bindo", "s_mat"],
    subjectOrderPondok: ["p_tahfidz", "p_fiqih"]
  };

  const html = renderToStaticMarkup(
    React.createElement(ERaporPrintable, {
      student: mockStudent,
      className: "VII-A",
      homeroomTeacherName: "Mahfudziah, S.Pd.",
      identity: APP_CONFIG,
      academicYear: "2025/2026",
      semester: "Ganjil",
      generalSubjects: [
        { subjectId: "s_mat", subjectName: "Matematika", group: "A", finalScore: 80, description: "Baik." },
        { subjectId: "s_bindo", subjectName: "Bahasa Indonesia", group: "B", finalScore: 86, description: "Sangat baik." },
        { subjectId: "s_pai", subjectName: "Pendidikan Agama Islam", group: "A", finalScore: 92, description: "Sangat baik." }
      ],
      pondokSubjects: [],
      extracurriculars: [],
      homeroomNote: null,
      musrifDevelopment: null,
      verification: null,
      printConfig: mockConfig,
      forcedReportType: "UMUM"
    })
  );

  assert.ok(html.includes("size: 210mm 297mm;"), "A4 @page size rule must be emitted in W3C-valid CSS syntax");
  assert.ok(html.includes("margin: 10mm 12mm;"), "Safe unclipped A4 margins must be emitted");
  assert.ok(html.includes("rapor-identity-block"), "Identity block must be rendered");
  assert.ok(html.includes("AHMAD FAUZAN") || html.includes("Ahmad Fauzan"));
  assert.ok(html.includes("0099887766"));
  assert.ok(!html.includes("scale(0.8"), "No forced 0.8x manual scaling hack");
  assert.ok(html.includes("transform: none !important;"));
  assert.ok(html.includes("zoom: 1 !important;"));

  // Verify custom subject order rendered in exact Admin sequence (PAI -> Bahasa Indonesia -> Matematika)
  const idxPai = html.indexOf("Pendidikan Agama Islam");
  const idxBindo = html.indexOf("Bahasa Indonesia");
  const idxMat = html.indexOf("Matematika");
  assert.ok(idxPai > 0 && idxBindo > idxPai && idxMat > idxBindo, "Admin subject order must control print row sequence");

  // Verify global index.css isolates print portal cleanly without cropping
  const css = fs.readFileSync(path.resolve("src/index.css"), "utf-8");
  assert.ok(css.includes("#erapor-print-portal-root"));
  assert.ok(css.includes("body.erapor-print-portal-open > #root"));
  assert.ok(css.includes(".rapor-identity-block"));
  assert.ok(css.includes(".erapor-student-sheet + .erapor-student-sheet"));
});
