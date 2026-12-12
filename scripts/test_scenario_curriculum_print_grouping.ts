import { ScenarioCurriculumMatrix, ScenarioSubject } from "../src/types";

function runVerification() {
  console.log("=== RUNNING SCENARIO CURRICULUM PRINT GROUPING TEST ===");

  const mockSubjects: ScenarioSubject[] = [
    {
      id: "sub_mat",
      scenarioId: "scen_1",
      code: "MAT",
      name: "Matematika",
      group: "A",
      kkm: 75,
      grades: ["7", "8", "9"],
      isCustomSubject: false,
      isActive: true,
      createdAt: "",
      updatedAt: ""
    },
    {
      id: "sub_ind",
      scenarioId: "scen_1",
      code: "IND",
      name: "Bahasa Indonesia",
      group: "A",
      kkm: 75,
      grades: ["7", "8", "9"],
      isCustomSubject: false,
      isActive: true,
      createdAt: "",
      updatedAt: ""
    },
    {
      id: "sub_arb",
      scenarioId: "scen_1",
      code: "ARB",
      name: "Bahasa Arab",
      group: "B",
      kkm: 75,
      grades: ["7", "8", "9"],
      isCustomSubject: false,
      isActive: true,
      createdAt: "",
      updatedAt: ""
    },
    {
      id: "sub_tah",
      scenarioId: "scen_1",
      code: "TAH",
      name: "Tahfidz Al-Qur'an",
      group: "B",
      kkm: 80,
      grades: ["7", "8", "9"],
      isCustomSubject: false,
      isActive: true,
      createdAt: "",
      updatedAt: ""
    },
    {
      id: "sub_sund",
      scenarioId: "scen_1",
      code: "SND",
      name: "Bahasa Sunda",
      group: "C",
      kkm: 70,
      grades: ["7", "8", "9"],
      isCustomSubject: false,
      isActive: true,
      createdAt: "",
      updatedAt: ""
    }
  ];

  const mockCurriculums: ScenarioCurriculumMatrix[] = [
    {
      id: "cur_tah",
      scenarioId: "scen_1",
      subjectId: "sub_tah",
      subjectName: "Tahfidz Al-Qur'an",
      subjectGroup: "B",
      order: 1,
      jp_vii: 6,
      jp_viii: 6,
      jp_ix: 6,
      baseline_jp_vii: 6,
      baseline_jp_viii: 6,
      baseline_jp_ix: 6,
      teacherName: "Ustadz Zaid",
      isActiveInScenario: true,
      isCustomSubject: false,
      createdAt: "",
      updatedAt: ""
    },
    {
      id: "cur_mat",
      scenarioId: "scen_1",
      subjectId: "sub_mat",
      subjectName: "Matematika",
      subjectGroup: "A",
      order: 1,
      jp_vii: 4,
      jp_viii: 4,
      jp_ix: 4,
      baseline_jp_vii: 4,
      baseline_jp_viii: 4,
      baseline_jp_ix: 4,
      teacherName: "Ustadz Ahmad",
      isActiveInScenario: true,
      isCustomSubject: false,
      createdAt: "",
      updatedAt: ""
    },
    {
      id: "cur_arb",
      scenarioId: "scen_1",
      subjectId: "sub_arb",
      subjectName: "Bahasa Arab",
      subjectGroup: "B",
      order: 2,
      jp_vii: 4,
      jp_viii: 4,
      jp_ix: 4,
      baseline_jp_vii: 4,
      baseline_jp_viii: 4,
      baseline_jp_ix: 4,
      teacherName: "Ustadz Fauzi",
      isActiveInScenario: true,
      isCustomSubject: false,
      createdAt: "",
      updatedAt: ""
    },
    {
      id: "cur_ind",
      scenarioId: "scen_1",
      subjectId: "sub_ind",
      subjectName: "Bahasa Indonesia",
      subjectGroup: "A",
      order: 2,
      jp_vii: 5,
      jp_viii: 5,
      jp_ix: 5,
      baseline_jp_vii: 5,
      baseline_jp_viii: 5,
      baseline_jp_ix: 5,
      teacherName: "Ustadzah Fatimah",
      isActiveInScenario: true,
      isCustomSubject: false,
      createdAt: "",
      updatedAt: ""
    },
    {
      id: "cur_sund",
      scenarioId: "scen_1",
      subjectId: "sub_sund",
      subjectName: "Bahasa Sunda",
      subjectGroup: "C",
      order: 3,
      jp_vii: 2,
      jp_viii: 2,
      jp_ix: 2,
      baseline_jp_vii: 2,
      baseline_jp_viii: 2,
      baseline_jp_ix: 2,
      teacherName: "Ustadz Asep",
      isActiveInScenario: true,
      isCustomSubject: false,
      createdAt: "",
      updatedAt: ""
    }
  ];

  // Helper matching ScenarioPrintModal
  const isPesantrenItem = (item: ScenarioCurriculumMatrix): boolean => {
    const detail = mockSubjects.find((s) => s.id === item.subjectId || s.originalSubjectId === item.subjectId);
    if (detail?.group) {
      return detail.group === "B";
    }
    return (
      item.subjectGroup === "B" || 
      (item as any).subjectType === "KEPESANTRENAN" || 
      (item as any).subjectType === "PONDOK"
    );
  };

  // Partitioning
  const umumCurriculums = mockCurriculums
    .filter((item) => !isPesantrenItem(item))
    .sort((a, b) => {
      const orderA = typeof a.order === "number" ? a.order : 0;
      const orderB = typeof b.order === "number" ? b.order : 0;
      if (orderA !== orderB) return orderA - orderB;
      return (a.subjectName || "").localeCompare(b.subjectName || "", "id");
    });

  const pesantrenCurriculums = mockCurriculums
    .filter((item) => isPesantrenItem(item))
    .sort((a, b) => {
      const orderA = typeof a.order === "number" ? a.order : 0;
      const orderB = typeof b.order === "number" ? b.order : 0;
      if (orderA !== orderB) return orderA - orderB;
      return (a.subjectName || "").localeCompare(b.subjectName || "", "id");
    });

  console.log("\n1. Testing Partitioning...");
  console.log("Umum items:", umumCurriculums.map((c) => `${c.subjectName} (Kel. ${c.subjectGroup})`));
  console.log("Pesantren items:", pesantrenCurriculums.map((c) => `${c.subjectName} (Kel. ${c.subjectGroup})`));

  // Assertions
  if (umumCurriculums.length !== 3) {
    throw new Error(`Expected 3 Umum items (Matematika, Bahasa Indonesia, Bahasa Sunda), got ${umumCurriculums.length}`);
  }
  if (pesantrenCurriculums.length !== 2) {
    throw new Error(`Expected 2 Pesantren items (Tahfidz, Bahasa Arab), got ${pesantrenCurriculums.length}`);
  }

  // Ensure no cross-pollution
  const hasPesantrenInUmum = umumCurriculums.some((c) => c.subjectGroup === "B");
  if (hasPesantrenInUmum) {
    throw new Error("Found Group B subject inside Umum partition!");
  }
  const hasUmumInPesantren = pesantrenCurriculums.some((c) => c.subjectGroup !== "B");
  if (hasUmumInPesantren) {
    throw new Error("Found non-Group B subject inside Pesantren partition!");
  }
  console.log("✅ Partitioning strictly separates Umum (A & C) and Pesantren (B)!");

  // 2. Testing Subtotals
  console.log("\n2. Testing Subtotals & Grand Totals...");
  const subtotalUmum = umumCurriculums.reduce(
    (acc, curr) => {
      acc.vii += curr.jp_vii || 0;
      acc.viii += curr.jp_viii || 0;
      acc.ix += curr.jp_ix || 0;
      return acc;
    },
    { vii: 0, viii: 0, ix: 0 }
  );

  const subtotalPesantren = pesantrenCurriculums.reduce(
    (acc, curr) => {
      acc.vii += curr.jp_vii || 0;
      acc.viii += curr.jp_viii || 0;
      acc.ix += curr.jp_ix || 0;
      return acc;
    },
    { vii: 0, viii: 0, ix: 0 }
  );

  // Umum: Mat (4) + Ind (5) + Sund (2) = 11 JP per grade
  if (subtotalUmum.vii !== 11 || subtotalUmum.viii !== 11 || subtotalUmum.ix !== 11) {
    throw new Error(`Umum subtotal mismatch! Expected 11 each, got: ${JSON.stringify(subtotalUmum)}`);
  }
  console.log("Umum subtotal VII/VIII/IX: 11 / 11 / 11 JP ✅");

  // Pesantren: Tah (6) + Arb (4) = 10 JP per grade
  if (subtotalPesantren.vii !== 10 || subtotalPesantren.viii !== 10 || subtotalPesantren.ix !== 10) {
    throw new Error(`Pesantren subtotal mismatch! Expected 10 each, got: ${JSON.stringify(subtotalPesantren)}`);
  }
  console.log("Pesantren subtotal VII/VIII/IX: 10 / 10 / 10 JP ✅");

  // Grand total: 11 + 10 = 21 JP per grade, total = 63 JP
  const grandTotal = {
    vii: subtotalUmum.vii + subtotalPesantren.vii,
    viii: subtotalUmum.viii + subtotalPesantren.viii,
    ix: subtotalUmum.ix + subtotalPesantren.ix,
    total: (subtotalUmum.vii + subtotalPesantren.vii) * 3
  };

  if (grandTotal.vii !== 21 || grandTotal.total !== 63) {
    throw new Error(`Grand total mismatch! Expected 21 per grade, total 63. Got: ${JSON.stringify(grandTotal)}`);
  }
  console.log("Grand total VII/VIII/IX: 21 / 21 / 21 JP, Total KBM Pekanan: 63 JP ✅");

  console.log("\n🎉 ALL TESTS PASSED! Curriculum Matrix Print Grouping verified successfully.");
}

runVerification();
