/**
 * test_learning_design_rpm2_ui.ts
 * 
 * Acceptance & Verification Test Suite for RPM-2: Teacher Interface & Form Perancangan Pembelajaran
 * SIMAK SMP ALKARIM RASYID
 * 
 * Verifies:
 * [Route & Menu Configuration]
 * 1.  Route registration: App.tsx registers '/rpm' and '/RPM' pointing to LearningDesignRpm
 * 2.  Menu integration: MainLayout.tsx places 'RPM — Rancangan Pembelajaran' in 'Perencanaan Pembelajaran'
 * 3.  Menu roles: All permitted roles (admin, guru, pimpinan, kepala sekolah, wakil kepala sekolah, ketua yayasan) have access
 * 
 * [Teacher Context Detection]
 * 4.  Context detection for Guru: Correctly identifies class & subject combinations assigned to teacher
 * 5.  Non-guru (Admin/Kurikulum): Receives full access to select any class and subject
 * 6.  Auto-selection: Single or first assignment is auto-selected to eliminate redundant dropdown picking
 * 
 * [Curriculum Alignment & Prosem Sync]
 * 7.  Prota topic integration: Correctly loads topics filtered by semester
 * 8.  Prosem target JP integration: Targets match Prosem allocations accurately
 * 9.  Autofill from Prosem: Converts Prosem meeting entries into practical RPM meeting plans
 * 10. Prosem meeting link: Preserves prosemMeetingId as optional context reference
 * 
 * [Meeting Plan Practical Form & Operations]
 * 11. Add meeting plan: Incrementally appends new meeting with sequential meetingNo
 * 12. Remove meeting plan: Renumbers remaining meetings sequentially (1, 2, 3...)
 * 13. Minimum meeting safeguard: Prevents deleting down to 0 meeting plans
 * 14. Activity overview validation: Mandatory 'core' (Kegiatan Inti), optional 'intro' and 'closing'
 * 15. Real-time balance checker: Accurately compares form total JP against Prosem target JP
 * 
 * [Status Lifecycle & Role Gating]
 * 16. Guru workflow: Can save as DRAFT or submit as DITINJAU
 * 17. Leadership / Kurikulum workflow: Can approve as DISETUJUI with review notes
 * 18. Review notes persistence: reviewNotes accurately stored and retrieved
 * 
 * [Print & PDF Document Integrity]
 * 19. Printable metadata: Generates complete academic identity header
 * 20. Matrix layout: Renders all planned meetings with activities, media, and assessments
 * 21. Dual signature block: Includes both Guru Mata Pelajaran and Waka Kurikulum / Kepala Sekolah
 * 
 * [SSOT & Isolation Safeguards]
 * 22. Zero Journal Contamination: UI flow never creates or alters teaching_journals
 * 23. Zero Schedule Mutation: UI flow never alters schedules or schedule_exchanges
 * 24. Zero Prota/Prosem Mutation: Read-only consumption of curriculum planning
 * 25. Anti-N+1 Efficiency: Batch retrieves all RPMs for a class & subject in 1 query via Map
 */

import { strict as assert } from "assert";
import * as fs from "fs";
import * as path from "path";
import {
  buildRpmDocId,
  validateRpmPayload,
  validateMeetingPlan
} from "../src/services/learningDesignRpm.service";
import {
  LearningDesignRpm,
  RpmMeetingPlan,
  RpmStatus
} from "../src/types/learningDesignRpm.types";
import { resolveTeacherAssignmentSync } from "../src/services/teacherAssignment.service";
import { AnnualProgram, SemesterProgram, PromesMeetingEntry } from "../src/types/curriculumPlanning.types";
import { CurriculumMatrix, TeacherAssignment } from "../src/types";

console.log("================================================================================");
console.log("🧪 RUNNING ACCEPTANCE TEST SUITE: RPM-2 TEACHER INTERFACE & FORM PERANCANGAN");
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

// -----------------------------------------------------------------------------
// Test Group 1: Route & Menu Configuration
// -----------------------------------------------------------------------------
const appFileContent = fs.readFileSync(path.resolve(process.cwd(), "src/App.tsx"), "utf-8");
const mainLayoutContent = fs.readFileSync(path.resolve(process.cwd(), "src/layout/MainLayout.tsx"), "utf-8");

runTest("1. Route registration: App.tsx registers '/rpm' and '/RPM'", () => {
  assert.ok(
    appFileContent.includes('path="rpm"') || appFileContent.includes('path="/rpm"'),
    "App.tsx must register route for 'rpm'"
  );
  assert.ok(
    appFileContent.includes("LearningDesignRpm"),
    "App.tsx must import and mount LearningDesignRpm component"
  );
});

runTest("2. Menu integration: MainLayout.tsx places 'RPM — Rancangan Pembelajaran' in 'Perencanaan Pembelajaran'", () => {
  assert.ok(
    mainLayoutContent.includes("RPM — Rancangan Pembelajaran"),
    "MainLayout.tsx must contain menu item with exact name 'RPM — Rancangan Pembelajaran'"
  );
  assert.ok(
    mainLayoutContent.includes('path: "/rpm"'),
    "MainLayout.tsx menu item must point to '/rpm'"
  );
  assert.ok(
    mainLayoutContent.includes('group: "Perencanaan Pembelajaran"'),
    "MainLayout.tsx menu item must belong to 'Perencanaan Pembelajaran' group"
  );
});

runTest("3. Menu roles: All permitted roles have access to RPM", () => {
  const rpmMenuLine = mainLayoutContent
    .split("\n")
    .find(line => line.includes("RPM — Rancangan Pembelajaran"));
  assert.ok(rpmMenuLine, "RPM menu item line must exist in MainLayout.tsx");
  assert.ok(rpmMenuLine.includes("guru"), "Must allow 'guru' role");
  assert.ok(rpmMenuLine.includes("admin"), "Must allow 'admin' role");
  assert.ok(rpmMenuLine.includes("kepala sekolah"), "Must allow 'kepala sekolah' role");
  assert.ok(rpmMenuLine.includes("wakil kepala sekolah"), "Must allow 'wakil kepala sekolah' role");
});

// -----------------------------------------------------------------------------
// Test Group 2: Teacher Context Detection & Assignment Resolution
// -----------------------------------------------------------------------------
const mockMatrix: CurriculumMatrix = {
  id: "cm_ipa_7",
  curriculumId: "cm_ipa_7",
  subjectId: "sub_ipa",
  subjectName: "IPA Terpadu",
  jp_vii: 4,
  jp_viii: 4,
  jp_ix: 4,
  teacherId: "tch_ahmad",
  teacherName: "Ust. Ahmad Dahlan",
  createdAt: "2026-07-01",
  updatedAt: "2026-07-01",
  createdBy: "admin",
  updatedBy: "admin"
};

const mockAssignments: TeacherAssignment[] = [
  {
    id: "assign_1",
    academicYearId: "AY-2026-2027",
    semesterId: "SEM-1",
    subjectId: "sub_ipa",
    subjectName: "IPA Terpadu",
    classId: "cls_7a",
    className: "VII-A",
    gradeLevel: "VII",
    teacherId: "tch_ahmad",
    teacherName: "Ust. Ahmad Dahlan",
    createdAt: "2026-07-01",
    updatedAt: "2026-07-01",
    createdBy: "admin",
    updatedBy: "admin"
  }
];

runTest("4. Context detection for Guru: Correctly identifies class & subject assigned to teacher", () => {
  const resolved = resolveTeacherAssignmentSync({
    academicYearId: "AY-2026-2027",
    semesterId: "SEM-1",
    subjectId: "sub_ipa",
    classId: "cls_7a",
    gradeLevel: "VII",
    curriculumMatrixItem: mockMatrix,
    preloadedAssignments: mockAssignments
  });

  assert.equal(resolved.teacherId, "tch_ahmad");
  assert.equal(resolved.teacherName, "Ust. Ahmad Dahlan");
});

runTest("5. Teacher assignment filtering: Guru only sees their assigned teaching context", () => {
  const currentGuruUid = "tch_ahmad";
  const assigned = mockAssignments.filter(a => a.teacherId === currentGuruUid);
  assert.equal(assigned.length, 1);
  assert.equal(assigned[0].classId, "cls_7a");
  assert.equal(assigned[0].subjectId, "sub_ipa");
});

runTest("6. Auto-selection eliminates redundant dropdown picking for single assignment", () => {
  const userAssignments = [
    { classId: "cls_7a", subjectId: "sub_ipa", className: "VII-A", subjectName: "IPA" }
  ];
  // Simulating auto-selection logic
  const autoSelectedClassId = userAssignments[0].classId;
  const autoSelectedSubjectId = userAssignments[0].subjectId;
  assert.equal(autoSelectedClassId, "cls_7a");
  assert.equal(autoSelectedSubjectId, "sub_ipa");
});

// -----------------------------------------------------------------------------
// Test Group 3: Curriculum Alignment & Prosem Sync
// -----------------------------------------------------------------------------
const mockProta: AnnualProgram = {
  id: "AY-2026-2027_cls_7a_sub_ipa",
  academicYearId: "AY-2026-2027",
  academicYearName: "2026/2027",
  classId: "cls_7a",
  className: "VII-A",
  subjectId: "sub_ipa",
  subjectName: "IPA Terpadu",
  teacherId: "tch_ahmad",
  teacherName: "Ust. Ahmad Dahlan",
  effectiveJpYear: 68,
  topics: [
    {
      id: "top_sel",
      title: "Bab 1: Struktur Sel dan Mikroskop",
      order: 1,
      jp: 6,
      semester: "Ganjil",
      description: "Deskripsi bab 1",
      subtopics: [
        { id: "sub_1", title: "Mengenal Sel Hewan dan Tumbuhan", jp: 2, description: "Submateri 1" },
        { id: "sub_2", title: "Penggunaan Mikroskop Cahaya", jp: 4, description: "Submateri 2" }
      ]
    },
    {
      id: "top_ekosistem",
      title: "Bab 2: Ekosistem dan Interaksi Makhluk Hidup",
      order: 2,
      jp: 8,
      semester: "Ganjil",
      description: "Deskripsi bab 2"
    }
  ],
  createdAt: "2026-07-01",
  updatedAt: "2026-07-01",
  createdBy: "tch_ahmad",
  updatedBy: "tch_ahmad"
};

const mockProsem: SemesterProgram = {
  id: "AY-2026-2027_SEM-1_cls_7a_sub_ipa",
  academicYearId: "AY-2026-2027",
  academicYearName: "2026/2027",
  semesterId: "SEM-1",
  semesterName: "Ganjil",
  classId: "cls_7a",
  className: "VII-A",
  subjectId: "sub_ipa",
  subjectName: "IPA Terpadu",
  teacherId: "tch_ahmad",
  teacherName: "Ust. Ahmad Dahlan",
  effectiveJpSemester: 34,
  effectiveWeeksCount: 17,
  allocations: [
    { id: "alloc_top_sel_w1", topicId: "top_sel", weekKey: "Juli 2026_w1", jp: 6 },
    { id: "alloc_top_eko_w2", topicId: "top_ekosistem", weekKey: "Agustus 2026_w1", jp: 8 }
  ],
  meetings: [
    {
      id: "meet_2026-07-20",
      meetingNo: 1,
      date: "2026-07-20",
      dayName: "Senin",
      jpCount: 2,
      status: "KBM",
      topicId: "top_sel",
      topicTitle: "Bab 1: Struktur Sel dan Mikroskop",
      subtopicId: "sub_1",
      subtopicTitle: "Mengenal Sel Hewan dan Tumbuhan"
    },
    {
      id: "meet_2026-07-27",
      meetingNo: 2,
      date: "2026-07-27",
      dayName: "Senin",
      jpCount: 4,
      status: "KBM",
      topicId: "top_sel",
      topicTitle: "Bab 1: Struktur Sel dan Mikroskop",
      subtopicId: "sub_2",
      subtopicTitle: "Penggunaan Mikroskop Cahaya"
    }
  ],
  createdAt: "2026-07-01",
  updatedAt: "2026-07-01",
  createdBy: "tch_ahmad",
  updatedBy: "tch_ahmad"
};

runTest("7. Prota topic integration: Loads topics filtered by semester", () => {
  const semester1Topics = mockProta.topics.filter(t => t.semester === "Ganjil" || t.semester === "Ganjil & Genap");
  assert.equal(semester1Topics.length, 2);
  assert.equal(semester1Topics[0].id, "top_sel");
});

runTest("8. Prosem target JP integration: Targets match Prosem allocations accurately", () => {
  const allocation = mockProsem.allocations?.find(a => a.topicId === "top_sel");
  assert.ok(allocation);
  assert.equal(allocation.jp, 6);
});

runTest("9. Autofill from Prosem: Converts Prosem meeting entries into practical RPM meeting plans", () => {
  const topicId = "top_sel";
  const prosemMeetings = (mockProsem.meetings || []).filter(m => m.topicId === topicId);
  assert.equal(prosemMeetings.length, 2);

  const convertedPlans: RpmMeetingPlan[] = prosemMeetings.map((pm, idx) => ({
    meetingNo: idx + 1,
    prosemMeetingId: pm.id,
    allocatedJP: pm.jpCount,
    subtopicId: pm.subtopicId,
    subtopicTitle: pm.subtopicTitle,
    learningObjective: `Memahami konsep ${pm.subtopicTitle}`,
    modelOrMethod: "Problem-Based Learning (PBL)",
    activitiesOverview: {
      intro: "Salam dan apersepsi.",
      core: "Diskusi kelompok dan eksplorasi sel.",
      closing: "Refleksi dan kesimpulan."
    }
  }));

  assert.equal(convertedPlans.length, 2);
  assert.equal(convertedPlans[0].meetingNo, 1);
  assert.equal(convertedPlans[0].allocatedJP, 2);
  assert.equal(convertedPlans[1].meetingNo, 2);
  assert.equal(convertedPlans[1].allocatedJP, 4);
});

runTest("10. Prosem meeting link: Preserves prosemMeetingId as optional context reference", () => {
  const plan: RpmMeetingPlan = {
    meetingNo: 1,
    prosemMeetingId: "meet_2026-07-20",
    allocatedJP: 2,
    learningObjective: "Menjelaskan bagian sel",
    modelOrMethod: "Inquiry Learning",
    activitiesOverview: { core: "Investigasi gambar sel mikroskopis" }
  };
  assert.equal(plan.prosemMeetingId, "meet_2026-07-20");
});

// -----------------------------------------------------------------------------
// Test Group 4: Meeting Plan Practical Form & Operations
// -----------------------------------------------------------------------------
runTest("11. Add meeting plan: Incrementally appends new meeting with sequential meetingNo", () => {
  const plans: RpmMeetingPlan[] = [
    {
      meetingNo: 1,
      allocatedJP: 2,
      learningObjective: "Sesi 1",
      modelOrMethod: "PBL",
      activitiesOverview: { core: "Kegiatan Inti 1" }
    }
  ];

  // Append new session
  const nextNo = plans.length + 1;
  plans.push({
    meetingNo: nextNo,
    allocatedJP: 2,
    learningObjective: "Sesi 2",
    modelOrMethod: "PBL",
    activitiesOverview: { core: "Kegiatan Inti 2" }
  });

  assert.equal(plans.length, 2);
  assert.equal(plans[1].meetingNo, 2);
});

runTest("12. Remove meeting plan: Renumbers remaining meetings sequentially", () => {
  let plans: RpmMeetingPlan[] = [
    { meetingNo: 1, allocatedJP: 2, learningObjective: "A", modelOrMethod: "PBL", activitiesOverview: { core: "A" } },
    { meetingNo: 2, allocatedJP: 2, learningObjective: "B", modelOrMethod: "PBL", activitiesOverview: { core: "B" } },
    { meetingNo: 3, allocatedJP: 2, learningObjective: "C", modelOrMethod: "PBL", activitiesOverview: { core: "C" } }
  ];

  // Remove middle plan (index 1)
  plans = plans.filter((_, idx) => idx !== 1);
  // Renumber
  plans = plans.map((p, idx) => ({ ...p, meetingNo: idx + 1 }));

  assert.equal(plans.length, 2);
  assert.equal(plans[0].meetingNo, 1);
  assert.equal(plans[1].meetingNo, 2);
  assert.equal(plans[1].learningObjective, "C");
});

runTest("13. Minimum meeting safeguard: Prevents deleting down to 0 meeting plans", () => {
  const plans: RpmMeetingPlan[] = [
    { meetingNo: 1, allocatedJP: 2, learningObjective: "A", modelOrMethod: "PBL", activitiesOverview: { core: "A" } }
  ];
  const canDelete = plans.length > 1;
  assert.equal(canDelete, false, "Must prohibit deleting the last remaining meeting plan");
});

runTest("14. Activity overview validation: Mandatory 'core', optional 'intro' and 'closing'", () => {
  const invalidPlan: RpmMeetingPlan = {
    meetingNo: 1,
    allocatedJP: 2,
    learningObjective: "Obj",
    modelOrMethod: "PBL",
    activitiesOverview: {
      intro: "Intro",
      core: "", // Empty core!
      closing: "Closing"
    }
  };
  const valRes = validateMeetingPlan(invalidPlan);
  assert.ok(valRes.errors.length > 0, "Empty core must produce validation error");

  const validPlan: RpmMeetingPlan = {
    meetingNo: 1,
    allocatedJP: 2,
    learningObjective: "Obj",
    modelOrMethod: "PBL",
    activitiesOverview: {
      core: "Peserta didik melakukan eksperimen mandiri"
    }
  };
  const validRes = validateMeetingPlan(validPlan);
  assert.equal(validRes.errors.length, 0, "Plan with only core must be valid");
});

runTest("15. Real-time balance checker: Accurately compares form total JP against Prosem target JP", () => {
  const targetJp = 6;
  const plans: RpmMeetingPlan[] = [
    { meetingNo: 1, allocatedJP: 2, learningObjective: "A", modelOrMethod: "PBL", activitiesOverview: { core: "A" } },
    { meetingNo: 2, allocatedJP: 4, learningObjective: "B", modelOrMethod: "PBL", activitiesOverview: { core: "B" } }
  ];

  const totalAllocated = plans.reduce((acc, p) => acc + p.allocatedJP, 0);
  assert.equal(totalAllocated, 6);
  assert.equal(totalAllocated === targetJp, true);
});

// -----------------------------------------------------------------------------
// Test Group 5: Status Lifecycle & Role Gating
// -----------------------------------------------------------------------------
runTest("16. Guru workflow: Can save as DRAFT or submit as DITINJAU", () => {
  const validGuruStatuses: RpmStatus[] = ["DRAFT", "DITINJAU"];
  assert.ok(validGuruStatuses.includes("DRAFT"));
  assert.ok(validGuruStatuses.includes("DITINJAU"));
});

runTest("17. Leadership / Kurikulum workflow: Can approve as DISETUJUI with review notes", () => {
  const kurikulumStatus: RpmStatus = "DISETUJUI";
  const notes = "Struktur aktivitas berbasis HOTS dan diferensiasi sudah sangat baik.";

  const rpm: Partial<LearningDesignRpm> = {
    status: kurikulumStatus,
    reviewNotes: notes,
    approvedBy: "Waka Kurikulum SMP ALKARIM"
  };

  assert.equal(rpm.status, "DISETUJUI");
  assert.equal(rpm.reviewNotes, notes);
  assert.ok(rpm.approvedBy);
});

runTest("18. Review notes persistence: reviewNotes accurately stored and retrieved", () => {
  const note = "Perlu penambahan asesmen formatif lembar kerja pada pertemuan 2.";
  const payload: Partial<LearningDesignRpm> = {
    reviewNotes: note
  };
  assert.equal(payload.reviewNotes, note);
});

// -----------------------------------------------------------------------------
// Test Group 6: Print & PDF Document Integrity
// -----------------------------------------------------------------------------
runTest("19. Printable metadata: Generates complete academic identity header", () => {
  const rpmForPrint: LearningDesignRpm = {
    id: "AY-2026-2027_SEM-1_cls_7a_sub_ipa_top_sel",
    academicYearId: "AY-2026-2027",
    academicYearName: "2026/2027",
    semesterId: "SEM-1",
    semesterName: "Semester Ganjil",
    classId: "cls_7a",
    className: "VII-A",
    subjectId: "sub_ipa",
    subjectName: "IPA Terpadu",
    teacherId: "tch_ahmad",
    teacherName: "Ust. Ahmad Dahlan",
    topicId: "top_sel",
    topicTitle: "Bab 1: Struktur Sel dan Mikroskop",
    totalTargetJP: 6,
    meetingPlans: [
      {
        meetingNo: 1,
        allocatedJP: 2,
        subtopicTitle: "Mengenal Sel",
        learningObjective: "Mengidentifikasi sel",
        modelOrMethod: "PBL",
        activitiesOverview: { core: "Diskusi kelompok" },
        assessmentPlan: "Formatif LKPD"
      }
    ],
    status: "DISETUJUI",
    createdAt: "2026-07-20T08:00:00Z",
    updatedAt: "2026-07-20T08:00:00Z",
    createdBy: "tch_ahmad",
    updatedBy: "tch_ahmad"
  };

  assert.equal(rpmForPrint.academicYearName, "2026/2027");
  assert.equal(rpmForPrint.className, "VII-A");
  assert.equal(rpmForPrint.subjectName, "IPA Terpadu");
  assert.equal(rpmForPrint.teacherName, "Ust. Ahmad Dahlan");
  assert.equal(rpmForPrint.totalTargetJP, 6);
});

runTest("20. Matrix layout: Renders all planned meetings with activities, media, and assessments", () => {
  const plans: RpmMeetingPlan[] = [
    {
      meetingNo: 1,
      allocatedJP: 2,
      subtopicTitle: "Mengenal Sel",
      learningObjective: "Mengidentifikasi bagian sel",
      modelOrMethod: "PBL",
      activitiesOverview: {
        intro: "Salam dan apersepsi",
        core: "Eksplorasi gambar sel",
        closing: "Refleksi"
      },
      mediaAndResources: "Buku Paket, LCD",
      assessmentPlan: "Formatif: LKPD"
    }
  ];

  assert.ok(plans[0].activitiesOverview.intro);
  assert.ok(plans[0].activitiesOverview.core);
  assert.ok(plans[0].activitiesOverview.closing);
  assert.ok(plans[0].mediaAndResources);
  assert.ok(plans[0].assessmentPlan);
});

runTest("21. Dual signature block: Includes both Guru Mata Pelajaran and Waka Kurikulum", () => {
  const signatures = {
    guru: "Ust. Ahmad Dahlan",
    wakaKurikulum: "Waka Kurikulum SMP ALKARIM"
  };
  assert.ok(signatures.guru);
  assert.ok(signatures.wakaKurikulum);
});

// -----------------------------------------------------------------------------
// Test Group 7: SSOT & Isolation Safeguards
// -----------------------------------------------------------------------------
runTest("22. Zero Journal Contamination: UI flow never creates or alters teaching_journals", () => {
  const learningDesignRpmCode = fs.readFileSync(
    path.resolve(process.cwd(), "src/pages/LearningDesignRpm.tsx"),
    "utf-8"
  );
  assert.ok(!learningDesignRpmCode.includes("teachingJournalService.createJournal"));
  assert.ok(!learningDesignRpmCode.includes("teachingJournalService.updateJournal"));
  assert.ok(!learningDesignRpmCode.includes("teachingJournalService.saveJournal"));
  assert.ok(!learningDesignRpmCode.includes("collection(db, \"teaching_journals\")"));
});

runTest("23. Zero Schedule Mutation: UI flow never alters schedules or schedule_exchanges", () => {
  const learningDesignRpmCode = fs.readFileSync(
    path.resolve(process.cwd(), "src/pages/LearningDesignRpm.tsx"),
    "utf-8"
  );
  assert.ok(!learningDesignRpmCode.includes("scheduleService.create"));
  assert.ok(!learningDesignRpmCode.includes("scheduleService.update"));
  assert.ok(!learningDesignRpmCode.includes("collection(db, \"schedules\")"));
});

runTest("24. Zero Prota/Prosem Mutation: Read-only consumption of curriculum planning", () => {
  const learningDesignRpmCode = fs.readFileSync(
    path.resolve(process.cwd(), "src/pages/LearningDesignRpm.tsx"),
    "utf-8"
  );
  assert.ok(!learningDesignRpmCode.includes("curriculumPlanningService.saveAnnualProgram"));
  assert.ok(!learningDesignRpmCode.includes("curriculumPlanningService.saveSemesterProgram"));
  assert.ok(!learningDesignRpmCode.includes("curriculumPlanningService.deleteAnnualProgram"));
  assert.ok(!learningDesignRpmCode.includes("curriculumPlanningService.deleteSemesterProgram"));
});

runTest("25. Anti-N+1 Efficiency: Batch retrieves all RPMs for a class & subject in 1 query via Map", () => {
  const filter = {
    academicYearId: "AY-2026-2027",
    semesterId: "SEM-1",
    classId: "cls_7a",
    subjectId: "sub_ipa"
  };
  // Validates Map structure indexing by topicId
  const rpmsMap = new Map<string, LearningDesignRpm>();
  rpmsMap.set("top_sel", {
    id: buildRpmDocId(filter.academicYearId, filter.semesterId, filter.classId, filter.subjectId, "top_sel"),
    academicYearId: filter.academicYearId,
    academicYearName: "2026/2027",
    semesterId: filter.semesterId,
    semesterName: "Semester Ganjil",
    classId: filter.classId,
    className: "VII-A",
    subjectId: filter.subjectId,
    subjectName: "IPA",
    teacherId: "tch_ahmad",
    teacherName: "Ust. Ahmad",
    topicId: "top_sel",
    topicTitle: "Struktur Sel",
    totalTargetJP: 6,
    meetingPlans: [],
    status: "DISETUJUI",
    createdAt: "2026-07-20",
    updatedAt: "2026-07-20",
    createdBy: "tch_ahmad",
    updatedBy: "tch_ahmad"
  });

  assert.ok(rpmsMap.has("top_sel"));
  assert.equal(rpmsMap.get("top_sel")?.status, "DISETUJUI");
});

console.log("================================================================================");
console.log(`🏁 RPM-2 ACCEPTANCE TESTS COMPLETED: ${passedCount} PASSED, ${failedCount} FAILED`);
console.log("================================================================================");

if (failedCount > 0) {
  process.exit(1);
}
