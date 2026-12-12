/**
 * test_halaqoh_recap.ts
 *
 * Comprehensive Test Suite for HALAQOH-RECAP-1:
 * Service Rekap Pertemuan & Absensi Guru Halaqoh
 * SIMAK SMP ALKARIM RASYID
 */

import fs from "fs";
import path from "path";
import {
  calculateHalaqohPeriod,
  generateDateRange,
  getIndonesianDayName,
  isValidCheckIn,
  isValidCheckOut,
  aggregateHalaqohRecap
} from "../src/services/halaqohRecap.service";
import {
  HalaqahGroup,
  HalaqahSchedule,
  TeacherHalaqahAttendance
} from "../src/types";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
}

let passedCount = 0;
let failedCount = 0;

function runTest(testNum: number, title: string, fn: () => void) {
  try {
    fn();
    console.log(`✅ Test ${testNum} PASS: ${title}`);
    passedCount++;
  } catch (err: any) {
    console.error(`❌ Test ${testNum} FAIL: ${title}`);
    console.error(`   Error: ${err.message}`);
    failedCount++;
  }
}

console.log("==================================================");
console.log("RUNNING HALAQOH-RECAP-1 TEST SUITE");
console.log("==================================================");

// Fixtures
const activeSchoolDays = ["Sabtu", "Minggu", "Senin", "Selasa", "Rabu", "Kamis"];

const sampleGroup1: HalaqahGroup = {
  id: "grp_1",
  musrifId: "ust_ahmad",
  musrifName: "Ustadz Ahmad",
  groupName: "Halaqah Abu Bakar",
  location: "Masjid Lt. 1",
  description: "Kelompok Tahfidz 1",
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
  createdBy: "admin",
  updatedBy: "admin"
};

const sampleGroup2: HalaqahGroup = {
  id: "grp_2",
  musrifId: "ust_budi",
  musrifName: "Ustadz Budi",
  groupName: "Halaqah Umar",
  location: "Masjid Lt. 2",
  description: "Kelompok Tahfidz 2",
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
  createdBy: "admin",
  updatedBy: "admin"
};

// ----------------------------------------------------
// 1. PERIOD CALCULATION: WEEKLY (SABTU -> JUMAT)
// ----------------------------------------------------
runTest(1, "Weekly Period: Reference Saturday (Sabtu) -> Sabtu to Jumat", () => {
  const res = calculateHalaqohPeriod({
    periodMode: "WEEKLY",
    referenceDate: "2026-09-05" // Sabtu
  });
  assert(res.startDate === "2026-09-05", `Expected startDate 2026-09-05, got ${res.startDate}`);
  assert(res.endDate === "2026-09-11", `Expected endDate 2026-09-11, got ${res.endDate}`);
});

runTest(2, "Weekly Period: Reference Wednesday (Rabu) -> Previous Sabtu to upcoming Jumat", () => {
  const res = calculateHalaqohPeriod({
    periodMode: "WEEKLY",
    referenceDate: "2026-09-09" // Rabu
  });
  assert(res.startDate === "2026-09-05", `Expected startDate 2026-09-05, got ${res.startDate}`);
  assert(res.endDate === "2026-09-11", `Expected endDate 2026-09-11, got ${res.endDate}`);
});

runTest(3, "Weekly Period: Reference Thursday (Kamis) -> Same operational week", () => {
  const res = calculateHalaqohPeriod({
    periodMode: "WEEKLY",
    referenceDate: "2026-09-10" // Kamis
  });
  assert(res.startDate === "2026-09-05", `Expected startDate 2026-09-05, got ${res.startDate}`);
  assert(res.endDate === "2026-09-11", `Expected endDate 2026-09-11, got ${res.endDate}`);
});

runTest(4, "Weekly Period: Reference Friday (Jumat) -> Ends on that Friday", () => {
  const res = calculateHalaqohPeriod({
    periodMode: "WEEKLY",
    referenceDate: "2026-09-11" // Jumat (operational boundary)
  });
  assert(res.startDate === "2026-09-05", `Expected startDate 2026-09-05, got ${res.startDate}`);
  assert(res.endDate === "2026-09-11", `Expected endDate 2026-09-11, got ${res.endDate}`);
});

runTest(5, "Weekly Period: Reference Sunday (Ahad) -> Started on previous Saturday", () => {
  const res = calculateHalaqohPeriod({
    periodMode: "WEEKLY",
    referenceDate: "2026-09-06" // Ahad / Minggu
  });
  assert(res.startDate === "2026-09-05", `Expected startDate 2026-09-05, got ${res.startDate}`);
  assert(res.endDate === "2026-09-11", `Expected endDate 2026-09-11, got ${res.endDate}`);
});

// ----------------------------------------------------
// 2. PERIOD CALCULATION: MONTHLY & CUSTOM
// ----------------------------------------------------
runTest(6, "Monthly Period: 1st of month to last of month (September = 30 days)", () => {
  const res = calculateHalaqohPeriod({
    periodMode: "MONTHLY",
    referenceDate: "2026-09-15"
  });
  assert(res.startDate === "2026-09-01", `Expected startDate 2026-09-01, got ${res.startDate}`);
  assert(res.endDate === "2026-09-30", `Expected endDate 2026-09-30, got ${res.endDate}`);
});

runTest(7, "Monthly Period: February in non-leap year (2026 = 28 days)", () => {
  const res = calculateHalaqohPeriod({
    periodMode: "MONTHLY",
    referenceDate: "2026-02-10"
  });
  assert(res.startDate === "2026-02-01", `Expected 2026-02-01, got ${res.startDate}`);
  assert(res.endDate === "2026-02-28", `Expected 2026-02-28, got ${res.endDate}`);
});

runTest(8, "Custom Period: Inclusive custom dates", () => {
  const res = calculateHalaqohPeriod({
    periodMode: "CUSTOM",
    startDate: "2026-09-01",
    endDate: "2026-09-10"
  });
  assert(res.startDate === "2026-09-01", `Expected 2026-09-01, got ${res.startDate}`);
  assert(res.endDate === "2026-09-10", `Expected 2026-09-10, got ${res.endDate}`);
});

runTest(9, "Custom Period: Single day (start === end)", () => {
  const res = calculateHalaqohPeriod({
    periodMode: "CUSTOM",
    startDate: "2026-09-05",
    endDate: "2026-09-05"
  });
  assert(res.startDate === "2026-09-05", `Expected 2026-09-05, got ${res.startDate}`);
  assert(res.endDate === "2026-09-05", `Expected 2026-09-05, got ${res.endDate}`);
});

runTest(10, "Date Range Generator: Generates all inclusive dates sequentially", () => {
  const range = generateDateRange("2026-09-05", "2026-09-11");
  assert(range.length === 7, `Expected 7 dates, got ${range.length}`);
  assert(range[0] === "2026-09-05", `Expected range[0] = 2026-09-05`);
  assert(range[6] === "2026-09-11", `Expected range[6] = 2026-09-11`);
});

runTest(11, "Day Name: Accurately identifies Indonesian day names", () => {
  assert(getIndonesianDayName("2026-09-05") === "Sabtu", "2026-09-05 must be Sabtu");
  assert(getIndonesianDayName("2026-09-06") === "Minggu", "2026-09-06 must be Minggu");
  assert(getIndonesianDayName("2026-09-07") === "Senin", "2026-09-07 must be Senin");
  assert(getIndonesianDayName("2026-09-11") === "Jumat", "2026-09-11 must be Jumat");
});

// ----------------------------------------------------
// 3. ATTENDANCE STATUS EVALUATION & EDGE CASES
// ----------------------------------------------------
runTest(12, "Edge Case A: Zero scheduled sessions -> total = 0, percentage = null", () => {
  const res = aggregateHalaqohRecap({
    period: { mode: "CUSTOM", startDate: "2026-09-11", endDate: "2026-09-11" },
    dates: ["2026-09-11"], // Jumat (Friday is off)
    groups: [sampleGroup1],
    activeDays: activeSchoolDays, // Does not include Jumat
    attendanceRecords: []
  });

  const teacher = res.teacherSummaries.find((t) => t.teacherId === "ust_ahmad");
  assert(teacher !== undefined, "Teacher must be listed");
  assert(teacher!.totalScheduledMeetings === 0, "Scheduled meetings must be 0");
  assert(teacher!.attendancePercentage === null, "Percentage must be null when sessions = 0 (never 0% or NaN)");
  assert(res.meetings.length === 0, "No meetings recorded for off-day (TIDAK_ADA_SESI)");
});

runTest(13, "Edge Case B: 1 Session + Valid Check-In + Valid Check-Out -> HADIR_LENGKAP", () => {
  const record: TeacherHalaqahAttendance = {
    id: "att_1",
    teacherId: "ust_ahmad",
    teacherName: "Ustadz Ahmad",
    groupId: "grp_1",
    groupName: "Halaqah Abu Bakar",
    date: "2026-09-05", // Sabtu
    dayName: "Sabtu",
    checkInTime: "07:12",
    checkOutTime: "08:20",
    status: "Selesai Membimbing",
    academicYearId: "ay_1",
    semesterId: "sem_1",
    createdAt: "2026-09-05",
    updatedAt: "2026-09-05"
  };

  const res = aggregateHalaqohRecap({
    period: { mode: "CUSTOM", startDate: "2026-09-05", endDate: "2026-09-05" },
    dates: ["2026-09-05"],
    groups: [sampleGroup1],
    activeDays: activeSchoolDays,
    attendanceRecords: [record]
  });

  const teacher = res.teacherSummaries.find((t) => t.teacherId === "ust_ahmad")!;
  assert(teacher.totalScheduledMeetings === 1, "Total scheduled must be 1");
  assert(teacher.totalPresentComplete === 1, "Hadir Lengkap must be 1");
  assert(teacher.totalCheckInOnly === 0, "Check-in saja must be 0");
  assert(teacher.totalAbsent === 0, "Tidak hadir must be 0");
  assert(teacher.attendancePercentage === 100, "Percentage must be 100%");
  assert(res.meetings[0].status === "HADIR_LENGKAP", "Meeting status must be HADIR_LENGKAP");
});

runTest(14, "Edge Case C: 1 Session + Valid Check-In without Check-Out -> CHECK_IN_SAJA", () => {
  const record: TeacherHalaqahAttendance = {
    id: "att_2",
    teacherId: "ust_ahmad",
    teacherName: "Ustadz Ahmad",
    groupId: "grp_1",
    groupName: "Halaqah Abu Bakar",
    date: "2026-09-05",
    dayName: "Sabtu",
    checkInTime: "07:15",
    checkOutTime: "", // Empty checkout
    status: "Tepat Waktu",
    academicYearId: "ay_1",
    semesterId: "sem_1",
    createdAt: "2026-09-05",
    updatedAt: "2026-09-05"
  };

  const res = aggregateHalaqohRecap({
    period: { mode: "CUSTOM", startDate: "2026-09-05", endDate: "2026-09-05" },
    dates: ["2026-09-05"],
    groups: [sampleGroup1],
    activeDays: activeSchoolDays,
    attendanceRecords: [record]
  });

  const teacher = res.teacherSummaries.find((t) => t.teacherId === "ust_ahmad")!;
  assert(teacher.totalScheduledMeetings === 1, "Scheduled must be 1");
  assert(teacher.totalPresentComplete === 0, "Hadir Lengkap must be 0 (CHECK_IN_SAJA is not Hadir Lengkap)");
  assert(teacher.totalCheckInOnly === 1, "Check In Saja must be 1");
  assert(teacher.totalAbsent === 0, "Tidak hadir must be 0");
  assert(teacher.attendancePercentage === 0, "Attendance percentage must be 0% (only complete is counted)");
  assert(res.meetings[0].status === "CHECK_IN_SAJA", "Meeting status must be CHECK_IN_SAJA");
});

runTest(15, "Edge Case D: 1 Session without Check-In -> TIDAK_HADIR", () => {
  // Session is scheduled on active day 2026-09-05, but no attendance record exists
  const res = aggregateHalaqohRecap({
    period: { mode: "CUSTOM", startDate: "2026-09-05", endDate: "2026-09-05" },
    dates: ["2026-09-05"],
    groups: [sampleGroup1],
    activeDays: activeSchoolDays,
    attendanceRecords: []
  });

  const teacher = res.teacherSummaries.find((t) => t.teacherId === "ust_ahmad")!;
  assert(teacher.totalScheduledMeetings === 1, "Scheduled must be 1");
  assert(teacher.totalPresentComplete === 0, "Hadir lengkap must be 0");
  assert(teacher.totalCheckInOnly === 0, "Check in saja must be 0");
  assert(teacher.totalAbsent === 1, "Tidak hadir must be 1");
  assert(teacher.attendancePercentage === 0, "Percentage must be 0%");
  assert(res.meetings[0].status === "TIDAK_HADIR", "Meeting status must be TIDAK_HADIR");
});

runTest(16, "Edge Case E: Multiple distinct sessions counted independently", () => {
  // 2 days: Sabtu (05) and Ahad (06)
  const rec1: TeacherHalaqahAttendance = {
    id: "att_1",
    teacherId: "ust_ahmad",
    teacherName: "Ustadz Ahmad",
    groupId: "grp_1",
    groupName: "Halaqah Abu Bakar",
    date: "2026-09-05",
    dayName: "Sabtu",
    checkInTime: "07:10",
    checkOutTime: "08:20",
    status: "Selesai Membimbing",
    academicYearId: "ay_1",
    semesterId: "sem_1",
    createdAt: "2026-09-05",
    updatedAt: "2026-09-05"
  };

  const rec2: TeacherHalaqahAttendance = {
    id: "att_2",
    teacherId: "ust_ahmad",
    teacherName: "Ustadz Ahmad",
    groupId: "grp_1",
    groupName: "Halaqah Abu Bakar",
    date: "2026-09-06",
    dayName: "Minggu",
    checkInTime: "07:15",
    checkOutTime: "08:15",
    status: "Selesai Membimbing",
    academicYearId: "ay_1",
    semesterId: "sem_1",
    createdAt: "2026-09-06",
    updatedAt: "2026-09-06"
  };

  const res = aggregateHalaqohRecap({
    period: { mode: "CUSTOM", startDate: "2026-09-05", endDate: "2026-09-06" },
    dates: ["2026-09-05", "2026-09-06"],
    groups: [sampleGroup1],
    activeDays: activeSchoolDays,
    attendanceRecords: [rec1, rec2]
  });

  const teacher = res.teacherSummaries.find((t) => t.teacherId === "ust_ahmad")!;
  assert(teacher.totalScheduledMeetings === 2, "Scheduled must be 2");
  assert(teacher.totalPresentComplete === 2, "Complete must be 2");
  assert(res.meetings.length === 2, "Must produce 2 meeting records");
});

runTest(17, "Edge Case F: Deduplication: Duplicate attendance records on same session count as 1 meeting", () => {
  // 2 scans on same date 2026-09-05 for same group grp_1
  const scan1: TeacherHalaqahAttendance = {
    id: "att_scan1",
    teacherId: "ust_ahmad",
    teacherName: "Ustadz Ahmad",
    groupId: "grp_1",
    groupName: "Halaqah Abu Bakar",
    date: "2026-09-05",
    dayName: "Sabtu",
    checkInTime: "07:10",
    checkOutTime: "",
    status: "Tepat Waktu",
    academicYearId: "ay_1",
    semesterId: "sem_1",
    createdAt: "2026-09-05",
    updatedAt: "2026-09-05"
  };

  const scan2: TeacherHalaqahAttendance = {
    id: "att_scan2",
    teacherId: "ust_ahmad",
    teacherName: "Ustadz Ahmad",
    groupId: "grp_1",
    groupName: "Halaqah Abu Bakar",
    date: "2026-09-05",
    dayName: "Sabtu",
    checkInTime: "07:10",
    checkOutTime: "08:20",
    status: "Selesai Membimbing",
    academicYearId: "ay_1",
    semesterId: "sem_1",
    createdAt: "2026-09-05",
    updatedAt: "2026-09-05"
  };

  const res = aggregateHalaqohRecap({
    period: { mode: "CUSTOM", startDate: "2026-09-05", endDate: "2026-09-05" },
    dates: ["2026-09-05"],
    groups: [sampleGroup1],
    activeDays: activeSchoolDays,
    attendanceRecords: [scan1, scan2]
  });

  const teacher = res.teacherSummaries.find((t) => t.teacherId === "ust_ahmad")!;
  assert(teacher.totalScheduledMeetings === 1, `Must count as 1 meeting, got ${teacher.totalScheduledMeetings}`);
  assert(teacher.totalPresentComplete === 1, "Combined record completes attendance");
  assert(res.meetings.length === 1, "Must produce only 1 meeting");
});

runTest(18, "Edge Case H: Teacher with 0 sessions does not produce NaN", () => {
  const res = aggregateHalaqohRecap({
    period: { mode: "CUSTOM", startDate: "2026-09-05", endDate: "2026-09-05" },
    dates: ["2026-09-05"],
    groups: [], // No groups assigned
    activeDays: activeSchoolDays,
    attendanceRecords: [],
    options: { teacherId: "ust_empty" }
  });

  const teacher = res.teacherSummaries.find((t) => t.teacherId === "ust_empty")!;
  assert(teacher !== undefined, "Teacher must exist in summary");
  assert(teacher.totalScheduledMeetings === 0, "Total scheduled is 0");
  assert(teacher.attendancePercentage === null, "Percentage must be null, not NaN");
  assert(!isNaN(teacher.attendancePercentage as any), "Must not be NaN");
});

runTest(19, "Edge Case I: Check-in valid with check-out missing or '-' -> CHECK_IN_SAJA", () => {
  const recordWithDash: TeacherHalaqahAttendance = {
    id: "att_dash",
    teacherId: "ust_ahmad",
    teacherName: "Ustadz Ahmad",
    groupId: "grp_1",
    groupName: "Halaqah Abu Bakar",
    date: "2026-09-05",
    dayName: "Sabtu",
    checkInTime: "07:15",
    checkOutTime: "-", // Invalid check out representation
    status: "Hadir (Manual)",
    academicYearId: "ay_1",
    semesterId: "sem_1",
    createdAt: "2026-09-05",
    updatedAt: "2026-09-05"
  };

  const res = aggregateHalaqohRecap({
    period: { mode: "CUSTOM", startDate: "2026-09-05", endDate: "2026-09-05" },
    dates: ["2026-09-05"],
    groups: [sampleGroup1],
    activeDays: activeSchoolDays,
    attendanceRecords: [recordWithDash]
  });

  assert(res.meetings[0].status === "CHECK_IN_SAJA", "Status must be CHECK_IN_SAJA when checkOut is '-'");
});

runTest(20, "Edge Case J: Historical Immutability: Past attendance snapshot is preserved despite current group assignment", () => {
  // Currently, sampleGroup1's musrif is ust_ahmad.
  // But in this historical attendance record, ust_zamzami was recorded as the teacher!
  const historicalRecord: TeacherHalaqahAttendance = {
    id: "att_hist",
    teacherId: "ust_zamzami",
    teacherName: "Ustadz Zamzami (Masa Lalu)",
    groupId: "grp_1",
    groupName: "Halaqah Abu Bakar",
    date: "2026-09-05",
    dayName: "Sabtu",
    checkInTime: "07:10",
    checkOutTime: "08:20",
    status: "Selesai Membimbing",
    academicYearId: "ay_1",
    semesterId: "sem_1",
    createdAt: "2026-09-05",
    updatedAt: "2026-09-05"
  };

  const res = aggregateHalaqohRecap({
    period: { mode: "CUSTOM", startDate: "2026-09-05", endDate: "2026-09-05" },
    dates: ["2026-09-05"],
    groups: [sampleGroup1], // Group currently has ust_ahmad
    activeDays: activeSchoolDays,
    attendanceRecords: [historicalRecord]
  });

  const zamzami = res.teacherSummaries.find((t) => t.teacherId === "ust_zamzami");
  assert(zamzami !== undefined, "Historical teacher Ust Zamzami must receive the session credit");
  assert(zamzami!.totalPresentComplete === 1, "Ust Zamzami must have 1 completed meeting");

  const meeting = res.meetings[0];
  assert(meeting.teacherId === "ust_zamzami", "Meeting must retain historical teacher snapshot");
  assert(meeting.teacherName === "Ustadz Zamzami (Masa Lalu)", "Meeting name must match snapshot");
});

// ----------------------------------------------------
// 4. FILTERING BY TEACHER & GROUP
// ----------------------------------------------------
runTest(21, "Filter: By Teacher ID isolates specific teacher", () => {
  const rec1: TeacherHalaqahAttendance = {
    id: "att_1",
    teacherId: "ust_ahmad",
    teacherName: "Ustadz Ahmad",
    groupId: "grp_1",
    groupName: "Halaqah Abu Bakar",
    date: "2026-09-05",
    dayName: "Sabtu",
    checkInTime: "07:10",
    checkOutTime: "08:20",
    status: "Selesai Membimbing",
    academicYearId: "ay_1",
    semesterId: "sem_1",
    createdAt: "2026-09-05",
    updatedAt: "2026-09-05"
  };

  const rec2: TeacherHalaqahAttendance = {
    id: "att_2",
    teacherId: "ust_budi",
    teacherName: "Ustadz Budi",
    groupId: "grp_2",
    groupName: "Halaqah Umar",
    date: "2026-09-05",
    dayName: "Sabtu",
    checkInTime: "07:15",
    checkOutTime: "08:15",
    status: "Selesai Membimbing",
    academicYearId: "ay_1",
    semesterId: "sem_1",
    createdAt: "2026-09-05",
    updatedAt: "2026-09-05"
  };

  const res = aggregateHalaqohRecap({
    period: { mode: "CUSTOM", startDate: "2026-09-05", endDate: "2026-09-05" },
    dates: ["2026-09-05"],
    groups: [sampleGroup1, sampleGroup2],
    activeDays: activeSchoolDays,
    attendanceRecords: [rec1, rec2],
    options: { teacherId: "ust_ahmad" }
  });

  assert(res.teacherSummaries.length === 1, `Expected 1 teacher summary, got ${res.teacherSummaries.length}`);
  assert(res.teacherSummaries[0].teacherId === "ust_ahmad", "Only ust_ahmad should be summarized");
  assert(res.meetings.every((m) => m.teacherId === "ust_ahmad"), "All meetings must belong to ust_ahmad");
});

runTest(22, "Filter: By Group ID isolates specific halaqah group", () => {
  const rec1: TeacherHalaqahAttendance = {
    id: "att_1",
    teacherId: "ust_ahmad",
    teacherName: "Ustadz Ahmad",
    groupId: "grp_1",
    groupName: "Halaqah Abu Bakar",
    date: "2026-09-05",
    dayName: "Sabtu",
    checkInTime: "07:10",
    checkOutTime: "08:20",
    status: "Selesai Membimbing",
    academicYearId: "ay_1",
    semesterId: "sem_1",
    createdAt: "2026-09-05",
    updatedAt: "2026-09-05"
  };

  const rec2: TeacherHalaqahAttendance = {
    id: "att_2",
    teacherId: "ust_budi",
    teacherName: "Ustadz Budi",
    groupId: "grp_2",
    groupName: "Halaqah Umar",
    date: "2026-09-05",
    dayName: "Sabtu",
    checkInTime: "07:15",
    checkOutTime: "08:15",
    status: "Selesai Membimbing",
    academicYearId: "ay_1",
    semesterId: "sem_1",
    createdAt: "2026-09-05",
    updatedAt: "2026-09-05"
  };

  const res = aggregateHalaqohRecap({
    period: { mode: "CUSTOM", startDate: "2026-09-05", endDate: "2026-09-05" },
    dates: ["2026-09-05"],
    groups: [sampleGroup1, sampleGroup2],
    activeDays: activeSchoolDays,
    attendanceRecords: [rec1, rec2],
    options: { halaqohGroupId: "grp_2" }
  });

  assert(res.meetings.every((m) => m.halaqohGroupId === "grp_2"), "All meetings must belong to grp_2");
  assert(res.meetings.length === 1, "Only 1 meeting should remain for grp_2");
});

// ----------------------------------------------------
// 5. ZERO MUTATION VERIFICATION
// ----------------------------------------------------
runTest(23, "Zero Mutation: Service file contains 0 write, delete, or mutation calls", () => {
  const serviceFilePath = path.resolve(process.cwd(), "src/services/halaqohRecap.service.ts");
  const content = fs.readFileSync(serviceFilePath, "utf-8");

  const forbiddenOps = [
    "setDoc(",
    "addDoc(",
    "updateDoc(",
    "deleteDoc(",
    "writeBatch(",
    "runTransaction("
  ];

  for (const op of forbiddenOps) {
    assert(!content.includes(op), `halaqohRecap.service.ts must not contain mutation operation: ${op}`);
  }
});

runTest(24, "Full Operational Week Calculation: 6 scheduled days with mixed attendance", () => {
  // Weekly period: Sabtu 2026-09-05 to Jumat 2026-09-11
  // Saturday to Thursday (6 days) are active. Friday is holiday (libur).
  // Teacher attends:
  // - Sabtu: Hadir Lengkap
  // - Ahad: Hadir Lengkap
  // - Senin: Check-in saja
  // - Selasa: Hadir Lengkap
  // - Rabu: Hadir Lengkap
  // - Kamis: Tidak Hadir (no attendance record)
  // - Jumat: Holiday (no meeting)
  // Total Scheduled: 6
  // Complete: 4
  // Check-in only: 1
  // Absent: 1
  // Expected Percentage: (4 / 6) * 100 = 66.67%

  const dates = generateDateRange("2026-09-05", "2026-09-11");
  const records: TeacherHalaqahAttendance[] = [
    {
      id: "a1",
      teacherId: "ust_ahmad",
      teacherName: "Ustadz Ahmad",
      groupId: "grp_1",
      groupName: "Halaqah Abu Bakar",
      date: "2026-09-05", // Sabtu
      dayName: "Sabtu",
      checkInTime: "07:10",
      checkOutTime: "08:20",
      status: "Selesai Membimbing",
      academicYearId: "ay_1",
      semesterId: "sem_1",
      createdAt: "",
      updatedAt: ""
    },
    {
      id: "a2",
      teacherId: "ust_ahmad",
      teacherName: "Ustadz Ahmad",
      groupId: "grp_1",
      groupName: "Halaqah Abu Bakar",
      date: "2026-09-06", // Ahad
      dayName: "Minggu",
      checkInTime: "07:10",
      checkOutTime: "08:15",
      status: "Selesai Membimbing",
      academicYearId: "ay_1",
      semesterId: "sem_1",
      createdAt: "",
      updatedAt: ""
    },
    {
      id: "a3",
      teacherId: "ust_ahmad",
      teacherName: "Ustadz Ahmad",
      groupId: "grp_1",
      groupName: "Halaqah Abu Bakar",
      date: "2026-09-07", // Senin
      dayName: "Senin",
      checkInTime: "07:50",
      checkOutTime: "", // Check in only
      status: "Tepat Waktu",
      academicYearId: "ay_1",
      semesterId: "sem_1",
      createdAt: "",
      updatedAt: ""
    },
    {
      id: "a4",
      teacherId: "ust_ahmad",
      teacherName: "Ustadz Ahmad",
      groupId: "grp_1",
      groupName: "Halaqah Abu Bakar",
      date: "2026-09-08", // Selasa
      dayName: "Selasa",
      checkInTime: "07:10",
      checkOutTime: "08:20",
      status: "Selesai Membimbing",
      academicYearId: "ay_1",
      semesterId: "sem_1",
      createdAt: "",
      updatedAt: ""
    },
    {
      id: "a5",
      teacherId: "ust_ahmad",
      teacherName: "Ustadz Ahmad",
      groupId: "grp_1",
      groupName: "Halaqah Abu Bakar",
      date: "2026-09-09", // Rabu
      dayName: "Rabu",
      checkInTime: "07:10",
      checkOutTime: "08:20",
      status: "Selesai Membimbing",
      academicYearId: "ay_1",
      semesterId: "sem_1",
      createdAt: "",
      updatedAt: ""
    }
  ];

  const res = aggregateHalaqohRecap({
    period: { mode: "WEEKLY", startDate: "2026-09-05", endDate: "2026-09-11" },
    dates,
    groups: [sampleGroup1],
    activeDays: activeSchoolDays,
    attendanceRecords: records
  });

  const teacher = res.teacherSummaries.find((t) => t.teacherId === "ust_ahmad")!;
  assert(teacher.totalScheduledMeetings === 6, `Scheduled must be 6, got ${teacher.totalScheduledMeetings}`);
  assert(teacher.totalPresentComplete === 4, `Hadir Lengkap must be 4, got ${teacher.totalPresentComplete}`);
  assert(teacher.totalCheckInOnly === 1, `Check In Saja must be 1, got ${teacher.totalCheckInOnly}`);
  assert(teacher.totalAbsent === 1, `Tidak Hadir must be 1, got ${teacher.totalAbsent}`);
  assert(teacher.attendancePercentage === 66.67, `Percentage must be 66.67%, got ${teacher.attendancePercentage}`);
  assert(res.overallSummary.totalScheduledMeetings === 6, "Overall scheduled must be 6");
  assert(res.overallSummary.attendancePercentage === 66.67, "Overall percentage must match 66.67%");
});

console.log("==================================================");
console.log(`TOTAL TESTS: ${passedCount + failedCount}`);
console.log(`PASSED: ${passedCount}`);
console.log(`FAILED: ${failedCount}`);
console.log("==================================================");

if (failedCount > 0) {
  process.exit(1);
} else {
  console.log("🎉 ALL HALAQOH-RECAP-1 TESTS PASSED SUCCESSFULLY!");
}
