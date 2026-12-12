/**
 * Test Suite: Pengembangan Rapor Sekolah & Rapor Pondok + Musrif + Ekstrakurikuler Wakasis
 * Verifies:
 * 1. Deterministic Document IDs (Ekskul, Catatan Wali Kelas, Musrif Perkembangan Santri)
 *    - Strictly 1 Musrif document per (academicYearId, semesterId, studentId)
 * 2. Musrif completeness computation across 3 Pesantren aspects (BELUM_DIISI / SEBAGIAN / LENGKAP)
 * 3. Role-based access helpers (Wakasis, Musrif Writer/Viewer, Privileged Rapor, Penanggung Jawab Ekskul)
 * 4. Separation of Rapor Sekolah (UMUM) & Rapor Pondok (PONDOK) + Zero fabricated defaults
 * 5. Firestore Rules coverage for new/updated collections & intact Prioritas 1-2 grade rules
 */

import fs from "fs";
import path from "path";
import {
  buildExtracurricularAssessmentDocId,
  buildHomeroomNoteDocId,
  buildMusrifDevelopmentDocId
} from "../src/utils/docIdHelper";
import { computeMusrifDevelopmentCompleteness } from "../src/services/musrifDevelopment.service";
import { isUserAssignedToExtracurricular } from "../src/services/extracurricular.service";
import {
  isWakasisManagerRole,
  isMusrifDevelopmentWriterRole,
  isMusrifDevelopmentViewerRole,
  isPrivilegedRaporRole
} from "../src/utils/raporAccess";
import { ERaporExtracurricular } from "../src/types/eRapor.types";
import { UserProfile } from "../src/types";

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

console.log("\n=================================================================");
console.log("TEST SUITE: PENGEMBANGAN RAPOR SEKOLAH & RAPOR PONDOK (SIMAK)");
console.log("=================================================================\n");

// 1. Deterministic Doc IDs
console.log("1. Deterministic Doc ID Builders:");
const musrifId1 = buildMusrifDevelopmentDocId("ay/2026/2027", "sem-ganjil", "stu_01");
const musrifId2 = buildMusrifDevelopmentDocId("ay/2026/2027", "sem-ganjil", "stu_01");
const musrifIdOtherSem = buildMusrifDevelopmentDocId("ay/2026/2027", "sem-genap", "stu_01");
assert(musrifId1 === musrifId2, "Musrif doc ID is deterministic per (AY, Sem, Student)");
assert(musrifId1 !== musrifIdOtherSem, "Musrif doc ID isolates semesters");
assert(!musrifId1.includes("/"), "Musrif doc ID strips slashes safely");

const noteId1 = buildHomeroomNoteDocId("ay_2026", "sem_1", "cls_7a", "stu_01");
const noteId2 = buildHomeroomNoteDocId("ay_2026", "sem_1", "cls_7b", "stu_01");
assert(noteId1 !== noteId2, "Homeroom Note doc ID isolates class context");

const ekskulAssessId1 = buildExtracurricularAssessmentDocId("ay_2026", "sem_1", "ekskul_panahan", "stu_01");
const ekskulAssessId2 = buildExtracurricularAssessmentDocId("ay_2026", "sem_1", "ekskul_pramuka", "stu_01");
assert(ekskulAssessId1 !== ekskulAssessId2, "Extracurricular Assessment ID supports multiple activities per student");

// 2. Musrif Completeness Calculation
console.log("\n2. Musrif 3-Aspect Completeness Logic:");
const emptyDev = computeMusrifDevelopmentCompleteness({
  quranProgress: { description: "  " },
  dailyWorship: { description: "" },
  characterAndAttitude: { description: "" }
});
assert(emptyDev.completenessStatus === "BELUM_DIISI" && emptyDev.filledAspectCount === 0, "0 aspects -> BELUM_DIISI");

const partialDev = computeMusrifDevelopmentCompleteness({
  quranProgress: { tahfidzAchievement: "Juz 30 lancar", description: "" },
  dailyWorship: { description: "Shalat berjamaah tertib" },
  characterAndAttitude: { description: "" }
});
assert(partialDev.completenessStatus === "SEBAGIAN" && partialDev.filledAspectCount === 2, "2 aspects -> SEBAGIAN");

const fullDev = computeMusrifDevelopmentCompleteness({
  quranProgress: { description: "Hafalan Juz 30 mutqin 80%" },
  dailyWorship: { description: "Shalat 5 waktu tepat waktu & dhuha rutin" },
  characterAndAttitude: { description: "Sopan kepada asatidz dan teman" }
});
assert(fullDev.completenessStatus === "LENGKAP" && fullDev.filledAspectCount === 3, "3 aspects -> LENGKAP");

// 3. RBAC Helpers
console.log("\n3. RBAC Helpers (Wakasis, Musrif, Guru, Penanggung Jawab):");
const wakasisUser: UserProfile = {
  uid: "u_wakasis",
  email: "wakasis@alkarim.sch.id",
  name: "Ustadz Wakasis",
  role: "wakasis",
  roles: ["wakasis"],
  status: "Aktif"
} as UserProfile;

const musrifUser: UserProfile = {
  uid: "u_musrif",
  email: "musrif@alkarim.sch.id",
  name: "Ustadz Musrif",
  role: "musrif",
  roles: ["musrif"],
  status: "Aktif"
} as UserProfile;

const guruUser: UserProfile = {
  uid: "u_guru",
  email: "guru@alkarim.sch.id",
  name: "Ustadz Mapel",
  role: "guru",
  roles: ["guru"],
  teacherId: "tch_009",
  status: "Aktif"
} as UserProfile;

const multiRoleSwitchedGuru: UserProfile = {
  uid: "u_admin",
  email: "admin@alkarim.sch.id",
  name: "Admin Switched",
  role: "admin",
  roles: ["admin", "musrif", "guru"],
  status: "Aktif"
} as UserProfile;

assert(isWakasisManagerRole(wakasisUser) === true, "Wakasis recognized as Wakasis manager");
assert(isWakasisManagerRole(guruUser) === false, "Regular guru is NOT Wakasis manager");
assert(isPrivilegedRaporRole(wakasisUser) === false, "Wakasis is NOT given unrestricted academic grade override");
assert(isMusrifDevelopmentWriterRole(musrifUser) === true, "Musrif recognized as writer");
assert(isMusrifDevelopmentWriterRole(guruUser) === false, "Regular guru cannot write Musrif developments");
assert(isMusrifDevelopmentViewerRole(wakasisUser) === true, "Wakasis can monitor Musrif developments");
assert(
  isMusrifDevelopmentWriterRole(multiRoleSwitchedGuru, "guru") === false,
  "Multi-role user switched to 'guru' workspace cannot write Musrif developments"
);

const sampleEkskul: ERaporExtracurricular = {
  id: "eks_robotik",
  name: "Robotik",
  pembinaId: "tch_009",
  pembinaName: "Ustadz Mapel",
  active: true,
  penanggungJawabUid: "u_guru",
  penanggungJawabId: "tch_009",
  penanggungJawabName: "Ustadz Mapel"
};
assert(isUserAssignedToExtracurricular(sampleEkskul, guruUser) === true, "Assigned PJ matched by UID/teacherId");
assert(isUserAssignedToExtracurricular(sampleEkskul, musrifUser) === false, "Unassigned user rejected as PJ");

// 4. Static Verification of Anti-Fabrication & Separation of Rapor Sekolah vs Pondok
console.log("\n4. Static Audit of Source Files (Zero Fabricated Data & Print Separation):");
const printableSrc = fs.readFileSync(path.resolve("src/components/ERaporPrintable.tsx"), "utf-8");
const serviceSrc = fs.readFileSync(path.resolve("src/services/eRapor.service.ts"), "utf-8");
const ekskulServiceSrc = fs.readFileSync(path.resolve("src/services/extracurricular.service.ts"), "utf-8");
const homeroomViewSrc = fs.readFileSync(path.resolve("src/pages/ERaporHomeroomView.tsx"), "utf-8");
const musrifPageSrc = fs.readFileSync(path.resolve("src/pages/MusrifStudentDevelopmentPage.tsx"), "utf-8");

assert(
  !printableSrc.includes("Ananda menunjukkan perkembangan akhlak dan akademik"),
  "ERaporPrintable has NO hardcoded fake Catatan Wali Kelas"
);
assert(
  printableSrc.includes("Belum mengikuti kegiatan ekstrakurikuler"),
  "ERaporPrintable uses official empty fallback for Extracurriculars"
);
assert(
  printableSrc.includes("Catatan Orang Tua / Wali Santri"),
  "ERaporPrintable includes dedicated blank parent/guardian handwriting box"
);
assert(
  printableSrc.includes("PERKEMBANGAN SANTRI SELAMA DI PESANTREN") &&
    printableSrc.includes("Kemajuan Al-Qur'an") &&
    printableSrc.includes("Ibadah Harian") &&
    printableSrc.includes("Adab dan Sikap"),
  "ERaporPrintable renders fixed 3-aspect Pesantren development table"
);
assert(
  printableSrc.includes("pimpinanPondokName") && printableSrc.includes("headmasterName"),
  "ERaporPrintable preserves Kepala Sekolah and adds Pimpinan Pondok signatory"
);
assert(
  !printableSrc.includes('useState<"ALL" | "UMUM" | "PONDOK">'),
  "ERaporPrintable strictly separates UMUM and PONDOK (no combined ALL mode)"
);
assert(
  !serviceSrc.includes('name: "Pramuka"'),
  "eRapor.service.ts removed fabricated Pramuka fallback"
);
assert(
  serviceSrc.includes('validationStatus === "TERVALIDASI"'),
  "eRapor.service.ts strictly gates printed extracurriculars to TERVALIDASI"
);
assert(
  !ekskulServiceSrc.includes("Ustadz Ahmad, S.Pd"),
  "extracurricular.service.ts removed silent auto-seed with hardcoded Pembina"
);
assert(
  homeroomViewSrc.includes("Catatan Wali Kelas") &&
    homeroomViewSrc.includes("Rapor Sekolah") &&
    homeroomViewSrc.includes("Rapor Pondok"),
  "ERaporHomeroomView includes Catatan Wali Kelas tab & separate Rapor Sekolah/Pondok print buttons"
);
assert(
  !musrifPageSrc.includes("e_rapor_assessments") && !musrifPageSrc.includes("e_rapor_pondok_assessments"),
  "MusrifStudentDevelopmentPage has zero access to academic/pondok subject grade collections"
);

// 5. Static Audit of Firestore Rules
console.log("\n5. Static Audit of Firestore Rules (Backward Compatibility & New RBAC):");
const rulesSrc = fs.readFileSync(path.resolve("firestore.rules"), "utf-8");

assert(rulesSrc.includes("match /e_rapor_homeroom_notes/{docId}"), "firestore.rules includes e_rapor_homeroom_notes");
assert(rulesSrc.includes("match /musrif_student_developments/{docId}"), "firestore.rules includes musrif_student_developments");
assert(rulesSrc.includes("function isMusrifRole()"), "firestore.rules includes isMusrifRole()");
assert(
  rulesSrc.includes("function isAssignedExtracurricularPj(ekskulId)"),
  "firestore.rules includes isAssignedExtracurricularPj(ekskulId)"
);
assert(
  rulesSrc.includes("request.resource.data.get('validationStatus', 'DRAFT') in ['DRAFT', 'MENUNGGU_VALIDASI', 'PERLU_REVISI']"),
  "firestore.rules blocks Penanggung Jawab from self-validating TERVALIDASI"
);
assert(
  rulesSrc.includes("match /e_rapor_assessments/{docId}") &&
    rulesSrc.includes("match /e_rapor_pondok_assessments/{docId}") &&
    rulesSrc.includes("match /e_rapor_pondok_schemes/{docId}") &&
    rulesSrc.includes("function isTeacherEmailMatch(teacherDocId)"),
  "Prioritas 1-2 rules & helpers remain intact in firestore.rules"
);

console.log("\n-----------------------------------------------------------------");
console.log(`TOTAL PASSED: ${passed} | TOTAL FAILED: ${failed}`);
console.log("-----------------------------------------------------------------\n");

if (failed > 0) {
  process.exit(1);
}
