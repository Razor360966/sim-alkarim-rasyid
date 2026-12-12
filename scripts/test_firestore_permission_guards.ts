import fs from "fs";
import path from "path";
import { schoolSettingsService } from "../src/services/schoolSettings.service";
import { academicPlanningService } from "../src/services/academicPlanning.service";
import { realTeachingHoursService } from "../src/services/realTeachingHours.service";
import { classService } from "../src/services/classService";
import { scheduleService } from "../src/services/schedule.service";

let passed = 0;
let failed = 0;

function assert(condition: boolean, msg: string) {
  if (condition) {
    console.log(`  PASS: ${msg}`);
    passed++;
  } else {
    console.error(`  FAIL: ${msg}`);
    failed++;
  }
}

async function main() {
  console.log("\n=================================================================");
  console.log("TEST: UNAUTHENTICATED FIRESTORE GUARD & READ-PATH SAFETY");
  console.log("=================================================================\n");

  // auth.currentUser is null in Node CLI context
  const settings = await schoolSettingsService.getSettings();
  assert(
    settings.settingId === "settings" && Array.isArray(settings.activeDays),
    "schoolSettingsService.getSettings() returns safe DEFAULT_SETTINGS when unauthenticated"
  );

  const calDays = await academicPlanningService.getCalendarDays("ay-1", "sem-1");
  assert(Array.isArray(calDays) && calDays.length === 0, "academicPlanningService.getCalendarDays() returns [] when unauthenticated");

  const calEvents = await academicPlanningService.getCalendarEvents("ay-1", "sem-1");
  assert(Array.isArray(calEvents) && calEvents.length === 0, "academicPlanningService.getCalendarEvents() returns [] when unauthenticated");

  const classes = await classService.getClasses();
  assert(Array.isArray(classes) && classes.length === 0, "classService.getClasses() returns [] when unauthenticated");

  const schedules = await scheduleService.getSchedules("ay-1", "sem-1");
  assert(Array.isArray(schedules) && schedules.length === 0, "scheduleService.getSchedules() returns [] when unauthenticated");

  const analysis = await realTeachingHoursService.getRealTeachingHoursAnalysis("ay-1", "sem-1");
  assert(
    analysis.totalPlannedJp === 0 && analysis.bySubjectClass.length === 0,
    "realTeachingHoursService.getRealTeachingHoursAnalysis() returns empty summary when unauthenticated"
  );

  // Static audit: verify read paths no longer invoke silent write migrations or setDoc
  const academicPlanningSrc = fs.readFileSync(path.resolve("src/services/academicPlanning.service.ts"), "utf-8");
  const getCalDaysBody = academicPlanningSrc.split("async getCalendarDays")[1]?.split("async saveCalendarDayEvents")[0] || "";
  const getCalEventsBody = academicPlanningSrc.split("async getCalendarEvents")[1]?.split("async saveCalendarDayEvents")[0] || "";
  assert(
    !getCalDaysBody.includes("migrateOldFormatDocuments") && !getCalEventsBody.includes("migrateOldFormatDocuments"),
    "academicPlanningService read paths no longer run write-migration automatically"
  );

  const schoolSettingsSrc = fs.readFileSync(path.resolve("src/services/schoolSettings.service.ts"), "utf-8");
  const getSettingsBody = schoolSettingsSrc.split("async getSettings")[1]?.split("async updateSettings")[0] || "";
  assert(
    !getSettingsBody.includes("setDoc("),
    "schoolSettingsService.getSettings() no longer executes setDoc() during read"
  );

  const schoolIdentityCtxSrc = fs.readFileSync(path.resolve("src/contexts/SchoolIdentityContext.tsx"), "utf-8");
  assert(
    schoolIdentityCtxSrc.includes("onAuthStateChanged") && schoolIdentityCtxSrc.includes("auth?.currentUser"),
    "SchoolIdentityContext waits for authenticated Firebase user before reading school_settings/identity"
  );

  const authCtxSrc = fs.readFileSync(path.resolve("src/contexts/AuthContext.tsx"), "utf-8");
  assert(
    authCtxSrc.includes("queryClient.cancelQueries") && authCtxSrc.includes("queryClient.clear"),
    "AuthContext cancels and clears React Query cache on sign-out/session rejection"
  );

  console.log("\n-----------------------------------------------------------------");
  console.log(`TOTAL PASSED: ${passed} | TOTAL FAILED: ${failed}`);
  console.log("-----------------------------------------------------------------\n");

  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
