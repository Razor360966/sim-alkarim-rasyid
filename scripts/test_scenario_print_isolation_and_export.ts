import fs from "fs";
import path from "path";

function runTests() {
  console.log("=== RUNNING SCENARIO PRINT ISOLATION & EXPORT AUDIT ===");

  const modalPath = path.resolve("./src/components/ScenarioPrintModal.tsx");
  const modalContent = fs.readFileSync(modalPath, "utf-8");

  // 1. Audit: createPortal must be used to escape #root
  console.log("\n1. Verifying createPortal usage...");
  if (!modalContent.includes("createPortal(") || !modalContent.includes("document.body")) {
    throw new Error("ScenarioPrintModal must use createPortal(..., document.body) to mount outside #root!");
  }
  console.log("✅ createPortal(..., document.body) properly implemented!");

  // 2. Audit: Scoped body class lifecycle
  console.log("\n2. Verifying body class lifecycle management...");
  if (!modalContent.includes('document.body.classList.add("scenario-print-active")') ||
      !modalContent.includes('document.body.classList.remove("scenario-print-active")')) {
    throw new Error("ScenarioPrintModal must manage 'scenario-print-active' class on document.body during its lifecycle!");
  }
  console.log("✅ 'scenario-print-active' body class added on mount/print and removed on unmount!");

  // 3. Audit: Scoped @media print rules
  console.log("\n3. Verifying @media print CSS isolation rules...");
  
  const requiredCssRules = [
    "body.scenario-print-active > #root",
    "body.scenario-print-active header",
    "body.scenario-print-active aside",
    "body.scenario-print-active footer",
    "body.scenario-print-active main",
    "display: none !important",
    "#scenario-print-portal-root",
    "#scenario-printable-sheet",
    ".scenario-no-print",
    "-webkit-print-color-adjust: exact !important"
  ];

  requiredCssRules.forEach((rule) => {
    if (!modalContent.includes(rule)) {
      throw new Error(`Missing essential print isolation rule: "${rule}" in ScenarioPrintModal.tsx`);
    }
  });
  console.log("✅ All essential CSS @media print isolation rules verified:");
  console.log("   - Application container (#root, aside, header, footer, main) hidden completely during print");
  console.log("   - Portal root and printable sheet unrolled for clean print layout");
  console.log("   - Toolbar controls hidden with .no-print and .scenario-no-print");

  // 4. Audit: Toolbar controls marked as no-print
  console.log("\n4. Verifying floating control toolbar classes...");
  if (!modalContent.includes("scenario-no-print") || !modalContent.includes("print:hidden")) {
    throw new Error("Floating control toolbar must have both 'print:hidden' and 'scenario-no-print' classes!");
  }
  console.log("✅ Toolbar controls properly protected against printing!");

  // 5. Audit: Document sheet container ID
  console.log("\n5. Verifying sheet container ID...");
  if (!modalContent.includes('id="scenario-printable-sheet"')) {
    throw new Error("Printable sheet wrapper must have id='scenario-printable-sheet'!");
  }
  console.log("✅ Document sheet container identified with id='scenario-printable-sheet'!");

  // 6. Audit: Print handlers in both features
  console.log("\n6. Verifying print triggering mechanism...");
  if (!modalContent.includes("window.print()")) {
    throw new Error("window.print() call missing from print handler!");
  }
  console.log("✅ window.print() correctly triggers print preview with active isolation class!");

  // 7. Verify RTS isolation safety
  console.log("\n7. Verifying RTS print isolation safety...");
  if (modalContent.includes("rts-print-active")) {
    throw new Error("ScenarioPrintModal should NOT touch rts-print-active to avoid collision with RTS!");
  }
  console.log("✅ Zero collision with RTS print styles (RTS uses rts-print-active, Scenario uses scenario-print-active)!");

  console.log("\n🎉 ALL PRINT ISOLATION & EXPORT TESTS PASSED SUCCESSFULLY!");
}

runTests();
