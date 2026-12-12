/**
 * gradeCompletenessMonitoring.service.ts
 *
 * Read-Only Service & Pure Evaluators untuk Fitur Monitoring Kelengkapan Nilai Rapor
 * SIMAK SMP ALKARIM RASYID
 *
 * Aturan Mutlak:
 * 1. Strictly Read-Only: tidak pernah melakukan write/set/add/update/delete ke Firestore.
 * 2. Strictly Class-Scoped: memvalidasi hak akses kelas (Wali Kelas vs Admin/Kurikulum)
 *    sebelum memuat data nilai kelas.
 * 3. Pada e-Rapor Semester:
 *    - Mapel Umum dinyatakan LENGKAP hanya jika nilai UTS > 0 DAN SAS > 0
 *      (TP bersifat opsional / tidak menjadi syarat kelengkapan).
 *    - Nilai 0, "0", null, undefined, "", atau whitespace dianggap BELUM LENGKAP / BELUM TERISI.
 * 4. Pada Rapor Bayangan / UTS (RAPOR_BAYANGAN): aturan tetap (UTS >= 0).
 * 5. Isolasi penuh antara e-Rapor Semester (UMUM & KEPESANTRENAN) dan Rapor Bayangan (UTS).
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where
} from "firebase/firestore";
import { db } from "../firebase/config";
import {
  AcademicYear,
  Class,
  CurriculumMatrix,
  Student,
  Subject,
  Teacher,
  TeacherAssignment,
  UserProfile
} from "../types";
import {
  ERaporAssessment,
  ERaporPondokAssessment,
  ERaporPondokScheme,
  ERaporSettingsConfig,
  ERaporTp
} from "../types/eRapor.types";
import { isStudentActive } from "../utils/studentHelper";
import { isSubjectReportVisible } from "../utils/subjectHelper";
import {
  applyPondokSchemeToAssessment,
  applyUmumSettingsToAssessment,
  classifySubjectType,
  DEFAULT_RAPOR_SETTINGS,
  eRaporService
} from "./eRapor.service";
import { teacherAssignmentService } from "./teacherAssignment.service";
import { formatTeacherFullNameWithTitles } from "../utils/teacherFilterHelper";
import { normalizeGradeLevel } from "../utils/gradeLevelHelper";
import {
  assertAuthorizedRaporClassAccess,
  resolveAuthorizedRaporClasses
} from "../utils/raporAccess";
import { formatFirestoreErrorMessage } from "../utils/firestoreError";

export type ReportMonitoringKind = "RAPOR_SEMESTER" | "RAPOR_BAYANGAN";
export type SubjectMonitoringCategory = "UMUM" | "KEPESANTRENAN";
export type GradeMonitoringStatus = "BELUM_DIINPUT" | "BELUM_LENGKAP" | "LENGKAP";

export interface MonitoringComponentItem {
  key: string;
  label: string;
  value: number | string | null;
  isFilled: boolean;
  isRequired?: boolean;
}

export interface StudentSubjectCompletenessDetail {
  studentId: string;
  studentName: string;
  studentNis: string;
  studentNisn: string;
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  category: SubjectMonitoringCategory;
  categoryLabel: "Umum" | "Kepesantrenan";
  teacherId: string;
  teacherName: string;
  status: GradeMonitoringStatus;
  filledComponents: number;
  totalRequiredComponents: number;
  missingComponents: string[];
  components: MonitoringComponentItem[];
  finalScore: number | null;
  utsScore: number | null;
  sasScore: number | null;
  tpAverage: number | null;
  dailyAverage: number | null;
  ketercapaian: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface SubjectMonitoringRow {
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  category: SubjectMonitoringCategory;
  categoryLabel: "Umum" | "Kepesantrenan";
  group: string;
  teacherId: string;
  teacherName: string;
  totalStudents: number;
  filledStudentsCount: number; // status === LENGKAP
  unfilledStudentsCount: number; // totalStudents - filledStudentsCount (BELUM_LENGKAP + BELUM_DIINPUT)
  partialStudentsCount: number; // status === BELUM_LENGKAP
  notInputStudentsCount: number; // status === BELUM_DIINPUT
  completenessPercentage: number;
  status: GradeMonitoringStatus;
  studentDetails: StudentSubjectCompletenessDetail[];
}

export interface StudentMonitoringRow {
  studentId: string;
  studentName: string;
  studentNis: string;
  studentNisn: string;
  totalRequiredSubjects: number;
  completedSubjectsCount: number; // status === LENGKAP
  incompleteSubjectsCount: number; // totalRequiredSubjects - completedSubjectsCount
  partialSubjectsCount: number; // status === BELUM_LENGKAP
  notInputSubjectsCount: number; // status === BELUM_DIINPUT
  completenessPercentage: number;
  status: GradeMonitoringStatus;
  subjectDetails: StudentSubjectCompletenessDetail[];
}

export interface MonitoringExcludedSubjectInfo {
  subjectId: string;
  subjectName: string;
  categoryLabel: "Umum" | "Kepesantrenan";
  reason: string;
}

export interface ClassMonitoringSummary {
  totalStudents: number;
  totalRequiredSubjects: number;
  completedSubjectsCount: number;
  incompleteSubjectsCount: number;
  partialSubjectsCount: number;
  notStartedSubjectsCount: number;
  umumSubjectsCount: number;
  kepesantrenanSubjectsCount: number;
  completedCellsCount: number;
  totalExpectedCellsCount: number;
  completenessPercentage: number;
}

export interface ClassMonitoringResult {
  classId: string;
  className: string;
  gradeLevel: string;
  academicYearId: string;
  academicYearName: string;
  semesterId: string;
  semesterName: string;
  reportKind: ReportMonitoringKind;
  homeroomTeacherName: string;
  summary: ClassMonitoringSummary;
  subjects: SubjectMonitoringRow[];
  students: StudentMonitoringRow[];
  excludedMidtermSubjects: MonitoringExcludedSubjectInfo[];
  generatedAt: string;
}

/**
 * Pure helper: Checks if a numeric score is filled.
 * 0 and "0" are VALID and return true.
 * null, undefined, "", whitespace, boolean, and NaN return false.
 */
export function isNumericScoreFilled(val: unknown): boolean {
  if (val === null || val === undefined) return false;
  if (typeof val === "boolean") return false;
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (trimmed === "") return false;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed);
  }
  if (typeof val === "number") {
    return Number.isFinite(val);
  }
  return false;
}

/**
 * Pure helper: Normalizes a raw numeric score value to number | null (preserving 0).
 */
export function normalizeNumericScore(val: unknown): number | null {
  if (!isNumericScoreFilled(val)) return null;
  return Number(val);
}

/**
 * Pure helper: Checks if a numeric score is filled AND strictly greater than 0.
 * 0, "0", negative values, null, undefined, "", whitespace, boolean, and NaN return false.
 */
export function isPositiveNumericScoreFilled(val: unknown): boolean {
  const num = normalizeNumericScore(val);
  return num !== null && num > 0;
}

/**
 * Pure helper: Checks if a text field (e.g. ketercapaian) has non-empty content.
 */
export function isNonEmptyText(val: unknown): boolean {
  return typeof val === "string" && val.trim().length > 0;
}

/**
 * Pure helper: Derives GradeMonitoringStatus from filled vs total required counts.
 */
export function resolveMonitoringStatus(
  filledCount: number,
  totalRequired: number
): GradeMonitoringStatus {
  if (totalRequired <= 0 || filledCount <= 0) {
    return "BELUM_DIINPUT";
  }
  if (filledCount >= totalRequired) {
    return "LENGKAP";
  }
  return "BELUM_LENGKAP";
}

export interface EvaluatedCellResult {
  status: GradeMonitoringStatus;
  filledComponents: number;
  totalRequiredComponents: number;
  missingComponents: string[];
  components: MonitoringComponentItem[];
  finalScore: number | null;
  utsScore: number | null;
  sasScore: number | null;
  tpAverage: number | null;
  dailyAverage: number | null;
  ketercapaian: string;
  updatedAt?: string;
  updatedBy?: string;
}

/**
 * Pure evaluator for e-Rapor Semester — Mata Pelajaran UMUM.
 * Aturan tunggal kelengkapan:
 *  - PH/TP: Minimal 1 nilai TP terisi (> 0) sehingga rata-rata TP dapat dihitung.
 *  - STS / UTS: Wajib terisi (> 0).
 *  - SAS: Wajib terisi (> 0).
 *  - Nilai 0 / "0" / null / undefined / "" / whitespace tidak memenuhi syarat kelengkapan,
 *    namun nilai numerik mentah 0 tetap dipertahankan pada tampilan & perhitungan rata-rata
 *    sementara slot kosong/null tidak ikut dihitung sebagai 0.
 */
export function evaluateUmumStudentCompleteness(
  assessment: Partial<ERaporAssessment> | null | undefined,
  configuredTps: Partial<ERaporTp>[] = [],
  settings?: ERaporSettingsConfig | null
): EvaluatedCellResult {
  const components: MonitoringComponentItem[] = [];
  const missingComponents: string[] = [];
  let filledComponents = 0;

  const activeConfiguredTps = (configuredTps || []).filter(
    (tp) => (tp as any)?.active !== false
  );
  const savedTpScores = Array.isArray(assessment?.tpScores) ? assessment!.tpScores : [];
  let hasAnyTpInput = false;
  let hasPositiveTp = false;
  const tpItems: MonitoringComponentItem[] = [];
  const filledTpNumericValues: number[] = [];

  if (activeConfiguredTps.length > 0) {
    activeConfiguredTps.forEach((tp, idx) => {
      const tpCode = tp.code || `TP ${idx + 1}`;
      const matched = savedTpScores.find(
        (item) =>
          (tp.id && item.tpId === tp.id) ||
          (item.tpCode && tpCode && item.tpCode.trim().toLowerCase() === tpCode.trim().toLowerCase())
      );
      const scoreVal = normalizeNumericScore(matched?.score);
      if (scoreVal !== null) {
        hasAnyTpInput = true;
        filledTpNumericValues.push(scoreVal);
      }
      const isTpValid = scoreVal !== null && scoreVal > 0;
      if (isTpValid) {
        hasPositiveTp = true;
      }
      tpItems.push({
        key: `tp_${tp.id || tpCode || idx}`,
        label: tpCode,
        value: scoreVal,
        isFilled: isTpValid,
        isRequired: isTpValid
      });
    });
  } else if (savedTpScores.length > 0) {
    savedTpScores.forEach((item, idx) => {
      const tpCode = item.tpCode || `TP ${idx + 1}`;
      const scoreVal = normalizeNumericScore(item.score);
      if (scoreVal !== null) {
        hasAnyTpInput = true;
        filledTpNumericValues.push(scoreVal);
      }
      const isTpValid = scoreVal !== null && scoreVal > 0;
      if (isTpValid) {
        hasPositiveTp = true;
      }
      tpItems.push({
        key: `tp_${item.tpId || tpCode || idx}`,
        label: tpCode,
        value: scoreVal,
        isFilled: isTpValid,
        isRequired: isTpValid
      });
    });
  } else {
    tpItems.push({
      key: "tp_ph",
      label: "PH/TP",
      value: null,
      isFilled: false,
      isRequired: true
    });
  }

  if (hasPositiveTp) {
    filledComponents++;
  } else {
    missingComponents.push(hasAnyTpInput ? "PH/TP (= 0)" : "PH/TP");
    tpItems.forEach((item) => {
      item.isRequired = true;
    });
  }

  const utsVal = normalizeNumericScore(assessment?.utsScore);
  const isUtsValid = isPositiveNumericScoreFilled(assessment?.utsScore);
  if (isUtsValid) {
    filledComponents++;
  } else {
    missingComponents.push(utsVal !== null && utsVal <= 0 ? "UTS (= 0)" : "UTS");
  }
  components.push({
    key: "uts",
    label: "UTS",
    value: utsVal,
    isFilled: isUtsValid,
    isRequired: true
  });

  const sasVal = normalizeNumericScore(assessment?.sasScore);
  const isSasValid = isPositiveNumericScoreFilled(assessment?.sasScore);
  if (isSasValid) {
    filledComponents++;
  } else {
    missingComponents.push(sasVal !== null && sasVal <= 0 ? "SAS (= 0)" : "SAS");
  }
  components.push({
    key: "sas",
    label: "SAS",
    value: sasVal,
    isFilled: isSasValid,
    isRequired: true
  });

  components.push(...tpItems);

  const totalRequiredComponents = 3; // PH/TP (min 1) + UTS + SAS
  const hasAnyRawScoreInput = utsVal !== null || sasVal !== null || hasAnyTpInput;

  let status: GradeMonitoringStatus;
  if (hasPositiveTp && isUtsValid && isSasValid) {
    status = "LENGKAP";
  } else if (!hasAnyRawScoreInput) {
    status = "BELUM_DIINPUT";
  } else {
    status = "BELUM_LENGKAP";
  }

  const effectiveSettings = settings || DEFAULT_RAPOR_SETTINGS;
  const recalcUmum = assessment
    ? applyUmumSettingsToAssessment(assessment as ERaporAssessment, effectiveSettings)
    : null;

  const fallbackTpAvg =
    filledTpNumericValues.length > 0
      ? Math.round(
          filledTpNumericValues.reduce((acc, v) => acc + v, 0) / filledTpNumericValues.length
        )
      : null;

  return {
    status,
    filledComponents,
    totalRequiredComponents,
    missingComponents,
    components,
    finalScore: normalizeNumericScore(recalcUmum ? recalcUmum.finalScore : assessment?.finalScore),
    utsScore: utsVal,
    sasScore: sasVal,
    tpAverage: normalizeNumericScore(recalcUmum ? recalcUmum.tpAverage : fallbackTpAvg),
    dailyAverage: null,
    ketercapaian: assessment?.description || "",
    updatedAt: assessment?.updatedAt,
    updatedBy: assessment?.updatedBy
  };
}

/**
 * Pure evaluator for e-Rapor Semester — Mata Pelajaran KEPESANTRENAN (Pondok).
 * Uses configured ERaporPondokScheme (or assessment.schemeSnapshot) active components + ketercapaian.
 * Aturan PH/Harian:
 *  - Minimal 1 nilai PH (> 0) terisi sehingga rata-ratanya dapat dihitung -> komponen PH terpenuhi.
 *  - Slot PH kosong lainnya tetap ditampilkan namun opsional bila minimal 1 PH sudah terisi.
 *  - UTS (jika aktif) dan Semesteran/SAS (jika aktif) wajib terisi (> 0).
 */
export function evaluatePondokStudentCompleteness(
  assessment: Partial<ERaporPondokAssessment> | null | undefined,
  scheme?: Partial<ERaporPondokScheme> | null
): EvaluatedCellResult {
  const effectiveScheme = scheme || assessment?.schemeSnapshot || null;
  const components: MonitoringComponentItem[] = [];
  const missingComponents: string[] = [];
  let filledComponents = 0;
  let totalRequiredComponents = 0;
  let hasAnyRawInput = false;

  const hasActiveScheme = Boolean(
    effectiveScheme &&
      (effectiveScheme.hasDaily || effectiveScheme.hasUts || effectiveScheme.hasSemester)
  );

  if (hasActiveScheme && effectiveScheme) {
    if (effectiveScheme.hasDaily && Number(effectiveScheme.dailyCount || 0) > 0) {
      const count = Math.min(10, Math.max(1, Number(effectiveScheme.dailyCount)));
      const labels = Array.isArray((effectiveScheme as ERaporPondokScheme).dailyLabels)
        ? (effectiveScheme as ERaporPondokScheme).dailyLabels!
        : [];
      const dailyScores = Array.isArray(assessment?.dailyScores) ? assessment!.dailyScores : [];

      let hasAnyDailyInput = false;
      let hasPositiveDaily = false;
      const phItems: MonitoringComponentItem[] = [];

      for (let i = 0; i < count; i++) {
        const label = labels[i] || `PH ${i + 1}`;
        const val = normalizeNumericScore(dailyScores[i]);
        if (val !== null) {
          hasAnyRawInput = true;
          hasAnyDailyInput = true;
        }
        const isFilled = val !== null && val > 0;
        if (isFilled) {
          hasPositiveDaily = true;
        }
        phItems.push({
          key: `ph_${i + 1}`,
          label,
          value: val,
          isFilled,
          isRequired: isFilled
        });
      }

      totalRequiredComponents += 1;
      if (hasPositiveDaily) {
        filledComponents++;
      } else {
        missingComponents.push(hasAnyDailyInput ? "PH (= 0)" : "PH");
        phItems.forEach((item) => {
          item.isRequired = true;
        });
      }

      components.push(...phItems);
    }

    if (effectiveScheme.hasUts) {
      const utsVal = normalizeNumericScore(assessment?.utsScore);
      if (utsVal !== null) hasAnyRawInput = true;
      const isFilled = utsVal !== null && utsVal > 0;
      totalRequiredComponents += 1;
      if (isFilled) {
        filledComponents++;
      } else {
        missingComponents.push(utsVal !== null && utsVal <= 0 ? "UTS (= 0)" : "UTS");
      }
      components.push({
        key: "uts",
        label: "UTS",
        value: utsVal,
        isFilled,
        isRequired: true
      });
    }

    if (effectiveScheme.hasSemester) {
      const semVal = normalizeNumericScore(assessment?.semesterScore);
      if (semVal !== null) hasAnyRawInput = true;
      const isFilled = semVal !== null && semVal > 0;
      totalRequiredComponents += 1;
      if (isFilled) {
        filledComponents++;
      } else {
        missingComponents.push(semVal !== null && semVal <= 0 ? "Semesteran (= 0)" : "Semesteran");
      }
      components.push({
        key: "semester",
        label: "Semesteran",
        value: semVal,
        isFilled,
        isRequired: true
      });
    }

    const ketercapaianFilled = isNonEmptyText(assessment?.ketercapaian);
    totalRequiredComponents += 1;
    if (ketercapaianFilled) {
      hasAnyRawInput = true;
      filledComponents++;
    } else {
      missingComponents.push("Ketercapaian");
    }
    components.push({
      key: "ketercapaian",
      label: "Ketercapaian",
      value: isNonEmptyText(assessment?.ketercapaian) ? assessment!.ketercapaian!.trim() : null,
      isFilled: ketercapaianFilled,
      isRequired: true
    });
  } else {
    // Legacy or no scheme configured yet
    const rawScore = assessment?.finalScore ?? assessment?.score;
    const scoreVal = normalizeNumericScore(rawScore);
    if (scoreVal !== null) hasAnyRawInput = true;
    const isScoreFilled = scoreVal !== null && scoreVal > 0;
    totalRequiredComponents += 1;
    if (isScoreFilled) {
      filledComponents++;
    } else {
      missingComponents.push(scoreVal !== null && scoreVal <= 0 ? "Nilai Akhir (= 0)" : "Nilai Akhir");
    }
    components.push({
      key: "final_score",
      label: "Nilai Akhir",
      value: scoreVal,
      isFilled: isScoreFilled,
      isRequired: true
    });

    const ketercapaianFilled = isNonEmptyText(assessment?.ketercapaian);
    totalRequiredComponents += 1;
    if (ketercapaianFilled) {
      hasAnyRawInput = true;
      filledComponents++;
    } else {
      missingComponents.push("Ketercapaian");
    }
    components.push({
      key: "ketercapaian",
      label: "Ketercapaian",
      value: isNonEmptyText(assessment?.ketercapaian) ? assessment!.ketercapaian!.trim() : null,
      isFilled: ketercapaianFilled,
      isRequired: true
    });
  }

  let status: GradeMonitoringStatus;
  if (totalRequiredComponents > 0 && filledComponents >= totalRequiredComponents) {
    status = "LENGKAP";
  } else if (!hasAnyRawInput) {
    status = "BELUM_DIINPUT";
  } else {
    status = "BELUM_LENGKAP";
  }

  const recalcPondok =
    assessment && effectiveScheme
      ? applyPondokSchemeToAssessment(
          assessment as ERaporPondokAssessment,
          effectiveScheme as ERaporPondokScheme
        )
      : null;

  const resolvedFinalScore = normalizeNumericScore(
    recalcPondok
      ? recalcPondok.finalScore ?? recalcPondok.score
      : assessment?.finalScore ?? assessment?.score
  );

  return {
    status,
    filledComponents,
    totalRequiredComponents,
    missingComponents,
    components,
    finalScore: resolvedFinalScore,
    utsScore: normalizeNumericScore(assessment?.utsScore),
    sasScore: normalizeNumericScore(assessment?.semesterScore),
    tpAverage: null,
    dailyAverage: normalizeNumericScore(
      recalcPondok ? recalcPondok.dailyAverage : assessment?.dailyAverage
    ),
    ketercapaian: assessment?.ketercapaian || "",
    updatedAt: assessment?.updatedAt,
    updatedBy: assessment?.updatedBy
  };
}

/**
 * Pure evaluator for Rapor Bayangan / Rapor Tengah Semester (UTS ONLY).
 * Reads ONLY utsScore. Numeric 0 is valid and counts as LENGKAP.
 */
export function evaluateMidtermStudentCompleteness(
  rawUtsScore: unknown,
  meta?: { updatedAt?: string; updatedBy?: string }
): EvaluatedCellResult {
  const utsVal = normalizeNumericScore(rawUtsScore);
  const isFilled = utsVal !== null;

  return {
    status: isFilled ? "LENGKAP" : "BELUM_DIINPUT",
    filledComponents: isFilled ? 1 : 0,
    totalRequiredComponents: 1,
    missingComponents: isFilled ? [] : ["Nilai UTS"],
    components: [
      {
        key: "uts",
        label: "Nilai UTS",
        value: utsVal,
        isFilled
      }
    ],
    finalScore: utsVal,
    utsScore: utsVal,
    sasScore: null,
    tpAverage: null,
    dailyAverage: null,
    ketercapaian: "",
    updatedAt: meta?.updatedAt,
    updatedBy: meta?.updatedBy
  };
}

export interface RequiredMonitoringSubjectInput {
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  category: SubjectMonitoringCategory;
  group: string;
  teacherId: string;
  teacherName: string;
}

/**
 * Pure aggregator that builds the complete summary, per-subject rows, and per-student rows
 * from a single canonical matrix of evaluations so every section matches 100%.
 */
export function aggregateClassMonitoringData(params: {
  classId: string;
  className: string;
  gradeLevel: string;
  academicYearId: string;
  academicYearName: string;
  semesterId: string;
  semesterName: string;
  reportKind: ReportMonitoringKind;
  homeroomTeacherName: string;
  students: Student[];
  requiredSubjects: RequiredMonitoringSubjectInput[];
  excludedMidtermSubjects?: MonitoringExcludedSubjectInfo[];
  tpsBySubject?: Map<string, ERaporTp[]>;
  umumAssessmentsByKey?: Map<string, ERaporAssessment>;
  pondokAssessmentsByKey?: Map<string, ERaporPondokAssessment>;
  pondokSchemesBySubject?: Map<string, ERaporPondokScheme>;
  raporSettings?: ERaporSettingsConfig | null;
}): ClassMonitoringResult {
  const {
    classId,
    className,
    gradeLevel,
    academicYearId,
    academicYearName,
    semesterId,
    semesterName,
    reportKind,
    homeroomTeacherName,
    students,
    requiredSubjects,
    excludedMidtermSubjects = [],
    tpsBySubject = new Map(),
    umumAssessmentsByKey = new Map(),
    pondokAssessmentsByKey = new Map(),
    pondokSchemesBySubject = new Map(),
    raporSettings = null
  } = params;

  const sortedStudents = getActiveStudentsSorted(students);
  const sortedSubjects = [...requiredSubjects].sort((a, b) => {
    if (a.category !== b.category) {
      return a.category === "UMUM" ? -1 : 1;
    }
    const grpA = a.group || "Z";
    const grpB = b.group || "Z";
    if (grpA !== grpB) return grpA.localeCompare(grpB);
    return a.subjectName.localeCompare(b.subjectName, "id");
  });

  // Build single source of truth matrix: cellKey = `${subjectId}_${studentId}`
  const cellMatrix = new Map<string, StudentSubjectCompletenessDetail>();

  for (const subj of sortedSubjects) {
    const categoryLabel: "Umum" | "Kepesantrenan" =
      subj.category === "KEPESANTRENAN" ? "Kepesantrenan" : "Umum";
    const configuredTps = tpsBySubject.get(subj.subjectId) || [];
    const pondokScheme = pondokSchemesBySubject.get(subj.subjectId) || null;

    for (const st of sortedStudents) {
      const studentId = st.id || "";
      const key = `${subj.subjectId}_${studentId}`;

      let evaluated: EvaluatedCellResult;
      if (reportKind === "RAPOR_BAYANGAN") {
        if (subj.category === "KEPESANTRENAN") {
          const pAss = pondokAssessmentsByKey.get(key);
          evaluated = evaluateMidtermStudentCompleteness(pAss?.utsScore, {
            updatedAt: pAss?.updatedAt,
            updatedBy: pAss?.updatedBy
          });
        } else {
          const uAss = umumAssessmentsByKey.get(key);
          evaluated = evaluateMidtermStudentCompleteness(uAss?.utsScore, {
            updatedAt: uAss?.updatedAt,
            updatedBy: uAss?.updatedBy
          });
        }
      } else {
        if (subj.category === "KEPESANTRENAN") {
          const pAss = pondokAssessmentsByKey.get(key);
          evaluated = evaluatePondokStudentCompleteness(pAss, pondokScheme);
        } else {
          const uAss = umumAssessmentsByKey.get(key);
          evaluated = evaluateUmumStudentCompleteness(uAss, configuredTps, raporSettings);
        }
      }

      cellMatrix.set(key, {
        studentId,
        studentName: st.name || "-",
        studentNis: st.nis || "",
        studentNisn: st.nisn || "",
        subjectId: subj.subjectId,
        subjectName: subj.subjectName,
        subjectCode: subj.subjectCode,
        category: subj.category,
        categoryLabel,
        teacherId: subj.teacherId,
        teacherName: subj.teacherName,
        ...evaluated
      });
    }
  }

  // 1. Aggregate Per Subject
  const subjectRows: SubjectMonitoringRow[] = sortedSubjects.map((subj) => {
    const categoryLabel: "Umum" | "Kepesantrenan" =
      subj.category === "KEPESANTRENAN" ? "Kepesantrenan" : "Umum";
    const studentDetails: StudentSubjectCompletenessDetail[] = [];

    let filledStudentsCount = 0;
    let partialStudentsCount = 0;
    let notInputStudentsCount = 0;

    for (const st of sortedStudents) {
      const detail = cellMatrix.get(`${subj.subjectId}_${st.id}`)!;
      studentDetails.push(detail);
      if (detail.status === "LENGKAP") {
        filledStudentsCount++;
      } else if (detail.status === "BELUM_LENGKAP") {
        partialStudentsCount++;
      } else {
        notInputStudentsCount++;
      }
    }

    const totalStudents = sortedStudents.length;
    const unfilledStudentsCount = totalStudents - filledStudentsCount;
    const completenessPercentage =
      totalStudents > 0 ? Math.round((filledStudentsCount / totalStudents) * 100) : 0;

    let status: GradeMonitoringStatus = "BELUM_DIINPUT";
    if (totalStudents > 0) {
      if (filledStudentsCount === totalStudents) {
        status = "LENGKAP";
      } else if (filledStudentsCount === 0 && partialStudentsCount === 0) {
        status = "BELUM_DIINPUT";
      } else {
        status = "BELUM_LENGKAP";
      }
    }

    return {
      subjectId: subj.subjectId,
      subjectName: subj.subjectName,
      subjectCode: subj.subjectCode,
      category: subj.category,
      categoryLabel,
      group: subj.group,
      teacherId: subj.teacherId,
      teacherName: subj.teacherName,
      totalStudents,
      filledStudentsCount,
      unfilledStudentsCount,
      partialStudentsCount,
      notInputStudentsCount,
      completenessPercentage,
      status,
      studentDetails
    };
  });

  // 2. Aggregate Per Student
  const studentRows: StudentMonitoringRow[] = sortedStudents.map((st) => {
    const subjectDetails: StudentSubjectCompletenessDetail[] = [];
    let completedSubjectsCount = 0;
    let partialSubjectsCount = 0;
    let notInputSubjectsCount = 0;

    for (const subj of sortedSubjects) {
      const detail = cellMatrix.get(`${subj.subjectId}_${st.id}`)!;
      subjectDetails.push(detail);
      if (detail.status === "LENGKAP") {
        completedSubjectsCount++;
      } else if (detail.status === "BELUM_LENGKAP") {
        partialSubjectsCount++;
      } else {
        notInputSubjectsCount++;
      }
    }

    const totalRequiredSubjects = sortedSubjects.length;
    const incompleteSubjectsCount = totalRequiredSubjects - completedSubjectsCount;
    const completenessPercentage =
      totalRequiredSubjects > 0
        ? Math.round((completedSubjectsCount / totalRequiredSubjects) * 100)
        : 0;

    let status: GradeMonitoringStatus = "BELUM_DIINPUT";
    if (totalRequiredSubjects > 0) {
      if (completedSubjectsCount === totalRequiredSubjects) {
        status = "LENGKAP";
      } else if (completedSubjectsCount === 0 && partialSubjectsCount === 0) {
        status = "BELUM_DIINPUT";
      } else {
        status = "BELUM_LENGKAP";
      }
    }

    return {
      studentId: st.id || "",
      studentName: st.name || "-",
      studentNis: st.nis || "",
      studentNisn: st.nisn || "",
      totalRequiredSubjects,
      completedSubjectsCount,
      incompleteSubjectsCount,
      partialSubjectsCount,
      notInputSubjectsCount,
      completenessPercentage,
      status,
      subjectDetails
    };
  });

  // 3. Aggregate Summary
  const totalStudents = sortedStudents.length;
  const totalRequiredSubjects = subjectRows.length;
  const completedSubjectsCount = subjectRows.filter((s) => s.status === "LENGKAP").length;
  const partialSubjectsCount = subjectRows.filter((s) => s.status === "BELUM_LENGKAP").length;
  const notStartedSubjectsCount = subjectRows.filter((s) => s.status === "BELUM_DIINPUT").length;
  const incompleteSubjectsCount = totalRequiredSubjects - completedSubjectsCount;
  const umumSubjectsCount = subjectRows.filter((s) => s.category === "UMUM").length;
  const kepesantrenanSubjectsCount = subjectRows.filter(
    (s) => s.category === "KEPESANTRENAN"
  ).length;

  const totalExpectedCellsCount = totalStudents * totalRequiredSubjects;
  const completedCellsCount = subjectRows.reduce(
    (acc, s) => acc + s.filledStudentsCount,
    0
  );
  const completenessPercentage =
    totalExpectedCellsCount > 0
      ? Math.round((completedCellsCount / totalExpectedCellsCount) * 100)
      : 0;

  return {
    classId,
    className,
    gradeLevel,
    academicYearId,
    academicYearName,
    semesterId,
    semesterName,
    reportKind,
    homeroomTeacherName,
    summary: {
      totalStudents,
      totalRequiredSubjects,
      completedSubjectsCount,
      incompleteSubjectsCount,
      partialSubjectsCount,
      notStartedSubjectsCount,
      umumSubjectsCount,
      kepesantrenanSubjectsCount,
      completedCellsCount,
      totalExpectedCellsCount,
      completenessPercentage
    },
    subjects: subjectRows,
    students: studentRows,
    excludedMidtermSubjects,
    generatedAt: new Date().toISOString()
  };
}

function getActiveStudentsSorted(students: Student[]): Student[] {
  return (students || [])
    .filter((s) => isStudentActive(s))
    .sort((a, b) => (a.name || "").localeCompare(b.name || "", "id"));
}

export const gradeCompletenessMonitoringService = {
  /**
   * Read-only query compiling class grade completeness monitoring.
   * Enforces strict class access scoping before fetching class student/grade records.
   */
  async getClassMonitoring(params: {
    academicYearId: string;
    semesterId: string;
    classId: string;
    reportKind: ReportMonitoringKind;
    currentUser: UserProfile | null;
    activeRole?: string | null;
    canonicalTeacherId?: string | null;
    extraCandidateIds?: Iterable<string>;
    targetAcademicYear?: AcademicYear | null;
    academicYearName?: string;
    semesterName?: string;
  }): Promise<ClassMonitoringResult> {
    const {
      academicYearId,
      semesterId,
      classId,
      reportKind,
      currentUser,
      activeRole,
      canonicalTeacherId,
      extraCandidateIds,
      targetAcademicYear = null
    } = params;

    if (!academicYearId || !semesterId || !classId) {
      throw new Error("Parameter Tahun Pelajaran, Semester, dan Kelas wajib diisi.");
    }

    // 1. Validate Class Access Scoping BEFORE fetching student/grade records
    const classesSnap = await getDocs(collection(db, "classes"));
    const allClasses: Class[] = [];
    classesSnap.forEach((d) => {
      allClasses.push({ id: d.id, classId: d.id, ...(d.data() as any) } as Class);
    });

    const scope = resolveAuthorizedRaporClasses({
      user: currentUser,
      activeRole,
      allClasses,
      targetAcademicYear,
      canonicalTeacherId,
      extraCandidateIds
    });

    assertAuthorizedRaporClassAccess(classId, scope.allowedClassIds, scope.isPrivileged);

    const targetClass =
      allClasses.find((c) => c.id === classId || c.classId === classId) || null;
    const className = targetClass?.name || "Kelas";
    const rawGrade = targetClass?.gradeLevel || targetClass?.grade || targetClass?.name || "";
    const normGrade = normalizeGradeLevel(rawGrade);
    const gradeLevelLabel = normGrade !== "INVALID_GRADE_LEVEL" ? normGrade : String(rawGrade || "-");

    // 2. Batch Read All Supporting Collections in Parallel (Strictly Read-Only, Zero N+1)
    let aySnap: any;
    let semSnap: any;
    let studentsSnap: any;
    let schedulesSnap: any;
    let subjectsSnap: any;
    let assignmentsSnap: any;
    let matrixSnap: any;
    let teachersSnap: any;
    let umumAssSnap: any;
    let pondokAssSnap: any;
    let pondokSchemesSnap: any;
    let tpsSnap: any;
    let midtermPrintSnap: any;
    let raporSettings: ERaporSettingsConfig | null = null;

    try {
      [
        aySnap,
        semSnap,
        studentsSnap,
        schedulesSnap,
        subjectsSnap,
        assignmentsSnap,
        matrixSnap,
        teachersSnap,
        umumAssSnap,
        pondokAssSnap,
        pondokSchemesSnap,
        tpsSnap,
        midtermPrintSnap,
        raporSettings
      ] = await Promise.all([
        params.academicYearName
          ? Promise.resolve(null)
          : getDoc(doc(db, "academic_years", academicYearId)).catch(() => null),
        params.semesterName
          ? Promise.resolve(null)
          : getDoc(doc(db, "semesters", semesterId)).catch(() => null),
        getDocs(query(collection(db, "students"), where("classId", "==", classId))),
        getDocs(
          query(
            collection(db, "schedules"),
            where("academicYearId", "==", academicYearId),
            where("semesterId", "==", semesterId),
            where("classId", "==", classId)
          )
        ),
        getDocs(collection(db, "subjects")),
        getDocs(
          query(
            collection(db, "teacher_assignments"),
            where("academicYearId", "==", academicYearId),
            where("semesterId", "==", semesterId),
            where("classId", "==", classId)
          )
        ),
        getDocs(collection(db, "curriculum_matrix")),
        getDocs(collection(db, "teachers")),
        getDocs(
          query(
            collection(db, "e_rapor_assessments"),
            where("academicYearId", "==", academicYearId),
            where("semesterId", "==", semesterId),
            where("classId", "==", classId)
          )
        ),
        getDocs(
          query(
            collection(db, "e_rapor_pondok_assessments"),
            where("academicYearId", "==", academicYearId),
            where("semesterId", "==", semesterId),
            where("classId", "==", classId)
          )
        ),
        getDocs(
          query(
            collection(db, "e_rapor_pondok_schemes"),
            where("academicYearId", "==", academicYearId),
            where("semesterId", "==", semesterId),
            where("classId", "==", classId)
          )
        ),
        reportKind === "RAPOR_SEMESTER"
          ? getDocs(
              query(
                collection(db, "e_rapor_tps"),
                where("academicYearId", "==", academicYearId),
                where("semesterId", "==", semesterId)
              )
            )
          : Promise.resolve(null),
        reportKind === "RAPOR_BAYANGAN"
          ? getDoc(doc(db, "school_settings", "midterm_print")).catch(() => null)
          : Promise.resolve(null),
        reportKind === "RAPOR_SEMESTER"
          ? eRaporService.getSettings()
          : Promise.resolve(null)
      ]);
    } catch (err) {
      console.error("[gradeCompletenessMonitoringService] Batch monitoring read failed:", {
        academicYearId,
        semesterId,
        classId,
        reportKind,
        err
      });
      throw new Error(
        formatFirestoreErrorMessage(
          err,
          "memuat data monitoring kelengkapan nilai kelas",
          "Pastikan akun Anda aktif dan terdaftar sebagai Wali Kelas atau memiliki peran Admin/Kurikulum."
        )
      );
    }

    const academicYearName =
      params.academicYearName ||
      (aySnap && aySnap.exists() ? aySnap.data().name || aySnap.data().year : academicYearId);
    const semesterName =
      params.semesterName ||
      (semSnap && semSnap.exists() ? semSnap.data().name : semesterId);

    // Build Teachers Map (for titles & homeroom formatting)
    const teachersMap = new Map<string, Teacher>();
    teachersSnap.forEach((d) => {
      const t = { id: d.id, ...(d.data() as any) } as Teacher;
      teachersMap.set(d.id, t);
      if (t.teacherId) {
        teachersMap.set(t.teacherId, t);
      }
    });

    // Resolve Homeroom Teacher Name with Titles
    const homeroomId =
      targetClass?.homeroomTeacherId || (targetClass as any)?.waliKelasId || "";
    const matchedHomeroom = homeroomId ? teachersMap.get(homeroomId) : undefined;
    const homeroomTeacherName =
      (matchedHomeroom ? formatTeacherFullNameWithTitles(matchedHomeroom) : "") ||
      targetClass?.homeroomTeacherName ||
      "-";

    // Build Students
    const students: Student[] = [];
    studentsSnap.forEach((d) => {
      students.push({ id: d.id, ...(d.data() as any) } as Student);
    });

    // Build Master Subjects
    const subjectsMap = new Map<string, Subject>();
    subjectsSnap.forEach((d) => {
      subjectsMap.set(d.id, { id: d.id, ...(d.data() as any) } as Subject);
    });

    // Build Curriculum Matrix Map keyed by subjectId
    const matrixBySubject = new Map<string, CurriculumMatrix>();
    matrixSnap.forEach((d) => {
      const m = { id: d.id, ...(d.data() as any) } as CurriculumMatrix;
      if (m.subjectId) {
        matrixBySubject.set(m.subjectId, m);
      }
    });

    // Build Preloaded Assignments
    const classAssignments: TeacherAssignment[] = [];
    assignmentsSnap.forEach((d) => {
      classAssignments.push({ id: d.id, ...(d.data() as any) } as TeacherAssignment);
    });

    // Build Pondok Schemes Map
    const pondokSchemesBySubject = new Map<string, ERaporPondokScheme>();
    pondokSchemesSnap.forEach((d) => {
      const s = { id: d.id, ...(d.data() as any) } as ERaporPondokScheme;
      if (s.subjectId) {
        pondokSchemesBySubject.set(s.subjectId, s);
      }
    });

    // Build Excluded Midterm Subject IDs
    const excludedIdsSet = new Set<string>();
    if (reportKind === "RAPOR_BAYANGAN" && midtermPrintSnap && midtermPrintSnap.exists()) {
      const pData = midtermPrintSnap.data();
      if (Array.isArray(pData.excludedSubjectIds)) {
        pData.excludedSubjectIds.forEach((id: string) => excludedIdsSet.add(id));
      }
    }

    // Collect distinct subjects taught in this class from schedules
    const scheduledSubjectsMeta = new Map<
      string,
      { subjectId: string; subjectName: string; scheduleTeacherId: string; scheduleTeacherName: string }
    >();
    schedulesSnap.forEach((d) => {
      const data = d.data();
      if (data.subjectId && !scheduledSubjectsMeta.has(data.subjectId)) {
        scheduledSubjectsMeta.set(data.subjectId, {
          subjectId: data.subjectId,
          subjectName: data.subjectName || "",
          scheduleTeacherId: data.teacherId || "",
          scheduleTeacherName: data.teacherName || ""
        });
      }
    });

    const requiredSubjects: RequiredMonitoringSubjectInput[] = [];
    const excludedMidtermSubjects: MonitoringExcludedSubjectInfo[] = [];

    for (const [subjId, schedMeta] of Array.from(scheduledSubjectsMeta.entries())) {
      const masterSubj = subjectsMap.get(subjId);
      if (masterSubj && !isSubjectReportVisible(masterSubj)) {
        continue;
      }

      const subjType = classifySubjectType(masterSubj);
      const category: SubjectMonitoringCategory =
        subjType === "PONDOK" ? "KEPESANTRENAN" : "UMUM";
      const categoryLabel: "Umum" | "Kepesantrenan" =
        category === "KEPESANTRENAN" ? "Kepesantrenan" : "Umum";
      const subjectName = masterSubj?.name || schedMeta.subjectName || "Mata Pelajaran";
      const subjectCode = masterSubj?.code || "";

      if (reportKind === "RAPOR_BAYANGAN") {
        if (excludedIdsSet.has(subjId)) {
          excludedMidtermSubjects.push({
            subjectId: subjId,
            subjectName,
            categoryLabel,
            reason: "Dikecualikan Admin dari Rapor Tengah Semester"
          });
          continue;
        }
        const scheme = pondokSchemesBySubject.get(subjId);
        if (category === "KEPESANTRENAN" && scheme && scheme.hasUts === false) {
          excludedMidtermSubjects.push({
            subjectId: subjId,
            subjectName,
            categoryLabel,
            reason: "Skema mapel kepesantrenan tidak memiliki komponen UTS"
          });
          continue;
        }
      }

      // Resolve Guru Pengampu via SSOT priority hierarchy -> schedule fallback -> master titles
      const resolvedTeacher = teacherAssignmentService.resolveTeacherAssignmentSync({
        academicYearId,
        semesterId,
        subjectId: subjId,
        classId,
        gradeLevel: normGrade !== "INVALID_GRADE_LEVEL" ? normGrade : undefined,
        curriculumMatrixItem: matrixBySubject.get(subjId) || null,
        preloadedAssignments: classAssignments
      });

      let teacherId = resolvedTeacher.teacherId;
      let teacherName = resolvedTeacher.teacherName;

      if ((!teacherId || teacherName === "Belum Ditentukan") && schedMeta.scheduleTeacherId) {
        teacherId = schedMeta.scheduleTeacherId;
        teacherName = schedMeta.scheduleTeacherName || "Guru Pengampu";
      } else if ((!teacherId || teacherName === "Belum Ditentukan") && schedMeta.scheduleTeacherName) {
        teacherName = schedMeta.scheduleTeacherName;
      }

      if (teacherId && teachersMap.has(teacherId)) {
        const formatted = formatTeacherFullNameWithTitles(teachersMap.get(teacherId));
        if (formatted) {
          teacherName = formatted;
        }
      }

      requiredSubjects.push({
        subjectId: subjId,
        subjectName,
        subjectCode,
        category,
        group: masterSubj?.group || (category === "KEPESANTRENAN" ? "B" : "A"),
        teacherId: teacherId || "",
        teacherName: teacherName || "Belum Ditentukan"
      });
    }

    // Build TPs by subject (strictly matching normalized gradeLevel)
    const tpsBySubject = new Map<string, ERaporTp[]>();
    if (tpsSnap) {
      tpsSnap.forEach((d) => {
        const tp = { id: d.id, ...(d.data() as any) } as ERaporTp & { active?: boolean };
        if (tp.active === false || !tp.subjectId) return;
        const tpNormGrade = normalizeGradeLevel(tp.gradeLevel);
        const matchesGrade =
          normGrade !== "INVALID_GRADE_LEVEL"
            ? tpNormGrade === normGrade
            : String(tp.gradeLevel || "").trim().toLowerCase() ===
              String(rawGrade || "").trim().toLowerCase();
        if (!matchesGrade) return;

        if (!tpsBySubject.has(tp.subjectId)) {
          tpsBySubject.set(tp.subjectId, []);
        }
        tpsBySubject.get(tp.subjectId)!.push(tp);
      });

      tpsBySubject.forEach((list, subjId) => {
        tpsBySubject.set(
          subjId,
          list.sort((a, b) => (a.order || 0) - (b.order || 0))
        );
      });
    }

    // Build Assessments Maps
    const umumAssessmentsByKey = new Map<string, ERaporAssessment>();
    umumAssSnap.forEach((d) => {
      const a = { id: d.id, ...(d.data() as any) } as ERaporAssessment;
      if (a.subjectId && a.studentId) {
        umumAssessmentsByKey.set(`${a.subjectId}_${a.studentId}`, a);
      }
    });

    const pondokAssessmentsByKey = new Map<string, ERaporPondokAssessment>();
    pondokAssSnap.forEach((d) => {
      const a = { id: d.id, ...(d.data() as any) } as ERaporPondokAssessment;
      if (a.subjectId && a.studentId) {
        pondokAssessmentsByKey.set(`${a.subjectId}_${a.studentId}`, a);
      }
    });

    return aggregateClassMonitoringData({
      classId,
      className,
      gradeLevel: gradeLevelLabel,
      academicYearId,
      academicYearName,
      semesterId,
      semesterName,
      reportKind,
      homeroomTeacherName,
      students,
      requiredSubjects,
      excludedMidtermSubjects,
      tpsBySubject,
      umumAssessmentsByKey,
      pondokAssessmentsByKey,
      pondokSchemesBySubject,
      raporSettings
    });
  }
};
