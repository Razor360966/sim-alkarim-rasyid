/**
 * test_halaqoh_recap_filter_dedup.ts
 *
 * Automated Test Suite for HALAQOH-RECAP-2.3:
 * FIX DUPLIKASI GURU HALAQOH PADA FILTER REKAP
 *
 * Verifies:
 * 1. Identitas Guru strictly ID-based, NOT Name-based (anti Set of names).
 * 2. Canonical Identity Priority: teacherId > userId > id akun.
 * 3. Dua orang berbeda dengan nama sama TETAP muncul keduanya (tidak hilang salah satu).
 * 4. Satu orang dengan multi-akun/record dideduplikasi menjadi tepat 1 orang.
 * 5. Akun tanpa role Musrif / Guru Halaqoh TIDAK muncul.
 * 6. Akun soft-deleted / status non-aktif TIDAK muncul.
 * 7. Unifikasi canonical pada tabel rekap (musrifId vs teacherId scan) menghasilkan 1 baris.
 */

import {
  buildTeacherIdentityResolver,
  isValidId,
  getPrimaryCanonicalId
} from "../src/utils/halaqahTeacherHelper";
import { aggregateHalaqohRecap } from "../src/services/halaqohRecap.service";
import { UserSystem } from "../src/types/user.types";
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
console.log("RUNNING HALAQOH-RECAP-2.3 TEST SUITE (FILTER DEDUP)");
console.log("==================================================");

// ---------------------------------------------------------------------------
// 1. Prioritas 1: teacherId yang valid diutamakan di atas userId dan id
// ---------------------------------------------------------------------------
runTest(1, "Prioritas 1: teacherId valid menjadi canonicalId", () => {
  const user: Partial<UserSystem> = {
    id: "usr_account_123",
    userId: "usr_auth_456",
    teacherId: "tch_canonical_789",
    role: "musrif",
    roles: ["musrif"],
    status: "Aktif",
    isDeleted: false
  };

  const primaryId = getPrimaryCanonicalId(user);
  assert(primaryId === "tch_canonical_789", `Expected tch_canonical_789, got ${primaryId}`);

  const resolver = buildTeacherIdentityResolver([user as UserSystem]);
  assert(resolver.canonicalTeachers.length === 1, "Must have exactly 1 canonical teacher");
  assert(
    resolver.canonicalTeachers[0].id === "tch_canonical_789",
    "Canonical ID must be the teacherId"
  );
  assert(
    resolver.resolveCanonicalId("usr_account_123") === "tch_canonical_789",
    "Alias account id must resolve to teacherId"
  );
  assert(
    resolver.resolveCanonicalId("usr_auth_456") === "tch_canonical_789",
    "Alias userId must resolve to teacherId"
  );
});

// ---------------------------------------------------------------------------
// 2. Prioritas 2: userId yang valid jika teacherId null / kosong
// ---------------------------------------------------------------------------
runTest(2, "Prioritas 2: userId valid menjadi canonicalId jika teacherId kosong", () => {
  const user: Partial<UserSystem> = {
    id: "account_doc_999",
    userId: "auth_uid_888",
    teacherId: undefined, // no teacherId
    role: "guru halaqoh",
    roles: ["guru halaqoh"],
    status: "Aktif",
    isDeleted: false
  };

  const primaryId = getPrimaryCanonicalId(user);
  assert(primaryId === "auth_uid_888", `Expected auth_uid_888, got ${primaryId}`);

  const resolver = buildTeacherIdentityResolver([user as UserSystem]);
  assert(resolver.canonicalTeachers.length === 1, "Must have 1 canonical teacher");
  assert(resolver.canonicalTeachers[0].id === "auth_uid_888", "Must resolve to userId");
  assert(
    resolver.resolveCanonicalId("account_doc_999") === "auth_uid_888",
    "Account ID must resolve to userId"
  );
});

// ---------------------------------------------------------------------------
// 3. Prioritas 3: id akun jika teacherId dan userId kosong
// ---------------------------------------------------------------------------
runTest(3, "Prioritas 3: id akun menjadi fallback terakhir jika teacherId & userId kosong", () => {
  const user: Partial<UserSystem> = {
    id: "account_doc_777",
    userId: "",
    teacherId: null,
    role: "musrif",
    roles: ["musrif"],
    status: "Aktif",
    isDeleted: false
  };

  const primaryId = getPrimaryCanonicalId(user);
  assert(primaryId === "account_doc_777", `Expected account_doc_777, got ${primaryId}`);

  const resolver = buildTeacherIdentityResolver([user as UserSystem]);
  assert(resolver.canonicalTeachers.length === 1, "Must have 1 canonical teacher");
  assert(resolver.canonicalTeachers[0].id === "account_doc_777", "Must resolve to id akun");
});

// ---------------------------------------------------------------------------
// 4. Anti-Name-Set: Dua orang berbeda dengan NAMA SAMA harus TETAP keduanya muncul
// ---------------------------------------------------------------------------
runTest(4, "Anti-Name-Set: Dua orang berbeda dengan nama persis sama tetap 2 opsi unik", () => {
  const user1: Partial<UserSystem> = {
    id: "usr_1",
    teacherId: "tch_ahmad_senior",
    name: "Ustadz Ahmad Fauzi",
    role: "musrif",
    roles: ["musrif"],
    status: "Aktif",
    email: "ahmad.senior@alkarim.sch.id",
    isDeleted: false
  };

  const user2: Partial<UserSystem> = {
    id: "usr_2",
    teacherId: "tch_ahmad_junior",
    name: "Ustadz Ahmad Fauzi", // Nama persis sama!
    role: "guru halaqoh",
    roles: ["guru halaqoh"],
    status: "Aktif",
    email: "ahmad.junior@alkarim.sch.id",
    isDeleted: false
  };

  const resolver = buildTeacherIdentityResolver([user1 as UserSystem, user2 as UserSystem]);
  // HARUS 2 orang, bukan 1 orang (karena ID dan email berbeda!)
  assert(
    resolver.canonicalTeachers.length === 2,
    `Expected 2 unique teachers, got ${resolver.canonicalTeachers.length}`
  );
  assert(
    resolver.canonicalTeachers.some((t) => t.id === "tch_ahmad_senior"),
    "Senior must be present"
  );
  assert(
    resolver.canonicalTeachers.some((t) => t.id === "tch_ahmad_junior"),
    "Junior must be present"
  );
});

// ---------------------------------------------------------------------------
// 5. Multi-Akun Orang yang Sama (Linked by Email / TeacherId) -> Tepat 1 Opsi
// ---------------------------------------------------------------------------
runTest(5, "Multi-Record Unification: Akun ganda untuk 1 orang dideduplikasi ke 1 opsi", () => {
  // Akun 1: Akun lama dibuat manual dengan teacherId
  const doc1: Partial<UserSystem> = {
    id: "doc_manual_101",
    userId: "doc_manual_101",
    teacherId: "tch_faisal",
    name: "Ustadz Faisal Rahman",
    email: "faisal@alkarim.sch.id",
    role: "musrif",
    roles: ["musrif"],
    status: "Aktif",
    isDeleted: false
  };

  // Akun 2: Akun baru hasil login Google Auth (teacherId belum terisi / null)
  const doc2: Partial<UserSystem> = {
    id: "firebase_auth_uid_xyz",
    userId: "firebase_auth_uid_xyz",
    teacherId: null,
    name: "Ustadz Faisal Rahman",
    email: "faisal@alkarim.sch.id", // Same email!
    role: "guru halaqoh",
    roles: ["guru halaqoh"],
    status: "Aktif",
    isDeleted: false
  };

  const resolver = buildTeacherIdentityResolver([doc1 as UserSystem, doc2 as UserSystem]);

  // HARUS tepat 1 orang dengan canonical ID tch_faisal
  assert(
    resolver.canonicalTeachers.length === 1,
    `Expected exactly 1 teacher, got ${resolver.canonicalTeachers.length}`
  );
  assert(
    resolver.canonicalTeachers[0].id === "tch_faisal",
    `Expected canonical ID tch_faisal, got ${resolver.canonicalTeachers[0].id}`
  );

  // Both alias IDs must resolve to tch_faisal
  assert(
    resolver.resolveCanonicalId("doc_manual_101") === "tch_faisal",
    "doc_manual_101 resolves to tch_faisal"
  );
  assert(
    resolver.resolveCanonicalId("firebase_auth_uid_xyz") === "tch_faisal",
    "firebase_auth_uid_xyz resolves to tch_faisal"
  );
});

// ---------------------------------------------------------------------------
// 6. Role Authorization: Akun tanpa role Musrif/Guru Halaqoh DITOLAK
// ---------------------------------------------------------------------------
runTest(6, "Role Authorization: Guru umum, admin, tata usaha TIDAK muncul di filter", () => {
  const users: Partial<UserSystem>[] = [
    {
      id: "u_valid",
      teacherId: "tch_valid",
      name: "Ustadz Musrif Valid",
      role: "musrif",
      roles: ["musrif"],
      status: "Aktif",
      isDeleted: false
    },
    {
      id: "u_guru_umum",
      teacherId: "tch_math",
      name: "Guru Matematika",
      role: "guru",
      roles: ["guru"],
      status: "Aktif",
      isDeleted: false
    },
    {
      id: "u_admin",
      userId: "admin_uid",
      name: "Admin Sekolah",
      role: "admin",
      roles: ["admin"],
      status: "Aktif",
      isDeleted: false
    },
    {
      id: "u_tu",
      userId: "tu_uid",
      name: "Staf Tata Usaha",
      role: "operator",
      roles: ["operator", "staff"],
      status: "Aktif",
      isDeleted: false
    }
  ];

  const resolver = buildTeacherIdentityResolver(users as UserSystem[]);
  assert(
    resolver.canonicalTeachers.length === 1,
    `Expected only 1 teacher, got ${resolver.canonicalTeachers.length}`
  );
  assert(resolver.canonicalTeachers[0].id === "tch_valid", "Only valid musrif included");
});

// ---------------------------------------------------------------------------
// 7. Status & Soft-Delete: Akun Nonaktif atau isDeleted DITOLAK
// ---------------------------------------------------------------------------
runTest(7, "Status & Soft-Delete: Akun Nonaktif atau isDeleted tidak muncul di filter", () => {
  const users: Partial<UserSystem>[] = [
    {
      id: "u_active",
      teacherId: "tch_active",
      name: "Ustadz Aktif",
      role: "musrif",
      roles: ["musrif"],
      status: "Aktif",
      isDeleted: false
    },
    {
      id: "u_deleted",
      teacherId: "tch_deleted",
      name: "Ustadz Dihapus",
      role: "musrif",
      roles: ["musrif"],
      status: "Aktif",
      isDeleted: true // Soft deleted
    },
    {
      id: "u_inactive",
      teacherId: "tch_inactive",
      name: "Ustadz Nonaktif",
      role: "musrif",
      roles: ["musrif"],
      status: "Nonaktif", // Inactive
      isDeleted: false
    }
  ];

  const resolver = buildTeacherIdentityResolver(users as UserSystem[]);
  assert(resolver.canonicalTeachers.length === 1, "Only active user is returned");
  assert(resolver.canonicalTeachers[0].id === "tch_active", "Must be tch_active");
});

// ---------------------------------------------------------------------------
// 8. Aggregator Table Deduplication: Group Musrif ID vs Attendance Teacher ID
// ---------------------------------------------------------------------------
runTest(8, "Aggregator: Unifikasi musrifId kelompok dan attendance record ke 1 baris rekap", () => {
  // Skenario nyata yang menyebabkan duplikasi di tabel:
  // Kelompok memiliki musrifId: 'usr_doc_hanif'
  // Presensi absensi QR tersimpan dengan teacherId: 'tch_hanif'
  // Keduanya adalah Ustadz Hanif yang sama!
  const users: Partial<UserSystem>[] = [
    {
      id: "usr_doc_hanif",
      userId: "auth_uid_hanif",
      teacherId: "tch_hanif",
      name: "Ustadz Hanif",
      email: "hanif@alkarim.sch.id",
      role: "musrif",
      roles: ["musrif", "guru halaqoh"],
      status: "Aktif",
      isDeleted: false
    }
  ];

  const groups: HalaqahGroup[] = [
    {
      id: "grp_1",
      groupName: "Halaqoh Abu Bakar",
      musrifId: "usr_doc_hanif", // References user document ID
      musrifName: "Ustadz Hanif",
      location: "Masjid Lt. 1",
      description: "Kelompok Abu Bakar",
      createdAt: "2026-09-01",
      updatedAt: "2026-09-01",
      createdBy: "admin",
      updatedBy: "admin"
    }
  ];

  const attendanceRecords: TeacherHalaqahAttendance[] = [
    {
      id: "att_1",
      date: "2026-09-05", // Sabtu
      dayName: "Sabtu",
      groupId: "grp_1",
      groupName: "Halaqoh Abu Bakar",
      teacherId: "tch_hanif", // Presensi menyimpan teacherId
      teacherName: "Ustadz Hanif",
      academicYearId: "ay_2026_2027",
      semesterId: "sem_ganjil",
      checkInTime: "06:00",
      checkOutTime: "07:30",
      status: "hadir",
      createdAt: "2026-09-05T06:00:00Z",
      updatedAt: "2026-09-05T07:30:00Z"
    }
  ];

  const result = aggregateHalaqohRecap({
    period: {
      mode: "WEEKLY",
      startDate: "2026-09-05",
      endDate: "2026-09-11",
      referenceDate: "2026-09-05"
    },
    dates: ["2026-09-05"],
    groups,
    activeDays: ["Sabtu"],
    attendanceRecords,
    users: users as UserSystem[]
  });

  // HARUS menghasilkan tepat 1 baris ringkasan guru di tabel rekap, BUKAN 2 baris terpisah!
  assert(
    result.teacherSummaries.length === 1,
    `Expected exactly 1 teacher summary row, got ${result.teacherSummaries.length}`
  );
  assert(
    result.teacherSummaries[0].teacherId === "tch_hanif",
    `Expected canonical teacherId tch_hanif, got ${result.teacherSummaries[0].teacherId}`
  );
  assert(
    result.teacherSummaries[0].totalScheduledMeetings === 1,
    `Expected 1 scheduled meeting, got ${result.teacherSummaries[0].totalScheduledMeetings}`
  );
  assert(
    result.teacherSummaries[0].totalPresentComplete === 1,
    `Expected 1 present complete, got ${result.teacherSummaries[0].totalPresentComplete}`
  );
});

// ---------------------------------------------------------------------------
// 9. Filter Selection: Memilih teacherId menyaring pertemuan secara kanonikal
// ---------------------------------------------------------------------------
runTest(9, "Filter Selection: Filter dengan canonical teacherId menyaring meeting dengan tepat", () => {
  const users: Partial<UserSystem>[] = [
    {
      id: "usr_doc_hanif",
      userId: "auth_uid_hanif",
      teacherId: "tch_hanif",
      name: "Ustadz Hanif",
      email: "hanif@alkarim.sch.id",
      role: "musrif",
      roles: ["musrif"],
      status: "Aktif",
      isDeleted: false
    },
    {
      id: "usr_doc_faisal",
      userId: "auth_uid_faisal",
      teacherId: "tch_faisal",
      name: "Ustadz Faisal",
      email: "faisal@alkarim.sch.id",
      role: "musrif",
      roles: ["musrif"],
      status: "Aktif",
      isDeleted: false
    }
  ];

  const groups: HalaqahGroup[] = [
    {
      id: "grp_1",
      groupName: "Halaqoh Abu Bakar",
      musrifId: "usr_doc_hanif",
      musrifName: "Ustadz Hanif",
      location: "Masjid Lt. 1",
      description: "Kelompok Abu Bakar",
      createdAt: "2026-09-01",
      updatedAt: "2026-09-01",
      createdBy: "admin",
      updatedBy: "admin"
    },
    {
      id: "grp_2",
      groupName: "Halaqoh Umar",
      musrifId: "usr_doc_faisal",
      musrifName: "Ustadz Faisal",
      location: "Masjid Lt. 2",
      description: "Kelompok Umar",
      createdAt: "2026-09-01",
      updatedAt: "2026-09-01",
      createdBy: "admin",
      updatedBy: "admin"
    }
  ];

  // Filter khusus tch_hanif
  const result = aggregateHalaqohRecap({
    period: {
      mode: "WEEKLY",
      startDate: "2026-09-05",
      endDate: "2026-09-11"
    },
    dates: ["2026-09-05"],
    groups,
    activeDays: ["Sabtu"],
    attendanceRecords: [],
    users: users as UserSystem[],
    options: {
      teacherId: "tch_hanif" // Filter target
    }
  });

  // Hanya Ustadz Hanif yang direkap
  assert(
    result.teacherSummaries.length === 1,
    `Expected 1 teacher summary, got ${result.teacherSummaries.length}`
  );
  assert(
    result.teacherSummaries[0].teacherId === "tch_hanif",
    `Expected tch_hanif, got ${result.teacherSummaries[0].teacherId}`
  );
  assert(
    result.meetings.every((m) => m.teacherId === "tch_hanif"),
    "All filtered meetings must belong to tch_hanif"
  );
});

console.log("==================================================");
console.log(`TOTAL TESTS: ${passedCount + failedCount}`);
console.log(`PASSED: ${passedCount}`);
console.log(`FAILED: ${failedCount}`);
console.log("==================================================");

if (failedCount > 0) {
  process.exit(1);
} else {
  console.log("🎉 ALL HALAQOH-RECAP-2.3 TESTS PASSED SUCCESSFULLY!");
}
