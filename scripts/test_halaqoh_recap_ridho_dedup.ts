/**
 * test_halaqoh_recap_ridho_dedup.ts
 *
 * Comprehensive Test Suite for HALAQOH-RECAP-2.4:
 * ROOT CAUSE & PERBAIKAN DUPLIKASI GURU HALAQOH RIDHO AKBAR
 * SIMAK SMP ALKARIM RASYID
 */

import {
  buildTeacherIdentityResolver
} from "../src/utils/halaqahTeacherHelper";
import {
  aggregateHalaqohRecap,
  calculateHalaqohPeriod,
  generateDateRange
} from "../src/services/halaqohRecap.service";
import { UserSystem } from "../src/types/user.types";
import { Teacher } from "../src/types/teacher";
import {
  HalaqahGroup,
  HalaqahSchedule,
  TeacherHalaqahAttendance
} from "../src/types";

let passedCount = 0;
let failedCount = 0;

function runTest(id: number, title: string, fn: () => void) {
  try {
    fn();
    console.log(`✅ Test ${id} PASS: ${title}`);
    passedCount++;
  } catch (err: any) {
    console.error(`❌ Test ${id} FAIL: ${title}`);
    console.error(`   Error: ${err.message}`);
    failedCount++;
  }
}

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(message);
  }
}

console.log("==================================================");
console.log("RUNNING HALAQOH-RECAP-2.4 TEST SUITE (RIDHO AKBAR DEDUP)");
console.log("==================================================");

// Fixtures
const users: Partial<UserSystem>[] = [
  {
    id: "usr_ridho_akbar",
    userId: "auth_uid_ridho",
    teacherId: "tch_ridho_101",
    name: "Ridho Akbar",
    email: "ridho.akbar@alkarim.sch.id",
    role: "musrif",
    roles: ["musrif"],
    status: "Aktif",
    isDeleted: false
  }
];

const teachers: Partial<Teacher>[] = [
  {
    id: "tch_ridho_101",
    teacherId: "tch_ridho_101",
    name: "Ridho Akbar",
    backTitle: "S.Pd.",
    email: "ridho.akbar@alkarim.sch.id",
    isDeleted: false
  }
];

const groupRidho: HalaqahGroup = {
  id: "grp_ali",
  groupName: "Halaqoh Ali bin Abi Thalib",
  musrifId: "usr_ridho_akbar", // Group stores user account ID
  musrifName: "Ridho Akbar, S.Pd.",
  location: "Masjid Lt. 2",
  description: "Kelompok Tahfidz 3",
  createdAt: "2026-09-01",
  updatedAt: "2026-09-01",
  createdBy: "admin",
  updatedBy: "admin"
};

// ---------------------------------------------------------------------------
// 1. Identity Resolution: Account ID and Teacher ID resolve to canonical ID
// ---------------------------------------------------------------------------
runTest(1, "Identity Resolution: usr_ridho_akbar and tch_ridho_101 resolve to same canonical ID", () => {
  const resolver = buildTeacherIdentityResolver(
    users as UserSystem[],
    teachers as Teacher[],
    [groupRidho]
  );

  assert(resolver.canonicalTeachers.length === 1, "Must have exactly 1 canonical teacher");
  assert(resolver.canonicalTeachers[0].id === "tch_ridho_101", "Canonical ID must be tch_ridho_101");
  assert(
    resolver.resolveCanonicalId("usr_ridho_akbar") === "tch_ridho_101",
    "usr_ridho_akbar must resolve to tch_ridho_101"
  );
  assert(
    resolver.resolveCanonicalId("auth_uid_ridho") === "tch_ridho_101",
    "auth_uid_ridho must resolve to tch_ridho_101"
  );
  assert(
    resolver.resolveCanonicalId("tch_ridho_101") === "tch_ridho_101",
    "tch_ridho_101 must resolve to tch_ridho_101"
  );
  assert(
    resolver.getDisplayName("tch_ridho_101") === "Ridho Akbar, S.Pd.",
    "Display name must include title"
  );
});

// ---------------------------------------------------------------------------
// 2. ROOT CAUSE TEST: 1 attendance session + 5 scheduled sessions -> Exactly 1 row with 6 meetings
// ---------------------------------------------------------------------------
runTest(2, "Root Cause Fix: 1 sesi absensi + 5 sesi terjadwal menghasilkan 1 baris (6 pertemuan)", () => {
  // Weekly period: Sabtu 2026-09-05 to Jumat 2026-09-11 (Active school days: Sabtu - Kamis = 6 days)
  const activeDays = ["Sabtu", "Minggu", "Senin", "Selasa", "Rabu", "Kamis"];
  const dates = ["2026-09-05", "2026-09-06", "2026-09-07", "2026-09-08", "2026-09-09", "2026-09-10"];

  // Attendance record for 1 day (Sabtu) recorded with teacherId: 'tch_ridho_101'
  const attendanceRecords: TeacherHalaqahAttendance[] = [
    {
      id: "att_ridho_1",
      groupId: "grp_ali",
      groupName: "Halaqoh Ali bin Abi Thalib",
      date: "2026-09-05",
      dayName: "Sabtu",
      teacherId: "tch_ridho_101", // Teacher master ID
      teacherName: "Ridho Akbar, S.Pd.",
      academicYearId: "ay_2026",
      semesterId: "sem_1",
      checkInTime: "07:10",
      checkOutTime: "08:20",
      status: "HADIR_LENGKAP",
      createdAt: "2026-09-05T07:10:00Z",
      updatedAt: "2026-09-05T08:20:00Z"
    }
  ];

  const recap = aggregateHalaqohRecap({
    period: {
      mode: "WEEKLY",
      startDate: "2026-09-05",
      endDate: "2026-09-11",
      referenceDate: "2026-09-05"
    },
    dates,
    groups: [groupRidho],
    activeDays,
    attendanceRecords,
    users: users as UserSystem[],
    teachers: teachers as Teacher[]
  });

  // HARUS menghasilkan tepat 1 baris ringkasan guru di tabel rekap, BUKAN 2 baris terpisah!
  assert(
    recap.teacherSummaries.length === 1,
    `Expected exactly 1 teacher summary row, got ${recap.teacherSummaries.length}`
  );

  const summary = recap.teacherSummaries[0];
  assert(summary.teacherId === "tch_ridho_101", `Expected teacherId tch_ridho_101, got ${summary.teacherId}`);
  assert(summary.teacherName === "Ridho Akbar, S.Pd.", `Expected Ridho Akbar, S.Pd., got ${summary.teacherName}`);
  assert(
    summary.totalScheduledMeetings === 6,
    `Expected 6 total meetings (1 hadir + 5 tidak hadir), got ${summary.totalScheduledMeetings}`
  );
  assert(summary.totalPresentComplete === 1, `Expected 1 present complete, got ${summary.totalPresentComplete}`);
  assert(summary.totalCheckInOnly === 0, `Expected 0 check in only, got ${summary.totalCheckInOnly}`);
  assert(summary.totalAbsent === 5, `Expected 5 absent meetings, got ${summary.totalAbsent}`);
  assert(
    summary.attendancePercentage !== null && Math.abs(summary.attendancePercentage - 16.67) < 0.1,
    `Expected attendance ~16.67%, got ${summary.attendancePercentage}`
  );

  // Verifikasi meetings: Harus ada tepat 6 meetings
  assert(recap.meetings.length === 6, `Expected 6 meetings, got ${recap.meetings.length}`);
  const allBelongToRidho = recap.meetings.every((m) => m.teacherId === "tch_ridho_101");
  assert(allBelongToRidho, "All 6 meetings must have teacherId tch_ridho_101");
});

// ---------------------------------------------------------------------------
// 3. Multi-Group Scenario: 1 Guru membimbing 2 Kelompok (5 sesi + 1 sesi) -> 1 baris (6 pertemuan)
// ---------------------------------------------------------------------------
runTest(3, "Multi-Group: 1 Guru mengampu 2 kelompok tetap 1 baris ringkasan teragregasi", () => {
  const group1: HalaqahGroup = {
    id: "grp_1",
    groupName: "Kelompok Tahfidz A",
    musrifId: "usr_ridho_akbar",
    musrifName: "Ridho Akbar, S.Pd.",
    location: "R. 1",
    description: "",
    createdAt: "2026-09-01",
    updatedAt: "2026-09-01",
    createdBy: "admin",
    updatedBy: "admin"
  };

  const group2: HalaqahGroup = {
    id: "grp_2",
    groupName: "Kelompok Tahfidz B",
    musrifId: "tch_ridho_101", // Saved directly with teacherId
    musrifName: "Ridho Akbar, S.Pd.",
    location: "R. 2",
    description: "",
    createdAt: "2026-09-01",
    updatedAt: "2026-09-01",
    createdBy: "admin",
    updatedBy: "admin"
  };

  // Group 1 has 5 dates, Group 2 has 1 date
  const dates = ["2026-09-05", "2026-09-06", "2026-09-07", "2026-09-08", "2026-09-09"];
  const activeDays = ["Sabtu", "Minggu", "Senin", "Selasa", "Rabu"];

  // Group 2 only active on Sabtu via schedule override
  const schedules: HalaqahSchedule[] = [
    {
      id: "sch_grp2_sabtu",
      groupId: "grp_2",
      groupName: "Kelompok Tahfidz B",
      teacherId: "tch_ridho_101",
      teacherName: "Ridho Akbar, S.Pd.",
      day: "Sabtu",
      startTime: "07:10",
      endTime: "08:20",
      academicYearId: "ay_2026",
      semesterId: "sem_1",
      isActive: true,
      createdAt: "2026-09-01",
      updatedAt: "2026-09-01"
    },
    {
      id: "sch_grp2_minggu",
      groupId: "grp_2",
      groupName: "Kelompok Tahfidz B",
      teacherId: "tch_ridho_101",
      teacherName: "Ridho Akbar, S.Pd.",
      day: "Minggu",
      startTime: "07:10",
      endTime: "08:20",
      academicYearId: "ay_2026",
      semesterId: "sem_1",
      isActive: false, // inactive on Sunday
      createdAt: "2026-09-01",
      updatedAt: "2026-09-01"
    },
    {
      id: "sch_grp2_senin",
      groupId: "grp_2",
      groupName: "Kelompok Tahfidz B",
      teacherId: "tch_ridho_101",
      teacherName: "Ridho Akbar, S.Pd.",
      day: "Senin",
      startTime: "07:10",
      endTime: "08:20",
      academicYearId: "ay_2026",
      semesterId: "sem_1",
      isActive: false,
      createdAt: "2026-09-01",
      updatedAt: "2026-09-01"
    },
    {
      id: "sch_grp2_selasa",
      groupId: "grp_2",
      groupName: "Kelompok Tahfidz B",
      teacherId: "tch_ridho_101",
      teacherName: "Ridho Akbar, S.Pd.",
      day: "Selasa",
      startTime: "07:10",
      endTime: "08:20",
      academicYearId: "ay_2026",
      semesterId: "sem_1",
      isActive: false,
      createdAt: "2026-09-01",
      updatedAt: "2026-09-01"
    },
    {
      id: "sch_grp2_rabu",
      groupId: "grp_2",
      groupName: "Kelompok Tahfidz B",
      teacherId: "tch_ridho_101",
      teacherName: "Ridho Akbar, S.Pd.",
      day: "Rabu",
      startTime: "07:10",
      endTime: "08:20",
      academicYearId: "ay_2026",
      semesterId: "sem_1",
      isActive: false,
      createdAt: "2026-09-01",
      updatedAt: "2026-09-01"
    }
  ];

  const recap = aggregateHalaqohRecap({
    period: {
      mode: "CUSTOM",
      startDate: "2026-09-05",
      endDate: "2026-09-09",
      referenceDate: "2026-09-05"
    },
    dates,
    groups: [group1, group2],
    activeDays,
    attendanceRecords: [],
    schedules,
    users: users as UserSystem[],
    teachers: teachers as Teacher[]
  });

  // 5 pertemuan grp_1 + 1 pertemuan grp_2 = 6 pertemuan untuk 1 guru yang sama!
  assert(
    recap.teacherSummaries.length === 1,
    `Expected 1 summary row for Ridho, got ${recap.teacherSummaries.length}`
  );
  assert(
    recap.teacherSummaries[0].totalScheduledMeetings === 6,
    `Expected 6 scheduled meetings, got ${recap.teacherSummaries[0].totalScheduledMeetings}`
  );
});

// ---------------------------------------------------------------------------
// 4. Two Genuine Different Teachers With SAME NAME: Both appear with safe group differentiator
// ---------------------------------------------------------------------------
runTest(4, "Two Different Teachers With Same Name: Both appear with safe differentiator", () => {
  const usersSameName: Partial<UserSystem>[] = [
    {
      id: "usr_ahmad_senior",
      teacherId: "tch_senior",
      name: "Ustadz Ahmad Fauzi",
      email: "ahmad.senior@alkarim.sch.id",
      role: "musrif",
      roles: ["musrif"],
      status: "Aktif",
      isDeleted: false
    },
    {
      id: "usr_ahmad_junior",
      teacherId: "tch_junior",
      name: "Ustadz Ahmad Fauzi",
      email: "ahmad.junior@alkarim.sch.id",
      role: "musrif",
      roles: ["musrif"],
      status: "Aktif",
      isDeleted: false
    }
  ];

  const grpSenior: HalaqahGroup = {
    id: "grp_senior",
    groupName: "Kelompok Abu Bakar",
    musrifId: "usr_ahmad_senior",
    musrifName: "Ustadz Ahmad Fauzi",
    location: "R. 1",
    description: "",
    createdAt: "2026-09-01",
    updatedAt: "2026-09-01",
    createdBy: "admin",
    updatedBy: "admin"
  };

  const grpJunior: HalaqahGroup = {
    id: "grp_junior",
    groupName: "Kelompok Umar",
    musrifId: "usr_ahmad_junior",
    musrifName: "Ustadz Ahmad Fauzi",
    location: "R. 2",
    description: "",
    createdAt: "2026-09-01",
    updatedAt: "2026-09-01",
    createdBy: "admin",
    updatedBy: "admin"
  };

  const recap = aggregateHalaqohRecap({
    period: {
      mode: "CUSTOM",
      startDate: "2026-09-05",
      endDate: "2026-09-05",
      referenceDate: "2026-09-05"
    },
    dates: ["2026-09-05"],
    groups: [grpSenior, grpJunior],
    activeDays: ["Sabtu"],
    attendanceRecords: [],
    users: usersSameName as UserSystem[]
  });

  // Karena ID berbeda, KEDUANYA HARUS MUNCUL
  assert(
    recap.teacherSummaries.length === 2,
    `Expected 2 distinct teachers, got ${recap.teacherSummaries.length}`
  );

  // Dan nama tampilan keduanya harus memuat pembeda kelompok yang aman
  const seniorRow = recap.teacherSummaries.find((t) => t.teacherId === "tch_senior");
  const juniorRow = recap.teacherSummaries.find((t) => t.teacherId === "tch_junior");

  assert(Boolean(seniorRow), "Senior row must exist");
  assert(Boolean(juniorRow), "Junior row must exist");
  assert(
    seniorRow!.teacherName.includes("Kelompok Abu Bakar"),
    `Senior name must include group: ${seniorRow!.teacherName}`
  );
  assert(
    juniorRow!.teacherName.includes("Kelompok Umar"),
    `Junior name must include group: ${juniorRow!.teacherName}`
  );
});

// ---------------------------------------------------------------------------
// 5. Filter Selection by Canonical ID preserves all meetings
// ---------------------------------------------------------------------------
runTest(5, "Filter Selection: Filter by tch_ridho_101 returns all 6 meetings", () => {
  const dates = ["2026-09-05", "2026-09-06", "2026-09-07", "2026-09-08", "2026-09-09", "2026-09-10"];
  const activeDays = ["Sabtu", "Minggu", "Senin", "Selasa", "Rabu", "Kamis"];

  const attendanceRecords: TeacherHalaqahAttendance[] = [
    {
      id: "att_ridho_1",
      groupId: "grp_ali",
      groupName: "Halaqoh Ali bin Abi Thalib",
      date: "2026-09-05",
      dayName: "Sabtu",
      teacherId: "tch_ridho_101",
      teacherName: "Ridho Akbar, S.Pd.",
      academicYearId: "ay_2026",
      semesterId: "sem_1",
      checkInTime: "07:10",
      checkOutTime: "08:20",
      status: "HADIR_LENGKAP",
      createdAt: "2026-09-05T07:10:00Z",
      updatedAt: "2026-09-05T08:20:00Z"
    }
  ];

  const recap = aggregateHalaqohRecap({
    period: {
      mode: "WEEKLY",
      startDate: "2026-09-05",
      endDate: "2026-09-11",
      referenceDate: "2026-09-05"
    },
    dates,
    groups: [groupRidho],
    activeDays,
    attendanceRecords,
    users: users as UserSystem[],
    teachers: teachers as Teacher[],
    options: {
      teacherId: "tch_ridho_101" // Filter by canonical ID
    }
  });

  assert(recap.teacherSummaries.length === 1, "Must have exactly 1 summary row");
  assert(recap.teacherSummaries[0].totalScheduledMeetings === 6, "Must have 6 meetings");
  assert(recap.meetings.length === 6, "Must have 6 filtered meetings");
});

console.log("==================================================");
console.log(`TOTAL TESTS: ${passedCount + failedCount}`);
console.log(`PASSED: ${passedCount}`);
console.log(`FAILED: ${failedCount}`);
console.log("==================================================");

if (failedCount > 0) {
  process.exit(1);
} else {
  console.log("🎉 ALL HALAQOH-RECAP-2.4 TESTS PASSED SUCCESSFULLY!");
}
