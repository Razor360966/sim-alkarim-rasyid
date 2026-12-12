import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  classifyScoreByKkm,
  generateCompetencyDescription,
  isCorruptedOrLegacyReportDescription,
  looksLikeTechnicalIdentifier,
  resolveReportCompetencyDescription,
  sanitizeSubjectDisplayName
} from "./raporDescriptionHelper";
import {
  applySubjectOrder,
  filterActiveSubjects,
  mergeActiveSubjectsForOrdering,
  moveSubjectInList,
  resolveSubjectBucket
} from "./subjectOrderHelper";
import { isStrictRaporAdminRole } from "./raporAccess";
import { ERaporPrintable } from "../components/ERaporPrintable";
import { Subject, UserProfile } from "../types";
import { ERaporSettingsConfig } from "../types/eRapor.types";

test("Redaksional: KKM comparison categorizes < KKM, == KKM, > KKM accurately without hardcoded 75", () => {
  assert.equal(classifyScoreByKkm(53, 75), "PERLU_PENINGKATAN");
  assert.equal(classifyScoreByKkm(75, 75), "BAIK");
  assert.equal(classifyScoreByKkm(88, 75), "SANGAT_BAIK");

  // Non-75 custom KKM tests
  assert.equal(classifyScoreByKkm(78, 80), "PERLU_PENINGKATAN");
  assert.equal(classifyScoreByKkm(80, 80), "BAIK");
  assert.equal(classifyScoreByKkm(81, 80), "SANGAT_BAIK");
  assert.equal(classifyScoreByKkm(71, 70), "SANGAT_BAIK");
  assert.equal(classifyScoreByKkm(null, 75), "BELUM_DINILAI");
});

test("Redaksional: matches exact formal Indonesian examples without ALL-CAPS", () => {
  const below = generateCompetencyDescription({
    tpScores: [],
    subjectName: "Pendidikan Pancasila",
    finalScore: 53,
    kkm: 75
  });
  assert.equal(
    below,
    "Ananda perlu meningkatkan pemahaman dan penguasaan kompetensi dalam pembelajaran Pendidikan Pancasila."
  );

  const equal = generateCompetencyDescription({
    tpScores: [],
    subjectName: "Ilmu Pengetahuan Alam",
    finalScore: 75,
    kkm: 75
  });
  assert.equal(
    equal,
    "Ananda telah menunjukkan pemahaman yang baik dalam pembelajaran Ilmu Pengetahuan Alam."
  );

  const above = generateCompetencyDescription({
    tpScores: [],
    subjectName: "Matematika",
    finalScore: 88,
    kkm: 75
  });
  assert.equal(
    above,
    "Ananda menunjukkan penguasaan kompetensi yang sangat baik dalam pembelajaran Matematika."
  );

  assert.equal(/\bSANGAT BAIK\b/.test(above), false);
  assert.equal(/\bBAIK\b/.test(equal), false);
});

test("Redaksional: incorporates valid TP descriptions without unnatural repetition when multiple TPs have identical scores", () => {
  const desc = generateCompetencyDescription({
    tpScores: [
      { tpId: "tp-1", tpCode: "TP 1", tpTitle: "Memahami bilangan bulat dan operasinya", score: 88 },
      { tpId: "tp-2", tpCode: "TP 2", tpTitle: "Menyelesaikan persamaan linear satu variabel", score: 88 },
      { tpId: "tp-3", tpCode: "TP 3", tpTitle: "Memahami bilangan bulat dan operasinya", score: 88 },
      { tpId: "tp-4", tpCode: "TP 4", tpTitle: "Menyajikan data statistik sederhana", score: 88 }
    ],
    subjectName: "Matematika",
    finalScore: 88,
    kkm: 75
  });

  assert.ok(desc.startsWith("Ananda menunjukkan penguasaan kompetensi yang sangat baik dalam pembelajaran Matematika"));
  // Deduplicates identical TP text and limits highlight count cleanly
  const occurrences = desc.match(/memahami bilangan bulat dan operasinya/gi) || [];
  assert.equal(occurrences.length, 1);
  // Does not repeat the predicate phrase multiple times
  const predicateMatches = desc.match(/sangat baik/gi) || [];
  assert.equal(predicateMatches.length, 1);
});

test("Redaksional: skips generic ephemeral placeholder TP titles so sentences stay natural", () => {
  const desc = generateCompetencyDescription({
    tpScores: [
      { tpId: "ephemeral_tp_7_1", tpCode: "TP 1", tpTitle: "Memahami konsep dasar materi Matematika", score: 88 },
      { tpId: "ephemeral_tp_7_2", tpCode: "TP 2", tpTitle: "Menerapkan latihan materi Matematika", score: 88 }
    ],
    subjectName: "Matematika",
    finalScore: 88,
    kkm: 75
  });

  assert.equal(
    desc,
    "Ananda menunjukkan penguasaan kompetensi yang sangat baik dalam pembelajaran Matematika."
  );
});

test("Redaksional: rejects Firestore IDs, UIDs, bare TP codes, and repairs corrupted stored descriptions", () => {
  assert.equal(looksLikeTechnicalIdentifier("aQqmyfclhpJ5tDRp5yem"), true);
  assert.equal(looksLikeTechnicalIdentifier("AmsKCTzMjv8Q0zmUNQfI"), true);
  assert.equal(looksLikeTechnicalIdentifier("TP 1"), true);
  assert.equal(looksLikeTechnicalIdentifier("ephemeral_tp_7_1"), true);
  // Valid Indonesian words must NOT be rejected
  assert.equal(looksLikeTechnicalIdentifier("Pendidikan Pancasila dan Kewarganegaraan"), false);
  assert.equal(looksLikeTechnicalIdentifier("kewarganegaraan"), false);

  assert.equal(sanitizeSubjectDisplayName("aQqmyfclhpJ5tDRp5yem", "aQqmyfclhpJ5tDRp5yem"), "mata pelajaran terkait");
  assert.equal(isCorruptedOrLegacyReportDescription("Telah mengikuti pembelajaran aQqmyfclhpJ5tDRp5yem."), true);
  assert.equal(isCorruptedOrLegacyReportDescription("Telah mengikuti pembelajaran AmsKCTzMjv8Q0zmUNQfI."), true);

  const repaired1 = resolveReportCompetencyDescription({
    storedDescription: "Telah mengikuti pembelajaran aQqmyfclhpJ5tDRp5yem.",
    tpScores: [],
    subjectName: "Pendidikan Pancasila",
    subjectId: "aQqmyfclhpJ5tDRp5yem",
    finalScore: 53,
    kkm: 75
  });
  assert.equal(
    repaired1,
    "Ananda perlu meningkatkan pemahaman dan penguasaan kompetensi dalam pembelajaran Pendidikan Pancasila."
  );
  assert.equal(repaired1.includes("aQqmyfclhpJ5tDRp5yem"), false);

  const repaired2 = resolveReportCompetencyDescription({
    storedDescription: "Telah mengikuti pembelajaran AmsKCTzMjv8Q0zmUNQfI.",
    tpScores: [{ tpId: "AmsKCTzMjv8Q0zmUNQfI", tpCode: "TP 1", tpTitle: "AmsKCTzMjv8Q0zmUNQfI", score: 82 }],
    subjectName: "Bahasa Arab",
    subjectId: "AmsKCTzMjv8Q0zmUNQfI",
    finalScore: 82,
    kkm: 80
  });
  assert.equal(
    repaired2,
    "Ananda menunjukkan penguasaan kompetensi yang sangat baik dalam pembelajaran Bahasa Arab."
  );
  assert.equal(repaired2.includes("AmsKCTzMjv8Q0zmUNQfI"), false);

  // Valid custom teacher description is preserved verbatim
  const custom = resolveReportCompetencyDescription({
    storedDescription: "Ananda mampu menyimak dan menulis teks deskripsi bahasa Inggris dengan runtut.",
    tpScores: [],
    subjectName: "Bahasa Inggris",
    subjectId: "subj-bing",
    finalScore: 85,
    kkm: 75
  });
  assert.equal(custom, "Ananda mampu menyimak dan menulis teks deskripsi bahasa Inggris dengan runtut.");
});

test("Subject Ordering: separates Umum & Pondok, preserves manual order without alphabetical override, handles new & historical subjects", () => {
  const subjects: Subject[] = [
    { id: "s-mtk", code: "MTK", name: "Matematika", subjectType: "UMUM", group: "A", kkm: 75, grades: ["7"], isActive: true, createdAt: "2026-01-01" },
    { id: "s-pai", code: "PAI", name: "Pendidikan Agama Islam", subjectType: "UMUM", group: "A", kkm: 75, grades: ["7"], isActive: true, createdAt: "2026-01-01" },
    { id: "s-bdr", code: "BDR", name: "Bahasa Daerah", subjectType: "UMUM", group: "C", kkm: 75, grades: ["7"], isActive: true, createdAt: "2026-01-01" },
    { id: "s-fiq", code: "FIQ", name: "Fiqih", subjectType: "KEPESANTRENAN", group: "B", kkm: 75, grades: ["7"], isActive: true, createdAt: "2026-01-01" },
    { id: "s-thf", code: "THF", name: "Tahfidz Al-Qur'an", subjectType: "KEPESANTRENAN", group: "B", kkm: 75, grades: ["7"], isActive: true, createdAt: "2026-01-01" },
    { id: "s-old", code: "OLD", name: "Mapel Nonaktif Historis", subjectType: "UMUM", group: "A", kkm: 75, grades: ["7"], isActive: false, createdAt: "2026-01-01" }
  ];

  const active = filterActiveSubjects(subjects);
  assert.equal(active.some((s) => s.id === "s-old"), false);

  const umumOnly = active.filter((s) => resolveSubjectBucket(s) === "UMUM");
  const pondokOnly = active.filter((s) => resolveSubjectBucket(s) === "PONDOK");
  assert.deepEqual(umumOnly.map((s) => s.id), ["s-mtk", "s-pai", "s-bdr"]);
  assert.deepEqual(pondokOnly.map((s) => s.id), ["s-fiq", "s-thf"]);

  // Manual non-alphabetical order configured by Admin (e.g., Bahasa Daerah -> Matematika -> PAI)
  const savedUmumOrder = ["s-bdr", "s-mtk"];
  const mergedAdmin = mergeActiveSubjectsForOrdering(umumOnly, savedUmumOrder);
  // New subject "s-pai" gets safe default position at the end without overriding manual order
  assert.deepEqual(mergedAdmin.map((s) => s.id), ["s-bdr", "s-mtk", "s-pai"]);

  // Report card data includes an inactive historical subject ("s-old") -> stays intact safely
  const reportSubjects = [
    { subjectId: "s-pai", subjectName: "Pendidikan Agama Islam", group: "A", finalScore: 80 },
    { subjectId: "s-old", subjectName: "Mapel Nonaktif Historis", group: "A", finalScore: 78 },
    { subjectId: "s-mtk", subjectName: "Matematika", group: "A", finalScore: 90 },
    { subjectId: "s-bdr", subjectName: "Bahasa Daerah", group: "C", finalScore: 85 }
  ];
  const sortedReport = applySubjectOrder(reportSubjects, savedUmumOrder);
  assert.deepEqual(sortedReport.map((s) => s.subjectId), ["s-bdr", "s-mtk", "s-pai", "s-old"]);

  // Move UP / DOWN works immutably
  assert.deepEqual(moveSubjectInList(["a", "b", "c"], 2, "UP"), ["a", "c", "b"]);
  assert.deepEqual(moveSubjectInList(["a", "b", "c"], 0, "DOWN"), ["b", "a", "c"]);
  assert.deepEqual(moveSubjectInList(["a", "b", "c"], 0, "UP"), ["a", "b", "c"]);
});

test("RBAC: only strict Admin can edit subject ordering", () => {
  const adminUser = { uid: "u1", role: "admin", roles: ["admin"], email: "admin@school.id" } as UserProfile;
  const guruUser = { uid: "u2", role: "guru", roles: ["guru"], email: "guru@school.id" } as UserProfile;
  const wakakurUser = { uid: "u3", role: "wakakur", roles: ["wakakur"], email: "kurikulum@school.id" } as UserProfile;
  const multiRoleSwitchedGuru = { uid: "u4", role: "guru", roles: ["admin", "guru"], displayName: "Multi", createdAt: "2026-01-01", isAdmin: true, email: "multi@school.id" } as UserProfile & { isAdmin?: boolean };

  assert.equal(isStrictRaporAdminRole(adminUser, "admin"), true);
  assert.equal(isStrictRaporAdminRole(guruUser, "guru"), false);
  assert.equal(isStrictRaporAdminRole(wakakurUser, "wakakur"), false);
  assert.equal(isStrictRaporAdminRole(multiRoleSwitchedGuru, "guru"), false);
  assert.equal(isStrictRaporAdminRole(multiRoleSwitchedGuru, "admin"), true);
});

test("A4 Print & Subject Order Integration: ERaporPrintable emits 210mm 297mm A4 CSS without negative zoom/transform and respects Admin order", () => {
  const printConfig: ERaporSettingsConfig = {
    tpWeight: 60,
    utsWeight: 20,
    sasWeight: 20,
    isOpen: true,
    generalReport: { paperSize: "A4", orientation: "portrait" },
    pesantrenReport: { paperSize: "F4", orientation: "portrait" },
    subjectOrderUmum: ["s-bdr", "s-mtk", "s-pai"],
    subjectOrderPondok: ["s-thf", "s-fiq"]
  };

  const html = renderToStaticMarkup(
    React.createElement(ERaporPrintable, {
      student: { id: "st-1", name: "Ahmad", nis: "1001", nisn: "0099112233", classId: "c1", className: "VII-A", gender: "L", status: "Aktif" } as any,
      className: "VII-A",
      homeroomTeacherName: "Ustadzah Aisyah",
      identity: null,
      academicYear: "2026/2027",
      semester: "Ganjil",
      generalSubjects: [
        { subjectId: "s-pai", subjectName: "Pendidikan Agama Islam", group: "A", finalScore: 80, description: "Baik" },
        { subjectId: "s-mtk", subjectName: "Matematika", group: "A", finalScore: 90, description: "Sangat baik" },
        { subjectId: "s-bdr", subjectName: "Bahasa Daerah", group: "C", finalScore: 85, description: "Baik" }
      ],
      pondokSubjects: [
        { subjectId: "s-fiq", subjectName: "Fiqih", finalScore: 82, ketercapaian: "Baik" },
        { subjectId: "s-thf", subjectName: "Tahfidz Al-Qur'an", finalScore: 95, ketercapaian: "Sangat baik" }
      ],
      verification: null,
      printConfig,
      forcedReportType: "UMUM"
    })
  );

  // Verify A4 210mm 297mm portrait CSS rule & print resets
  assert.ok(html.includes("210mm 297mm portrait"));
  assert.ok(html.includes("print:space-y-0"));
  assert.ok(html.includes("print:max-w-full"));
  assert.equal(/transform\s*:\s*scale\(0\./i.test(html), false);
  assert.equal(/zoom\s*:\s*0\./i.test(html), false);

  // Verify exact Admin subject order in rendered Umum table: Bahasa Daerah -> Matematika -> Pendidikan Agama Islam
  const posBdr = html.indexOf("Bahasa Daerah");
  const posMtk = html.indexOf("Matematika");
  const posPai = html.indexOf("Pendidikan Agama Islam");
  assert.ok(posBdr > -1 && posMtk > -1 && posPai > -1);
  assert.ok(posBdr < posMtk && posMtk < posPai);

  // Verify global print portal CSS exists in index.css
  const css = fs.readFileSync(path.resolve("src/index.css"), "utf-8");
  assert.ok(css.includes("#erapor-print-portal-root"));
  assert.ok(css.includes("body.erapor-print-portal-open > #root"));
});
