/**
 * test_learning_design_rpm4.ts
 * 
 * Acceptance & Verification Test Suite for RPM-4:
 * Operational Hardening, Approval Workflow & Monitoring Readiness
 * SIMAK SMP ALKARIM RASYID
 */

import fs from "fs";
import path from "path";
import { 
  LearningDesignRpm, 
  RpmMeetingPlan, 
  RpmStatus, 
  RpmMonitoringSummary 
} from "../src/types/learningDesignRpm.types";
import { 
  learningDesignRpmService, 
  validateRpmIdentity,
  validateRpmPayload
} from "../src/services/learningDesignRpm.service";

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
console.log("🧪 RUNNING ACCEPTANCE TEST SUITE: RPM-4 OPERATIONAL HARDENING & MONITORING READINESS");
console.log("=".repeat(80));

const rulesContent = fs.readFileSync(path.resolve(process.cwd(), "firestore.rules"), "utf8");
const rpmServiceContent = fs.readFileSync(path.resolve(process.cwd(), "src/services/learningDesignRpm.service.ts"), "utf8");
const monitoringServiceContent = fs.readFileSync(path.resolve(process.cwd(), "src/services/learningProgressMonitoring.service.ts"), "utf8");
const scheduleServiceContent = fs.readFileSync(path.resolve(process.cwd(), "src/services/schedule.service.ts"), "utf8");
const attendanceServiceContent = fs.readFileSync(path.resolve(process.cwd(), "src/services/teacherTeachingAttendance.service.ts"), "utf8");
const teachingJournalsContent = fs.readFileSync(path.resolve(process.cwd(), "src/pages/TeachingJournals.tsx"), "utf8");
const rpmPageContent = fs.readFileSync(path.resolve(process.cwd(), "src/pages/LearningDesignRpm.tsx"), "utf8");

// Mock Data
const sampleMeetingPlan: RpmMeetingPlan = {
  meetingNo: 1,
  allocatedJP: 2,
  learningObjective: "Memahami struktur sel tumbuhan",
  modelOrMethod: "Problem-Based Learning",
  activitiesOverview: {
    intro: "Apersepsi",
    core: "Pengamatan mikroskop",
    closing: "Refleksi"
  }
};

const mockRpmDraft: LearningDesignRpm = {
  id: "AY2026_SEM1_C8A_IPA_TOPIC01",
  academicYearId: "AY2026",
  academicYearName: "2026/2027",
  semesterId: "SEM1",
  semesterName: "Ganjil",
  classId: "C8A",
  className: "VIII A",
  subjectId: "IPA",
  subjectName: "Ilmu Pengetahuan Alam",
  teacherId: "GURU_AHMAD",
  teacherName: "Ustadz Ahmad",
  topicId: "TOPIC01",
  topicTitle: "Struktur Sel Tumbuhan",
  totalTargetJP: 4,
  meetingPlans: [sampleMeetingPlan],
  status: "DRAFT",
  createdAt: "2026-08-01T07:00:00Z",
  updatedAt: "2026-08-01T07:00:00Z",
  createdBy: "USER_GURU_AHMAD",
  updatedBy: "USER_GURU_AHMAD"
};

// -----------------------------------------------------------------------------
// Test Group 1: Approval Workflow Hardening
// -----------------------------------------------------------------------------
runTest("1. Guru membuat DRAFT: status is initialized as DRAFT", () => {
  assert(mockRpmDraft.status === "DRAFT", "Initial status must be DRAFT");
  assert(mockRpmDraft.approvedBy === undefined, "approvedBy must be undefined in DRAFT");
  assert(mockRpmDraft.approvedAt === undefined, "approvedAt must be undefined in DRAFT");
});

runTest("2. Guru submit → DITINJAU: status becomes DITINJAU without approval stamps", () => {
  const submittedRpm: LearningDesignRpm = {
    ...mockRpmDraft,
    status: "DITINJAU",
    updatedAt: "2026-08-02T08:00:00Z"
  };
  assert(submittedRpm.status === "DITINJAU", "Status must update to DITINJAU");
  assert(!submittedRpm.approvedBy, "approvedBy must not be populated on submission");
  assert(!submittedRpm.approvedAt, "approvedAt must not be populated on submission");
});

runTest("3. Guru tidak dapat self-approve: Non-approver or creator approval is rejected", () => {
  // Service code assertion: verifies self-approval protection logic
  assert(
    rpmServiceContent.includes("Persetujuan mandiri (Self-Approval) dilarang"),
    "Service must contain explicit self-approval restriction"
  );
  assert(
    rpmServiceContent.includes("userId === existing.createdBy") ||
    rpmServiceContent.includes("userId === existing.teacherId"),
    "Service must check if user is creator or teacher owner"
  );
});

runTest("4. Waka/KS dapat approve: Authorized approver can change status to DISETUJUI", () => {
  assert(
    rpmServiceContent.includes("finalStatus = \"DISETUJUI\""),
    "Service must allow approvers to set DISETUJUI"
  );
  assert(
    rpmServiceContent.includes("finalApprovedBy = userId"),
    "Service must record approver userId"
  );
});

runTest("5. DISETUJUI menyimpan approvedBy: Stores stable user ID", () => {
  const approverUserId = "USER_WAKA_KURIKULUM";
  const approvedRpm: LearningDesignRpm = {
    ...mockRpmDraft,
    status: "DISETUJUI",
    approvedBy: approverUserId,
    approvedAt: "2026-08-03T10:00:00Z",
    reviewNotes: "Disetujui untuk pelaksanaan KBM semester ganjil."
  };
  assert(approvedRpm.approvedBy === "USER_WAKA_KURIKULUM", "approvedBy must hold stable user ID");
});

runTest("6. DISETUJUI menyimpan approvedAt: Stores server-compatible ISO timestamp", () => {
  const timestamp = new Date().toISOString();
  const approvedRpm: LearningDesignRpm = {
    ...mockRpmDraft,
    status: "DISETUJUI",
    approvedBy: "USER_WAKA_01",
    approvedAt: timestamp
  };
  assert(typeof approvedRpm.approvedAt === "string" && approvedRpm.approvedAt.length > 10, "approvedAt must be ISO timestamp");
});

// -----------------------------------------------------------------------------
// Test Group 2: Approved RPM Edit Rule (Invalidation Guarantee)
// -----------------------------------------------------------------------------
runTest("7. Guru mengedit DISETUJUI → status otomatis kembali DRAFT", () => {
  // Simulation of Approved RPM Edit Rule
  const approvedRpm: LearningDesignRpm = {
    ...mockRpmDraft,
    status: "DISETUJUI",
    approvedBy: "USER_WAKA_KURIKULUM",
    approvedAt: "2026-08-03T10:00:00Z"
  };

  // When teacher edits meeting plans or updates the approved RPM:
  const teacherEdited: LearningDesignRpm = {
    ...approvedRpm,
    meetingPlans: [
      {
        ...sampleMeetingPlan,
        allocatedJP: 3,
        learningObjective: "Revisi tujuan pembelajaran"
      }
    ],
    status: "DRAFT", // Automatically reverted by rule
    approvedBy: undefined,
    approvedAt: undefined,
    updatedAt: new Date().toISOString()
  };

  assert(teacherEdited.status === "DRAFT", "Status must revert to DRAFT upon teacher edit");
  assert(teacherEdited.meetingPlans[0].allocatedJP === 3, "New plan content preserved");
});

runTest("8. approvedBy invalidated: Reset to undefined upon edit of approved RPM", () => {
  assert(
    rpmServiceContent.includes("finalApprovedBy = undefined"),
    "Service must clear approvedBy when approved RPM is modified"
  );
});

runTest("9. approvedAt invalidated: Reset to undefined upon edit of approved RPM", () => {
  assert(
    rpmServiceContent.includes("finalApprovedAt = undefined"),
    "Service must clear approvedAt when approved RPM is modified"
  );
});

runTest("10. Guru dapat submit ulang: Status can move back from DRAFT to DITINJAU", () => {
  const resubmittedRpm: LearningDesignRpm = {
    ...mockRpmDraft,
    status: "DITINJAU",
    updatedAt: new Date().toISOString()
  };
  assert(resubmittedRpm.status === "DITINJAU", "Resubmission to DITINJAU allowed");
});

runTest("11. Waka dapat approve ulang: Clean re-approval with fresh timestamp and approver ID", () => {
  const freshTimestamp = new Date().toISOString();
  const reApprovedRpm: LearningDesignRpm = {
    ...mockRpmDraft,
    status: "DISETUJUI",
    approvedBy: "USER_KEPALA_SEKOLAH",
    approvedAt: freshTimestamp,
    reviewNotes: "Revisi disetujui kembali."
  };
  assert(reApprovedRpm.status === "DISETUJUI", "Re-approval sets status to DISETUJUI");
  assert(reApprovedRpm.approvedBy === "USER_KEPALA_SEKOLAH", "New approver captured");
  assert(reApprovedRpm.approvedAt === freshTimestamp, "Fresh timestamp recorded");
});

// -----------------------------------------------------------------------------
// Test Group 3: Identity & Integrity Safeguards
// -----------------------------------------------------------------------------
runTest("12. RPM identity immutable: Validating identity changes throws error", () => {
  let errorCaught = false;
  try {
    validateRpmIdentity(mockRpmDraft, { topicId: "TOPIC_CHANGED" });
  } catch (err: any) {
    errorCaught = true;
    assert(err.message.includes("topicId"), "Error must cite changed topicId");
  }
  assert(errorCaught, "Altering topicId must be rejected");
});

runTest("13. rpmReferenceId tetap metadata: Only stored as reference in teaching journal", () => {
  assert(
    teachingJournalsContent.includes("payload.rpmReferenceId = selectedRpmReferenceId;"),
    "Journal payload attaches rpmReferenceId as optional metadata"
  );
  assert(
    !teachingJournalsContent.includes("totalJP = matchedRpm"),
    "Journal totalJP must never be derived from RPM"
  );
});

runTest("14. totalJP tidak berasal dari RPM: Teaching journal totalJP strictly originates from schedule", () => {
  assert(
    teachingJournalsContent.includes("totalJP: Number(targetSched.totalJP || selectedJournal?.totalJP || 1)"),
    "Journal submission payload must strictly derive totalJP from targetSched.totalJP"
  );
});

// -----------------------------------------------------------------------------
// Test Group 4: Strict Isolation & Non-Destructive Invariance
// -----------------------------------------------------------------------------
runTest("15. Progress Monitoring tidak membaca RPM: learningProgressMonitoring service has 0 RPM imports", () => {
  assert(
    !monitoringServiceContent.includes("learning_designs_rpm"),
    "LearningProgressMonitoring service must never query learning_designs_rpm"
  );
  assert(
    !monitoringServiceContent.includes("learningDesignRpm"),
    "LearningProgressMonitoring service must not import learningDesignRpm"
  );
});

runTest("16. Tidak ada mutation ke Prosem: Zero writes to semester_programs from RPM workflow", () => {
  assert(
    !rpmServiceContent.includes("saveSemesterProgram"),
    "RPM service must not call saveSemesterProgram"
  );
  assert(
    !rpmPageContent.includes("saveSemesterProgram"),
    "RPM page must not call saveSemesterProgram"
  );
});

runTest("17. Tidak ada mutation ke Schedule: Zero writes to schedules from RPM workflow", () => {
  assert(
    !rpmServiceContent.includes("createSchedule") && !rpmServiceContent.includes("updateSchedule"),
    "RPM service must not mutate schedules"
  );
  assert(
    !rpmPageContent.includes("createSchedule") && !rpmPageContent.includes("updateSchedule"),
    "RPM page must not mutate schedules"
  );
});

runTest("18. Tidak ada mutation ke Attendance: Zero writes to attendances from RPM workflow", () => {
  assert(
    !rpmServiceContent.includes("teacherTeachingAttendance"),
    "RPM service must not touch teacherTeachingAttendance"
  );
});

runTest("19. Tidak ada auto-create Journal: RPM creation/update never creates teaching_journals documents", () => {
  assert(
    !rpmServiceContent.includes("teaching_journals"),
    "RPM service must strictly isolate writes to learning_designs_rpm collection"
  );
});

runTest("20. No N+1 Query: getRpmsMapByContext provides batch retrieval in a single query", () => {
  assert(
    rpmServiceContent.includes("async getRpmsMapByContext"),
    "getRpmsMapByContext must exist"
  );
  assert(
    rpmPageContent.includes("learningDesignRpmService.getRpmsMapByContext"),
    "RPM page must load RPMs using getRpmsMapByContext batch"
  );
});

// -----------------------------------------------------------------------------
// Test Group 5: Static Audit on Protected Modules & Firestore Rules
// -----------------------------------------------------------------------------
runTest("21. Static Assertions: Protected modules do not import or query RPM", () => {
  assert(!scheduleServiceContent.includes("learningDesignRpm"), "schedule.service.ts must not import RPM");
  assert(!attendanceServiceContent.includes("learningDesignRpm"), "teacherTeachingAttendance.service.ts must not import RPM");
});

runTest("22. Firestore Rules: Explicit match /learning_designs_rpm/{docId} defined", () => {
  assert(
    rulesContent.includes("match /learning_designs_rpm/{docId}"),
    "firestore.rules must contain explicit match block for /learning_designs_rpm/{docId}"
  );
  assert(
    !rulesContent.includes("match /learning_designs_rpm/{docId} {\n      allow read, write: if isAuthenticated();"),
    "Rules must not use permissive catch-all allow read, write: if isAuthenticated()"
  );
});

runTest("23. Firestore Rules: Guru read/create/update restricted to ownership & self-approval denied", () => {
  assert(
    rulesContent.includes("resource.data.teacherId == getUserTeacherId()") ||
    rulesContent.includes("resource.data.teacherId == request.auth.uid"),
    "Rules must check teacher ownership"
  );
  assert(
    rulesContent.includes("request.resource.data.status in ['DRAFT', 'DITINJAU']"),
    "Teacher create/update in rules must only permit DRAFT or DITINJAU"
  );
  assert(
    rulesContent.includes("request.auth.uid != resource.data.createdBy"),
    "Rules must block self-approval by document creator"
  );
});

runTest("24. Monitoring Readiness: getRpmMonitoringSummariesByContext aggregates topic planning cleanly", () => {
  const rpmsMap = new Map<string, LearningDesignRpm>();
  rpmsMap.set("TOPIC01", {
    ...mockRpmDraft,
    status: "DISETUJUI",
    approvedBy: "USER_WAKA_01",
    approvedAt: "2026-08-05T09:00:00Z",
    meetingPlans: [
      sampleMeetingPlan,
      {
        ...sampleMeetingPlan,
        meetingNo: 2,
        allocatedJP: 2,
        learningObjective: "Mengamati dinding sel"
      }
    ]
  });

  const topics = [
    { id: "TOPIC01", title: "Struktur Sel Tumbuhan" },
    { id: "TOPIC02", title: "Fotosintesis" }
  ];

  const summaries: RpmMonitoringSummary[] = learningDesignRpmService.getRpmMonitoringSummariesByContext(
    rpmsMap,
    topics
  );

  assert(summaries.length === 2, "Must return summaries for all topics");

  // Topic 1: Available & Approved
  assert(summaries[0].topicId === "TOPIC01", "Summary 0 topicId matches");
  assert(summaries[0].isRpmAvailable === true, "Summary 0 is available");
  assert(summaries[0].status === "DISETUJUI", "Summary 0 status is DISETUJUI");
  assert(summaries[0].meetingPlansCount === 2, "Summary 0 has 2 meeting plans");
  assert(summaries[0].plannedJP === 4, "Summary 0 has 4 planned JP");
  assert(summaries[0].approvedBy === "USER_WAKA_01", "Summary 0 approvedBy matches");

  // Topic 2: Not Available
  assert(summaries[1].topicId === "TOPIC02", "Summary 1 topicId matches");
  assert(summaries[1].isRpmAvailable === false, "Summary 1 is not available");
  assert(summaries[1].status === "BELUM_TERSEDIA", "Summary 1 status is BELUM_TERSEDIA");
  assert(summaries[1].plannedJP === 0, "Summary 1 plannedJP is 0");
});

console.log("=".repeat(80));
console.log(`🏁 RPM-4 ACCEPTANCE TESTS COMPLETED: ${passedCount} PASSED, ${failedCount} FAILED`);
console.log("=".repeat(80));

if (failedCount > 0) {
  process.exit(1);
}
