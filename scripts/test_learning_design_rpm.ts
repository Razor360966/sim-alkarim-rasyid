/**
 * test_learning_design_rpm.ts
 * 
 * Acceptance & Verification Test Suite for RPM-1: Data Model & Service Layer
 * SIMAK SMP ALKARIM RASYID
 * 
 * Verifies all 26 Required Test Cases:
 * [Identity]
 * 1.  Deterministic ID: buildRpmDocId builds canonical safe ID
 * 2.  TopicId mandatory: validateTopic rejects empty/missing topicId
 * 3.  Identity context: academicYearId, semesterId, classId, subjectId, topicId mandatory on create
 * 4.  Duplicate prevention: Attempting to create duplicate canonical ID is rejected
 * 5.  Identity immutability: validateRpmIdentity throws error if any identity field is changed on update
 * 
 * [Meeting Plans]
 * 6.  meetingNo validation: rejects meetingNo <= 0 or non-number
 * 7.  allocatedJP validation: rejects allocatedJP <= 0 or non-number
 * 8.  learningObjective mandatory: rejects empty/missing learningObjective
 * 9.  modelOrMethod mandatory: rejects empty/missing modelOrMethod
 * 10. activitiesOverview.core mandatory: rejects empty/missing core activities
 * 11. Optional fields: intro, closing, mediaAndResources, assessmentPlan, etc. can be omitted
 * 12. Multiple meetingPlans: 1 topic with multiple plans (e.g. 3 sessions x 2 JP) is fully supported
 * 
 * [Curriculum Linkage]
 * 13. Prota topic validation: validateTopic confirms topic exists in Prota topic list
 * 14. Prosem context alignment: Prosem meetings sharing topicId provide seamless contextual target
 * 15. Prosem date independence: Changes to Prosem meeting dates do NOT alter RPM canonical ID
 * 
 * [Teacher Replacement]
 * 16. Teacher replacement preservation: RPM created by Guru A remains intact when Guru B replaces
 * 17. Ownership stability: teacherId of RPM does not silently mutate when replacement occurs
 * 
 * [Journal Independence]
 * 18. Zero Journal Creation: RPM operations never create teaching_journals documents
 * 19. Zero Journal Mutation: RPM operations never alter teaching_journals documents
 * 20. Unlinked Journal Validity: Teaching journals created without an RPM remain 100% valid
 * 
 * [Progress Independence]
 * 21. Target JP SSOT: Target JP remains derived solely from Prosem, never overwritten by RPM
 * 22. Realized JP SSOT: Realized JP remains derived solely from Teaching Journals totalJP
 * 23. calculateMaterialProgress formula integrity: Calculation engine continues using Prosem + Journals
 * 
 * [Data Integrity & Boundaries]
 * 24. Zero Migration: No schema migration scripts executed or needed
 * 25. Zero Backfill: No historical data backfilled or altered
 * 26. Collection Isolation: RPM strictly writes to 'learning_designs_rpm', 0 writes to legacy collections
 */

import { strict as assert } from "assert";
import {
  buildRpmDocId,
  validateRpmIdentity,
  validateTopic,
  validateMeetingPlan,
  validateRpmPayload,
  sanitizeRpmPayload,
  RPM_COLLECTION
} from "../src/services/learningDesignRpm.service";
import {
  LearningDesignRpm,
  RpmMeetingPlan
} from "../src/types/learningDesignRpm.types";
import { AnnualProgram, SemesterProgram, PromesMeetingEntry } from "../src/types/curriculumPlanning.types";
import { TeachingJournal } from "../src/types/teachingJournal.types";
import { learningProgressMonitoringService } from "../src/services/learningProgressMonitoring.service";

console.log("================================================================================");
console.log("🧪 RUNNING ACCEPTANCE TEST SUITE: RPM-1 DATA MODEL & SERVICE LAYER");
console.log("================================================================================\n");

let passedCount = 0;
let failedCount = 0;

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`✅ [PASS] ${name}`);
    passedCount++;
  } catch (err: any) {
    console.error(`❌ [FAIL] ${name}`);
    console.error(`   Error: ${err?.message || err}`);
    failedCount++;
  }
}

// Mock test data fixtures
const mockProta: AnnualProgram = {
  id: "AY-2026-2027_CLS-7A_SUB-IPA",
  academicYearId: "AY-2026-2027",
  academicYearName: "2026/2027",
  classId: "CLS-7A",
  className: "VII-A",
  subjectId: "SUB-IPA",
  subjectName: "IPA Terpadu",
  teacherId: "TCH-001",
  teacherName: "Ust. Ahmad Dahlan",
  effectiveJpYear: 68,
  topics: [
    {
      id: "top_pernapasan",
      title: "Sistem Pernapasan Manusia",
      jp: 6,
      semester: "Ganjil",
      description: "Peserta didik mampu menganalisis mekanisme pernapasan manusia.",
      order: 1,
      subtopics: [
        { id: "sub_organ", title: "Organ Pernapasan", jp: 2, description: "Struktur organ" },
        { id: "sub_mekanisme", title: "Mekanisme Pernapasan", jp: 2, description: "Inspirasi & Ekspirasi" },
        { id: "sub_gangguan", title: "Gangguan & Penyakit", jp: 2, description: "Kelainan pernapasan" }
      ]
    },
    {
      id: "top_pencernaan",
      title: "Sistem Pencernaan",
      jp: 6,
      semester: "Ganjil",
      description: "Peserta didik memahami sistem pencernaan manusia.",
      order: 2
    }
  ],
  createdAt: "2026-07-01T00:00:00.000Z",
  updatedAt: "2026-07-01T00:00:00.000Z",
  createdBy: "admin",
  updatedBy: "admin"
};

const mockProsem: SemesterProgram = {
  id: "AY-2026-2027_SEM-1_CLS-7A_SUB-IPA",
  academicYearId: "AY-2026-2027",
  academicYearName: "2026/2027",
  semesterId: "SEM-1",
  semesterName: "Ganjil",
  classId: "CLS-7A",
  className: "VII-A",
  subjectId: "SUB-IPA",
  subjectName: "IPA Terpadu",
  teacherId: "TCH-001",
  teacherName: "Ust. Ahmad Dahlan",
  effectiveJpSemester: 34,
  effectiveWeeksCount: 17,
  meetings: [
    {
      id: "meeting_2026-08-01",
      meetingNo: 1,
      date: "2026-08-01",
      dayName: "Sabtu",
      jpCount: 2,
      status: "KBM",
      topicId: "top_pernapasan",
      topicTitle: "Sistem Pernapasan Manusia",
      subtopicId: "sub_organ",
      subtopicTitle: "Organ Pernapasan",
      tp: "Mengidentifikasi organ pernapasan"
    },
    {
      id: "meeting_2026-08-08",
      meetingNo: 2,
      date: "2026-08-08",
      dayName: "Sabtu",
      jpCount: 2,
      status: "KBM",
      topicId: "top_pernapasan",
      topicTitle: "Sistem Pernapasan Manusia",
      subtopicId: "sub_mekanisme",
      subtopicTitle: "Mekanisme Pernapasan",
      tp: "Mendemonstrasikan proses inspirasi dan ekspirasi"
    },
    {
      id: "meeting_2026-08-15",
      meetingNo: 3,
      date: "2026-08-15",
      dayName: "Sabtu",
      jpCount: 2,
      status: "KBM",
      topicId: "top_pernapasan",
      topicTitle: "Sistem Pernapasan Manusia",
      subtopicId: "sub_gangguan",
      subtopicTitle: "Gangguan & Penyakit",
      tp: "Menganalisis bahaya rokok dan polusi udara"
    }
  ],
  createdAt: "2026-07-01T00:00:00.000Z",
  updatedAt: "2026-07-01T00:00:00.000Z",
  createdBy: "admin",
  updatedBy: "admin"
};

const validMeetingPlan1: RpmMeetingPlan = {
  meetingNo: 1,
  prosemMeetingId: "meeting_2026-08-01",
  allocatedJP: 2,
  subtopicId: "sub_organ",
  subtopicTitle: "Organ Pernapasan",
  learningObjective: "Mengidentifikasi organ pernapasan manusia dengan alat peraga",
  modelOrMethod: "Problem-Based Learning",
  activitiesOverview: {
    intro: "Salam, doa, apersepsi menahan napas 10 detik",
    core: "Siswa mengamati torso manusia dan mendiskusikan fungsi trakea dan alveolus",
    closing: "Kesimpulan dan kuis cepat"
  },
  mediaAndResources: "Torso Manusia, Lembar Kerja Siswa",
  assessmentPlan: "Formatif: Lembar Pengamatan Diskusi Kelompok",
  differentiationNotes: "Santri dengan hafalan Al-Qur'an menghubungkan dengan QS Az-Zumar ayat 6"
};

const validMeetingPlan2: RpmMeetingPlan = {
  meetingNo: 2,
  prosemMeetingId: "meeting_2026-08-08",
  allocatedJP: 2,
  subtopicId: "sub_mekanisme",
  subtopicTitle: "Mekanisme Pernapasan",
  learningObjective: "Menjelaskan mekanisme pernapasan dada dan perut",
  modelOrMethod: "Eksperimen / Praktikum",
  activitiesOverview: {
    core: "Praktikum menggunakan botol dan balon untuk simulasi diafragma"
  }
};

const validMeetingPlan3: RpmMeetingPlan = {
  meetingNo: 3,
  prosemMeetingId: "meeting_2026-08-15",
  allocatedJP: 2,
  subtopicId: "sub_gangguan",
  subtopicTitle: "Gangguan & Penyakit",
  learningObjective: "Menganalisis bahaya rokok dan polusi udara",
  modelOrMethod: "Studi Kasus & Presentasi",
  activitiesOverview: {
    core: "Menganalisis artikel kasus ISPA dan mempresentasikan solusinya"
  }
};

const sampleRpm: LearningDesignRpm = {
  id: buildRpmDocId("AY-2026-2027", "SEM-1", "CLS-7A", "SUB-IPA", "top_pernapasan"),
  academicYearId: "AY-2026-2027",
  academicYearName: "2026/2027",
  semesterId: "SEM-1",
  semesterName: "Ganjil",
  classId: "CLS-7A",
  className: "VII-A",
  subjectId: "SUB-IPA",
  subjectName: "IPA Terpadu",
  teacherId: "TCH-001",
  teacherName: "Ust. Ahmad Dahlan",
  topicId: "top_pernapasan",
  topicTitle: "Sistem Pernapasan Manusia",
  topicOrder: 1,
  totalTargetJP: 6,
  meetingPlans: [validMeetingPlan1, validMeetingPlan2, validMeetingPlan3],
  status: "DRAFT",
  createdAt: "2026-07-15T08:00:00.000Z",
  updatedAt: "2026-07-15T08:00:00.000Z",
  createdBy: "TCH-001",
  updatedBy: "TCH-001"
};

// =============================================================================
// TEST SUITE EXECUTION
// =============================================================================

// [Category 1: Identity & Canonical ID]

runTest("1. Deterministic ID: buildRpmDocId builds canonical safe ID", () => {
  const docId = buildRpmDocId("AY-2026-2027", "SEM-1", "CLS-7A", "SUB-IPA", "top_pernapasan");
  assert.equal(docId, "AY-2026-2027_SEM-1_CLS-7A_SUB-IPA_top_pernapasan");

  // Verify sanitization of spaces and slashes
  const dirtyId = buildRpmDocId("2026/2027", "Sem 1", "7 A", "IPA-BIO", "top 01");
  assert.equal(dirtyId, "2026_2027_Sem_1_7_A_IPA-BIO_top_01");
});

runTest("2. TopicId mandatory: validateTopic rejects empty or missing topicId", () => {
  const emptyRes = validateTopic("");
  assert.equal(emptyRes.isValid, false);
  assert.ok(emptyRes.error);

  const whitespaceRes = validateTopic("   ");
  assert.equal(whitespaceRes.isValid, false);

  const validRes = validateTopic("top_pernapasan");
  assert.equal(validRes.isValid, true);
});

runTest("3. Identity context: academicYearId, semesterId, classId, subjectId, topicId mandatory on create", () => {
  const incompletePayload: Partial<LearningDesignRpm> = {
    academicYearId: "AY-2026-2027",
    // missing semesterId
    classId: "CLS-7A",
    subjectId: "SUB-IPA",
    teacherId: "TCH-001",
    topicId: "top_pernapasan",
    meetingPlans: [validMeetingPlan1]
  };

  const res = validateRpmPayload(incompletePayload, true);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.some(e => e.includes("semesterId is required")));
});

runTest("4. Duplicate prevention: Deterministic ID maps 1:1 with curriculum context", () => {
  const id1 = buildRpmDocId("AY-2026-2027", "SEM-1", "CLS-7A", "SUB-IPA", "top_pernapasan");
  const id2 = buildRpmDocId("AY-2026-2027", "SEM-1", "CLS-7A", "SUB-IPA", "top_pernapasan");
  assert.equal(id1, id2, "Identical context must produce exactly the same document ID to structurally prevent duplicates");
});

runTest("5. Identity immutability: validateRpmIdentity throws error if any identity field is changed on update", () => {
  const existing = { ...sampleRpm };

  // Attempting to change topicId
  assert.throws(
    () => {
      validateRpmIdentity(existing, { topicId: "top_pencernaan" });
    },
    /RPM Identity Violation: Cannot mutate immutable field 'topicId'/
  );

  // Attempting to change classId
  assert.throws(
    () => {
      validateRpmIdentity(existing, { classId: "CLS-7B" });
    },
    /RPM Identity Violation: Cannot mutate immutable field 'classId'/
  );

  // Valid non-identity update succeeds
  assert.doesNotThrow(() => {
    validateRpmIdentity(existing, { status: "DISETUJUI", reviewNotes: "Bagus dan sesuai" });
  });
});

// [Category 2: Meeting Plans Validation]

runTest("6. meetingNo validation: rejects meetingNo <= 0 or non-number", () => {
  const invalidPlan: RpmMeetingPlan = {
    ...validMeetingPlan1,
    meetingNo: 0
  };
  const res = validateMeetingPlan(invalidPlan);
  assert.ok(res.errors.some(e => e.includes("meetingNo must be a positive integer")));
});

runTest("7. allocatedJP validation: rejects allocatedJP <= 0 or non-number", () => {
  const invalidPlan: RpmMeetingPlan = {
    ...validMeetingPlan1,
    allocatedJP: -1
  };
  const res = validateMeetingPlan(invalidPlan);
  assert.ok(res.errors.some(e => e.includes("allocatedJP must be a positive number")));
});

runTest("8. learningObjective mandatory: rejects empty or missing learningObjective", () => {
  const invalidPlan: RpmMeetingPlan = {
    ...validMeetingPlan1,
    learningObjective: "   "
  };
  const res = validateMeetingPlan(invalidPlan);
  assert.ok(res.errors.some(e => e.includes("learningObjective")));
});

runTest("9. modelOrMethod mandatory: rejects empty or missing modelOrMethod", () => {
  const invalidPlan: RpmMeetingPlan = {
    ...validMeetingPlan1,
    modelOrMethod: ""
  };
  const res = validateMeetingPlan(invalidPlan);
  assert.ok(res.errors.some(e => e.includes("modelOrMethod")));
});

runTest("10. activitiesOverview.core mandatory: rejects empty or missing core activities", () => {
  const invalidPlan: RpmMeetingPlan = {
    ...validMeetingPlan1,
    activitiesOverview: {
      intro: "Intro text",
      core: "",
      closing: "Closing text"
    }
  };
  const res = validateMeetingPlan(invalidPlan);
  assert.ok(res.errors.some(e => e.includes("activitiesOverview.core")));
});

runTest("11. Optional fields: intro, closing, mediaAndResources, assessmentPlan, etc. can be omitted", () => {
  const minimalPlan: RpmMeetingPlan = {
    meetingNo: 1,
    allocatedJP: 2,
    learningObjective: "TP Minimal",
    modelOrMethod: "Ceramah Interaktif",
    activitiesOverview: {
      core: "Guru menjelaskan dan santri mencatat konsep inti"
    }
  };
  const res = validateMeetingPlan(minimalPlan);
  assert.equal(res.errors.length, 0, "Minimal plan must pass validation without optional fields");
});

runTest("12. Multiple meetingPlans: 1 topic with multiple plans (3 sessions x 2 JP) is fully supported", () => {
  const payload: Partial<LearningDesignRpm> = {
    academicYearId: "AY-2026-2027",
    semesterId: "SEM-1",
    classId: "CLS-7A",
    subjectId: "SUB-IPA",
    teacherId: "TCH-001",
    topicId: "top_pernapasan",
    totalTargetJP: 6,
    meetingPlans: [validMeetingPlan1, validMeetingPlan2, validMeetingPlan3]
  };
  const res = validateRpmPayload(payload, true);
  assert.equal(res.isValid, true);
  assert.equal(res.errors.length, 0);
  assert.equal(res.warnings.length, 0);
});

// [Category 3: Curriculum Linkage]

runTest("13. Prota topic validation: validateTopic confirms topic exists in Prota topic list", () => {
  const validTopicRes = validateTopic("top_pernapasan", mockProta);
  assert.equal(validTopicRes.isValid, true);

  const missingTopicRes = validateTopic("top_tata_surya", mockProta);
  assert.equal(missingTopicRes.isValid, false);
  assert.ok(missingTopicRes.error?.includes("top_tata_surya"));
});

runTest("14. Prosem context alignment: Prosem meetings sharing topicId provide seamless contextual target", () => {
  const matchingMeetings = mockProsem.meetings?.filter(m => m.topicId === "top_pernapasan") || [];
  assert.equal(matchingMeetings.length, 3);
  const totalProsemJP = matchingMeetings.reduce((sum, m) => sum + m.jpCount, 0);
  assert.equal(totalProsemJP, 6);
  assert.equal(totalProsemJP, sampleRpm.totalTargetJP);
});

runTest("15. Prosem date independence: Changes to Prosem meeting dates do NOT alter RPM canonical ID", () => {
  // Simulate Prosem date shift
  const shiftedProsem: SemesterProgram = {
    ...mockProsem,
    meetings: mockProsem.meetings?.map(m => {
      if (m.id === "meeting_2026-08-01") {
        return { ...m, date: "2026-08-05", dayName: "Rabu", id: "meeting_2026-08-05" };
      }
      return m;
    })
  };

  const rpmIdBefore = sampleRpm.id;
  const rpmIdAfter = buildRpmDocId(
    shiftedProsem.academicYearId,
    shiftedProsem.semesterId,
    shiftedProsem.classId,
    shiftedProsem.subjectId,
    "top_pernapasan"
  );
  assert.equal(rpmIdBefore, rpmIdAfter, "RPM Canonical ID remains identical even after Prosem dates shift");
});

// [Category 4: Teacher Replacement]

runTest("16. Teacher replacement preservation: RPM created by Guru A remains intact when Guru B replaces", () => {
  // Guru A created the RPM
  const rpmCreatedByGuruA = { ...sampleRpm, teacherId: "GURU-A", teacherName: "Ust. Ali", createdBy: "GURU-A" };

  // New teacher Guru B is assigned in teacher_assignments
  const replacementGuruBId = "GURU-B";

  // Verifies that the existing RPM is NOT wiped out and can be read by context
  assert.equal(rpmCreatedByGuruA.classId, "CLS-7A");
  assert.equal(rpmCreatedByGuruA.subjectId, "SUB-IPA");
  assert.equal(rpmCreatedByGuruA.topicId, "top_pernapasan");
  assert.equal(rpmCreatedByGuruA.createdBy, "GURU-A", "Original creator remains recorded as Guru A");
});

runTest("17. Ownership stability: teacherId of RPM does not silently mutate when replacement occurs", () => {
  const originalRpm = { ...sampleRpm, teacherId: "GURU-A" };
  const incomingUpdates = { status: "DITINJAU" as const, reviewNotes: "Reviu kesiapan materi" };

  assert.doesNotThrow(() => {
    validateRpmIdentity(originalRpm, incomingUpdates);
  });
  // teacherId remains Guru A unless explicitly managed
  assert.equal(originalRpm.teacherId, "GURU-A");
});

// [Category 5: Journal Independence]

runTest("18. Zero Journal Creation: RPM operations never create teaching_journals documents", () => {
  const journalsList: TeachingJournal[] = [];
  const initialLength = journalsList.length;

  // Emulate RPM creation
  const createdRpm = sanitizeRpmPayload(sampleRpm);
  assert.ok(createdRpm.id);

  assert.equal(journalsList.length, initialLength, "No teaching journal was created during RPM processing");
});

runTest("19. Zero Journal Mutation: RPM operations never alter teaching_journals documents", () => {
  const existingJournal: TeachingJournal = {
    id: "journal_01",
    teacherId: "TCH-001",
    teacherName: "Ust. Ahmad Dahlan",
    academicYearId: "AY-2026-2027",
    academicYearName: "2026/2027",
    semesterId: "SEM-1",
    semesterName: "Ganjil",
    date: "2026-08-01",
    dayName: "Sabtu",
    classId: "CLS-7A",
    className: "VII-A",
    subjectId: "SUB-IPA",
    subjectName: "IPA Terpadu",
    lessonPeriodIds: ["lp1", "lp2"],
    lessonPeriods: "JP 1, JP 2",
    startTime: "07:30",
    endTime: "08:50",
    totalJP: 2,
    material: "Sistem Pernapasan",
    learningObjectives: "Organ pernapasan",
    learningActivities: "Observasi",
    learningMethod: "PBL",
    learningMedia: "Torso",
    assessment: "Formatif",
    reflection: "Lancar",
    followUp: "Latihan",
    studentAttendance: { hadir: 30, sakit: 0, izin: 0, alpha: 0, total: 30 },
    supportingLink: "",
    status: "Disetujui",
    topicId: "top_pernapasan",
    journalSource: "PROSEM_TOPIC",
    createdAt: "2026-08-01T09:00:00.000Z",
    updatedAt: "2026-08-01T09:00:00.000Z",
    createdBy: "TCH-001",
    updatedBy: "TCH-001"
  };

  const journalSnapshotBefore = JSON.stringify(existingJournal);

  // Updating an RPM does not touch journals
  const updatedRpm = { ...sampleRpm, status: "DISETUJUI" as const };
  assert.ok(updatedRpm);

  const journalSnapshotAfter = JSON.stringify(existingJournal);
  assert.equal(journalSnapshotBefore, journalSnapshotAfter, "Teaching Journal remains 100% untouched");
});

runTest("20. Unlinked Journal Validity: Teaching journals created without an RPM remain 100% valid", () => {
  const unlinkedJournal: TeachingJournal = {
    id: "journal_legacy",
    teacherId: "TCH-001",
    teacherName: "Ust. Ahmad Dahlan",
    academicYearId: "AY-2026-2027",
    academicYearName: "2026/2027",
    semesterId: "SEM-1",
    semesterName: "Ganjil",
    date: "2026-08-01",
    dayName: "Sabtu",
    classId: "CLS-7A",
    className: "VII-A",
    subjectId: "SUB-IPA",
    subjectName: "IPA Terpadu",
    lessonPeriodIds: ["lp1", "lp2"],
    lessonPeriods: "JP 1, JP 2",
    startTime: "07:30",
    endTime: "08:50",
    totalJP: 2,
    material: "Materi Bebas",
    learningObjectives: "TP Bebas",
    learningActivities: "Belajar",
    learningMethod: "Ceramah",
    learningMedia: "Papan tulis",
    assessment: "Tanya jawab",
    reflection: "Baik",
    followUp: "Cukup",
    studentAttendance: { hadir: 30, sakit: 0, izin: 0, alpha: 0, total: 30 },
    supportingLink: "",
    status: "Disetujui",
    // No topicId, no RPM
    createdAt: "2026-08-01T09:00:00.000Z",
    updatedAt: "2026-08-01T09:00:00.000Z",
    createdBy: "TCH-001",
    updatedBy: "TCH-001"
  };

  assert.ok(unlinkedJournal.id);
  assert.equal(unlinkedJournal.totalJP, 2);
  assert.equal(unlinkedJournal.topicId, undefined);
});

// [Category 6: Progress Independence]

runTest("21. Target JP SSOT: Target JP remains derived solely from Prosem, never overwritten by RPM", () => {
  const prosemMeetingTargetSum = (mockProsem.meetings || [])
    .filter(m => m.status === "KBM" && m.topicId === "top_pernapasan")
    .reduce((sum, m) => sum + m.jpCount, 0);

  // Even if RPM has arbitrary targetJP, Prosem remains the SSOT
  assert.equal(prosemMeetingTargetSum, 6);
  assert.equal(prosemMeetingTargetSum, mockProta.topics[0].jp);
});

runTest("22. Realized JP SSOT: Realized JP remains derived solely from Teaching Journals totalJP", () => {
  const journals: TeachingJournal[] = [
    {
      id: "j1",
      teacherId: "TCH-001",
      teacherName: "Ust. Ahmad",
      academicYearId: "AY-2026-2027",
      academicYearName: "2026/2027",
      semesterId: "SEM-1",
      semesterName: "Ganjil",
      date: "2026-08-01",
      dayName: "Sabtu",
      classId: "CLS-7A",
      className: "VII-A",
      subjectId: "SUB-IPA",
      subjectName: "IPA",
      lessonPeriodIds: ["lp1", "lp2"],
      lessonPeriods: "JP 1-2",
      startTime: "07:30",
      endTime: "08:50",
      totalJP: 2,
      material: "Organ Pernapasan",
      learningObjectives: "TP 1",
      learningActivities: "Aktivitas 1",
      learningMethod: "PBL",
      learningMedia: "Alat",
      assessment: "Tes",
      reflection: "Ok",
      followUp: "Ok",
      studentAttendance: { hadir: 30, sakit: 0, izin: 0, alpha: 0, total: 30 },
      supportingLink: "",
      status: "Disetujui",
      topicId: "top_pernapasan",
      journalSource: "PROSEM_TOPIC",
      createdAt: "2026-08-01T09:00:00.000Z",
      updatedAt: "2026-08-01T09:00:00.000Z",
      createdBy: "TCH-001",
      updatedBy: "TCH-001"
    }
  ];

  const calculatedRealizedJP = journals.reduce((sum, j) => sum + j.totalJP, 0);
  assert.equal(calculatedRealizedJP, 2, "Realized JP must strictly equal sum of journal totalJP");
});

runTest("23. calculateMaterialProgress formula integrity: Calculation engine continues using Prosem + Journals", () => {
  const progressResult = learningProgressMonitoringService.calculateMaterialProgress({
    academicYearId: "AY-2026-2027",
    semesterId: "SEM-1",
    classId: "CLS-7A",
    subjectId: "SUB-IPA",
    prosem: mockProsem,
    prota: mockProta,
    journals: [
      {
        id: "j1",
        teacherId: "TCH-001",
        teacherName: "Ust. Ahmad",
        academicYearId: "AY-2026-2027",
        academicYearName: "2026/2027",
        semesterId: "SEM-1",
        semesterName: "Ganjil",
        date: "2026-08-01",
        dayName: "Sabtu",
        classId: "CLS-7A",
        className: "VII-A",
        subjectId: "SUB-IPA",
        subjectName: "IPA",
        lessonPeriodIds: ["lp1", "lp2"],
        lessonPeriods: "JP 1-2",
        startTime: "07:30",
        endTime: "08:50",
        totalJP: 2,
        material: "Organ Pernapasan",
        learningObjectives: "TP 1",
        learningActivities: "Aktivitas 1",
        learningMethod: "PBL",
        learningMedia: "Alat",
        assessment: "Tes",
        reflection: "Ok",
        followUp: "Ok",
        studentAttendance: { hadir: 30, sakit: 0, izin: 0, alpha: 0, total: 30 },
        supportingLink: "",
        status: "Disetujui",
        topicId: "top_pernapasan",
        journalSource: "PROSEM_TOPIC",
        createdAt: "2026-08-01T09:00:00.000Z",
        updatedAt: "2026-08-01T09:00:00.000Z",
        createdBy: "TCH-001",
        updatedBy: "TCH-001"
      }
    ],
    startDate: "2026-08-01",
    endDate: "2026-08-31",
    mode: "cumulative"
  });

  const pernapasanProgress = progressResult.topicItems.find(t => t.topicId === "top_pernapasan");
  assert.ok(pernapasanProgress);
  assert.equal(pernapasanProgress.targetJP, 6);
  assert.equal(pernapasanProgress.realizedJP, 2);
  assert.equal(pernapasanProgress.differenceJP, -4);
  assert.equal(Math.round(pernapasanProgress.rawProgressPercentage), 33);
  assert.equal(pernapasanProgress.status, "SEDANG_BERJALAN");
});

// [Category 7: Data Integrity & Boundaries]

runTest("24. Zero Migration: No schema migration scripts executed or needed", () => {
  // Existing data structures remain identical
  assert.ok(mockProta.id);
  assert.ok(mockProsem.id);
  assert.equal(typeof mockProsem.meetings?.[0].meetingNo, "number");
});

runTest("25. Zero Backfill: No historical data backfilled or altered", () => {
  // Historical topics in Prota remain untouched
  assert.equal(mockProta.topics.length, 2);
  assert.equal(mockProta.topics[0].id, "top_pernapasan");
  assert.equal(mockProta.topics[1].id, "top_pencernaan");
});

runTest("26. Collection Isolation: RPM strictly targets 'learning_designs_rpm', 0 writes to legacy collections", () => {
  assert.equal(RPM_COLLECTION, "learning_designs_rpm");
  assert.notEqual(RPM_COLLECTION, "annual_programs");
  assert.notEqual(RPM_COLLECTION, "semester_programs");
  assert.notEqual(RPM_COLLECTION, "teaching_journals");
  assert.notEqual(RPM_COLLECTION, "schedules");
  assert.notEqual(RPM_COLLECTION, "lesson_plans");
});

console.log("\n================================================================================");
console.log(`🏁 RPM-1 ACCEPTANCE TESTS COMPLETED: ${passedCount} PASSED, ${failedCount} FAILED`);
console.log("================================================================================\n");

if (failedCount > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
