import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  applySubjectOrder,
  filterActiveSubjects,
  mergeActiveSubjectsForOrdering,
  moveSubjectInList,
  resolveSubjectBucket,
  sanitizeSubjectOrderIds
} from "./subjectOrderHelper";
import { isSubjectReportVisible } from "./subjectHelper";
import { isStrictRaporAdminRole } from "./raporAccess";
import { ERaporReportSheet, resolveERaporSheetModel } from "../components/ERaporPrintable";
import { buildRaporPdfDocument } from "./raporPdfGenerator";
import {
  applyPondokSchemeToAssessment,
  applyUmumSettingsToAssessment
} from "../services/eRapor.service";
import { APP_CONFIG } from "../config/appConfig";
import { Subject, Student, UserProfile } from "../types";
import { ERaporSettingsConfig } from "../types/eRapor.types";

const BASE_STUDENT: Student = {
  id: "st_ord_1",
  nis: "2026101",
  nisn: "0088776655",
  name: "Zaid Al-Farisi",
  classId: "cls_8a",
  className: "VIII A",
  gender: "L",
  status: "Aktif"
} as Student;

const MASTER_SUBJECTS: Subject[] = [
  {
    id: "subj_mat",
    code: "MTK",
    name: "Matematika",
    group: "A",
    kkm: 75,
    grades: ["7", "8", "9"],
    subjectType: "UMUM",
    categoryType: "umum_pai",
    reportDisplay: "TAMPIL_RAPOR",
    isActive: true,
    createdAt: "2025-01-01T00:00:00.000Z"
  },
  {
    id: "subj_pai",
    code: "PAI",
    name: "Pendidikan Agama Islam",
    group: "A",
    kkm: 78,
    grades: ["7", "8", "9"],
    subjectType: "UMUM",
    categoryType: "umum_pai",
    reportDisplay: "TAMPIL_RAPOR",
    isActive: true,
    createdAt: "2025-01-01T00:00:00.000Z"
  },
  {
    id: "subj_bindo",
    code: "BIND",
    name: "Bahasa Indonesia",
    group: "A",
    kkm: 75,
    grades: ["7", "8", "9"],
    subjectType: "UMUM",
    categoryType: "umum_pai",
    reportDisplay: "TAMPIL_RAPOR",
    isActive: true,
    createdAt: "2025-01-01T00:00:00.000Z"
  },
  {
    id: "subj_bk_hidden",
    code: "BK",
    name: "Bimbingan Konseling",
    group: "B",
    kkm: 75,
    grades: ["7", "8", "9"],
    subjectType: "UMUM",
    categoryType: "umum_pai",
    reportDisplay: "TIDAK_TAMPIL_RAPOR",
    isActive: true,
    createdAt: "2025-01-01T00:00:00.000Z"
  },
  {
    id: "subj_tahfidz",
    code: "THF",
    name: "Tahfidzul Qur'an",
    group: "B",
    kkm: 80,
    grades: ["7", "8", "9"],
    subjectType: "PONDOK",
    categoryType: "diniyah_pondok",
    reportDisplay: "TAMPIL_RAPOR",
    isActive: true,
    createdAt: "2025-01-01T00:00:00.000Z"
  },
  {
    id: "subj_fiqih",
    code: "FQH",
    name: "Fiqih Ibadah",
    group: "B",
    kkm: 75,
    grades: ["7", "8", "9"],
    subjectType: "KEPESANTRENAN",
    categoryType: "diniyah_pondok",
    reportDisplay: "TAMPIL_RAPOR",
    isActive: true,
    createdAt: "2025-01-01T00:00:00.000Z"
  },
  {
    id: "subj_nahwu",
    code: "NHW",
    name: "Nahwu Dasar",
    group: "B",
    kkm: 75,
    grades: ["7", "8", "9"],
    subjectType: "PONDOK",
    categoryType: "diniyah_pondok",
    reportDisplay: "TAMPIL_RAPOR",
    isActive: true,
    createdAt: "2025-01-01T00:00:00.000Z"
  },
  {
    id: "subj_archived",
    code: "OLD",
    name: "Mapel Nonaktif",
    group: "A",
    kkm: 70,
    grades: ["7"],
    subjectType: "UMUM",
    reportDisplay: "TAMPIL_RAPOR",
    isActive: false,
    createdAt: "2024-01-01T00:00:00.000Z"
  }
];

function createInMemoryConfigStore(initial: ERaporSettingsConfig) {
  let storedDoc: Record<string, any> = { ...initial };
  return {
    getSettings(): ERaporSettingsConfig {
      return {
        ...storedDoc,
        subjectOrderUmum: sanitizeSubjectOrderIds(storedDoc.subjectOrderUmum),
        subjectOrderPondok: sanitizeSubjectOrderIds(storedDoc.subjectOrderPondok)
      } as ERaporSettingsConfig;
    },
    saveSettings(patch: Partial<ERaporSettingsConfig>) {
      const nextPatch: Record<string, any> = { ...patch };
      if (patch.subjectOrderUmum !== undefined) {
        nextPatch.subjectOrderUmum = sanitizeSubjectOrderIds(patch.subjectOrderUmum);
      }
      if (patch.subjectOrderPondok !== undefined) {
        nextPatch.subjectOrderPondok = sanitizeSubjectOrderIds(patch.subjectOrderPondok);
      }
      // Mirrors Firestore setDoc(..., { merge: true })
      storedDoc = { ...storedDoc, ...nextPatch };
    }
  };
}

test("1 & 2 & 3. Admin ubah/simpan urutan mapel Umum & Pondok secara terpisah tanpa saling memengaruhi", () => {
  const reportVisibleActive = filterActiveSubjects(MASTER_SUBJECTS).filter((s) =>
    isSubjectReportVisible(s)
  );
  const umumMaster = reportVisibleActive.filter((s) => resolveSubjectBucket(s) === "UMUM");
  const pondokMaster = reportVisibleActive.filter((s) => resolveSubjectBucket(s) === "PONDOK");

  assert.deepEqual(
    umumMaster.map((s) => s.id),
    ["subj_mat", "subj_pai", "subj_bindo"]
  );
  assert.deepEqual(
    pondokMaster.map((s) => s.id),
    ["subj_tahfidz", "subj_fiqih", "subj_nahwu"]
  );

  const defaultUmum = mergeActiveSubjectsForOrdering(umumMaster, []);
  const defaultPondok = mergeActiveSubjectsForOrdering(pondokMaster, []);

  // Reorder Umum: move Pendidikan Agama Islam (index 2) up twice to index 0
  let nextUmum = moveSubjectInList(defaultUmum, 2, "UP");
  nextUmum = moveSubjectInList(nextUmum, 1, "UP");
  assert.deepEqual(
    nextUmum.map((s) => s.id),
    ["subj_pai", "subj_bindo", "subj_mat"]
  );

  // Save ONLY subjectOrderUmum
  const store = createInMemoryConfigStore({
    tpWeight: 60,
    utsWeight: 20,
    sasWeight: 20,
    isOpen: true,
    generalReportDate: "2026-06-20",
    pesantrenReportDate: "2026-06-22",
    headmasterNipNiy: "19800101",
    pimpinanPondokNipNiy: "20100505",
    homeroomPrintSettings: { VII: { signatureUrl: "data:image/png;base64,AAA", niy: "777" } },
    subjectOrderUmum: [],
    subjectOrderPondok: ["subj_fiqih", "subj_nahwu", "subj_tahfidz"]
  });

  store.saveSettings({ subjectOrderUmum: nextUmum.map((s) => s.id) });
  let current = store.getSettings();
  assert.deepEqual(current.subjectOrderUmum, ["subj_pai", "subj_bindo", "subj_mat"]);
  // Pondok remains untouched!
  assert.deepEqual(current.subjectOrderPondok, ["subj_fiqih", "subj_nahwu", "subj_tahfidz"]);

  // Reorder Pondok and save ONLY subjectOrderPondok
  const movedPondok = moveSubjectInList(defaultPondok, 1, "UP"); // Nahwu Dasar before Fiqih Ibadah
  store.saveSettings({ subjectOrderPondok: movedPondok.map((s) => s.id) });
  current = store.getSettings();
  assert.deepEqual(current.subjectOrderPondok, ["subj_nahwu", "subj_fiqih", "subj_tahfidz"]);
  // Umum remains untouched!
  assert.deepEqual(current.subjectOrderUmum, ["subj_pai", "subj_bindo", "subj_mat"]);
});

test("4 & 5. Urutan tersimpan permanen lintas reload dan logout-login serta mendukung reset ke urutan awal", () => {
  const store = createInMemoryConfigStore({
    tpWeight: 50,
    utsWeight: 25,
    sasWeight: 25,
    isOpen: true,
    subjectOrderUmum: [],
    subjectOrderPondok: []
  });

  store.saveSettings({
    subjectOrderUmum: ["subj_pai", "subj_mat", "subj_bindo"],
    subjectOrderPondok: ["subj_nahwu", "subj_tahfidz", "subj_fiqih"]
  });

  // Simulate reload / re-login reading from e_rapor_settings/config
  const afterRelogin = store.getSettings();
  const reportVisibleActive = filterActiveSubjects(MASTER_SUBJECTS).filter((s) =>
    isSubjectReportVisible(s)
  );
  const reloadedUmum = mergeActiveSubjectsForOrdering(
    reportVisibleActive.filter((s) => resolveSubjectBucket(s) === "UMUM"),
    afterRelogin.subjectOrderUmum
  );
  const reloadedPondok = mergeActiveSubjectsForOrdering(
    reportVisibleActive.filter((s) => resolveSubjectBucket(s) === "PONDOK"),
    afterRelogin.subjectOrderPondok
  );

  assert.deepEqual(
    reloadedUmum.map((s) => s.id),
    ["subj_pai", "subj_mat", "subj_bindo"]
  );
  assert.deepEqual(
    reloadedPondok.map((s) => s.id),
    ["subj_nahwu", "subj_tahfidz", "subj_fiqih"]
  );

  // Simulate "Kembalikan ke Urutan Awal" for Umum only without deleting any subjects
  const resetUmum = mergeActiveSubjectsForOrdering(reloadedUmum, []);
  assert.equal(resetUmum.length, reloadedUmum.length);
  store.saveSettings({ subjectOrderUmum: [] });
  assert.deepEqual(store.getSettings().subjectOrderUmum, []);
  // Pondok custom order remains preserved
  assert.deepEqual(store.getSettings().subjectOrderPondok, [
    "subj_nahwu",
    "subj_tahfidz",
    "subj_fiqih"
  ]);
});

test("6 & 7. Hasil cetak HTML dan ekspor PDF Rapor Umum serta Rapor Pondok mengikuti urutan tersimpan", async () => {
  const cfg: ERaporSettingsConfig = {
    tpWeight: 60,
    utsWeight: 20,
    sasWeight: 20,
    isOpen: true,
    generalReport: { paperSize: "A4", orientation: "portrait" },
    pesantrenReport: { paperSize: "A4", orientation: "portrait" },
    generalReportDate: "2026-06-20",
    pesantrenReportDate: "2026-06-21",
    subjectOrderUmum: ["subj_pai", "subj_mat", "subj_bindo"],
    subjectOrderPondok: ["subj_nahwu", "subj_fiqih", "subj_tahfidz"]
  };

  const payload = {
    student: BASE_STUDENT,
    classId: "cls_8a",
    className: "VIII A",
    homeroomTeacherName: "Ustadz Ahmad, S.Pd.",
    identity: APP_CONFIG,
    academicYear: "2025/2026",
    semester: "Genap",
    umumSubjects: [
      { subjectId: "subj_bindo", subjectName: "Bahasa Indonesia", group: "A", finalScore: 84, description: "Baik." },
      { subjectId: "subj_mat", subjectName: "Matematika", group: "A", finalScore: 88, description: "Sangat baik." },
      { subjectId: "subj_pai", subjectName: "Pendidikan Agama Islam", group: "A", finalScore: 95, description: "Sangat baik." }
    ],
    pondokSubjects: [
      { subjectId: "subj_tahfidz", subjectName: "Tahfidzul Qur'an", finalScore: 92, ketercapaian: "Mumtaz." },
      { subjectId: "subj_fiqih", subjectName: "Fiqih Ibadah", finalScore: 86, ketercapaian: "Jayyid jiddan." },
      { subjectId: "subj_nahwu", subjectName: "Nahwu Dasar", finalScore: 81, ketercapaian: "Jayyid." }
    ],
    verification: null,
    printConfig: cfg
  };

  const htmlUmum = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, { ...payload, reportType: "UMUM" })
  );
  const u1 = htmlUmum.indexOf("Pendidikan Agama Islam");
  const u2 = htmlUmum.indexOf("Matematika");
  const u3 = htmlUmum.indexOf("Bahasa Indonesia");
  assert.ok(u1 > 0 && u2 > u1 && u3 > u2, "HTML Rapor Umum harus mengikuti subjectOrderUmum");

  const htmlPondok = renderToStaticMarkup(
    React.createElement(ERaporReportSheet, { ...payload, reportType: "PONDOK" })
  );
  const p1 = htmlPondok.indexOf("Nahwu Dasar");
  const p2 = htmlPondok.indexOf("Fiqih Ibadah");
  const p3 = htmlPondok.indexOf("Tahfidzul Qur&#x27;an") !== -1
    ? htmlPondok.indexOf("Tahfidzul Qur&#x27;an")
    : htmlPondok.indexOf("Tahfidzul Qur'an");
  assert.ok(p1 > 0 && p2 > p1 && p3 > p2, "HTML Rapor Pondok harus mengikuti subjectOrderPondok");

  const pdfUmum = await buildRaporPdfDocument({
    reports: [payload],
    reportType: "UMUM",
    scope: "SINGLE",
    className: "VIII A",
    semester: "Genap",
    academicYear: "2025/2026"
  });
  const pdfPondok = await buildRaporPdfDocument({
    reports: [payload],
    reportType: "PONDOK",
    scope: "SINGLE",
    className: "VIII A",
    semester: "Genap",
    academicYear: "2025/2026"
  });

  assert.equal(pdfUmum.renderedCount, 1);
  assert.equal(pdfPondok.renderedCount, 1);
  // Model used identically by both HTML & PDF must match exact sequence
  const modelUmum = resolveERaporSheetModel(payload, "UMUM");
  const modelPondok = resolveERaporSheetModel(payload, "PONDOK");
  assert.deepEqual(
    modelUmum?.effectiveUmum.map((s) => s.subjectId),
    ["subj_pai", "subj_mat", "subj_bindo"]
  );
  assert.deepEqual(
    modelPondok?.effectivePondok.map((s) => s.subjectId),
    ["subj_nahwu", "subj_fiqih", "subj_tahfidz"]
  );
});

test("8 & 9. Tidak ada mapel hilang/ganda, mapel baru muncul di akhir, dan default group non-B/C aman", () => {
  const itemsWithDuplicateAndNew = [
    { subjectId: "subj_mat", subjectName: "Matematika", group: "UMUM", finalScore: 80 },
    { subjectId: "subj_mat", subjectName: "Matematika", group: "UMUM", finalScore: 80 },
    { subjectId: "subj_new_inf", subjectName: "Informatika", group: "A", finalScore: 89 },
    { subjectId: "subj_pai", subjectName: "Pendidikan Agama Islam", group: "A", finalScore: 93 },
    { subjectId: "subj_bindo", subjectName: "Bahasa Indonesia", group: "B", finalScore: 85 }
  ];

  // With custom order (including duplicate & deleted IDs)
  const ordered = applySubjectOrder(itemsWithDuplicateAndNew, [
    "subj_pai",
    "subj_deleted",
    "subj_pai",
    "subj_mat",
    "subj_bindo"
  ]);
  assert.deepEqual(
    ordered.map((s) => s.subjectId),
    ["subj_pai", "subj_mat", "subj_bindo", "subj_new_inf"]
  );

  // Without custom order, group="UMUM" is NOT lost from groupA/groupB split
  const defaultModel = resolveERaporSheetModel(
    {
      student: BASE_STUDENT,
      className: "VIII A",
      homeroomTeacherName: "Wali",
      identity: APP_CONFIG,
      academicYear: "2025/2026",
      semester: "Genap",
      generalSubjects: itemsWithDuplicateAndNew,
      pondokSubjects: [],
      verification: null,
      printConfig: {
        tpWeight: 60,
        utsWeight: 20,
        sasWeight: 20,
        isOpen: true,
        subjectOrderUmum: []
      }
    },
    "UMUM"
  );
  const totalRendered =
    (defaultModel?.groupA.length || 0) + (defaultModel?.groupB.length || 0);
  assert.equal(totalRendered, 4, "Semua 4 mapel unik tampil tanpa hilang atau duplikat");
});

test("10. Nilai, KKM, dan perhitungan nilai tetap terikat pada subjectId dan tidak berubah akibat pengurutan", () => {
  const settings: ERaporSettingsConfig = {
    tpWeight: 50,
    utsWeight: 20,
    sasWeight: 30,
    isOpen: true,
    subjectOrderUmum: ["subj_pai", "subj_mat"]
  };

  const assMat = applyUmumSettingsToAssessment(
    {
      id: "a_mat",
      academicYearId: "ay1",
      semesterId: "s1",
      classId: "cls_8a",
      subjectId: "subj_mat",
      studentId: BASE_STUDENT.id!,
      studentName: BASE_STUDENT.name,
      teacherId: "t_mat",
      tpScores: [
        { tpId: "t1", tpCode: "TP 1", tpTitle: "Aljabar", score: 80 },
        { tpId: "t2", tpCode: "TP 2", tpTitle: "Geometri", score: 90 }
      ],
      tpAverage: 85,
      utsScore: 75,
      sasScore: 85,
      finalScore: 0,
      description: "",
      status: "LENGKAP",
      updatedAt: "",
      updatedBy: "Guru"
    },
    settings
  );
  // 0.5 * 85 + 0.2 * 75 + 0.3 * 85 = 42.5 + 15 + 25.5 = 83
  assert.equal(assMat.finalScore, 83);

  const pondokRes = applyPondokSchemeToAssessment(
    {
      id: "p_nahwu",
      academicYearId: "ay1",
      semesterId: "s1",
      classId: "cls_8a",
      subjectId: "subj_nahwu",
      studentId: BASE_STUDENT.id!,
      studentName: BASE_STUDENT.name,
      teacherId: "t_nahwu",
      dailyScores: [80],
      utsScore: 85,
      semesterScore: 90,
      finalScore: 0,
      score: 0,
      ketercapaian: "Baik",
      status: "LENGKAP",
      updatedAt: "",
      updatedBy: "Ustadz"
    },
    {
      id: "scheme_nahwu",
      academicYearId: "ay1",
      semesterId: "s1",
      classId: "cls_8a",
      subjectId: "subj_nahwu",
      teacherId: "t_nahwu",
      hasDaily: true,
      dailyCount: 1,
      hasUts: true,
      hasSemester: true,
      weights: { daily: 40, uts: 30, semester: 30 },
      createdAt: "",
      updatedAt: "",
      updatedBy: "Ustadz"
    }
  );
  // 0.4 * 80 + 0.3 * 85 + 0.3 * 90 = 32 + 25.5 + 27 = 84.5 -> 85
  assert.equal(pondokRes.finalScore, 85);

  const reordered = applySubjectOrder(
    [
      { subjectId: "subj_mat", subjectName: "Matematika", kkm: 75, finalScore: assMat.finalScore },
      { subjectId: "subj_pai", subjectName: "Pendidikan Agama Islam", kkm: 78, finalScore: 94 }
    ],
    settings.subjectOrderUmum
  );
  assert.equal(reordered[0].subjectId, "subj_pai");
  assert.equal(reordered[0].kkm, 78);
  assert.equal(reordered[0].finalScore, 94);
  assert.equal(reordered[1].subjectId, "subj_mat");
  assert.equal(reordered[1].kkm, 75);
  assert.equal(reordered[1].finalScore, 83);
});

test("11. Pengguna non-Admin ditolak mengakses/mengubah pengaturan urutan mapel", () => {
  const baseUser = (role: string): UserProfile => ({
    uid: `u_${role}`,
    email: `${role.replace(/\s+/g, "")}@alkarimrasyid.sch.id`,
    displayName: role,
    role,
    roles: [role],
    status: "Aktif",
    createdAt: "2025-01-01"
  });

  assert.equal(isStrictRaporAdminRole(baseUser("admin")), true);
  assert.equal(isStrictRaporAdminRole(baseUser("guru")), false);
  assert.equal(isStrictRaporAdminRole(baseUser("wali kelas")), false);
  assert.equal(isStrictRaporAdminRole(baseUser("wakakur")), false);
  assert.equal(isStrictRaporAdminRole(baseUser("kepala sekolah")), false);
  assert.equal(isStrictRaporAdminRole(baseUser("operator")), false);
  assert.equal(isStrictRaporAdminRole(baseUser("tata usaha")), false);
  assert.equal(isStrictRaporAdminRole(baseUser("musrif")), false);
  // Even an admin switched to "guru" workspace cannot alter admin-only ordering
  assert.equal(isStrictRaporAdminRole(baseUser("admin"), "guru"), false);
});

test("12. Pengaturan Sekolah terhubung dengan ERaporSubjectOrderPanel dan tanggal/TTD/NIY/Rules tetap utuh", () => {
  const settingsSource = fs.readFileSync(path.resolve("src/pages/Settings.tsx"), "utf8");
  assert.ok(settingsSource.includes("ERaporSubjectOrderPanel"));
  assert.ok(settingsSource.includes('id: "urutan-mapel"'));
  assert.ok(settingsSource.includes("isStrictRaporAdminRole"));
  assert.ok(settingsSource.includes("ERaporPrintSettingsPanel"));

  const orderPanelSource = fs.readFileSync(
    path.resolve("src/components/ERaporSubjectOrderPanel.tsx"),
    "utf8"
  );
  assert.ok(orderPanelSource.includes("Urutan Mapel Rapor Umum"));
  assert.ok(orderPanelSource.includes("Urutan Mapel Rapor Pondok"));
  assert.ok(orderPanelSource.includes("Kembalikan ke Urutan Awal"));
  assert.ok(orderPanelSource.includes("Simpan Urutan"));
  assert.ok(orderPanelSource.includes("subjectOrderUmum"));
  assert.ok(orderPanelSource.includes("subjectOrderPondok"));

  // Print settings fields remain intact and unrelated to subject order edits
  const store = createInMemoryConfigStore({
    tpWeight: 60,
    utsWeight: 20,
    sasWeight: 20,
    isOpen: true,
    generalReportDate: "2026-06-20",
    pesantrenReportDate: "2026-06-21",
    headmasterNipNiy: "NIY. 111",
    pimpinanPondokNipNiy: "NIY. 222",
    homeroomPrintSettings: {
      VII: { signatureUrl: "data:image/png;base64,VII", niy: "NIY. 7" },
      VIII: { signatureUrl: "data:image/png;base64,VIII", niy: "NIY. 8" },
      IX: { signatureUrl: "data:image/png;base64,IX", niy: "NIY. 9" }
    },
    subjectOrderUmum: [],
    subjectOrderPondok: []
  });

  store.saveSettings({ subjectOrderUmum: ["subj_pai", "subj_mat"] });
  const after = store.getSettings();
  assert.equal(after.generalReportDate, "2026-06-20");
  assert.equal(after.pesantrenReportDate, "2026-06-21");
  assert.equal(after.headmasterNipNiy, "NIY. 111");
  assert.equal(after.pimpinanPondokNipNiy, "NIY. 222");
  assert.equal(after.homeroomPrintSettings?.VII?.niy, "NIY. 7");
  assert.equal(after.homeroomPrintSettings?.VIII?.signatureUrl, "data:image/png;base64,VIII");
  assert.equal(after.homeroomPrintSettings?.IX?.niy, "NIY. 9");
});
