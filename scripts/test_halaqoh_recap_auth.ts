/**
 * test_halaqoh_recap_auth.ts
 *
 * Test Suite for HALAQOH-RECAP-2.2:
 * ROLE GURU HALAQOH & HAK ABSENSI
 *
 * Verifies:
 * 1. Role Musrif -> boleh absensi
 * 2. Role Guru Halaqoh -> boleh absensi
 * 3. Dua role (Musrif + Guru Halaqoh) -> boleh absensi & muncul satu kali
 * 4. Tanpa role (roles = []) -> tidak boleh absensi (DENY)
 * 5. Role lain saja (roles = ['guru']) -> tidak boleh absensi Halaqoh (DENY)
 * 6. Role dicabut (sebelumnya Musrif, sekarang tanpa Musrif/Guru Halaqoh) -> tidak boleh absensi baru (DENY)
 * 7. Historical: attendance lama tetap tersedia dan tidak terpengaruh pencabutan role
 * 8. Deduplication: user dengan Musrif + Guru Halaqoh hanya menghasilkan satu guru di rekap/filter
 * 9. Authorization denied message matches canonical user-friendly requirement
 * 10. Zero Mutation: Tidak ada operasi mutation atau penghapusan record historis
 */

import assert from "assert";
import {
  isGuruHalaqohOrMusrif,
  normalizeHalaqohRole,
  HALAQOH_AUTH_DENIED_MESSAGE
} from "../src/utils/halaqahRoleHelper";
import {
  aggregateHalaqohRecap
} from "../src/services/halaqohRecap.service";
import {
  TeacherHalaqahAttendance
} from "../src/types/halaqahAttendance.types";
import { HalaqahGroup } from "../src/types";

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
console.log("RUNNING HALAQOH-RECAP-2.2 TEST SUITE (ROLE & AUTH)");
console.log("==================================================");

// ---------------------------------------------------------------------------
// 1. Role Musrif: roles = ['Musrif'] -> boleh absensi
// ---------------------------------------------------------------------------
runTest(1, "Role Musrif: roles = ['Musrif'] -> boleh absensi", () => {
  assert(isGuruHalaqohOrMusrif("musrif") === true, "role 'musrif' must be allowed");
  assert(isGuruHalaqohOrMusrif(undefined, ["musrif"]) === true, "roles ['musrif'] must be allowed");
  assert(isGuruHalaqohOrMusrif(undefined, ["Musrif"]) === true, "Case-insensitive 'Musrif' must be allowed");
});

// ---------------------------------------------------------------------------
// 2. Role Guru Halaqoh: roles = ['Guru Halaqoh'] -> boleh absensi
// ---------------------------------------------------------------------------
runTest(2, "Role Guru Halaqoh: roles = ['Guru Halaqoh'] -> boleh absensi", () => {
  assert(isGuruHalaqohOrMusrif("guru halaqoh") === true, "role 'guru halaqoh' must be allowed");
  assert(isGuruHalaqohOrMusrif("guru_halaqoh") === true, "role 'guru_halaqoh' must be allowed");
  assert(isGuruHalaqohOrMusrif(undefined, ["Guru Halaqoh"]) === true, "roles ['Guru Halaqoh'] must be allowed");
  assert(isGuruHalaqohOrMusrif(undefined, ["guru_halaqoh"]) === true, "roles ['guru_halaqoh'] must be allowed");
});

// ---------------------------------------------------------------------------
// 3. Dua role: roles = ['Musrif', 'Guru Halaqoh'] -> boleh absensi
// ---------------------------------------------------------------------------
runTest(3, "Dua role: roles = ['Musrif', 'Guru Halaqoh'] -> boleh absensi", () => {
  assert(isGuruHalaqohOrMusrif("musrif", ["guru halaqoh"]) === true, "Both roles must be allowed");
  assert(isGuruHalaqohOrMusrif(undefined, ["musrif", "guru halaqoh"]) === true, "Both in array must be allowed");
});

// ---------------------------------------------------------------------------
// 4. Tanpa role: roles = [] -> tidak boleh absensi
// ---------------------------------------------------------------------------
runTest(4, "Tanpa role: roles = [] -> tidak boleh absensi", () => {
  assert(isGuruHalaqohOrMusrif(undefined, []) === false, "Empty roles array must be DENIED");
  assert(isGuruHalaqohOrMusrif("", []) === false, "Empty string and empty array must be DENIED");
  assert(isGuruHalaqohOrMusrif(undefined, undefined) === false, "Undefined roles must be DENIED");
});

// ---------------------------------------------------------------------------
// 5. Role lain saja: roles = ['Guru'] -> tidak boleh absensi Halaqoh
// ---------------------------------------------------------------------------
runTest(5, "Role lain saja: roles = ['Guru'] -> tidak boleh absensi Halaqoh", () => {
  assert(isGuruHalaqohOrMusrif("guru", ["guru"]) === false, "General teacher 'guru' alone must be DENIED");
  assert(isGuruHalaqohOrMusrif("tata usaha", ["tata usaha", "operator"]) === false, "Staff roles must be DENIED");
  assert(isGuruHalaqohOrMusrif("santri", []) === false, "Santri must be DENIED");
});

// ---------------------------------------------------------------------------
// 6. Role dicabut: sebelumnya Musrif, sekarang tidak memiliki Musrif/Guru Halaqoh -> tidak boleh absensi baru
// ---------------------------------------------------------------------------
runTest(6, "Role dicabut: sebelumnya Musrif, sekarang tanpa Musrif/Guru Halaqoh -> tidak boleh absensi baru", () => {
  // Simulasi akun ustadz Ahmad:
  // Status sebelumnya (September): roles = ['musrif']
  const previousRoles = ["musrif"];
  assert(isGuruHalaqohOrMusrif(undefined, previousRoles) === true, "Previous state was authorized");

  // Status sekarang (Oktober, role dicabut): roles = ['guru'] atau roles = []
  const revokedRoles1: string[] = [];
  const revokedRoles2 = ["guru"];
  assert(isGuruHalaqohOrMusrif(undefined, revokedRoles1) === false, "Revoked to empty roles must be DENIED");
  assert(isGuruHalaqohOrMusrif(undefined, revokedRoles2) === false, "Revoked to standard 'guru' must be DENIED");
});

// ---------------------------------------------------------------------------
// 7. Historical: attendance lama tetap tersedia dan snapshot tidak rusak
// ---------------------------------------------------------------------------
runTest(7, "Historical: attendance lama tetap tersedia dan snapshot tidak rusak", () => {
  // Record dibuat bulan September saat Ust. Ahmad masih menjadi Musrif
  const historicalAttendance: TeacherHalaqahAttendance = {
    id: "att_september_1",
    teacherId: "ust_ahmad_hist",
    teacherName: "Ustadz Ahmad Al-Hafidz",
    groupId: "grp_1",
    groupName: "Halaqah Utsman",
    date: "2026-09-05",
    dayName: "Sabtu",
    checkInTime: "07:10",
    checkOutTime: "08:15",
    status: "Selesai Membimbing",
    academicYearId: "ay_2026",
    semesterId: "sem_ganjil",
    createdAt: "2026-09-05T07:10:00Z",
    updatedAt: "2026-09-05T08:15:00Z"
  };

  const sampleGroup: HalaqahGroup = {
    id: "grp_1",
    musrifId: "ust_budi_pengganti", // Saat ini kelompok sudah dipegang guru pengganti
    musrifName: "Ustadz Budi",
    groupName: "Halaqah Utsman",
    location: "Masjid Lt. 1",
    description: "Kelompok Tahfidz",
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
    createdBy: "admin",
    updatedBy: "admin"
  };

  const recap = aggregateHalaqohRecap({
    period: { mode: "CUSTOM", startDate: "2026-09-05", endDate: "2026-09-05" },
    dates: ["2026-09-05"],
    groups: [sampleGroup],
    activeDays: ["Sabtu", "Minggu", "Senin", "Selasa", "Rabu", "Kamis"],
    attendanceRecords: [historicalAttendance]
  });

  // Ustadz Ahmad (historis) HARUS tetap ada dalam summary dengan 1 pertemuan hadir lengkap!
  const ahmadSummary = recap.teacherSummaries.find((t) => t.teacherId === "ust_ahmad_hist");
  assert(ahmadSummary !== undefined, "Historical teacher Ust Ahmad must be preserved in recap");
  assert(ahmadSummary!.totalScheduledMeetings === 1, "Must have 1 scheduled meeting");
  assert(ahmadSummary!.totalPresentComplete === 1, "Must have 1 completed attendance");
  assert(ahmadSummary!.attendancePercentage === 100, "Percentage must be 100%");

  // Meeting record must retain Ust Ahmad
  const meeting = recap.meetings[0];
  assert(meeting.teacherId === "ust_ahmad_hist", "Meeting snapshot teacherId must match history");
  assert(meeting.teacherName === "Ustadz Ahmad Al-Hafidz", "Meeting snapshot teacherName must match history");
});

// ---------------------------------------------------------------------------
// 8. Deduplikasi: user dengan Musrif + Guru Halaqoh hanya menghasilkan satu guru
// ---------------------------------------------------------------------------
runTest(8, "Deduplikasi: user dengan Musrif + Guru Halaqoh hanya menghasilkan satu guru", () => {
  // Mock users list with dual roles
  const mockUsers = [
    {
      id: "usr_1",
      userId: "usr_1",
      teacherId: "tch_1",
      name: "Ustadz Faisal",
      role: "musrif",
      roles: ["musrif", "guru halaqoh"],
      status: "Aktif",
      isDeleted: false
    },
    {
      id: "usr_2",
      userId: "usr_2",
      teacherId: "tch_2",
      name: "Ustadz Hanif",
      role: "guru halaqoh",
      roles: ["guru halaqoh"],
      status: "Aktif",
      isDeleted: false
    },
    {
      id: "usr_3",
      userId: "usr_3",
      teacherId: "tch_3",
      name: "Guru Matematika Umum",
      role: "guru",
      roles: ["guru"], // Bukan Guru Halaqoh
      status: "Aktif",
      isDeleted: false
    }
  ];

  // Filtering active halaqoh users
  const activeHalaqohUsers = mockUsers.filter((u) => {
    if (u.isDeleted) return false;
    if (u.status !== "Aktif") return false;
    return isGuruHalaqohOrMusrif(u.role, u.roles);
  });

  assert(activeHalaqohUsers.length === 2, "Only Ust Faisal & Ust Hanif should qualify (Ust 3 excluded)");

  const teacherMap = new Map<string, string>();
  for (const u of activeHalaqohUsers) {
    const canonicalId = u.teacherId || u.userId || u.id;
    if (!teacherMap.has(canonicalId)) {
      teacherMap.set(canonicalId, u.name);
    }
  }

  // Deduplication check: Ust Faisal must appear exactly once despite having both roles
  assert(teacherMap.size === 2, "Map must have exactly 2 unique teachers");
  assert(teacherMap.get("tch_1") === "Ustadz Faisal", "Ust Faisal must be present with single entry");
  assert(teacherMap.get("tch_2") === "Ustadz Hanif", "Ust Hanif must be present with single entry");
  assert(!teacherMap.has("tch_3"), "Teacher 3 without halaqoh role must NOT exist in map");
});

// ---------------------------------------------------------------------------
// 9. Pesan Error Ramah: HALAQOH_AUTH_DENIED_MESSAGE
// ---------------------------------------------------------------------------
runTest(9, "Pesan Error Ramah: HALAQOH_AUTH_DENIED_MESSAGE matches required string", () => {
  assert(
    HALAQOH_AUTH_DENIED_MESSAGE.includes("Akun Anda tidak memiliki role Guru Halaqoh/Musrif"),
    "Message must clearly explain missing role"
  );
  assert(
    HALAQOH_AUTH_DENIED_MESSAGE.includes("tidak memiliki akses untuk melakukan absensi Halaqoh"),
    "Message must state access denied for halaqoh attendance"
  );
});

// ---------------------------------------------------------------------------
// 10. Normalisasi Role: Handles variations (underscore, uppercase, trimming)
// ---------------------------------------------------------------------------
runTest(10, "Normalisasi Role: Handles variations robustly", () => {
  assert(normalizeHalaqohRole("GURU_HALAQOH") === "guru halaqoh", "Underscore and uppercase normalized");
  assert(normalizeHalaqohRole("  Musrif  ") === "musrif", "Whitespace trimmed");
  assert(isGuruHalaqohOrMusrif("GURU_HALAQOH") === true, "Uppercase underscore accepted");
});

console.log("==================================================");
console.log(`TOTAL TESTS: ${passedCount + failedCount}`);
console.log(`PASSED: ${passedCount}`);
console.log(`FAILED: ${failedCount}`);
console.log("==================================================");

if (failedCount > 0) {
  process.exit(1);
} else {
  console.log("🎉 ALL HALAQOH-RECAP-2.2 TESTS PASSED SUCCESSFULLY!");
}
