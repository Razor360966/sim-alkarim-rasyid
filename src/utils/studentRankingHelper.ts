import type {
  Class,
  CurriculumMatrix,
  Schedule,
  Student,
  Subject,
  UserProfile
} from "../types";
import type {
  ERaporAssessment,
  ERaporPondokAssessment,
  ERaporPondokScheme,
  ERaporSettingsConfig
} from "../types/eRapor.types";
import { isStudentActive } from "./studentHelper";
import { isSubjectReportVisible } from "./subjectHelper";
import { isClassStatusActive, isUserProfileActive } from "./homeroomCanonicalBindings";
import { isSubjectOfferedInClass } from "./raporAccess";
import {
  deduplicateAssessmentByKey,
  resolveLegerGradeToken,
  SmpGradeToken
} from "./legerSemesterHelper";

export type RankingCategory = "UMUM" | "PONDOK";

export type RankingAccessMode =
  | "ALL_GRADES"
  | "ANNOUNCEMENT_READONLY"
  | "HOMEROOM_ONLY"
  | "NONE";

export interface RankingViewerScope {
  mode: RankingAccessMode;
  canViewRanking: boolean;
  canViewJuaraUmum: boolean;
  allowedClassIds: string[] | null; // null means all active classes
  canPublishAnnouncement?: boolean;
  fallbackHomeroomClassIds?: string[];
}

export interface StudentRankingEntry {
  rank: number;
  isTied: boolean;
  studentId: string;
  studentName: string;
  studentNis: string;
  classId: string;
  className: string;
  gradeLevel: SmpGradeToken;
  category: RankingCategory;
  averageScore: number; // 2-decimal normalized average
  evaluatedSubjectCount: number;
  expectedSubjectCount: number;
}

export interface ClassRankingSummary {
  classId: string;
  className: string;
  gradeLevel: SmpGradeToken;
  category: RankingCategory;
  offeredSubjectCount: number;
  assessedSubjectCount: number;
  requiredSubjectCount: number;
  totalActiveStudents: number;
  eligibleStudentCount: number;
  incompleteStudentCount: number;
  hasAdequateCoverage: boolean;
  topEntries: StudentRankingEntry[];
  allEligibleEntries: StudentRankingEntry[];
}

export interface GradeRankingSummary {
  gradeLevel: SmpGradeToken;
  category: RankingCategory;
  classIds: string[];
  classNames: string[];
  totalActiveStudents: number;
  eligibleStudentCount: number;
  incompleteStudentCount: number;
  offeredSubjectCountMin: number;
  offeredSubjectCountMax: number;
  assessedSubjectCountMin: number;
  assessedSubjectCountMax: number;
  hasAdequateCoverage: boolean;
  topEntries: StudentRankingEntry[];
  allEligibleEntries: StudentRankingEntry[];
}

export interface StudentRankingDataset {
  academicYearId: string;
  academicYearName: string;
  semesterId: string;
  semesterName: string;
  scope: RankingViewerScope;
  umumByGrade: Record<SmpGradeToken, GradeRankingSummary>;
  pondokByGrade: Record<SmpGradeToken, GradeRankingSummary>;
  umumByClass: Record<string, ClassRankingSummary>;
  pondokByClass: Record<string, ClassRankingSummary>;
  juaraUmumUmum: StudentRankingEntry[];
  juaraUmumPondok: StudentRankingEntry[];
  generatedAt: string;
  dataSource?: "LIVE" | "ANNOUNCEMENT" | "ANNOUNCEMENT_UNPUBLISHED";
  publishedAt?: string;
  publishedByName?: string;
  contentHash?: string;
  announcementSynced?: boolean;
}

export interface RankingAnnouncementSnapshot {
  version: 1;
  academicYearId: string;
  academicYearName: string;
  semesterId: string;
  semesterName: string;
  contentHash: string;
  publishedAt: string;
  publishedByUid: string;
  publishedByName: string;
  umumByGrade: Record<SmpGradeToken, GradeRankingSummary>;
  pondokByGrade: Record<SmpGradeToken, GradeRankingSummary>;
  umumByClass: Record<string, ClassRankingSummary>;
  pondokByClass: Record<string, ClassRankingSummary>;
  juaraUmumUmum: StudentRankingEntry[];
  juaraUmumPondok: StudentRankingEntry[];
}

export interface ComputeStudentRankingsInput {
  academicYearId: string;
  academicYearName?: string;
  semesterId: string;
  semesterName?: string;
  scope: RankingViewerScope;
  classes: Class[];
  students: Student[];
  subjects: Subject[];
  schedules?: Schedule[];
  curriculumMatrix?: CurriculumMatrix[];
  umumAssessments: ERaporAssessment[];
  pondokAssessments: ERaporPondokAssessment[];
  pondokSchemes?: ERaporPondokScheme[];
  settings?: Partial<ERaporSettingsConfig> | null;
  topPerClassLimit?: number;
  juaraUmumLimit?: number;
  minOfferedCoverageRatio?: number;
}

const PRIVILEGED_RANKING_ROLES = new Set([
  "admin",
  "superadmin",
  "operator",
  "kepala sekolah",
  "wakil kepala sekolah",
  "wakakur",
  "waka kurikulum",
  "wakakurikulum",
  "kurikulum",
  "wakasis",
  "waka kesiswaan",
  "wakasarpras",
  "tata usaha",
  "ketua yayasan",
  "pimpinan",
  "pimpinan pondok",
  "yayasan"
]);

const GURU_ANNOUNCEMENT_ROLES = new Set([
  "guru",
  "guru mapel",
  "guru pondok",
  "wali kelas",
  "ustadz",
  "ustadzah",
  "asatidz",
  "asatidzah"
]);

function normalizeRoleName(role: string | null | undefined): string {
  return String(role || "")
    .toLowerCase()
    .trim()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ");
}

/**
 * Resolves the authorized Dashboard Ranking scope strictly matching `firestore.rules`
 * (`isUserDocPrivilegedRapor`, `isHomeroomOfClass`, and authenticated-read `e_rapor_settings`).
 *
 * - Privileged roles (Admin, Operator, Kepala Sekolah, Ketua Yayasan, Pimpinan, Wakakur, Wakasis, Wakasarpras, TU)
 *   get live `ALL_GRADES` access and can publish/sync the sanitized announcement snapshot.
 * - Active Guru (pure Guru Mapel, Guru Pondok, Wali Kelas) and privileged users previewing `viewingRole === "guru"`
 *   get `ANNOUNCEMENT_READONLY` access to view the published school-wide ranking announcement WITHOUT
 *   ever querying raw per-subject assessment documents of other teachers/classes.
 * - Musrif / Guru Halaqoh remain excluded from academic grade ranking by default.
 */
export function resolveRankingViewerScope(params: {
  user: UserProfile | null | undefined;
  activeRole?: string | null;
  viewingRole?: string | null;
  homeroomClassIds?: string[];
  variant?: "default" | "announcement";
}): RankingViewerScope {
  const { user, activeRole, viewingRole, homeroomClassIds = [], variant = "default" } = params;
  if (!user || !isUserProfileActive(user)) {
    return {
      mode: "NONE",
      canViewRanking: false,
      canViewJuaraUmum: false,
      allowedClassIds: []
    };
  }

  const effectiveRoleToken = normalizeRoleName(
    viewingRole || activeRole || user.role || (Array.isArray(user.roles) ? user.roles[0] : "")
  );

  const userRoles = [
    ...(Array.isArray(user.roles) ? user.roles : []),
    ...(user.role ? [user.role] : [])
  ].map(normalizeRoleName);

  const userHasPrivilegedRole = userRoles.some((r) => PRIVILEGED_RANKING_ROLES.has(r));
  const effectiveIsPrivileged = PRIVILEGED_RANKING_ROLES.has(effectiveRoleToken);
  const cleanHomeroomIds = Array.from(
    new Set(homeroomClassIds.map((id) => String(id || "").trim()).filter(Boolean))
  );

  if (userHasPrivilegedRole && effectiveIsPrivileged && variant !== "announcement") {
    return {
      mode: "ALL_GRADES",
      canViewRanking: true,
      canViewJuaraUmum: true,
      allowedClassIds: null,
      canPublishAnnouncement: true
    };
  }

  const isGuruDashboardContext =
    variant === "announcement" ||
    GURU_ANNOUNCEMENT_ROLES.has(effectiveRoleToken) ||
    (effectiveRoleToken !== "musrif" &&
      effectiveRoleToken !== "guru halaqoh" &&
      userRoles.some((r) => GURU_ANNOUNCEMENT_ROLES.has(r)));

  if (isGuruDashboardContext && effectiveRoleToken !== "musrif" && effectiveRoleToken !== "guru halaqoh") {
    return {
      mode: "ANNOUNCEMENT_READONLY",
      canViewRanking: true,
      canViewJuaraUmum: true,
      allowedClassIds: null,
      canPublishAnnouncement: userHasPrivilegedRole,
      fallbackHomeroomClassIds: cleanHomeroomIds
    };
  }

  if (cleanHomeroomIds.length > 0 && effectiveRoleToken !== "musrif" && effectiveRoleToken !== "guru halaqoh") {
    return {
      mode: "HOMEROOM_ONLY",
      canViewRanking: true,
      canViewJuaraUmum: false,
      allowedClassIds: cleanHomeroomIds,
      canPublishAnnouncement: false
    };
  }

  return {
    mode: "NONE",
    canViewRanking: false,
    canViewJuaraUmum: false,
    allowedClassIds: []
  };
}

/**
 * Normalizes a numeric score cleanly while preserving explicit `0`
 * and rejecting `null`, `undefined`, `""`, booleans, `NaN`, or out-of-range values.
 */
export function normalizeRankingNumericScore(val: unknown): number | null {
  if (val === null || val === undefined || typeof val === "boolean") return null;
  if (typeof val === "string" && val.trim() === "") return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0 || num > 100) return null;
  return num;
}

/**
 * Classifies a master Subject strictly by its master metadata fields (`subjectType`, `categoryType`, `group`),
 * NEVER by matching subject names/keywords. Excludes non-reportable (`reportDisplay === "TIDAK_TAMPIL_RAPOR"`)
 * and extracurricular subjects.
 *
 * Follows SIMAK's canonical Subject schema (`src/pages/Subjects.tsx` & `src/utils/subjectHelper.ts`):
 * - `subjectType`: "UMUM" vs "KEPESANTRENAN" | "PONDOK"
 * - `categoryType`: "umum_pai" vs "diniyah_pondok"
 * - `group`: "A" | "C" (UMUM) vs "B" (KEPESANTRENAN/PONDOK)
 */
export function classifyMasterSubjectForRanking(
  subject: Pick<Subject, "id" | "group" | "subjectType" | "categoryType" | "reportDisplay"> | null | undefined
): RankingCategory | null {
  if (!subject || !subject.id) return null;
  if (!isSubjectReportVisible(subject as Subject)) return null;

  const explicitType = String(subject.subjectType || "").trim().toUpperCase();
  const explicitGroup = String(subject.group || "").trim().toUpperCase();
  const explicitCat = String(subject.categoryType || "").trim().toUpperCase();

  // Strictly exclude extracurricular subjects from academic ranking
  if (
    explicitType.includes("EKSTRA") ||
    explicitType.includes("EKSKUL") ||
    explicitGroup.includes("EKSTRA") ||
    explicitGroup.includes("EKSKUL") ||
    explicitCat.includes("EKSTRA") ||
    explicitCat.includes("EKSKUL")
  ) {
    return null;
  }

  // 1. Authoritative subjectType field on master subject
  if (explicitType === "PONDOK" || explicitType === "KEPESANTRENAN" || explicitType === "PESANTREN" || explicitType === "DINIYAH") {
    return "PONDOK";
  }
  if (explicitType === "UMUM" || explicitType === "SEKOLAH") {
    return "UMUM";
  }

  // 2. Authoritative categoryType field ("diniyah_pondok" | "umum_pai")
  if (
    explicitCat === "DINIYAH_PONDOK" ||
    explicitCat === "PONDOK" ||
    explicitCat === "KEPESANTRENAN" ||
    explicitCat === "PESANTREN" ||
    explicitCat === "DINIYAH"
  ) {
    return "PONDOK";
  }
  if (explicitCat === "UMUM_PAI" || explicitCat === "UMUM" || explicitCat === "SEKOLAH") {
    return "UMUM";
  }

  // 3. Authoritative curriculum group field (SIMAK convention: "B" = KEPESANTRENAN/PONDOK, "A" | "C" = UMUM)
  if (
    explicitGroup === "B" ||
    explicitGroup === "PONDOK" ||
    explicitGroup === "KEPESANTRENAN" ||
    explicitGroup === "PESANTREN" ||
    explicitGroup === "DINIYAH" ||
    explicitGroup.includes("KEPESANTRENAN") ||
    explicitGroup.includes("PONDOK") ||
    explicitGroup.includes("DINIYAH")
  ) {
    return "PONDOK";
  }
  if (
    explicitGroup === "A" ||
    explicitGroup === "C" ||
    explicitGroup === "UMUM" ||
    explicitGroup === "SEKOLAH" ||
    explicitGroup === "WAJIB" ||
    explicitGroup === "PILIHAN" ||
    explicitGroup === "MUATAN LOKAL"
  ) {
    return "UMUM";
  }

  return null;
}

/**
 * Resolves the accumulated final score (`finalScore`) of an UMUM assessment document
 * using the exact same weighted formula as e-Rapor (`tpWeight`, `utsWeight`, `sasWeight`).
 *
 * - Distinguishes explicit `0` (valid numeric score) from `null`/`undefined`/empty (missing).
 * - Rejects partial component input (e.g. only TP entered while UTS/SAS with >0 weight are null)
 *   so missing components are NEVER treated as 0.
 */
export function resolveUmumAssessmentFinalScore(
  assessment: Partial<ERaporAssessment> | null | undefined,
  settings?: Partial<ERaporSettingsConfig> | null
): { score: number | null; isComplete: boolean } {
  if (!assessment) return { score: null, isComplete: false };

  const tpList = Array.isArray(assessment.tpScores) ? assessment.tpScores : [];
  const numericTpScores = tpList
    .map((item) => normalizeRankingNumericScore(item?.score))
    .filter((n): n is number => n !== null);
  const normUts = normalizeRankingNumericScore(assessment.utsScore);
  const normSas = normalizeRankingNumericScore(assessment.sasScore);

  const hasAnyRawComponent =
    numericTpScores.length > 0 || normUts !== null || normSas !== null;

  if (hasAnyRawComponent) {
    const rawTP = Number(settings?.tpWeight);
    const rawUTS = Number(settings?.utsWeight);
    const rawSAS = Number(settings?.sasWeight);
    const weightTP = Number.isFinite(rawTP) ? rawTP : 60;
    const weightUTS = Number.isFinite(rawUTS) ? rawUTS : 20;
    const weightSAS = Number.isFinite(rawSAS) ? rawSAS : 20;
    const totalWeight = weightTP + weightUTS + weightSAS;

    if (totalWeight <= 0) return { score: null, isComplete: false };

    // All active weighted components must have an explicit numeric value (0 is allowed; null is NOT)
    if (weightTP > 0 && numericTpScores.length === 0) {
      return { score: null, isComplete: false };
    }
    if (weightUTS > 0 && normUts === null) {
      return { score: null, isComplete: false };
    }
    if (weightSAS > 0 && normSas === null) {
      return { score: null, isComplete: false };
    }

    const tpAverage =
      numericTpScores.length > 0
        ? Math.round(numericTpScores.reduce((acc, v) => acc + v, 0) / numericTpScores.length)
        : 0;
    const valUTS = normUts ?? 0;
    const valSAS = normSas ?? 0;

    const rawFinal =
      tpAverage * (weightTP / totalWeight) +
      valUTS * (weightUTS / totalWeight) +
      valSAS * (weightSAS / totalWeight);

    const finalScore = Math.min(100, Math.max(0, Math.round(rawFinal)));
    return { score: finalScore, isComplete: true };
  }

  // Legacy UMUM assessment stored with finalScore directly (no raw TP/UTS/SAS array)
  const storedFinal = normalizeRankingNumericScore(assessment.finalScore);
  if (storedFinal !== null) {
    return { score: storedFinal, isComplete: true };
  }

  return { score: null, isComplete: false };
}

/**
 * Resolves the accumulated final score (`finalScore`) of a PONDOK assessment document
 * using the exact same flexible scheme formula as e-Rapor Pondok (`daily`, `uts`, `semester`),
 * with backwards-compatible support for legacy single-score Pondok documents.
 *
 * - Distinguishes explicit `0` (valid numeric score) from `null`/`undefined`/empty (missing).
 * - Rejects partial component input when active scheme components are missing.
 */
export function resolvePondokAssessmentFinalScore(
  assessment: Partial<ERaporPondokAssessment> | null | undefined,
  scheme?: ERaporPondokScheme | null
): { score: number | null; isComplete: boolean } {
  if (!assessment) return { score: null, isComplete: false };

  const effectiveScheme = scheme || assessment.schemeSnapshot || null;
  const dailyList = Array.isArray(assessment.dailyScores) ? assessment.dailyScores : [];
  const normDaily = dailyList.map((v) => normalizeRankingNumericScore(v));
  const normUts = normalizeRankingNumericScore(assessment.utsScore);
  const normSem = normalizeRankingNumericScore(assessment.semesterScore);

  const hasAnyRawComponent =
    normDaily.some((n) => n !== null) || normUts !== null || normSem !== null;

  if (effectiveScheme && hasAnyRawComponent) {
    const hasDaily = Boolean(effectiveScheme.hasDaily) && Number(effectiveScheme.dailyCount || 0) > 0;
    const hasUts = Boolean(effectiveScheme.hasUts);
    const hasSemester = Boolean(effectiveScheme.hasSemester);

    if (!hasDaily && !hasUts && !hasSemester) {
      return { score: null, isComplete: false };
    }

    let dailyAverage: number | null = null;
    if (hasDaily) {
      const expectedCount = Math.min(10, Math.max(1, Number(effectiveScheme.dailyCount || 1)));
      const validDaily: number[] = [];
      for (let i = 0; i < expectedCount; i++) {
        const s = normDaily[i] ?? null;
        if (s !== null) validDaily.push(s);
      }
      if (validDaily.length === 0) {
        return { score: null, isComplete: false };
      }
      const sum = validDaily.reduce((acc, v) => acc + v, 0);
      dailyAverage = Math.round((sum / validDaily.length) * 100) / 100;
    }

    if (hasUts && normUts === null) {
      return { score: null, isComplete: false };
    }
    if (hasSemester && normSem === null) {
      return { score: null, isComplete: false };
    }

    const wDaily = hasDaily && Number.isFinite(Number(effectiveScheme.weights?.daily)) ? Number(effectiveScheme.weights!.daily) : 0;
    const wUts = hasUts && Number.isFinite(Number(effectiveScheme.weights?.uts)) ? Number(effectiveScheme.weights!.uts) : 0;
    const wSem = hasSemester && Number.isFinite(Number(effectiveScheme.weights?.semester)) ? Number(effectiveScheme.weights!.semester) : 0;
    const totalActiveWeight = wDaily + wUts + wSem;
    if (totalActiveWeight <= 0) return { score: null, isComplete: false };

    const weightedSum =
      (dailyAverage ?? 0) * (wDaily / totalActiveWeight) +
      (normUts ?? 0) * (wUts / totalActiveWeight) +
      (normSem ?? 0) * (wSem / totalActiveWeight);

    const finalScore = Math.min(100, Math.max(0, Math.round(weightedSum)));
    return { score: finalScore, isComplete: true };
  }

  // Legacy single-score Pondok document without component scheme
  const storedScore = normalizeRankingNumericScore(assessment.finalScore ?? assessment.score);
  if (storedScore !== null) {
    return { score: storedScore, isComplete: true };
  }

  return { score: null, isComplete: false };
}

/**
 * Applies standard competition ranking (1, 1, 3, ...) to eligible entries sorted descending by averageScore.
 * - Identical averageScores receive the EXACT same rank and `isTied = true`.
 * - Ties are NEVER artificially broken into different ranks by student name.
 * - Top-N slicing retains all entries with `rank <= limit` so tied students at the boundary are never unfairly cut.
 */
export function assignCompetitionRanks(
  candidates: Array<Omit<StudentRankingEntry, "rank" | "isTied">>,
  topLimit?: number
): { rankedAll: StudentRankingEntry[]; topEntries: StudentRankingEntry[] } {
  const sorted = [...candidates].sort((a, b) => {
    if (b.averageScore !== a.averageScore) {
      return b.averageScore - a.averageScore;
    }
    // Deterministic stable tie presentation only (same rank is assigned below)
    return a.studentId.localeCompare(b.studentId);
  });

  const scoreCounts = new Map<number, number>();
  for (const item of sorted) {
    scoreCounts.set(item.averageScore, (scoreCounts.get(item.averageScore) || 0) + 1);
  }

  const rankedAll: StudentRankingEntry[] = [];
  let currentRank = 0;
  let prevScore: number | null = null;

  sorted.forEach((item, idx) => {
    if (prevScore === null || item.averageScore !== prevScore) {
      currentRank = idx + 1;
      prevScore = item.averageScore;
    }
    rankedAll.push({
      ...item,
      rank: currentRank,
      isTied: (scoreCounts.get(item.averageScore) || 0) > 1
    });
  });

  const topEntries =
    typeof topLimit === "number" && topLimit > 0
      ? rankedAll.filter((entry) => entry.rank <= topLimit)
      : rankedAll;

  return { rankedAll, topEntries };
}

function createEmptyGradeSummary(
  gradeLevel: SmpGradeToken,
  category: RankingCategory
): GradeRankingSummary {
  return {
    gradeLevel,
    category,
    classIds: [],
    classNames: [],
    totalActiveStudents: 0,
    eligibleStudentCount: 0,
    incompleteStudentCount: 0,
    offeredSubjectCountMin: 0,
    offeredSubjectCountMax: 0,
    assessedSubjectCountMin: 0,
    assessedSubjectCountMax: 0,
    hasAdequateCoverage: false,
    topEntries: [],
    allEligibleEntries: []
  };
}

/**
 * Core pure Student Ranking Engine for SIMAK Dashboard.
 * Computes:
 * 1. Top 10 Mapel Umum per Grade (VII, VIII, IX) and per Class
 * 2. Top 10 Mapel Pondok per Grade (VII, VIII, IX) and per Class
 * 3. Juara Umum Mapel Umum (Top 3 across VII, VIII, IX using normalized averages)
 * 4. Juara Umum Mapel Pondok (Top 3 across VII, VIII, IX using normalized averages)
 */
export function computeStudentRankings(
  input: ComputeStudentRankingsInput
): StudentRankingDataset {
  const {
    academicYearId,
    academicYearName = "",
    semesterId,
    semesterName = "",
    scope,
    classes,
    students,
    subjects,
    schedules = [],
    curriculumMatrix = [],
    umumAssessments,
    pondokAssessments,
    pondokSchemes = [],
    settings = null,
    topPerClassLimit = 10,
    juaraUmumLimit = 3,
    minOfferedCoverageRatio = 0.8
  } = input;

  const grades: SmpGradeToken[] = ["VII", "VIII", "IX"];
  const emptyResult: StudentRankingDataset = {
    academicYearId,
    academicYearName,
    semesterId,
    semesterName,
    scope,
    umumByGrade: {
      VII: createEmptyGradeSummary("VII", "UMUM"),
      VIII: createEmptyGradeSummary("VIII", "UMUM"),
      IX: createEmptyGradeSummary("IX", "UMUM")
    },
    pondokByGrade: {
      VII: createEmptyGradeSummary("VII", "PONDOK"),
      VIII: createEmptyGradeSummary("VIII", "PONDOK"),
      IX: createEmptyGradeSummary("IX", "PONDOK")
    },
    umumByClass: {},
    pondokByClass: {},
    juaraUmumUmum: [],
    juaraUmumPondok: [],
    generatedAt: new Date().toISOString()
  };

  // ANNOUNCEMENT_READONLY must NEVER compute directly from raw assessment documents;
  // it may only consume a pre-published sanitized announcement snapshot.
  if (!scope.canViewRanking || scope.mode === "ANNOUNCEMENT_READONLY" || !academicYearId || !semesterId) {
    return emptyResult;
  }

  // 1. Filter active classes strictly within authorized scope and SMP grades VII-IX
  const allowedClassSet = scope.allowedClassIds ? new Set(scope.allowedClassIds) : null;
  const scopedClasses: Array<{ cls: Class; classId: string; gradeLevel: SmpGradeToken }> = [];
  const seenClassIds = new Set<string>();

  for (const cls of classes || []) {
    if (!isClassStatusActive(cls)) continue;
    const classId = String(cls.id || cls.classId || "").trim();
    if (!classId || seenClassIds.has(classId)) continue;
    if (allowedClassSet && !allowedClassSet.has(classId)) continue;
    const gradeLevel = resolveLegerGradeToken(cls.gradeLevel, cls.grade, cls.name);
    if (!gradeLevel) continue;
    seenClassIds.add(classId);
    scopedClasses.push({ cls, classId, gradeLevel });
  }

  if (scopedClasses.length === 0) {
    return emptyResult;
  }

  const scopedClassMap = new Map(scopedClasses.map((item) => [item.classId, item]));

  // 2. Build authoritative master subject lookup by subjectId (NO name matching!)
  const masterSubjectsById = new Map<string, { subject: Subject; category: RankingCategory }>();
  for (const sub of subjects || []) {
    const category = classifyMasterSubjectForRanking(sub);
    if (category) {
      masterSubjectsById.set(sub.id, { subject: sub, category });
    }
  }

  // 3. Group active students strictly by classId (deduplicated by studentId)
  const studentsByClass = new Map<string, Student[]>();
  const studentClassLookup = new Map<string, string>();
  for (const st of students || []) {
    if (!st.id || !isStudentActive(st)) continue;
    const clsId = String(st.classId || "").trim();
    if (!clsId || !scopedClassMap.has(clsId)) continue;
    if (studentClassLookup.has(st.id)) continue;
    studentClassLookup.set(st.id, clsId);
    if (!studentsByClass.has(clsId)) studentsByClass.set(clsId, []);
    studentsByClass.get(clsId)!.push(st);
  }

  // 4. Build Pondok scheme lookup for target academicYearId + semesterId
  const pondokSchemeMap = new Map<string, ERaporPondokScheme>();
  for (const sc of pondokSchemes || []) {
    if (sc.academicYearId !== academicYearId || sc.semesterId !== semesterId) continue;
    if (!sc.classId || !sc.subjectId) continue;
    pondokSchemeMap.set(`${sc.classId}_${sc.subjectId}`, sc);
  }

  // 5. Filter & deduplicate UMUM assessments strictly for active (academicYearId, semesterId) & authorized classes
  const validUmumRaw = (umumAssessments || []).filter((doc) => {
    if (!doc || doc.academicYearId !== academicYearId || doc.semesterId !== semesterId) return false;
    if (!doc.classId || !scopedClassMap.has(doc.classId)) return false;
    if (!doc.studentId || studentClassLookup.get(doc.studentId) !== doc.classId) return false;
    const subMeta = doc.subjectId ? masterSubjectsById.get(doc.subjectId) : undefined;
    return Boolean(subMeta && subMeta.category === "UMUM");
  });

  const dedupedUmum = deduplicateAssessmentByKey(
    validUmumRaw,
    (doc) => `${doc.classId}_${doc.subjectId}_${doc.studentId}`,
    (doc) => resolveUmumAssessmentFinalScore(doc, settings).isComplete
  );

  // 6. Filter & deduplicate PONDOK assessments strictly for active (academicYearId, semesterId) & authorized classes
  const validPondokRaw = (pondokAssessments || []).filter((doc) => {
    if (!doc || doc.academicYearId !== academicYearId || doc.semesterId !== semesterId) return false;
    if (!doc.classId || !scopedClassMap.has(doc.classId)) return false;
    if (!doc.studentId || studentClassLookup.get(doc.studentId) !== doc.classId) return false;
    const subMeta = doc.subjectId ? masterSubjectsById.get(doc.subjectId) : undefined;
    return Boolean(subMeta && subMeta.category === "PONDOK");
  });

  const dedupedPondok = deduplicateAssessmentByKey(
    validPondokRaw,
    (doc) => `${doc.classId}_${doc.subjectId}_${doc.studentId}`,
    (doc) => {
      const sc = pondokSchemeMap.get(`${doc.classId}_${doc.subjectId}`);
      return resolvePondokAssessmentFinalScore(doc, sc).isComplete;
    }
  );

  // Map resolved complete scores: classId -> category -> studentId -> Map<subjectId, score>
  // Also track assessed subjectIds per classId + category
  const resolvedScores = new Map<string, Map<string, number>>(); // `${classId}_${category}_${studentId}` -> Map<subjectId, score>
  const assessedSubjectsByClassCat = new Map<string, Set<string>>(); // `${classId}_${category}` -> Set<subjectId>

  const recordScore = (classId: string, category: RankingCategory, studentId: string, subjectId: string, score: number) => {
    const stKey = `${classId}_${category}_${studentId}`;
    if (!resolvedScores.has(stKey)) resolvedScores.set(stKey, new Map());
    resolvedScores.get(stKey)!.set(subjectId, score);

    const ccKey = `${classId}_${category}`;
    if (!assessedSubjectsByClassCat.has(ccKey)) assessedSubjectsByClassCat.set(ccKey, new Set());
    assessedSubjectsByClassCat.get(ccKey)!.add(subjectId);
  };

  dedupedUmum.forEach((doc) => {
    const resolved = resolveUmumAssessmentFinalScore(doc, settings);
    if (resolved.isComplete && resolved.score !== null) {
      recordScore(doc.classId, "UMUM", doc.studentId, doc.subjectId, resolved.score);
    }
  });

  dedupedPondok.forEach((doc) => {
    const sc = pondokSchemeMap.get(`${doc.classId}_${doc.subjectId}`);
    const resolved = resolvePondokAssessmentFinalScore(doc, sc);
    if (resolved.isComplete && resolved.score !== null) {
      recordScore(doc.classId, "PONDOK", doc.studentId, doc.subjectId, resolved.score);
    }
  });

  // Index schedules for this active period by classId
  const periodSchedulesByClass = new Map<string, Schedule[]>();
  for (const sch of schedules || []) {
    if (!sch.classId || !scopedClassMap.has(sch.classId)) continue;
    if (sch.academicYearId && sch.academicYearId !== academicYearId) continue;
    if (sch.semesterId && sch.semesterId !== semesterId) continue;
    if (!periodSchedulesByClass.has(sch.classId)) periodSchedulesByClass.set(sch.classId, []);
    periodSchedulesByClass.get(sch.classId)!.push(sch);
  }

  // 7. Compute per-class rankings for both categories
  const umumByClass: Record<string, ClassRankingSummary> = {};
  const pondokByClass: Record<string, ClassRankingSummary> = {};

  const computeClassSummary = (
    clsItem: { cls: Class; classId: string; gradeLevel: SmpGradeToken },
    category: RankingCategory
  ): ClassRankingSummary => {
    const { cls, classId, gradeLevel } = clsItem;
    const classStudents = studentsByClass.get(classId) || [];
    const classSchedules = periodSchedulesByClass.get(classId) || [];
    const assessedSet = assessedSubjectsByClassCat.get(`${classId}_${category}`) || new Set<string>();

    // Determine offered subjects in this class for this category
    const scheduledSubjectIds = new Set<string>();
    for (const sch of classSchedules) {
      if (!sch.subjectId) continue;
      const meta = masterSubjectsById.get(sch.subjectId);
      if (meta && meta.category === category) {
        scheduledSubjectIds.add(sch.subjectId);
      }
    }

    const offeredSubjectSet = new Set<string>();
    if (scheduledSubjectIds.size > 0) {
      scheduledSubjectIds.forEach((id) => offeredSubjectSet.add(id));
    } else {
      masterSubjectsById.forEach(({ subject, category: cat }, subjId) => {
        if (cat !== category) return;
        if (
          isSubjectOfferedInClass({
            cls,
            subject,
            curriculumMatrix,
            schedules: classSchedules
          })
        ) {
          offeredSubjectSet.add(subjId);
        }
      });
    }
    // Always include any valid master subject of this category that already has complete saved scores in this class
    assessedSet.forEach((id) => offeredSubjectSet.add(id));

    const offeredSubjectIds = Array.from(offeredSubjectSet);
    const assessedSubjectIds = offeredSubjectIds.filter((id) => assessedSet.has(id));

    const minRequiredAssessed =
      offeredSubjectIds.length > 0
        ? Math.max(1, Math.ceil(offeredSubjectIds.length * minOfferedCoverageRatio))
        : 0;

    const hasAdequateCoverage =
      offeredSubjectIds.length > 0 &&
      assessedSubjectIds.length > 0 &&
      assessedSubjectIds.length >= minRequiredAssessed;

    const candidates: Array<Omit<StudentRankingEntry, "rank" | "isTied">> = [];
    let incompleteStudentCount = 0;

    if (hasAdequateCoverage) {
      for (const st of classStudents) {
        const scoreMap = resolvedScores.get(`${classId}_${category}_${st.id}`);
        if (!scoreMap) {
          incompleteStudentCount++;
          continue;
        }

        let sum = 0;
        let allRequiredPresent = true;
        for (const reqSubjId of assessedSubjectIds) {
          const val = scoreMap.get(reqSubjId);
          if (val === undefined || val === null || !Number.isFinite(val)) {
            allRequiredPresent = false;
            break;
          }
          sum += val;
        }

        if (!allRequiredPresent) {
          incompleteStudentCount++;
          continue;
        }

        const averageScore = Math.round((sum / assessedSubjectIds.length) * 100) / 100;
        candidates.push({
          studentId: st.id,
          studentName: st.name || "Santri",
          studentNis: st.nis || st.nisn || "",
          classId,
          className: cls.name || classId,
          gradeLevel,
          category,
          averageScore,
          evaluatedSubjectCount: assessedSubjectIds.length,
          expectedSubjectCount: offeredSubjectIds.length
        });
      }
    } else {
      incompleteStudentCount = classStudents.length;
    }

    const { rankedAll, topEntries } = assignCompetitionRanks(candidates, topPerClassLimit);

    return {
      classId,
      className: cls.name || classId,
      gradeLevel,
      category,
      offeredSubjectCount: offeredSubjectIds.length,
      assessedSubjectCount: assessedSubjectIds.length,
      requiredSubjectCount: hasAdequateCoverage ? assessedSubjectIds.length : offeredSubjectIds.length,
      totalActiveStudents: classStudents.length,
      eligibleStudentCount: rankedAll.length,
      incompleteStudentCount,
      hasAdequateCoverage,
      topEntries,
      allEligibleEntries: rankedAll
    };
  };

  for (const clsItem of scopedClasses) {
    umumByClass[clsItem.classId] = computeClassSummary(clsItem, "UMUM");
    pondokByClass[clsItem.classId] = computeClassSummary(clsItem, "PONDOK");
  }

  // 8. Aggregate per-grade summaries (Kelas VII, VIII, IX) using normalized averages
  const buildGradeSummaries = (
    byClassMap: Record<string, ClassRankingSummary>,
    category: RankingCategory
  ): Record<SmpGradeToken, GradeRankingSummary> => {
    const out: Record<SmpGradeToken, GradeRankingSummary> = {
      VII: createEmptyGradeSummary("VII", category),
      VIII: createEmptyGradeSummary("VIII", category),
      IX: createEmptyGradeSummary("IX", category)
    };

    for (const grade of grades) {
      const gradeClasses = Object.values(byClassMap).filter((c) => c.gradeLevel === grade);
      if (gradeClasses.length === 0) continue;

      const allCandidates: Array<Omit<StudentRankingEntry, "rank" | "isTied">> = [];
      let totalActiveStudents = 0;
      let incompleteStudentCount = 0;
      let offeredMin = Number.POSITIVE_INFINITY;
      let offeredMax = 0;
      let assessedMin = Number.POSITIVE_INFINITY;
      let assessedMax = 0;
      let anyAdequate = false;

      for (const cs of gradeClasses) {
        totalActiveStudents += cs.totalActiveStudents;
        incompleteStudentCount += cs.incompleteStudentCount;
        offeredMin = Math.min(offeredMin, cs.offeredSubjectCount);
        offeredMax = Math.max(offeredMax, cs.offeredSubjectCount);
        assessedMin = Math.min(assessedMin, cs.assessedSubjectCount);
        assessedMax = Math.max(assessedMax, cs.assessedSubjectCount);
        if (cs.hasAdequateCoverage) anyAdequate = true;

        for (const entry of cs.allEligibleEntries) {
          allCandidates.push({
            studentId: entry.studentId,
            studentName: entry.studentName,
            studentNis: entry.studentNis,
            classId: entry.classId,
            className: entry.className,
            gradeLevel: entry.gradeLevel,
            category: entry.category,
            averageScore: entry.averageScore,
            evaluatedSubjectCount: entry.evaluatedSubjectCount,
            expectedSubjectCount: entry.expectedSubjectCount
          });
        }
      }

      const { rankedAll, topEntries } = assignCompetitionRanks(allCandidates, topPerClassLimit);

      out[grade] = {
        gradeLevel: grade,
        category,
        classIds: gradeClasses.map((c) => c.classId),
        classNames: gradeClasses.map((c) => c.className),
        totalActiveStudents,
        eligibleStudentCount: rankedAll.length,
        incompleteStudentCount,
        offeredSubjectCountMin: offeredMin === Number.POSITIVE_INFINITY ? 0 : offeredMin,
        offeredSubjectCountMax: offeredMax,
        assessedSubjectCountMin: assessedMin === Number.POSITIVE_INFINITY ? 0 : assessedMin,
        assessedSubjectCountMax: assessedMax,
        hasAdequateCoverage: anyAdequate,
        topEntries,
        allEligibleEntries: rankedAll
      };
    }

    return out;
  };

  const umumByGrade = buildGradeSummaries(umumByClass, "UMUM");
  const pondokByGrade = buildGradeSummaries(pondokByClass, "PONDOK");

  // 9. Compute cross-grade Juara Umum (Top 3 UMUM & Top 3 PONDOK across VII, VIII, IX)
  // ONLY when viewer has ALL_GRADES scope (never for homeroom-only users).
  let juaraUmumUmum: StudentRankingEntry[] = [];
  let juaraUmumPondok: StudentRankingEntry[] = [];

  if (scope.canViewJuaraUmum) {
    const allUmumCandidates = grades.flatMap((g) =>
      umumByGrade[g].allEligibleEntries.map(({ rank: _r, isTied: _t, ...rest }) => rest)
    );
    juaraUmumUmum = assignCompetitionRanks(allUmumCandidates, juaraUmumLimit).topEntries;

    const allPondokCandidates = grades.flatMap((g) =>
      pondokByGrade[g].allEligibleEntries.map(({ rank: _r, isTied: _t, ...rest }) => rest)
    );
    juaraUmumPondok = assignCompetitionRanks(allPondokCandidates, juaraUmumLimit).topEntries;
  }

  return {
    academicYearId,
    academicYearName,
    semesterId,
    semesterName,
    scope,
    umumByGrade,
    pondokByGrade,
    umumByClass,
    pondokByClass,
    juaraUmumUmum,
    juaraUmumPondok,
    generatedAt: new Date().toISOString(),
    dataSource: "LIVE"
  };
}

function sanitizeRankingEntryForAnnouncement(entry: StudentRankingEntry): StudentRankingEntry {
  return {
    rank: Number(entry.rank) || 0,
    isTied: Boolean(entry.isTied),
    studentId: String(entry.studentId || ""),
    studentName: String(entry.studentName || "Santri"),
    studentNis: String(entry.studentNis || ""),
    classId: String(entry.classId || ""),
    className: String(entry.className || ""),
    gradeLevel: entry.gradeLevel,
    category: entry.category,
    averageScore: Number(entry.averageScore) || 0,
    evaluatedSubjectCount: Number(entry.evaluatedSubjectCount) || 0,
    expectedSubjectCount: Number(entry.expectedSubjectCount) || 0
  };
}

function sanitizeGradeSummaryForAnnouncement(
  summary: GradeRankingSummary | undefined,
  gradeLevel: SmpGradeToken,
  category: RankingCategory
): GradeRankingSummary {
  if (!summary) return createEmptyGradeSummary(gradeLevel, category);
  return {
    gradeLevel,
    category,
    classIds: Array.isArray(summary.classIds) ? summary.classIds.map(String) : [],
    classNames: Array.isArray(summary.classNames) ? summary.classNames.map(String) : [],
    totalActiveStudents: Number(summary.totalActiveStudents) || 0,
    eligibleStudentCount: Number(summary.eligibleStudentCount) || 0,
    incompleteStudentCount: Number(summary.incompleteStudentCount) || 0,
    offeredSubjectCountMin: Number(summary.offeredSubjectCountMin) || 0,
    offeredSubjectCountMax: Number(summary.offeredSubjectCountMax) || 0,
    assessedSubjectCountMin: Number(summary.assessedSubjectCountMin) || 0,
    assessedSubjectCountMax: Number(summary.assessedSubjectCountMax) || 0,
    hasAdequateCoverage: Boolean(summary.hasAdequateCoverage),
    topEntries: Array.isArray(summary.topEntries)
      ? summary.topEntries.map(sanitizeRankingEntryForAnnouncement)
      : [],
    // Keep non-top-10 students out of the announcement document for privacy & compact size
    allEligibleEntries: []
  };
}

function sanitizeClassSummaryForAnnouncement(
  summary: ClassRankingSummary
): ClassRankingSummary {
  return {
    classId: String(summary.classId || ""),
    className: String(summary.className || ""),
    gradeLevel: summary.gradeLevel,
    category: summary.category,
    offeredSubjectCount: Number(summary.offeredSubjectCount) || 0,
    assessedSubjectCount: Number(summary.assessedSubjectCount) || 0,
    requiredSubjectCount: Number(summary.requiredSubjectCount) || 0,
    totalActiveStudents: Number(summary.totalActiveStudents) || 0,
    eligibleStudentCount: Number(summary.eligibleStudentCount) || 0,
    incompleteStudentCount: Number(summary.incompleteStudentCount) || 0,
    hasAdequateCoverage: Boolean(summary.hasAdequateCoverage),
    topEntries: Array.isArray(summary.topEntries)
      ? summary.topEntries.map(sanitizeRankingEntryForAnnouncement)
      : [],
    allEligibleEntries: []
  };
}

/**
 * Computes a deterministic lightweight FNV-1a 32-bit hex hash over ranking announcement content
 * to prevent redundant no-op Firestore writes when ranking data has not changed.
 */
export function computeRankingAnnouncementHash(
  payload: Omit<RankingAnnouncementSnapshot, "contentHash" | "publishedAt" | "publishedByUid" | "publishedByName">
): string {
  const canonical = JSON.stringify({
    v: payload.version,
    ay: payload.academicYearId,
    sem: payload.semesterId,
    ug: payload.umumByGrade,
    pg: payload.pondokByGrade,
    uc: Object.keys(payload.umumByClass)
      .sort()
      .map((k) => [k, payload.umumByClass[k]]),
    pc: Object.keys(payload.pondokByClass)
      .sort()
      .map((k) => [k, payload.pondokByClass[k]]),
    ju: payload.juaraUmumUmum,
    jp: payload.juaraUmumPondok
  });

  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Checks whether a ranking dataset contains at least one ranked entry across any group.
 */
export function hasAnyRankedAnnouncementEntries(dataset: Pick<
  StudentRankingDataset,
  "umumByGrade" | "pondokByGrade" | "juaraUmumUmum" | "juaraUmumPondok"
>): boolean {
  const grades: SmpGradeToken[] = ["VII", "VIII", "IX"];
  return (
    dataset.juaraUmumUmum.length > 0 ||
    dataset.juaraUmumPondok.length > 0 ||
    grades.some(
      (g) =>
        (dataset.umumByGrade[g]?.topEntries?.length || 0) > 0 ||
        (dataset.pondokByGrade[g]?.topEntries?.length || 0) > 0
    )
  );
}

/**
 * Builds a compact, privacy-safe announcement snapshot (no raw per-subject scores,
 * no non-top-10 student lists) ready to be stored in `e_rapor_settings/dashboard_ranking_announcement`.
 */
export function buildRankingAnnouncementPayload(
  dataset: StudentRankingDataset,
  publisher: { uid?: string; name?: string }
): RankingAnnouncementSnapshot {
  const umumByGrade: Record<SmpGradeToken, GradeRankingSummary> = {
    VII: sanitizeGradeSummaryForAnnouncement(dataset.umumByGrade?.VII, "VII", "UMUM"),
    VIII: sanitizeGradeSummaryForAnnouncement(dataset.umumByGrade?.VIII, "VIII", "UMUM"),
    IX: sanitizeGradeSummaryForAnnouncement(dataset.umumByGrade?.IX, "IX", "UMUM")
  };
  const pondokByGrade: Record<SmpGradeToken, GradeRankingSummary> = {
    VII: sanitizeGradeSummaryForAnnouncement(dataset.pondokByGrade?.VII, "VII", "PONDOK"),
    VIII: sanitizeGradeSummaryForAnnouncement(dataset.pondokByGrade?.VIII, "VIII", "PONDOK"),
    IX: sanitizeGradeSummaryForAnnouncement(dataset.pondokByGrade?.IX, "IX", "PONDOK")
  };

  const umumByClass: Record<string, ClassRankingSummary> = {};
  for (const [k, v] of Object.entries(dataset.umumByClass || {})) {
    if (v) umumByClass[k] = sanitizeClassSummaryForAnnouncement(v);
  }

  const pondokByClass: Record<string, ClassRankingSummary> = {};
  for (const [k, v] of Object.entries(dataset.pondokByClass || {})) {
    if (v) pondokByClass[k] = sanitizeClassSummaryForAnnouncement(v);
  }

  const juaraUmumUmum = (dataset.juaraUmumUmum || []).map(sanitizeRankingEntryForAnnouncement);
  const juaraUmumPondok = (dataset.juaraUmumPondok || []).map(sanitizeRankingEntryForAnnouncement);

  const corePayload = {
    version: 1 as const,
    academicYearId: String(dataset.academicYearId || ""),
    academicYearName: String(dataset.academicYearName || ""),
    semesterId: String(dataset.semesterId || ""),
    semesterName: String(dataset.semesterName || ""),
    umumByGrade,
    pondokByGrade,
    umumByClass,
    pondokByClass,
    juaraUmumUmum,
    juaraUmumPondok
  };

  return {
    ...corePayload,
    contentHash: computeRankingAnnouncementHash(corePayload),
    publishedAt: new Date().toISOString(),
    publishedByUid: String(publisher.uid || ""),
    publishedByName: String(publisher.name || "Admin / Pimpinan")
  };
}

/**
 * Validates and parses a stored announcement snapshot strictly matching the requested
 * active `(academicYearId, semesterId)` so prior semester rankings never bleed into a new semester.
 */
export function parseRankingAnnouncementSnapshot(
  raw: unknown,
  expectedAcademicYearId: string,
  expectedSemesterId: string,
  viewerScope: RankingViewerScope
): StudentRankingDataset | null {
  if (!raw || typeof raw !== "object") return null;
  const docData = raw as Partial<RankingAnnouncementSnapshot>;
  if (!expectedAcademicYearId || !expectedSemesterId) return null;
  if (docData.academicYearId !== expectedAcademicYearId || docData.semesterId !== expectedSemesterId) {
    return null;
  }

  const umumByGrade: Record<SmpGradeToken, GradeRankingSummary> = {
    VII: sanitizeGradeSummaryForAnnouncement(docData.umumByGrade?.VII, "VII", "UMUM"),
    VIII: sanitizeGradeSummaryForAnnouncement(docData.umumByGrade?.VIII, "VIII", "UMUM"),
    IX: sanitizeGradeSummaryForAnnouncement(docData.umumByGrade?.IX, "IX", "UMUM")
  };
  const pondokByGrade: Record<SmpGradeToken, GradeRankingSummary> = {
    VII: sanitizeGradeSummaryForAnnouncement(docData.pondokByGrade?.VII, "VII", "PONDOK"),
    VIII: sanitizeGradeSummaryForAnnouncement(docData.pondokByGrade?.VIII, "VIII", "PONDOK"),
    IX: sanitizeGradeSummaryForAnnouncement(docData.pondokByGrade?.IX, "IX", "PONDOK")
  };

  const umumByClass: Record<string, ClassRankingSummary> = {};
  if (docData.umumByClass && typeof docData.umumByClass === "object") {
    for (const [k, v] of Object.entries(docData.umumByClass)) {
      if (v) umumByClass[k] = sanitizeClassSummaryForAnnouncement(v);
    }
  }

  const pondokByClass: Record<string, ClassRankingSummary> = {};
  if (docData.pondokByClass && typeof docData.pondokByClass === "object") {
    for (const [k, v] of Object.entries(docData.pondokByClass)) {
      if (v) pondokByClass[k] = sanitizeClassSummaryForAnnouncement(v);
    }
  }

  return {
    academicYearId: docData.academicYearId,
    academicYearName: String(docData.academicYearName || ""),
    semesterId: docData.semesterId,
    semesterName: String(docData.semesterName || ""),
    scope: viewerScope,
    umumByGrade,
    pondokByGrade,
    umumByClass,
    pondokByClass,
    juaraUmumUmum: Array.isArray(docData.juaraUmumUmum)
      ? docData.juaraUmumUmum.map(sanitizeRankingEntryForAnnouncement)
      : [],
    juaraUmumPondok: Array.isArray(docData.juaraUmumPondok)
      ? docData.juaraUmumPondok.map(sanitizeRankingEntryForAnnouncement)
      : [],
    generatedAt: String(docData.publishedAt || new Date().toISOString()),
    dataSource: "ANNOUNCEMENT",
    publishedAt: typeof docData.publishedAt === "string" ? docData.publishedAt : undefined,
    publishedByName: typeof docData.publishedByName === "string" ? docData.publishedByName : undefined,
    contentHash: typeof docData.contentHash === "string" ? docData.contentHash : undefined,
    announcementSynced: true
  };
}
