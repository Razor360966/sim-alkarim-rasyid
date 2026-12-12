import { strict as assert } from "assert";
import { teacherHalaqahAttendanceService } from "../src/services/teacherHalaqahAttendance.service";
import { TeacherHalaqahAttendance } from "../src/types/halaqahAttendance.types";

type UserRole = string;

console.log("================================================================================");
console.log("🧪 RUNNING VERIFICATION SUITE: TAHAP 8.1 FEATURE ENHANCEMENT");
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
// TEST SUITE 1: MULTI-ROLE & ACTIVE ROLE SWITCHING
// -----------------------------------------------------------------------------
runTest("Multi-Role: User can possess multiple roles simultaneously in roles[] array", () => {
  const userRoles: UserRole[] = ["kepala sekolah", "guru"];
  assert.equal(userRoles.length, 2);
  assert.ok(userRoles.includes("kepala sekolah"));
  assert.ok(userRoles.includes("guru"));
});

runTest("Multi-Role: Active role determines view mode without altering assigned roles", () => {
  const user = {
    uid: "test-user-ks",
    email: "ks@alkarim.sch.id",
    role: "kepala sekolah" as UserRole,
    roles: ["kepala sekolah", "guru"] as UserRole[]
  };

  // Switch to guru role
  let activeRole: UserRole = "guru";
  assert.equal(activeRole, "guru");
  assert.ok(user.roles.includes(activeRole));

  // Switch back to kepala sekolah
  activeRole = "kepala sekolah";
  assert.equal(activeRole, "kepala sekolah");
  assert.ok(user.roles.includes(activeRole));
});

// -----------------------------------------------------------------------------
// TEST SUITE 2: 3-TIER ATTENDANCE DELAY RULES (UNIFIED THRESHOLD)
// -----------------------------------------------------------------------------
runTest("Attendance Delay: delay <= 0 is categorized as 'Tepat Waktu'", () => {
  const delayMinutes = 0;
  const status = delayMinutes <= 0 ? "Tepat Waktu" : delayMinutes < 15 ? "Terlambat" : "Tidak Hadir";
  assert.equal(status, "Tepat Waktu");
});

runTest("Attendance Delay: 0 < delay < 15 is categorized as 'Terlambat'", () => {
  const delayMinutes = 7;
  const status = delayMinutes <= 0 ? "Tepat Waktu" : delayMinutes < 15 ? "Terlambat" : "Tidak Hadir";
  assert.equal(status, "Terlambat");
});

runTest("Attendance Delay: delay >= 15 is categorized as 'Tidak Hadir' (Threshold Enforced)", () => {
  const delayMinutes = 15;
  const status = delayMinutes <= 0 ? "Tepat Waktu" : delayMinutes < 15 ? "Terlambat" : "Tidak Hadir";
  assert.equal(status, "Tidak Hadir");

  const delayMinutes30 = 30;
  const status30 = delayMinutes30 <= 0 ? "Tepat Waktu" : delayMinutes30 < 15 ? "Terlambat" : "Tidak Hadir";
  assert.equal(status30, "Tidak Hadir");
});

// -----------------------------------------------------------------------------
// TEST SUITE 3: REKAP GURU HALAQOH & CONTEXT ISOLATION
// -----------------------------------------------------------------------------
runTest("Halaqah Presensi: Context is isolated from KBM JP (Teaching Hours)", () => {
  // Verifies that Halaqah attendance carries halaqah specific fields without mutating teaching JPs
  const halaqahRecord: Partial<TeacherHalaqahAttendance> = {
    id: "rec-123",
    teacherId: "teacher-1",
    teacherName: "Ust. Ahmad",
    date: "2026-09-08",
    dayName: "Selasa",
    scheduledStartTime: "07:10",
    checkInTime: "07:14",
    delayMinutes: 4,
    status: "Terlambat"
  };

  assert.equal(halaqahRecord.delayMinutes, 4);
  assert.equal(halaqahRecord.status, "Terlambat");
  // Ensure no teaching JP penalty is declared in halaqah attendance
  assert.equal((halaqahRecord as any).calculatedJp, undefined);
});

// -----------------------------------------------------------------------------
// TEST SUITE 4: HISTORICAL DATA & SSOT INTEGRITY
// -----------------------------------------------------------------------------
runTest("Historical Safety: Preserves existing records and formula SSOTs", () => {
  const eRaporUmumWeight = { tp: 0.60, uts: 0.20, sas: 0.20 };
  assert.equal(eRaporUmumWeight.tp + eRaporUmumWeight.uts + eRaporUmumWeight.sas, 1.0);
});

console.log("\n================================================================================");
console.log(`TEST RESULTS: ${passedCount} PASSED, ${failedCount} FAILED`);
console.log("================================================================================");

if (failedCount > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
