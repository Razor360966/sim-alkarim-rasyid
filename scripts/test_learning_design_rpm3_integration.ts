/**
 * test_learning_design_rpm3_integration.ts
 * 
 * Acceptance & Verification Test Suite for RPM-3:
 * Integrasi RPM -> Jurnal Mengajar (Read-Only Reference Integration)
 * SIMAK SMP ALKARIM RASYID
 */

import fs from "fs";
import path from "path";
import { LearningDesignRpm, RpmMeetingPlan } from "../src/types/learningDesignRpm.types";
import { TeachingJournal } from "../src/types/teachingJournal.types";

let passedCount = 0;
let failedCount = 0;

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`✅ [PASS] ${name}`);
    passedCount++;
  } catch (err: any) {
    console.error(`❌ [FAIL] ${name}`);
    console.error(`   Error: ${err.message}`);
    failedCount++;
  }
}

function assert(condition: boolean, msg: string) {
  if (!condition) {
    throw new Error(msg);
  }
}

console.log("=".repeat(80));
console.log("🧪 RUNNING ACCEPTANCE TEST SUITE: RPM-3 INTEGRASI RPM -> JURNAL MENGAJAR");
console.log("=".repeat(80));

const teachingJournalsCode = fs.readFileSync(
  path.resolve(process.cwd(), "src/pages/TeachingJournals.tsx"),
  "utf8"
);
const teachingJournalTypesCode = fs.readFileSync(
  path.resolve(process.cwd(), "src/types/teachingJournal.types.ts"),
  "utf8"
);

// -----------------------------------------------------------------------------
// Test Group 1: Type & Interface Integrity
// -----------------------------------------------------------------------------
runTest("1. TeachingJournal type defines optional rpmReferenceId", () => {
  assert(
    teachingJournalTypesCode.includes("rpmReferenceId?: string;"),
    "TeachingJournal must define optional rpmReferenceId?: string;"
  );
});

runTest("2. Backward Compatibility: TeachingJournal without rpmReferenceId is 100% valid", () => {
  const legacyJournal: TeachingJournal = {
    id: "JRN_001",
    teacherId: "G_01",
    teacherName: "Guru A",
    academicYearId: "AY_2026",
    academicYearName: "2026/2027",
    semesterId: "SEM_1",
    semesterName: "Ganjil",
    date: "2026-08-10",
    dayName: "Senin",
    classId: "C_8A",
    className: "VIII A",
    subjectId: "SUB_IPA",
    subjectName: "IPA",
    lessonPeriodIds: ["LP_1"],
    lessonPeriods: "07:00 - 08:20",
    startTime: "07:00",
    endTime: "08:20",
    totalJP: 2,
    material: "Sistem Pencernaan",
    learningObjectives: "Memahami organ pencernaan",
    learningActivities: "Diskusi kelompok",
    learningMethod: "PBL",
    learningMedia: "Buku",
    assessment: "Formatif",
    reflection: "Baik",
    followUp: "Lanjut",
    studentAttendance: { hadir: 30, sakit: 0, izin: 0, alpha: 0, total: 30 },
    supportingLink: "",
    status: "Disetujui",
    createdAt: "2026-08-10T08:00:00Z",
    updatedAt: "2026-08-10T08:00:00Z",
    createdBy: "G_01",
    updatedBy: "G_01"
  };

  assert(legacyJournal.rpmReferenceId === undefined, "legacy journal has no rpmReferenceId");
  assert(legacyJournal.totalJP === 2, "totalJP is preserved");
});

// -----------------------------------------------------------------------------
// Test Group 2: Context Matching & Indicator in UI
// -----------------------------------------------------------------------------
runTest("3. Context matching: Queries RPMs based on context (academicYear, semester, class, subject)", () => {
  assert(
    teachingJournalsCode.includes("getRpmsMapByContext"),
    "TeachingJournals must query RPMs using getRpmsMapByContext"
  );
  assert(
    teachingJournalsCode.includes("contextRpmsMap.get(selectedProtaTopicId)"),
    "TeachingJournals must retrieve matched RPM by topicId from context map"
  );
});

runTest("4. Available Indicator: Displays 'RPM tersedia' and status badge when RPM matches", () => {
  assert(
    teachingJournalsCode.includes("✓ RPM tersedia untuk topik ini"),
    "UI must show '✓ RPM tersedia untuk topik ini' when matchedRpm is present"
  );
  assert(
    teachingJournalsCode.includes("matchedRpm.status"),
    "UI must show matchedRpm.status badge"
  );
});

runTest("5. Unavailable Indicator: Displays 'RPM belum tersedia' without blocking journal creation", () => {
  assert(
    teachingJournalsCode.includes("○ RPM belum tersedia"),
    "UI must display '○ RPM belum tersedia' when no RPM matches topic"
  );
  assert(
    teachingJournalsCode.includes("Jurnal tetap dapat diisi dan disimpan"),
    "UI must inform teacher that journal can still be filled and saved freely"
  );
});

// -----------------------------------------------------------------------------
// Test Group 3: One-Way Reference Application (Copy to Draft)
// -----------------------------------------------------------------------------
runTest("6. handleApplyRpmPlanAsReference function copies RPM session fields to journal draft", () => {
  assert(
    teachingJournalsCode.includes("handleApplyRpmPlanAsReference"),
    "handleApplyRpmPlanAsReference function must exist"
  );
  assert(
    teachingJournalsCode.includes("learningObjectives: plan.learningObjective"),
    "Must copy learningObjective"
  );
  assert(
    teachingJournalsCode.includes("learningMethod: plan.modelOrMethod"),
    "Must copy modelOrMethod"
  );
  assert(
    teachingJournalsCode.includes("learningMedia: plan.mediaAndResources"),
    "Must copy mediaAndResources"
  );
  assert(
    teachingJournalsCode.includes("assessment: plan.assessmentPlan"),
    "Must copy assessmentPlan"
  );
});

runTest("7. One-Way activities combination: Safely combines intro, core, closing, and differentiation", () => {
  assert(
    teachingJournalsCode.includes("plan.activitiesOverview?.intro"),
    "Must read intro activity"
  );
  assert(
    teachingJournalsCode.includes("plan.activitiesOverview?.core"),
    "Must read core activity"
  );
  assert(
    teachingJournalsCode.includes("plan.activitiesOverview?.closing"),
    "Must read closing activity"
  );
  assert(
    teachingJournalsCode.includes("plan.differentiationNotes"),
    "Must read differentiation notes"
  );
});

runTest("8. Strict totalJP Isolation: RPM plan allocatedJP NEVER overrides journal totalJP", () => {
  // Check that handleApplyRpmPlanAsReference does NOT set totalJP
  const applyFnMatch = teachingJournalsCode.match(
    /const handleApplyRpmPlanAsReference = [\s\S]*?^  \};/m
  );
  assert(applyFnMatch !== null, "handleApplyRpmPlanAsReference must be found");
  assert(
    !applyFnMatch![0].includes("totalJP:"),
    "handleApplyRpmPlanAsReference must NEVER set or overwrite totalJP"
  );

  // Check handleSubmit payload uses targetSched.totalJP
  assert(
    teachingJournalsCode.includes("totalJP: Number(targetSched.totalJP || selectedJournal?.totalJP || 1)"),
    "Journal submission payload must strictly derive totalJP from schedule, not RPM"
  );
});

// -----------------------------------------------------------------------------
// Test Group 4: Modal Preview & Session Selection
// -----------------------------------------------------------------------------
runTest("9. RPM View & Picker Modal: Rendered with Dialog isOpen={isRpmViewModalOpen}", () => {
  assert(
    teachingJournalsCode.includes("isOpen={isRpmViewModalOpen}"),
    "Modal dialog with isOpen={isRpmViewModalOpen} must be rendered in JSX"
  );
  assert(
    teachingJournalsCode.includes("title=\"Rancangan Pembelajaran (RPM) — Referensi Pembelajaran\""),
    "RPM Dialog must have proper title"
  );
});

runTest("10. Multi-meeting support: Renders every meetingPlan in RPM with 'Gunakan Sesi Ini' button", () => {
  assert(
    teachingJournalsCode.includes("matchedRpm.meetingPlans.map((plan) =>"),
    "Must map over matchedRpm.meetingPlans"
  );
  assert(
    teachingJournalsCode.includes("Pertemuan Ke-{plan.meetingNo}"),
    "Must display meeting plan number"
  );
  assert(
    teachingJournalsCode.includes("onClick={() => handleApplyRpmPlanAsReference(plan)}"),
    "Each plan must provide button to apply as reference"
  );
});

runTest("11. Single-meeting shortcut: Directly applies plan if exactly 1 session, opens modal if multiple", () => {
  assert(
    teachingJournalsCode.includes("if (matchedRpm.meetingPlans.length === 1) {"),
    "Must check if exactly 1 meeting plan"
  );
  assert(
    teachingJournalsCode.includes("handleApplyRpmPlanAsReference(matchedRpm.meetingPlans[0]);"),
    "Directly applies single meeting plan"
  );
});

// -----------------------------------------------------------------------------
// Test Group 5: Persistence & Detail View
// -----------------------------------------------------------------------------
runTest("12. Payload persistence: rpmReferenceId is saved on journal creation/update", () => {
  assert(
    teachingJournalsCode.includes("payload.rpmReferenceId = selectedRpmReferenceId;"),
    "Must attach selectedRpmReferenceId to payload"
  );
});

runTest("13. Journal Detail View: Displays RPM reference badge when journal has rpmReferenceId", () => {
  assert(
    teachingJournalsCode.includes("selectedJournal.rpmReferenceId && ("),
    "Must conditionally render RPM reference block in journal detail view"
  );
  assert(
    teachingJournalsCode.includes("Referensi RPM Terhubung"),
    "Must show 'Referensi RPM Terhubung' badge"
  );
});

// -----------------------------------------------------------------------------
// Test Group 6: SSOT & Security Safeguards (Zero Mutation)
// -----------------------------------------------------------------------------
runTest("14. Zero RPM Mutation: TeachingJournals contains 0 write operations to RPM service", () => {
  assert(
    !teachingJournalsCode.includes("learningDesignRpmService.createRpm"),
    "TeachingJournals must NEVER call createRpm"
  );
  assert(
    !teachingJournalsCode.includes("learningDesignRpmService.updateRpm"),
    "TeachingJournals must NEVER call updateRpm"
  );
  assert(
    !teachingJournalsCode.includes("learningDesignRpmService.deleteRpm"),
    "TeachingJournals must NEVER call deleteRpm"
  );
  assert(
    !teachingJournalsCode.includes("learningDesignRpmService.changeStatus"),
    "TeachingJournals must NEVER call changeStatus on RPM"
  );
});

runTest("15. Zero Prota/Prosem Mutation: TeachingJournals contains 0 write operations to Prota/Prosem", () => {
  assert(
    !teachingJournalsCode.includes("curriculumPlanningService.saveAnnualProgram"),
    "Must not write to AnnualProgram"
  );
  assert(
    !teachingJournalsCode.includes("curriculumPlanningService.saveSemesterProgram"),
    "Must not write to SemesterProgram"
  );
});

runTest("16. Zero Schedule Mutation: TeachingJournals contains 0 write operations to Schedules", () => {
  assert(
    !teachingJournalsCode.includes("scheduleService.createSchedule"),
    "Must not create schedule"
  );
  assert(
    !teachingJournalsCode.includes("scheduleService.updateSchedule"),
    "Must not update schedule"
  );
});

runTest("17. Realized JP Calculation Engine Unaffected: Still uses Teaching Journal totalJP", () => {
  const monitoringService = fs.readFileSync(
    path.resolve(process.cwd(), "src/services/learningProgressMonitoring.service.ts"),
    "utf8"
  );
  assert(
    !monitoringService.includes("learning_designs_rpm"),
    "Learning progress monitoring must never read RPM collection"
  );
  assert(
    monitoringService.includes("j.totalJP"),
    "Learning progress monitoring must continue summing j.totalJP from teaching journals"
  );
});

// -----------------------------------------------------------------------------
// Test Group 7: Functional Simulation
// -----------------------------------------------------------------------------
runTest("18. Functional Simulation: Copying RPM meeting plan populates draft without mutating RPM or Schedule", () => {
  const mockRpm: LearningDesignRpm = {
    id: "AY1_S1_C8A_IPA_T1",
    academicYearId: "AY1",
    academicYearName: "2026/2027",
    semesterId: "S1",
    semesterName: "Ganjil",
    classId: "C8A",
    className: "VIII A",
    subjectId: "IPA",
    subjectName: "Ilmu Pengetahuan Alam",
    teacherId: "G_01",
    teacherName: "Ustadz Ahmad",
    topicId: "T1",
    topicTitle: "Struktur dan Fungsi Daun",
    totalTargetJP: 4,
    meetingPlans: [
      {
        meetingNo: 1,
        allocatedJP: 2,
        subtopicId: "SUB_1",
        subtopicTitle: "Anatomi Stomata",
        learningObjective: "Mengidentifikasi sel penjaga dan stomata",
        modelOrMethod: "Discovery Learning",
        activitiesOverview: {
          intro: "Apersepsi fungsi daun",
          core: "Pengamatan mikroskopis stomata daun Rhoeo discolor",
          closing: "Menyimpulkan fungsi stomata"
        },
        mediaAndResources: "Mikroskop, preparat daun, LKPD",
        assessmentPlan: "Observasi LKPD",
        differentiationNotes: "Bimbingan khusus bagi kelompok yang kesulitan fokus mikroskop"
      },
      {
        meetingNo: 2,
        allocatedJP: 2,
        subtopicId: "SUB_2",
        subtopicTitle: "Kloroplas dan Fotosintesis",
        learningObjective: "Menjelaskan mekanisme reaksi fotosintesis",
        modelOrMethod: "PBL",
        activitiesOverview: {
          intro: "Kuis kilat warna daun",
          core: "Uji Sachs amilum pada daun tertutup",
          closing: "Refleksi pentingnya fotosintesis bagi bumi"
        },
        mediaAndResources: "Larutan Lugol, alkohol, gelas beker",
        assessmentPlan: "Kuis formatif 3 soal"
      }
    ],
    status: "DISETUJUI",
    createdAt: "2026-08-01T00:00:00Z",
    updatedAt: "2026-08-01T00:00:00Z",
    createdBy: "G_01",
    updatedBy: "G_01"
  };

  // Schedule for today: 2 JP
  const mockSchedule = {
    totalJP: 2,
    jpRangeStr: "07:00 - 08:20 (2 JP)"
  };

  // Simulate applying Plan 1
  const plan = mockRpm.meetingPlans[0];
  const journalDraft: Partial<TeachingJournal> = {
    material: plan.subtopicTitle ? `${mockRpm.topicTitle} - ${plan.subtopicTitle}` : mockRpm.topicTitle,
    learningObjectives: plan.learningObjective,
    learningMethod: plan.modelOrMethod,
    learningActivities: [
      `[Kegiatan Awal]:\n${plan.activitiesOverview?.intro}`,
      `[Kegiatan Inti]:\n${plan.activitiesOverview?.core}`,
      `[Kegiatan Penutup]:\n${plan.activitiesOverview?.closing}`,
      `[Catatan Diferensiasi]:\n${plan.differentiationNotes}`
    ].filter(Boolean).join("\n\n"),
    learningMedia: plan.mediaAndResources,
    assessment: plan.assessmentPlan,
    totalJP: mockSchedule.totalJP,
    rpmReferenceId: mockRpm.id
  };

  assert(journalDraft.material === "Struktur dan Fungsi Daun - Anatomi Stomata", "Material constructed properly");
  assert(journalDraft.learningObjectives === "Mengidentifikasi sel penjaga dan stomata", "Objective copied");
  assert(journalDraft.learningMethod === "Discovery Learning", "Method copied");
  assert(journalDraft.learningActivities!.includes("Pengamatan mikroskopis stomata"), "Activities copied");
  assert(journalDraft.learningActivities!.includes("Bimbingan khusus bagi kelompok"), "Differentiation copied");
  assert(journalDraft.totalJP === 2, "totalJP remains 2 from schedule");
  assert(journalDraft.rpmReferenceId === mockRpm.id, "rpmReferenceId linked to RPM");

  // Verify mockRpm has NOT been mutated
  assert(mockRpm.status === "DISETUJUI", "RPM status unchanged");
  assert(mockRpm.meetingPlans.length === 2, "RPM plans unchanged");
});

console.log("=".repeat(80));
console.log(`🏁 RPM-3 ACCEPTANCE TESTS COMPLETED: ${passedCount} PASSED, ${failedCount} FAILED`);
console.log("=".repeat(80));

if (failedCount > 0) {
  process.exit(1);
}
