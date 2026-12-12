import { normalizeDay } from "../src/components/ScenarioPrintModal";

function runTests() {
  console.log("=== RUNNING SCENARIO PRINT ALL DAYS VERIFICATION ===");

  // 1. Test Day Normalization
  console.log("\n1. Testing normalizeDay...");
  const testDays = ["sabtu", "MINGGU", "  senin  ", "Selasa", "rabu", "KAMIS", "Jumat"];
  const expected = ["Sabtu", "Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat"];
  
  testDays.forEach((raw, i) => {
    const res = normalizeDay(raw);
    if (res !== expected[i]) {
      throw new Error(`normalizeDay failed for "${raw}". Expected "${expected[i]}", got "${res}"`);
    }
  });
  console.log("✅ normalizeDay passed for all casing & whitespace variants!");

  // 2. Test Available Days Resolution with Mock Data
  console.log("\n2. Testing multi-day schedule resolution...");
  const mockPeriods = [
    { sequence: 1, day: "senin", startTime: "07:30", endTime: "08:10", title: "JP 1", type: "instructional" },
    { sequence: 2, day: "senin", startTime: "08:10", endTime: "08:50", title: "JP 2", type: "instructional" },
    { sequence: 3, day: "senin", startTime: "08:50", endTime: "09:10", title: "Istirahat", type: "break" }
  ];

  const mockSchedules = [
    // Class 7A has schedules on 3 distinct days: Sabtu, Senin, Rabu
    {
      id: "sc_1",
      scenarioId: "scen_1",
      classId: "cls_7a",
      className: "7A",
      day: "sabtu",
      sequence: 1,
      subjectName: "Matematika",
      teacherName: "Ustadz Ahmad"
    },
    {
      id: "sc_2",
      scenarioId: "scen_1",
      classId: "cls_7a",
      className: "7A",
      day: "Senin",
      sequence: 1,
      subjectName: "Bahasa Arab",
      teacherName: "Ustadz Fauzi"
    },
    {
      id: "sc_3",
      scenarioId: "scen_1",
      classId: "cls_7a",
      className: "7A",
      day: "rabu",
      sequence: 2,
      subjectName: "Fiqih",
      teacherName: "Ustadz Ridwan"
    },
    // Class 8A has schedule on Minggu
    {
      id: "sc_4",
      scenarioId: "scen_1",
      classId: "cls_8a",
      className: "8A",
      day: "Minggu",
      sequence: 1,
      subjectName: "IPA",
      teacherName: "Ustadzah Siti"
    }
  ];

  // Resolve days across all schedules & periods
  const daySet = new Set<string>();
  mockPeriods.forEach((p) => { if (p.day) daySet.add(normalizeDay(p.day)); });
  mockSchedules.forEach((s) => { if (s.day) daySet.add(normalizeDay(s.day)); });

  const CANONICAL_DAYS = ["Sabtu", "Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat"];
  const availableDays = CANONICAL_DAYS.filter((cd) =>
    Array.from(daySet).some((d) => d.toLowerCase() === cd.toLowerCase())
  );

  console.log("Resolved availableDays:", availableDays);
  if (availableDays.length !== 4) {
    throw new Error(`Expected 4 available days (Sabtu, Minggu, Senin, Rabu), got ${availableDays.length}: ${JSON.stringify(availableDays)}`);
  }
  if (availableDays[0] !== "Sabtu" || availableDays[1] !== "Minggu" || availableDays[2] !== "Senin" || availableDays[3] !== "Rabu") {
    throw new Error(`Day ordering incorrect! Expected [Sabtu, Minggu, Senin, Rabu], got ${JSON.stringify(availableDays)}`);
  }
  console.log("✅ Available days correctly resolved in canonical operational order!");

  // 3. Test Class 7A Specific Days with Schedules
  console.log("\n3. Testing Class 7A days with saved schedules...");
  const cls7aSchedules = mockSchedules.filter((s) => s.classId === "cls_7a");
  const cls7aDays = availableDays.filter((d) => {
    const normD = d.toLowerCase();
    return cls7aSchedules.some((s) => normalizeDay(s.day).toLowerCase() === normD);
  });

  console.log("Class 7A days with schedules:", cls7aDays);
  if (cls7aDays.length !== 3) {
    throw new Error(`Expected 3 days for Class 7A (Sabtu, Senin, Rabu), got ${cls7aDays.length}`);
  }
  if (!cls7aDays.includes("Sabtu") || !cls7aDays.includes("Senin") || !cls7aDays.includes("Rabu")) {
    throw new Error(`Class 7A missing expected days! Got: ${JSON.stringify(cls7aDays)}`);
  }
  // Minggu must NOT be included in 7A schedules
  if (cls7aDays.includes("Minggu")) {
    throw new Error("Class 7A should not contain Minggu (only Class 8A has Minggu)");
  }
  console.log("✅ Class 7A correctly isolates its own saved days without cross-class contamination!");

  // 4. Test Slot Sequence and Subject Mapping
  console.log("\n4. Testing slot sequence resolution for Class 7A on Sabtu...");
  const sabtuSlots = cls7aSchedules.filter((s) => normalizeDay(s.day) === "Sabtu");
  if (sabtuSlots.length !== 1 || sabtuSlots[0].subjectName !== "Matematika" || sabtuSlots[0].teacherName !== "Ustadz Ahmad") {
    throw new Error("Slot mapping on Sabtu failed!");
  }
  console.log("✅ Slot content mapped accurately (Subject: Matematika, Teacher: Ustadz Ahmad)!");

  console.log("\n🎉 ALL TESTS PASSED SUCCESSFULLY! Cetak Jadwal Bayangan multi-day audit verified.");
}

runTests();
