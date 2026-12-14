import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  addDoc,
  query,
  where,
  orderBy,
  writeBatch
} from "firebase/firestore";
import { db } from "../firebase/config";
import {
  ERaporTp,
  ERaporAssessment,
  ERaporAssessmentTpItem,
  ERaporPondokAssessment,
  ERaporPondokScheme,
  ERaporExtracurricular,
  ERaporExtracurricularAssessment,
  ERaporHomeroomNote,
  MusrifStudentDevelopment,
  ERaporClassVerification,
  ERaporClassVerificationStatus,
  ERaporGradeChangeRequest,
  ERaporAuditLog,
  ERaporSettingsConfig,
  ERaporLegerConfig,
  ERaporHistoricalAssessment,
  ERaporHistoricalAuditLog,
  ERaporLegerEntry,
  ERaporLegerSemesterScore,
  ERaporLegerSemesterColumn,
  ERaporSubjectCompleteness,
  ERaporStudentCompleteness,
  ERaporExecutiveDrilldownItem
} from "../types/eRapor.types";
import { Student, Subject, AcademicYear, Semester, TeacherAssignment } from "../types";
import { isStudentActive } from "../utils/studentHelper";
import { AppConfig, APP_CONFIG } from "../config/appConfig";
import { academicYearService } from "./academicYear.service";
import { semesterService } from "./semester.service";
import { studentService } from "./studentService";
import { subjectService } from "./subjectService";
import { teacherAssignmentService } from "./teacherAssignment.service";
import { homeroomNotesService } from "./homeroomNotes.service";
import { musrifDevelopmentService } from "./musrifDevelopment.service";
import { getSubjectGroupType, isSubjectReportVisible } from "../utils/subjectHelper";
import {
  sanitizeDocIdPart,
  buildAssessmentDocId,
  buildPondokSchemeDocId,
  buildPondokAssessmentDocId,
  buildClassVerificationDocId,
  buildExtracurricularAssessmentDocId
} from "../utils/docIdHelper";
import {
  classifyFirestoreError,
  formatFirestoreErrorMessage,
  isPermissionDeniedFirestoreError
} from "../utils/firestoreError";
import { isPrivilegedRaporRoleName, isSubjectOfferedInClass } from "../utils/raporAccess";
import {
  generateCompetencyDescription,
  resolvePondokKetercapaianDescription,
  resolveReportCompetencyDescription,
  sanitizeSubjectDisplayName
} from "../utils/raporDescriptionHelper";
import { applySubjectOrder, sanitizeSubjectOrderIds } from "../utils/subjectOrderHelper";
import { isValidExtracurricularLetterGrade } from "../utils/extracurricularHelper";
import {
  buildGradeAwareLegerColumns,
  deduplicateAssessmentByKey,
  resolveLegerGradeToken
} from "../utils/legerSemesterHelper";

export {
  buildAssessmentDocId,
  buildPondokSchemeDocId,
  buildPondokAssessmentDocId,
  buildClassVerificationDocId,
  buildExtracurricularAssessmentDocId
};

const COLLECTION_TPS = "e_rapor_tps";
const COLLECTION_ASSESSMENTS = "e_rapor_assessments";
const COLLECTION_PONDOK_ASSESSMENTS = "e_rapor_pondok_assessments";
export const COLLECTION_PONDOK_SCHEMES = "e_rapor_pondok_schemes";
const COLLECTION_EXTRACURRICULAR_ASSESSMENTS = "e_rapor_extracurricular_assessments";
const COLLECTION_VERIFICATIONS = "e_rapor_class_verifications";
const COLLECTION_GRADE_REQUESTS = "e_rapor_grade_change_requests";
const COLLECTION_AUDIT_LOGS = "e_rapor_audit_logs";
const COLLECTION_HISTORICAL_ASSESSMENTS = "e_rapor_historical_assessments";
const COLLECTION_HISTORICAL_AUDIT_LOGS = "e_rapor_historical_audit_logs";

function isPermissionDeniedError(error: any): boolean {
  return isPermissionDeniedFirestoreError(error);
}

export function validatePondokScheme(scheme: Partial<ERaporPondokScheme>): void {
  if (!scheme.academicYearId || !scheme.academicYearId.trim()) {
    throw new Error("academicYearId wajib diisi.");
  }
  if (!scheme.semesterId || !scheme.semesterId.trim()) {
    throw new Error("semesterId wajib diisi.");
  }
  if (!scheme.classId || !scheme.classId.trim()) {
    throw new Error("classId wajib diisi.");
  }
  if (!scheme.subjectId || !scheme.subjectId.trim()) {
    throw new Error("subjectId wajib diisi.");
  }
  if (!scheme.teacherId || !scheme.teacherId.trim()) {
    throw new Error("teacherId wajib diisi.");
  }

  const hasDaily = Boolean(scheme.hasDaily);
  const hasUts = Boolean(scheme.hasUts);
  const hasSemester = Boolean(scheme.hasSemester);

  if (!hasDaily && !hasUts && !hasSemester) {
    throw new Error("Minimal satu komponen penilaian (Harian, UTS, atau Semesteran) harus diaktifkan.");
  }

  const weights = scheme.weights || { daily: 0, uts: 0, semester: 0 };
  const dailyWeight = Number(weights.daily || 0);
  const utsWeight = Number(weights.uts || 0);
  const semesterWeight = Number(weights.semester || 0);

  // Validasi Penilaian Harian
  if (hasDaily) {
    const dailyCount = Number(scheme.dailyCount);
    if (!dailyCount || isNaN(dailyCount) || dailyCount < 1 || dailyCount > 10) {
      throw new Error("Jumlah Penilaian Harian (PH) harus antara 1 sampai 10.");
    }
    if (dailyWeight <= 0) {
      throw new Error("Bobot Penilaian Harian harus lebih besar dari 0% jika komponen Harian diaktifkan.");
    }
  } else {
    if (dailyWeight > 0) {
      throw new Error("Bobot Penilaian Harian harus 0% karena komponen Harian dinonaktifkan.");
    }
  }

  // Validasi UTS
  if (hasUts) {
    if (utsWeight <= 0) {
      throw new Error("Bobot UTS harus lebih besar dari 0% jika komponen UTS diaktifkan.");
    }
  } else {
    if (utsWeight > 0) {
      throw new Error("Bobot UTS harus 0% karena komponen UTS dinonaktifkan.");
    }
  }

  // Validasi Semesteran
  if (hasSemester) {
    if (semesterWeight <= 0) {
      throw new Error("Bobot Semesteran harus lebih besar dari 0% jika komponen Semesteran diaktifkan.");
    }
  } else {
    if (semesterWeight > 0) {
      throw new Error("Bobot Semesteran harus 0% karena komponen Semesteran dinonaktifkan.");
    }
  }

  // Validasi Total Bobot Komponen Aktif wajib tepat 100% (tanpa auto-normalisasi)
  const totalActiveWeight = (hasDaily ? dailyWeight : 0) + (hasUts ? utsWeight : 0) + (hasSemester ? semesterWeight : 0);
  if (totalActiveWeight !== 100) {
    throw new Error(`Total bobot komponen aktif harus tepat 100% (saat ini: ${totalActiveWeight}%).`);
  }
}

export interface PondokCalculationInput {
  scheme: {
    hasDaily: boolean;
    dailyCount: number;
    hasUts: boolean;
    hasSemester: boolean;
    weights: {
      daily: number;
      uts: number;
      semester: number;
    };
  };
  dailyScores?: (number | null)[];
  utsScore?: number | null;
  semesterScore?: number | null;
}

export interface PondokCalculationResult {
  dailyAverage: number | null;
  finalScore: number | null;
  isComplete: boolean;
}

export function normalizeRaporScore(val: unknown): number | null {
  if (val === null || val === undefined || typeof val === "boolean") return null;
  if (typeof val === "string" && val.trim() === "") return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

export function validateRaporWeights(
  tpWeight: unknown,
  utsWeight: unknown,
  sasWeight: unknown
): { tpWeight: number; utsWeight: number; sasWeight: number } {
  const parseWeight = (val: unknown, label: string): number => {
    if (val === "" || val === null || val === undefined || typeof val === "boolean") {
      throw new Error(`Bobot ${label} wajib diisi berupa angka 0–100.`);
    }
    const num = Number(val);
    if (!Number.isFinite(num)) {
      throw new Error(`Bobot ${label} harus berupa angka yang valid.`);
    }
    if (num < 0 || num > 100) {
      throw new Error(`Bobot ${label} harus berada pada rentang 0% sampai 100%.`);
    }
    return num;
  };

  const tp = parseWeight(tpWeight, "TP");
  const uts = parseWeight(utsWeight, "UTS");
  const sas = parseWeight(sasWeight, "SAS");
  const total = Math.round((tp + uts + sas) * 10000) / 10000;

  if (Math.abs(total - 100) > 0.0001) {
    throw new Error(`Total persentase bobot penilaian harus tepat 100% (saat ini: ${total}%).`);
  }

  return { tpWeight: tp, utsWeight: uts, sasWeight: sas };
}

/**
 * Pure calculation function for flexible Pondok evaluation scheme (Tahap 5A).
 * Does not perform any Firestore or side-effect operations.
 */
export function calculatePondokAssessmentResult(
  input: PondokCalculationInput
): PondokCalculationResult {
  const { scheme, dailyScores, utsScore, semesterScore } = input;

  const validateScore = (val: unknown, label: string): number | null => {
    const num = normalizeRaporScore(val);
    if (num !== null) {
      if (num < 0 || num > 100) {
        throw new Error(`Nilai ${label} tidak valid (${val}). Nilai harus berada pada rentang 0–100.`);
      }
    }
    return num;
  };

  const normalizedDaily = Array.isArray(dailyScores)
    ? dailyScores.map((s, idx) => validateScore(s, `PH ${idx + 1}`))
    : [];
  const normUts = validateScore(utsScore, "UTS");
  const normSemester = validateScore(semesterScore, "Semesteran");

  // 1. Hitung Rata-Rata PH (dailyAverage) & kelengkapan PH
  // Aturan: minimal satu nilai PH (> 0) tersedia sehingga rata-ratanya dapat dihitung;
  // slot kosong/null/"" tidak dihitung sebagai 0 dalam rata-rata, sementara 0 mentah tetap dipertahankan.
  let dailyAverage: number | null = null;
  let dailyComplete = true;

  if (scheme.hasDaily && scheme.dailyCount > 0) {
    const validScores: number[] = [];
    let positiveCount = 0;
    const expectedCount = Math.min(10, Math.max(1, scheme.dailyCount));

    for (let i = 0; i < expectedCount; i++) {
      const s = normalizedDaily[i] ?? null;
      if (s !== null) {
        validScores.push(s);
        if (s > 0) {
          positiveCount++;
        }
      }
    }

    dailyComplete = positiveCount >= 1;

    if (validScores.length > 0) {
      const sum = validScores.reduce((acc, curr) => acc + curr, 0);
      const avg = sum / validScores.length;
      dailyAverage = Math.round(avg * 100) / 100;
    } else {
      dailyAverage = null;
    }
  } else {
    dailyAverage = null;
    dailyComplete = true;
  }

  // 2. Cek kelengkapan UTS (0 mentah tetap valid secara numerik, namun > 0 wajib untuk LENGKAP)
  let utsComplete = true;
  const isUtsFilled = normUts !== null;
  if (scheme.hasUts) {
    utsComplete = normUts !== null && normUts > 0;
  }

  // 3. Cek kelengkapan Semesteran
  let semesterComplete = true;
  const isSemesterFilled = normSemester !== null;
  if (scheme.hasSemester) {
    semesterComplete = normSemester !== null && normSemester > 0;
  }

  // Status kelengkapan keseluruhan
  const hasAtLeastOneActive = scheme.hasDaily || scheme.hasUts || scheme.hasSemester;
  const isComplete = hasAtLeastOneActive && dailyComplete && utsComplete && semesterComplete;

  // 4. Hitung Nilai Akhir (finalScore) hanya dari komponen aktif
  let finalScore: number | null = null;
  const hasDailyFilled = scheme.hasDaily && dailyAverage !== null;
  const hasActiveUtsFilled = scheme.hasUts && isUtsFilled;
  const hasActiveSemFilled = scheme.hasSemester && isSemesterFilled;

  if (!hasDailyFilled && !hasActiveUtsFilled && !hasActiveSemFilled) {
    finalScore = null;
  } else {
    const rawDailyW = Number(scheme.weights?.daily);
    const rawUtsW = Number(scheme.weights?.uts);
    const rawSemW = Number(scheme.weights?.semester);
    const wDaily = scheme.hasDaily && Number.isFinite(rawDailyW) ? rawDailyW : 0;
    const wUts = scheme.hasUts && Number.isFinite(rawUtsW) ? rawUtsW : 0;
    const wSem = scheme.hasSemester && Number.isFinite(rawSemW) ? rawSemW : 0;
    const totalActiveWeight = wDaily + wUts + wSem;

    if (totalActiveWeight <= 0) {
      finalScore = null;
    } else {
      const vDaily = hasDailyFilled ? (dailyAverage as number) : 0;
      const vUts = hasActiveUtsFilled ? (normUts as number) : 0;
      const vSem = hasActiveSemFilled ? (normSemester as number) : 0;

      const weightedSum =
        vDaily * (wDaily / totalActiveWeight) +
        vUts * (wUts / totalActiveWeight) +
        vSem * (wSem / totalActiveWeight);
      finalScore = Math.min(100, Math.max(0, Math.round(weightedSum)));
    }
  }

  return {
    dailyAverage,
    finalScore,
    isComplete
  };
}

export function hasRawUmumScoreComponents(assessment: Partial<ERaporAssessment> | null | undefined): boolean {
  if (!assessment) return false;
  if (normalizeRaporScore(assessment.utsScore) !== null) return true;
  if (normalizeRaporScore(assessment.sasScore) !== null) return true;
  if (Array.isArray(assessment.tpScores)) {
    return assessment.tpScores.some((t) => normalizeRaporScore(t?.score) !== null);
  }
  return false;
}

export function applyUmumSettingsToAssessment(
  assessment: ERaporAssessment,
  settings: ERaporSettingsConfig
): ERaporAssessment {
  if (!hasRawUmumScoreComponents(assessment)) {
    return assessment;
  }
  const calc = eRaporService.calculateAssessmentResult(
    assessment.tpScores || [],
    assessment.utsScore ?? null,
    assessment.sasScore ?? null,
    settings
  );
  return {
    ...assessment,
    tpAverage: calc.tpAverage,
    finalScore: calc.finalScore,
    status: calc.status
  };
}

export function hasRawPondokScoreComponents(assessment: Partial<ERaporPondokAssessment> | null | undefined): boolean {
  if (!assessment) return false;
  if (normalizeRaporScore(assessment.utsScore) !== null) return true;
  if (normalizeRaporScore(assessment.semesterScore) !== null) return true;
  if (Array.isArray(assessment.dailyScores)) {
    return assessment.dailyScores.some((s) => normalizeRaporScore(s) !== null);
  }
  return false;
}

export function applyPondokSchemeToAssessment(
  assessment: ERaporPondokAssessment,
  scheme: ERaporPondokScheme | null | undefined
): ERaporPondokAssessment {
  const effectiveScheme = scheme || assessment.schemeSnapshot || null;
  if (!effectiveScheme || !hasRawPondokScoreComponents(assessment)) {
    return {
      ...assessment,
      finalScore: assessment.finalScore ?? assessment.score ?? null,
      score: assessment.score ?? assessment.finalScore ?? null
    };
  }
  try {
    const calc = calculatePondokAssessmentResult({
      scheme: effectiveScheme,
      dailyScores: assessment.dailyScores || [],
      utsScore: assessment.utsScore ?? null,
      semesterScore: assessment.semesterScore ?? null
    });
    const hasKetercapaian = Boolean(assessment.ketercapaian && assessment.ketercapaian.trim().length > 0);
    return {
      ...assessment,
      dailyAverage: calc.dailyAverage,
      finalScore: calc.finalScore,
      score: calc.finalScore,
      status: calc.isComplete && hasKetercapaian ? "LENGKAP" : "BELUM_LENGKAP",
      schemeSnapshot: {
        hasDaily: Boolean(effectiveScheme.hasDaily),
        dailyCount: Number(effectiveScheme.dailyCount || 0),
        hasUts: Boolean(effectiveScheme.hasUts),
        hasSemester: Boolean(effectiveScheme.hasSemester),
        weights: {
          daily: Number(effectiveScheme.weights?.daily || 0),
          uts: Number(effectiveScheme.weights?.uts || 0),
          semester: Number(effectiveScheme.weights?.semester || 0)
        }
      }
    };
  } catch {
    return assessment;
  }
}

export function classifySubjectType(data: any): "UMUM" | "PONDOK" {
  if (!data) return "UMUM";
  const groupType = getSubjectGroupType(data);
  if (groupType === "KEPESANTRENAN") return "PONDOK";
  return "UMUM";
}
const COLLECTION_SETTINGS = "e_rapor_settings";

export const DEFAULT_RAPOR_SETTINGS: ERaporSettingsConfig = {
  tpWeight: 60,
  utsWeight: 20,
  sasWeight: 20,
  isOpen: true,
  legerConfig: {
    maxSemesters: 6,
    presetType: "6"
  },
  generalReport: {
    paperSize: "A4",
    orientation: "portrait"
  },
  pesantrenReport: {
    paperSize: "A4",
    orientation: "portrait"
  },
  generalReportDate: "",
  pesantrenReportDate: "",
  headmasterName: "H. Abdullah, M.Pd.",
  headmasterNipNiy: "",
  headmasterSignatureUrl: "",
  pimpinanPondokName: "",
  pimpinanPondokTitle: "Pimpinan Pondok",
  pimpinanPondokNipNiy: "",
  pimpinanPondokSignatureUrl: "",
  homeroomPrintSettings: {},
  generalReportHeader: {
    institutionName: "SMP ALKARIM RASYID",
    subTitle: "Sekolah Menengah Pertama Alkarim Rasyid Solok",
    address: "Jl. Alkarim Rasyid No. 1, Cibinong, Kabupaten Bogor, Jawa Barat 16911",
    phone: "(021) 1234567",
    email: "info@alkarimrasyid.sch.id",
    website: "www.alkarimrasyid.sch.id",
    logoUrl: "/logo.png"
  },
  pesantrenReportHeader: {
    institutionName: "PONDOK PESANTREN ALKARIM RASYID",
    subTitle: "Madrasah Diniyah & Pengasuhan Kepesantrenan",
    address: "Jl. Alkarim Rasyid No. 1, Cibinong, Kabupaten Bogor, Jawa Barat 16911",
    phone: "081234567890",
    email: "pesantren@alkarimrasyid.sch.id",
    website: "www.alkarimrasyid.sch.id",
    logoUrl: "/logo.png"
  }
};

export const eRaporService = {
  // ----------------------------------------------------
  // 1. SETTINGS MANAGEMENT
  // ----------------------------------------------------
  async getSettings(): Promise<ERaporSettingsConfig> {
    try {
      // Sync headmaster & pimpinan pondok info from school_settings/identity (SSOT)
      let ssotPrincipalName = "";
      let ssotPrincipalNip = "";
      let ssotSignatureUrl = "";
      let ssotPimpinanName = "";
      let ssotPimpinanTitle = "";
      let ssotPimpinanNip = "";
      let ssotPimpinanSig = "";
      try {
        const idenSnap = await getDoc(doc(db, "school_settings", "identity"));
        if (idenSnap.exists()) {
          const idData = idenSnap.data();
          ssotPrincipalName = idData.principalName || idData.headmasterName || "";
          ssotPrincipalNip = idData.principalNipNiy || "";
          ssotSignatureUrl = idData.principalSignatureUrl || idData.headmasterSignatureUrl || "";
          ssotPimpinanName = idData.pimpinanPondokName || "";
          ssotPimpinanTitle = idData.pimpinanPondokTitle || "";
          ssotPimpinanNip = idData.pimpinanPondokNipNiy || "";
          ssotPimpinanSig = idData.pimpinanPondokSignatureUrl || "";
        }
      } catch (e) {
        console.warn("Error reading school_settings/identity in getSettings:", e);
      }

      const docRef = doc(db, COLLECTION_SETTINGS, "config");
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        const data = snap.data();
        return {
          ...DEFAULT_RAPOR_SETTINGS,
          ...data,
          generalReport: {
            ...DEFAULT_RAPOR_SETTINGS.generalReport,
            ...(data.generalReport || {})
          },
          pesantrenReport: {
            ...DEFAULT_RAPOR_SETTINGS.pesantrenReport,
            ...(data.pesantrenReport || {}),
            paperSize: "A4"
          },
          generalReportHeader: {
            ...DEFAULT_RAPOR_SETTINGS.generalReportHeader,
            ...(data.generalReportHeader || {})
          },
          pesantrenReportHeader: {
            ...DEFAULT_RAPOR_SETTINGS.pesantrenReportHeader,
            ...(data.pesantrenReportHeader || {})
          },
          generalReportDate: typeof data.generalReportDate === "string" ? data.generalReportDate : "",
          pesantrenReportDate: typeof data.pesantrenReportDate === "string" ? data.pesantrenReportDate : "",
          headmasterName: data.headmasterName || ssotPrincipalName || DEFAULT_RAPOR_SETTINGS.headmasterName,
          headmasterNipNiy: data.headmasterNipNiy !== undefined ? String(data.headmasterNipNiy || "") : ssotPrincipalNip,
          headmasterSignatureUrl: data.headmasterSignatureUrl || ssotSignatureUrl || DEFAULT_RAPOR_SETTINGS.headmasterSignatureUrl,
          pimpinanPondokName: data.pimpinanPondokName ?? ssotPimpinanName ?? DEFAULT_RAPOR_SETTINGS.pimpinanPondokName,
          pimpinanPondokTitle: data.pimpinanPondokTitle || ssotPimpinanTitle || DEFAULT_RAPOR_SETTINGS.pimpinanPondokTitle,
          pimpinanPondokNipNiy: data.pimpinanPondokNipNiy ?? ssotPimpinanNip ?? DEFAULT_RAPOR_SETTINGS.pimpinanPondokNipNiy,
          pimpinanPondokSignatureUrl: data.pimpinanPondokSignatureUrl ?? ssotPimpinanSig ?? DEFAULT_RAPOR_SETTINGS.pimpinanPondokSignatureUrl,
          homeroomPrintSettings:
            data.homeroomPrintSettings && typeof data.homeroomPrintSettings === "object"
              ? data.homeroomPrintSettings
              : {},
          subjectOrderUmum: sanitizeSubjectOrderIds(data.subjectOrderUmum),
          subjectOrderPondok: sanitizeSubjectOrderIds(data.subjectOrderPondok)
        } as ERaporSettingsConfig;
      }
      return {
        ...DEFAULT_RAPOR_SETTINGS,
        generalReportDate: "",
        pesantrenReportDate: "",
        headmasterName: ssotPrincipalName || DEFAULT_RAPOR_SETTINGS.headmasterName,
        headmasterNipNiy: ssotPrincipalNip || "",
        headmasterSignatureUrl: ssotSignatureUrl || DEFAULT_RAPOR_SETTINGS.headmasterSignatureUrl,
        pimpinanPondokName: ssotPimpinanName || DEFAULT_RAPOR_SETTINGS.pimpinanPondokName,
        pimpinanPondokTitle: ssotPimpinanTitle || DEFAULT_RAPOR_SETTINGS.pimpinanPondokTitle,
        pimpinanPondokNipNiy: ssotPimpinanNip || DEFAULT_RAPOR_SETTINGS.pimpinanPondokNipNiy,
        pimpinanPondokSignatureUrl: ssotPimpinanSig || DEFAULT_RAPOR_SETTINGS.pimpinanPondokSignatureUrl,
        homeroomPrintSettings: {},
        subjectOrderUmum: [],
        subjectOrderPondok: []
      };
    } catch (error) {
      console.error("Error fetching e-Rapor settings:", error);
      throw new Error(
        formatFirestoreErrorMessage(
          error,
          "membaca konfigurasi bobot dan pengaturan e-Rapor"
        )
      );
    }
  },

  async saveSettings(config: Partial<ERaporSettingsConfig>, updatedBy: string = "Admin"): Promise<void> {
    const hasWeightUpdate =
      config.tpWeight !== undefined ||
      config.utsWeight !== undefined ||
      config.sasWeight !== undefined;

    let validatedPayload: Partial<ERaporSettingsConfig> = { ...config };
    if (config.subjectOrderUmum !== undefined) {
      validatedPayload.subjectOrderUmum = sanitizeSubjectOrderIds(config.subjectOrderUmum);
    }
    if (config.subjectOrderPondok !== undefined) {
      validatedPayload.subjectOrderPondok = sanitizeSubjectOrderIds(config.subjectOrderPondok);
    }
    if (hasWeightUpdate) {
      const existing = await this.getSettings();
      const validatedWeights = validateRaporWeights(
        config.tpWeight !== undefined ? config.tpWeight : existing.tpWeight,
        config.utsWeight !== undefined ? config.utsWeight : existing.utsWeight,
        config.sasWeight !== undefined ? config.sasWeight : existing.sasWeight
      );
      validatedPayload = {
        ...validatedPayload,
        ...validatedWeights
      };
    }

    const docRef = doc(db, COLLECTION_SETTINGS, "config");
    await setDoc(docRef, {
      ...validatedPayload,
      updatedAt: new Date().toISOString(),
      updatedBy
    }, { merge: true });

    // Sync SSOT signatory fields to school_settings/identity doc as well
    if (
      config.headmasterName !== undefined ||
      config.headmasterNipNiy !== undefined ||
      config.headmasterSignatureUrl !== undefined ||
      config.pimpinanPondokName !== undefined ||
      config.pimpinanPondokTitle !== undefined ||
      config.pimpinanPondokNipNiy !== undefined ||
      config.pimpinanPondokSignatureUrl !== undefined
    ) {
      try {
        const schoolIdenRef = doc(db, "school_settings", "identity");
        const updatePayload: Record<string, any> = {};
        if (config.headmasterName !== undefined) {
          updatePayload.principalName = config.headmasterName;
          updatePayload.headmasterName = config.headmasterName;
        }
        if (config.headmasterNipNiy !== undefined) {
          updatePayload.principalNipNiy = config.headmasterNipNiy;
        }
        if (config.headmasterSignatureUrl !== undefined) {
          updatePayload.principalSignatureUrl = config.headmasterSignatureUrl;
          updatePayload.headmasterSignatureUrl = config.headmasterSignatureUrl;
        }
        if (config.pimpinanPondokName !== undefined) {
          updatePayload.pimpinanPondokName = config.pimpinanPondokName;
        }
        if (config.pimpinanPondokTitle !== undefined) {
          updatePayload.pimpinanPondokTitle = config.pimpinanPondokTitle;
        }
        if (config.pimpinanPondokNipNiy !== undefined) {
          updatePayload.pimpinanPondokNipNiy = config.pimpinanPondokNipNiy;
        }
        if (config.pimpinanPondokSignatureUrl !== undefined) {
          updatePayload.pimpinanPondokSignatureUrl = config.pimpinanPondokSignatureUrl;
        }
        await setDoc(schoolIdenRef, updatePayload, { merge: true });
      } catch (err) {
        console.warn("Could not sync signatory info to school_settings/identity:", err);
      }
    }
  },

  async recalculateUmumAssessmentsForSettings(
    settings: ERaporSettingsConfig,
    updatedByName: string,
    updatedByUid: string
  ): Promise<{ totalChecked: number; updatedCount: number }> {
    validateRaporWeights(settings.tpWeight, settings.utsWeight, settings.sasWeight);

    const snap = await getDocs(collection(db, COLLECTION_ASSESSMENTS));
    const updates: { ref: ReturnType<typeof doc>; data: Partial<ERaporAssessment> }[] = [];
    const nowStr = new Date().toISOString();

    snap.forEach((docSnap) => {
      const data = { id: docSnap.id, ...docSnap.data() } as ERaporAssessment;
      if (!hasRawUmumScoreComponents(data)) return;

      const recalc = applyUmumSettingsToAssessment(data, settings);
      const changed =
        recalc.finalScore !== (data.finalScore ?? null) ||
        recalc.tpAverage !== (data.tpAverage ?? null) ||
        recalc.status !== data.status;

      if (changed) {
        updates.push({
          ref: docSnap.ref,
          data: {
            tpAverage: recalc.tpAverage,
            finalScore: recalc.finalScore,
            status: recalc.status,
            updatedAt: nowStr,
            updatedBy: updatedByName,
            updatedByUid
          }
        });
      }
    });

    const CHUNK_SIZE = 400;
    for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      const chunk = updates.slice(i, i + CHUNK_SIZE);
      chunk.forEach((item) => {
        batch.set(item.ref, item.data, { merge: true });
      });
      await batch.commit();
    }

    return {
      totalChecked: snap.size,
      updatedCount: updates.length
    };
  },

  // ----------------------------------------------------
  // 2. TP (TUJUAN PEMBELAJARAN) MANAGEMENT & SYNC
  // ----------------------------------------------------
  async getTps(academicYearId: string, semesterId: string, gradeLevel: string, subjectId: string): Promise<ERaporTp[]> {
    try {
      const colRef = collection(db, COLLECTION_TPS);
      const q = query(
        colRef,
        where("academicYearId", "==", academicYearId),
        where("semesterId", "==", semesterId),
        where("gradeLevel", "==", gradeLevel),
        where("subjectId", "==", subjectId)
      );
      const snap = await getDocs(q);
      const tps: ERaporTp[] = [];
      snap.forEach((d) => {
        tps.push({ id: d.id, ...d.data() } as ERaporTp);
      });
      return tps.sort((a, b) => a.order - b.order);
    } catch (error) {
      console.error("Error fetching e-Rapor TPs:", error);
      return [];
    }
  },

  async syncTpsFromProtaPromes(
    academicYearId: string,
    semesterId: string,
    gradeLevel: string,
    subjectId: string,
    subjectName: string,
    createdBy: string,
    classId?: string
  ): Promise<ERaporTp[]> {
    const existing = await this.getTps(academicYearId, semesterId, gradeLevel, subjectId);
    if (existing.length > 0) {
      return existing;
    }

    let candidateTitles: string[] = [];
    try {
      const promesRef = collection(db, "semester_programs");
      const q = query(
        promesRef,
        where("academicYearId", "==", academicYearId),
        where("semesterId", "==", semesterId),
        where("gradeLevel", "==", gradeLevel),
        where("subjectId", "==", subjectId)
      );
      const promesSnap = await getDocs(q);
      promesSnap.forEach((d) => {
        const data = d.data();
        if (data.materials && Array.isArray(data.materials)) {
          data.materials.forEach((m: any) => {
            if (m.tp && typeof m.tp === "string" && m.tp.trim() !== "") {
              candidateTitles.push(m.tp.trim());
            } else if (m.topic && typeof m.topic === "string" && m.topic.trim() !== "") {
              candidateTitles.push(`Memahami dan menguasai materi ${m.topic.trim()}`);
            }
          });
        }
      });
    } catch (e) {
      console.warn("Could not load TPs from semester_programs:", e);
    }

    candidateTitles = Array.from(new Set(candidateTitles));

    if (candidateTitles.length === 0) {
      candidateTitles = [
        `Memahami konsep dasar dan teori materi ${subjectName}`,
        `Menerapkan dan menganalisis modul latihan ${subjectName}`,
        `Melakukan evaluasi dan penyelesaian studi kasus ${subjectName}`,
        `Membuat karya/praktikum pemahaman ${subjectName}`
      ];
    }

    const created: ERaporTp[] = [];
    for (let i = 0; i < candidateTitles.length; i++) {
      const tpData: Omit<ERaporTp, "id"> = {
        academicYearId,
        semesterId,
        gradeLevel,
        subjectId,
        subjectName,
        code: `TP ${i + 1}`,
        title: candidateTitles[i],
        order: i + 1,
        createdAt: new Date().toISOString(),
        createdBy,
        updatedAt: new Date().toISOString(),
        ...(classId ? { classId } : {})
      };
      try {
        const docRef = await addDoc(collection(db, COLLECTION_TPS), tpData);
        created.push({ id: docRef.id, ...tpData });
      } catch (err) {
        console.warn(`Could not persist TP ${i + 1} to Firestore, using safe in-memory fallback:`, err);
        created.push({
          id: `ephemeral_tp_${gradeLevel}_${subjectId}_${i + 1}`,
          ...tpData
        });
      }
    }

    return created;
  },

  async saveTp(tp: Partial<ERaporTp>, createdBy: string): Promise<void> {
    if (tp.id && !tp.id.startsWith("ephemeral_")) {
      const docRef = doc(db, COLLECTION_TPS, tp.id);
      await updateDoc(docRef, {
        ...tp,
        updatedAt: new Date().toISOString()
      });
    } else {
      const { id, ...dataToSave } = tp;
      await addDoc(collection(db, COLLECTION_TPS), {
        ...dataToSave,
        createdAt: new Date().toISOString(),
        createdBy,
        updatedAt: new Date().toISOString()
      });
    }
  },

  async deleteTp(tpId: string): Promise<void> {
    const docRef = doc(db, COLLECTION_TPS, tpId);
    await setDoc(docRef, { active: false }, { merge: true });
  },

  // ----------------------------------------------------
  // 3. RAPOR UMUM ASSESSMENTS ENGINE
  // ----------------------------------------------------
  async getAssessmentsForClassSubject(
    academicYearId: string,
    semesterId: string,
    classId: string,
    subjectId: string,
    studentIds?: string[]
  ): Promise<ERaporAssessment[]> {
    if (!academicYearId || !semesterId || !classId || !subjectId) {
      throw new Error("Parameter Tahun Ajaran, Semester, Kelas, dan Mata Pelajaran wajib diisi.");
    }

    try {
      const uniqueStudentIds = Array.from(
        new Set((studentIds || []).filter((id): id is string => Boolean(id && id.trim() !== "")))
      );

      if (Array.isArray(studentIds) && uniqueStudentIds.length === 0) {
        return [];
      }

      if (uniqueStudentIds.length > 0) {
        const failedDocs: { studentId: string; docId: string; kind: string; error: unknown }[] = [];
        const snaps = await Promise.all(
          uniqueStudentIds.map(async (studentId) => {
            const docId = buildAssessmentDocId(
              academicYearId,
              semesterId,
              classId,
              subjectId,
              studentId
            );
            const rawDocId = `${academicYearId}_${semesterId}_${classId}_${subjectId}_${studentId}`;
            try {
              const primarySnap = await getDoc(doc(db, COLLECTION_ASSESSMENTS, docId));
              if (primarySnap.exists()) {
                return primarySnap;
              }
              if (rawDocId !== docId && !rawDocId.includes("/")) {
                const rawSnap = await getDoc(doc(db, COLLECTION_ASSESSMENTS, rawDocId));
                if (rawSnap.exists()) {
                  return rawSnap;
                }
              }
              return null;
            } catch (docErr) {
              const kind = classifyFirestoreError(docErr);
              failedDocs.push({ studentId, docId, kind, error: docErr });
              return null;
            }
          })
        );

        if (failedDocs.length > 0) {
          const priorityFail =
            failedDocs.find((f) => f.kind === "permission-denied") ||
            failedDocs.find((f) => f.kind === "failed-precondition") ||
            failedDocs[0];
          console.warn("[eRaporService] Failed reading Umum assessment docs:", {
            collection: COLLECTION_ASSESSMENTS,
            academicYearId,
            semesterId,
            classId,
            subjectId,
            failedCount: failedDocs.length,
            totalCount: uniqueStudentIds.length,
            sampleDocId: priorityFail.docId,
            errorKind: priorityFail.kind
          });
          if (priorityFail.kind === "permission-denied") {
            throw new Error(
              `Akses ditolak (Missing or insufficient permissions) saat memuat ${failedDocs.length}/${uniqueStudentIds.length} dokumen nilai mata pelajaran. Pastikan akun Anda terdaftar sebagai guru pengampu aktif pada penugasan guru (active_teacher_assignments) dan aturan keamanan Firestore (firestore.rules) sudah dipublikasikan.`
            );
          }
          throw new Error(
            formatFirestoreErrorMessage(
              priorityFail.error,
              `memuat daftar nilai mata pelajaran (${failedDocs.length}/${uniqueStudentIds.length} siswa gagal dibaca)`
            )
          );
        }

        const results: ERaporAssessment[] = [];
        snaps.forEach((snap) => {
          if (snap && snap.exists()) {
            results.push({ id: snap.id, ...snap.data() } as ERaporAssessment);
          }
        });
        return results;
      }

      const colRef = collection(db, COLLECTION_ASSESSMENTS);
      const q = query(
        colRef,
        where("academicYearId", "==", academicYearId),
        where("semesterId", "==", semesterId),
        where("classId", "==", classId),
        where("subjectId", "==", subjectId)
      );
      const snap = await getDocs(q);
      const results: ERaporAssessment[] = [];
      snap.forEach((d) => {
        results.push({ id: d.id, ...d.data() } as ERaporAssessment);
      });
      return results;
    } catch (error: any) {
      if (isPermissionDeniedError(error)) {
        if (!(error instanceof Error && error.message.includes("Akses ditolak"))) {
          console.warn("[eRaporService] Permission denied fetching Umum assessments:", {
            collection: COLLECTION_ASSESSMENTS,
            academicYearId,
            semesterId,
            classId,
            subjectId
          });
        }
        throw new Error(
          error instanceof Error && error.message.includes("Akses ditolak")
            ? error.message
            : "Akses ditolak (Missing or insufficient permissions) saat memuat daftar nilai mata pelajaran. Pastikan akun Anda terdaftar sebagai guru pengampu aktif pada penugasan guru (active_teacher_assignments) dan aturan keamanan Firestore (firestore.rules) sudah dipublikasikan."
        );
      }
      console.error("Error fetching assessments for class & subject:", error);
      throw new Error(
        formatFirestoreErrorMessage(error, "memuat daftar nilai mata pelajaran")
      );
    }
  },

  autoGenerateDescription(
    tpScores: ERaporAssessmentTpItem[],
    subjectName: string,
    finalScore: number | null,
    kkm?: number | string | null,
    subjectId?: string | null
  ): string {
    return generateCompetencyDescription({
      tpScores,
      subjectName,
      subjectId,
      finalScore,
      kkm
    });
  },

  calculateAssessmentResult(
    tpScores: ERaporAssessmentTpItem[],
    utsScore: number | null,
    sasScore: number | null,
    settings: ERaporSettingsConfig
  ): { tpAverage: number | null; finalScore: number | null; status: "BELUM_LENGKAP" | "LENGKAP" } {
    const numericTpScores = (tpScores || [])
      .map((t) => normalizeRaporScore(t?.score))
      .filter((s): s is number => s !== null);

    let tpAverage: number | null = null;
    if (numericTpScores.length > 0) {
      const sum = numericTpScores.reduce((acc, curr) => acc + curr, 0);
      tpAverage = Math.round(sum / numericTpScores.length);
    }

    const isTpComplete = numericTpScores.some((s) => s > 0);
    const normUts = normalizeRaporScore(utsScore);
    const normSas = normalizeRaporScore(sasScore);
    const isUtsFilled = normUts !== null;
    const isSasFilled = normSas !== null;
    const isUtsComplete = normUts !== null && normUts > 0;
    const isSasComplete = normSas !== null && normSas > 0;

    let finalScore: number | null = null;
    if (tpAverage !== null || isUtsFilled || isSasFilled) {
      const rawTP = Number(settings?.tpWeight);
      const rawUTS = Number(settings?.utsWeight);
      const rawSAS = Number(settings?.sasWeight);
      const weightTP = Number.isFinite(rawTP) ? rawTP : 60;
      const weightUTS = Number.isFinite(rawUTS) ? rawUTS : 20;
      const weightSAS = Number.isFinite(rawSAS) ? rawSAS : 20;
      const totalWeight = weightTP + weightUTS + weightSAS;

      if (totalWeight > 0) {
        const valTP = tpAverage ?? 0;
        const valUTS = isUtsFilled ? (normUts as number) : 0;
        const valSAS = isSasFilled ? (normSas as number) : 0;

        const factorTP = weightTP / totalWeight;
        const factorUTS = weightUTS / totalWeight;
        const factorSAS = weightSAS / totalWeight;

        const rawFinal = valTP * factorTP + valUTS * factorUTS + valSAS * factorSAS;
        finalScore = Math.min(100, Math.max(0, Math.round(rawFinal)));
      }
    }

    const status = (isTpComplete && isUtsComplete && isSasComplete) ? "LENGKAP" : "BELUM_LENGKAP";

    return { tpAverage, finalScore, status };
  },

  async saveBatchAssessments(
    assessments: Partial<ERaporAssessment>[],
    currentUserId: string,
    currentUserName: string,
    settings: ERaporSettingsConfig,
    actorMeta?: { actorUid?: string; actorRole?: string; isHomeroomInput?: boolean }
  ): Promise<void> {
    if (!assessments || assessments.length === 0) return;

    // Defense-in-depth: Check if class is verified or locked
    const first = assessments[0];
    if (first.academicYearId && first.semesterId && first.classId) {
      const verif = await this.getClassVerification(first.academicYearId, first.semesterId, first.classId);
      if (verif && (verif.status === "LOCKED" || verif.status === "TERVERIFIKASI")) {
        throw new Error("Rapor kelas ini telah dikunci/diverifikasi oleh Wali Kelas. Perubahan nilai tidak diizinkan.");
      }
    }

    // Resolve subject name & KKM metadata once per unique subjectId so descriptions never leak subjectId
    const subjectMetaCache = new Map<string, { name: string; kkm?: number }>();
    const uniqueSubjectIds = Array.from(
      new Set(assessments.map((a) => a.subjectId).filter((id): id is string => Boolean(id)))
    );
    await Promise.all(
      uniqueSubjectIds.map(async (subjId) => {
        try {
          const sSnap = await getDoc(doc(db, "subjects", subjId));
          if (sSnap.exists()) {
            const sData = sSnap.data() as Subject;
            subjectMetaCache.set(subjId, {
              name: sData?.name || "",
              kkm: sData?.kkm
            });
          }
        } catch {
          // Graceful fallback if master subject lookup is unavailable
        }
      })
    );

    const batch = writeBatch(db);
    const nowStr = new Date().toISOString();
    const actorUid = actorMeta?.actorUid || currentUserId;
    const isPrivilegedActor = isPrivilegedRaporRoleName(actorMeta?.actorRole);

    for (const item of assessments) {
      if (!item.academicYearId || !item.semesterId || !item.classId || !item.subjectId || !item.studentId) {
        continue;
      }

      const docId =
        item.id && !item.id.includes("/")
          ? item.id
          : buildAssessmentDocId(
              item.academicYearId,
              item.semesterId,
              item.classId,
              item.subjectId,
              item.studentId
            );
      const docRef = doc(db, COLLECTION_ASSESSMENTS, docId);

      const tpScores: ERaporAssessmentTpItem[] = (item.tpScores || []).map((t) => ({
        tpId: t.tpId,
        tpCode: t.tpCode,
        tpTitle: t.tpTitle || "",
        score: (t.score !== null && t.score !== undefined && !isNaN(t.score)) ? Math.min(100, Math.max(0, Number(t.score))) : null
      }));

      const utsScore = (item.utsScore !== null && item.utsScore !== undefined && !isNaN(item.utsScore))
        ? Math.min(100, Math.max(0, Number(item.utsScore)))
        : null;

      const sasScore = (item.sasScore !== null && item.sasScore !== undefined && !isNaN(item.sasScore))
        ? Math.min(100, Math.max(0, Number(item.sasScore)))
        : null;

      const { tpAverage, finalScore, status } = this.calculateAssessmentResult(tpScores, utsScore, sasScore, settings);

      const cachedMeta = subjectMetaCache.get(item.subjectId);
      const resolvedSubjectName = sanitizeSubjectDisplayName(
        cachedMeta?.name || item.subjectName,
        item.subjectId
      );
      const resolvedDescription = resolveReportCompetencyDescription({
        storedDescription: item.description,
        tpScores,
        subjectName: resolvedSubjectName,
        subjectId: item.subjectId,
        finalScore,
        kkm: cachedMeta?.kkm
      });

      const rawItemTeacherId =
        typeof item.teacherId === "string"
          ? item.teacherId.trim() === "Belum Ditentukan"
            ? ""
            : item.teacherId.trim()
          : undefined;
      const resolvedTeacherId =
        rawItemTeacherId !== undefined
          ? rawItemTeacherId
          : isPrivilegedActor || Boolean(actorMeta?.isHomeroomInput)
          ? ""
          : currentUserId;

      const payload: ERaporAssessment = {
        academicYearId: item.academicYearId,
        semesterId: item.semesterId,
        classId: item.classId,
        subjectId: item.subjectId,
        studentId: item.studentId,
        studentName: item.studentName || "",
        studentNis: item.studentNis || "",
        teacherId: resolvedTeacherId,
        tpScores,
        utsScore,
        sasScore,
        tpAverage,
        finalScore,
        status,
        description: resolvedDescription,
        updatedAt: nowStr,
        updatedBy: currentUserName,
        updatedByUid: actorUid
      };

      if (actorMeta?.actorRole) {
        payload.updatedByRole = actorMeta.actorRole;
      }

      if (!item.id) {
        payload.createdAt = item.createdAt || nowStr;
        payload.createdBy = item.createdBy || currentUserName;
        payload.createdByUid = item.createdByUid || actorUid;
      } else {
        if (item.createdAt) payload.createdAt = item.createdAt;
        if (item.createdBy) payload.createdBy = item.createdBy;
        if (item.createdByUid) payload.createdByUid = item.createdByUid;
      }

      batch.set(docRef, payload, { merge: true });
    }

    try {
      await batch.commit();
    } catch (error: any) {
      console.error("Error saving Umum assessments:", error);
      if (isPermissionDeniedError(error)) {
        throw new Error(
          "Akses ditolak (Missing or insufficient permissions) saat menyimpan nilai mata pelajaran. Pastikan akun Anda ditugaskan sebagai guru pengampu aktif pada kelas dan periode ini atau Wali Kelas aktif pada kelas tersebut serta rapor belum dikunci."
        );
      }
      throw error instanceof Error ? error : new Error("Gagal menyimpan nilai mata pelajaran.");
    }
  },

  // ----------------------------------------------------
  // 4. RAPOR PONDOK ASSESSMENTS ENGINE
  // ----------------------------------------------------
  async getPondokScheme(
    academicYearId: string,
    semesterId: string,
    classId: string,
    subjectId: string
  ): Promise<ERaporPondokScheme | null> {
    if (!academicYearId || !semesterId || !classId || !subjectId) {
      throw new Error("Parameter Tahun Ajaran, Semester, Kelas, dan Mata Pelajaran wajib diisi.");
    }

    const docId = buildPondokSchemeDocId(academicYearId, semesterId, classId, subjectId);
    const legacyDocId = `${academicYearId}_${semesterId}_${classId}_${subjectId}`.replace(/[\/\s]+/g, "_");

    try {
      const docRef = doc(db, COLLECTION_PONDOK_SCHEMES, docId);
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        return { id: snap.id, ...snap.data() } as ERaporPondokScheme;
      }

      if (legacyDocId !== docId && !legacyDocId.includes("/")) {
        const legacyRef = doc(db, COLLECTION_PONDOK_SCHEMES, legacyDocId);
        const legacySnap = await getDoc(legacyRef);
        if (legacySnap.exists()) {
          return { id: legacySnap.id, ...legacySnap.data() } as ERaporPondokScheme;
        }
      }

      return null;
    } catch (error: any) {
      console.error("Error fetching Pondok scheme:", error);
      if (isPermissionDeniedError(error)) {
        throw new Error(
          "Akses ditolak (Missing or insufficient permissions) saat membaca skema penilaian Pondok. Pastikan akun Anda terdaftar sebagai guru pengampu aktif untuk mata pelajaran dan kelas ini."
        );
      }
      throw new Error(
        formatFirestoreErrorMessage(error, "membaca skema penilaian Pondok")
      );
    }
  },

  async savePondokScheme(
    schemeData: Omit<ERaporPondokScheme, "id" | "createdAt" | "updatedAt"> & { id?: string },
    _currentUserId: string = "system",
    currentUserName: string = "Guru",
    actorMeta?: { actorUid?: string; actorRole?: string; isHomeroomInput?: boolean }
  ): Promise<ERaporPondokScheme> {
    validatePondokScheme(schemeData);

    // Defense-in-depth: Check if class is verified or locked
    const verif = await this.getClassVerification(
      schemeData.academicYearId,
      schemeData.semesterId,
      schemeData.classId
    );
    if (verif && (verif.status === "LOCKED" || verif.status === "TERVERIFIKASI")) {
      throw new Error("Rapor kelas ini telah dikunci/diverifikasi oleh Wali Kelas. Perubahan skema tidak diizinkan.");
    }

    const docId = buildPondokSchemeDocId(
      schemeData.academicYearId,
      schemeData.semesterId,
      schemeData.classId,
      schemeData.subjectId
    );
    const legacyDocId = `${schemeData.academicYearId}_${schemeData.semesterId}_${schemeData.classId}_${schemeData.subjectId}`.replace(/[\/\s]+/g, "_");
    const docRef = doc(db, COLLECTION_PONDOK_SCHEMES, docId);

    let existingData: Record<string, any> | null = null;
    try {
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists()) {
        existingData = existingSnap.data();
      } else if (legacyDocId !== docId && !legacyDocId.includes("/")) {
        const legacySnap = await getDoc(doc(db, COLLECTION_PONDOK_SCHEMES, legacyDocId));
        if (legacySnap.exists()) {
          existingData = legacySnap.data();
        }
      }
    } catch (error: any) {
      console.error("Error checking existing Pondok scheme before save:", error);
      if (isPermissionDeniedError(error)) {
        throw new Error(
          "Akses ditolak (Missing or insufficient permissions): Anda tidak memiliki izin untuk mengakses atau mengubah skema penilaian Pondok ini."
        );
      }
      throw new Error(
        formatFirestoreErrorMessage(error, "memeriksa skema penilaian Pondok yang ada")
      );
    }

    const nowStr = new Date().toISOString();
    const actorUid = actorMeta?.actorUid || _currentUserId;
    const createdAt = existingData?.createdAt || nowStr;
    const createdBy = existingData?.createdBy || currentUserName;
    const createdByUid = existingData?.createdByUid || actorUid;

    const payload: ERaporPondokScheme & { updatedByRole?: string } = {
      id: docId,
      academicYearId: schemeData.academicYearId,
      semesterId: schemeData.semesterId,
      classId: schemeData.classId,
      subjectId: schemeData.subjectId,
      teacherId: schemeData.teacherId,
      hasDaily: Boolean(schemeData.hasDaily),
      dailyCount: schemeData.hasDaily ? Number(schemeData.dailyCount) : 0,
      dailyLabels: schemeData.dailyLabels || (schemeData.hasDaily ? Array.from({ length: Number(schemeData.dailyCount) }, (_, i) => `PH ${i + 1}`) : []),
      hasUts: Boolean(schemeData.hasUts),
      hasSemester: Boolean(schemeData.hasSemester),
      weights: {
        daily: schemeData.hasDaily ? Number(schemeData.weights?.daily || 0) : 0,
        uts: schemeData.hasUts ? Number(schemeData.weights?.uts || 0) : 0,
        semester: schemeData.hasSemester ? Number(schemeData.weights?.semester || 0) : 0,
      },
      createdAt,
      updatedAt: nowStr,
      createdBy,
      createdByUid,
      updatedBy: currentUserName,
      updatedByUid: actorUid,
      ...(actorMeta?.actorRole ? { updatedByRole: actorMeta.actorRole } : {})
    };

    try {
      await setDoc(docRef, payload, { merge: true });
      return payload;
    } catch (error: any) {
      console.error("Error saving Pondok scheme:", error);
      if (isPermissionDeniedError(error)) {
        throw new Error(
          "Akses ditolak (Missing or insufficient permissions) saat menyimpan skema penilaian Pondok. Pastikan Anda ditugaskan sebagai guru pengampu aktif pada periode berjalan dan rapor kelas belum dikunci."
        );
      }
      throw new Error(
        formatFirestoreErrorMessage(error, "menyimpan skema penilaian Pondok")
      );
    }
  },

  async getPondokAssessmentsForClassSubject(
    academicYearId: string,
    semesterId: string,
    classId: string,
    subjectId: string,
    studentIds?: string[]
  ): Promise<ERaporPondokAssessment[]> {
    if (!academicYearId || !semesterId || !classId || !subjectId) {
      throw new Error("Parameter Tahun Ajaran, Semester, Kelas, dan Mata Pelajaran wajib diisi.");
    }

    try {
      const uniqueStudentIds = Array.from(
        new Set((studentIds || []).filter((id): id is string => Boolean(id && id.trim() !== "")))
      );

      if (Array.isArray(studentIds) && uniqueStudentIds.length === 0) {
        return [];
      }

      if (uniqueStudentIds.length > 0) {
        const failedDocs: { studentId: string; docId: string; kind: string; error: unknown }[] = [];
        const snaps = await Promise.all(
          uniqueStudentIds.map(async (studentId) => {
            const docId = buildPondokAssessmentDocId(
              academicYearId,
              semesterId,
              classId,
              subjectId,
              studentId
            );
            const rawDocId = `${academicYearId}_${semesterId}_${classId}_${subjectId}_${studentId}`;
            try {
              const primarySnap = await getDoc(doc(db, COLLECTION_PONDOK_ASSESSMENTS, docId));
              if (primarySnap.exists()) {
                return primarySnap;
              }
              if (rawDocId !== docId && !rawDocId.includes("/")) {
                const rawSnap = await getDoc(doc(db, COLLECTION_PONDOK_ASSESSMENTS, rawDocId));
                if (rawSnap.exists()) {
                  return rawSnap;
                }
              }
              return null;
            } catch (docErr) {
              const kind = classifyFirestoreError(docErr);
              failedDocs.push({ studentId, docId, kind, error: docErr });
              return null;
            }
          })
        );

        if (failedDocs.length > 0) {
          const priorityFail =
            failedDocs.find((f) => f.kind === "permission-denied") ||
            failedDocs.find((f) => f.kind === "failed-precondition") ||
            failedDocs[0];
          console.warn("[eRaporService] Failed reading Pondok assessment docs:", {
            collection: COLLECTION_PONDOK_ASSESSMENTS,
            academicYearId,
            semesterId,
            classId,
            subjectId,
            failedCount: failedDocs.length,
            totalCount: uniqueStudentIds.length,
            sampleDocId: priorityFail.docId,
            errorKind: priorityFail.kind
          });
          if (priorityFail.kind === "permission-denied") {
            throw new Error(
              `Akses ditolak (Missing or insufficient permissions) saat memuat ${failedDocs.length}/${uniqueStudentIds.length} dokumen nilai Pondok. Pastikan akun Anda terdaftar sebagai guru pengampu aktif pada penugasan guru (active_teacher_assignments) dan aturan keamanan Firestore (firestore.rules) sudah dipublikasikan.`
            );
          }
          throw new Error(
            formatFirestoreErrorMessage(
              priorityFail.error,
              `memuat daftar nilai Pondok (${failedDocs.length}/${uniqueStudentIds.length} santri gagal dibaca)`
            )
          );
        }

        const results: ERaporPondokAssessment[] = [];
        snaps.forEach((snap) => {
          if (snap && snap.exists()) {
            results.push({ id: snap.id, ...snap.data() } as ERaporPondokAssessment);
          }
        });
        return results;
      }

      const colRef = collection(db, COLLECTION_PONDOK_ASSESSMENTS);
      const q = query(
        colRef,
        where("academicYearId", "==", academicYearId),
        where("semesterId", "==", semesterId),
        where("classId", "==", classId),
        where("subjectId", "==", subjectId)
      );
      const snap = await getDocs(q);
      const results: ERaporPondokAssessment[] = [];
      snap.forEach((d) => {
        results.push({ id: d.id, ...d.data() } as ERaporPondokAssessment);
      });
      return results;
    } catch (error: any) {
      if (isPermissionDeniedError(error)) {
        if (!(error instanceof Error && error.message.includes("Akses ditolak"))) {
          console.warn("[eRaporService] Permission denied fetching Pondok assessments:", {
            collection: COLLECTION_PONDOK_ASSESSMENTS,
            academicYearId,
            semesterId,
            classId,
            subjectId
          });
        }
        throw new Error(
          error instanceof Error && error.message.includes("Akses ditolak")
            ? error.message
            : "Akses ditolak (Missing or insufficient permissions) saat memuat daftar nilai Pondok. Pastikan akun Anda terdaftar sebagai guru pengampu aktif pada penugasan guru (active_teacher_assignments) dan aturan keamanan Firestore (firestore.rules) sudah dipublikasikan."
        );
      }
      console.error("Error fetching Pondok assessments:", error);
      throw new Error(
        formatFirestoreErrorMessage(error, "memuat daftar nilai Pondok")
      );
    }
  },

  async saveBatchPondokAssessments(
    assessments: Partial<ERaporPondokAssessment>[],
    currentUserId: string,
    currentUserName: string,
    actorMeta?: { actorUid?: string; actorRole?: string; isHomeroomInput?: boolean }
  ): Promise<void> {
    if (!assessments || assessments.length === 0) return;

    // Defense-in-depth: Check if class is verified or locked
    const first = assessments[0];
    if (first.academicYearId && first.semesterId && first.classId) {
      const verif = await this.getClassVerification(first.academicYearId, first.semesterId, first.classId);
      if (verif && (verif.status === "LOCKED" || verif.status === "TERVERIFIKASI")) {
        throw new Error("Rapor kelas ini telah dikunci/diverifikasi oleh Wali Kelas. Perubahan nilai tidak diizinkan.");
      }
    }

    const batch = writeBatch(db);
    const nowStr = new Date().toISOString();
    const actorUid = actorMeta?.actorUid || currentUserId;
    const isPrivilegedActor = isPrivilegedRaporRoleName(actorMeta?.actorRole);

    for (const item of assessments) {
      if (!item.academicYearId || !item.semesterId || !item.classId || !item.subjectId || !item.studentId) {
        continue;
      }

      const docId =
        item.id && !item.id.includes("/")
          ? item.id
          : buildPondokAssessmentDocId(
              item.academicYearId,
              item.semesterId,
              item.classId,
              item.subjectId,
              item.studentId
            );
      const docRef = doc(db, COLLECTION_PONDOK_ASSESSMENTS, docId);

      const normalizedDailyScores = Array.isArray(item.dailyScores)
        ? item.dailyScores.map((v) => {
            const num = normalizeRaporScore(v);
            return num !== null ? Math.min(100, Math.max(0, num)) : null;
          })
        : undefined;
      const normalizedUts =
        item.utsScore !== undefined
          ? (() => {
              const num = normalizeRaporScore(item.utsScore);
              return num !== null ? Math.min(100, Math.max(0, num)) : null;
            })()
          : undefined;
      const normalizedSem =
        item.semesterScore !== undefined
          ? (() => {
              const num = normalizeRaporScore(item.semesterScore);
              return num !== null ? Math.min(100, Math.max(0, num)) : null;
            })()
          : undefined;

      const hasKetercapaian = Boolean(item.ketercapaian && item.ketercapaian.trim().length > 0);
      let resolvedDailyAverage = item.dailyAverage;
      let scoreNum: number | null = null;
      let resolvedStatus: "LENGKAP" | "BELUM_LENGKAP" = "BELUM_LENGKAP";

      const effectiveScheme = item.schemeSnapshot;
      if (
        effectiveScheme &&
        (effectiveScheme.hasDaily || effectiveScheme.hasUts || effectiveScheme.hasSemester)
      ) {
        const calc = calculatePondokAssessmentResult({
          scheme: effectiveScheme,
          dailyScores: normalizedDailyScores || [],
          utsScore: normalizedUts ?? null,
          semesterScore: normalizedSem ?? null
        });
        resolvedDailyAverage = calc.dailyAverage;
        scoreNum = calc.finalScore;
        resolvedStatus = calc.isComplete && hasKetercapaian ? "LENGKAP" : "BELUM_LENGKAP";
      } else {
        const rawScore = normalizeRaporScore(item.finalScore ?? item.score);
        scoreNum = rawScore !== null ? Math.min(100, Math.max(0, rawScore)) : null;
        resolvedStatus = scoreNum !== null && scoreNum > 0 && hasKetercapaian ? "LENGKAP" : "BELUM_LENGKAP";
      }

      const rawItemTeacherId =
        typeof item.teacherId === "string"
          ? item.teacherId.trim() === "Belum Ditentukan"
            ? ""
            : item.teacherId.trim()
          : undefined;
      const resolvedTeacherId =
        rawItemTeacherId !== undefined
          ? rawItemTeacherId
          : isPrivilegedActor || Boolean(actorMeta?.isHomeroomInput)
          ? ""
          : currentUserId;

      const payload: ERaporPondokAssessment = {
        academicYearId: item.academicYearId,
        semesterId: item.semesterId,
        classId: item.classId,
        subjectId: item.subjectId,
        subjectName: item.subjectName || "",
        studentId: item.studentId,
        studentName: item.studentName || "",
        studentNis: item.studentNis || "",
        teacherId: resolvedTeacherId,
        score: scoreNum,
        finalScore: scoreNum,
        ketercapaian: item.ketercapaian || "",
        notes: item.notes || "",
        status: resolvedStatus,
        updatedAt: nowStr,
        updatedBy: currentUserName,
        updatedByUid: actorUid
      };

      if (actorMeta?.actorRole) {
        payload.updatedByRole = actorMeta.actorRole;
      }

      if (!item.id) {
        payload.createdAt = item.createdAt || nowStr;
        payload.createdBy = item.createdBy || currentUserName;
        payload.createdByUid = item.createdByUid || actorUid;
      } else {
        if (item.createdAt) payload.createdAt = item.createdAt;
        if (item.createdBy) payload.createdBy = item.createdBy;
        if (item.createdByUid) payload.createdByUid = item.createdByUid;
      }

      if (normalizedDailyScores !== undefined) payload.dailyScores = normalizedDailyScores;
      if (resolvedDailyAverage !== undefined) payload.dailyAverage = resolvedDailyAverage;
      if (normalizedUts !== undefined) payload.utsScore = normalizedUts;
      if (normalizedSem !== undefined) payload.semesterScore = normalizedSem;
      if (item.schemeSnapshot !== undefined) payload.schemeSnapshot = item.schemeSnapshot;

      batch.set(docRef, payload, { merge: true });
    }

    try {
      await batch.commit();
    } catch (error: any) {
      console.error("Error saving Pondok assessments:", error);
      if (isPermissionDeniedError(error)) {
        throw new Error(
          "Akses ditolak (Missing or insufficient permissions) saat menyimpan nilai Pondok. Pastikan akun Anda ditugaskan sebagai guru pengampu aktif pada kelas dan periode ini atau Wali Kelas aktif pada kelas tersebut serta rapor belum dikunci."
        );
      }
      throw error instanceof Error ? error : new Error("Gagal menyimpan nilai Pondok.");
    }
  },

  // ----------------------------------------------------
  // 5. RAPOR EKSTRAKURIKULER ASSESSMENTS ENGINE
  // ----------------------------------------------------
  async getExtracurricularAssessments(
    academicYearId: string,
    semesterId: string,
    extracurricularId: string,
    classId?: string
  ): Promise<ERaporExtracurricularAssessment[]> {
    try {
      const colRef = collection(db, COLLECTION_EXTRACURRICULAR_ASSESSMENTS);
      let q = query(
        colRef,
        where("academicYearId", "==", academicYearId),
        where("semesterId", "==", semesterId),
        where("extracurricularId", "==", extracurricularId)
      );
      if (classId) {
        q = query(
          colRef,
          where("academicYearId", "==", academicYearId),
          where("semesterId", "==", semesterId),
          where("extracurricularId", "==", extracurricularId),
          where("classId", "==", classId)
        );
      }
      const snap = await getDocs(q);
      const results: ERaporExtracurricularAssessment[] = [];
      snap.forEach((d) => {
        const data = d.data() as ERaporExtracurricularAssessment;
        if (data.isParticipating === false) return;
        results.push({ id: d.id, ...data });
      });
      return results;
    } catch (error) {
      console.error("Error fetching extracurricular assessments:", error);
      if (isPermissionDeniedError(error)) {
        throw new Error(
          "Missing or insufficient permissions: Anda tidak memiliki hak akses untuk membaca data ekstrakurikuler ini."
        );
      }
      throw error instanceof Error ? error : new Error("Gagal mengambil data ekstrakurikuler.");
    }
  },

  async saveBatchExtracurricularAssessments(
    assessments: Partial<ERaporExtracurricularAssessment>[],
    currentUserId: string,
    currentUserName: string
  ): Promise<void> {
    const batch = writeBatch(db);
    const nowStr = new Date().toISOString();

    for (const item of assessments) {
      if (!item.academicYearId || !item.semesterId || !item.extracurricularId || !item.studentId) {
        continue;
      }

      const docId = buildExtracurricularAssessmentDocId(
        item.academicYearId,
        item.semesterId,
        item.extracurricularId,
        item.studentId
      );
      const docRef = doc(db, COLLECTION_EXTRACURRICULAR_ASSESSMENTS, docId);

      const trimmedGrade = typeof item.grade === "string" ? item.grade.trim() : "";
      const isComplete =
        isValidExtracurricularLetterGrade(trimmedGrade) ||
        Boolean(item.progress && item.progress.trim().length > 0);

      const payload: ERaporExtracurricularAssessment = {
        academicYearId: item.academicYearId,
        semesterId: item.semesterId,
        classId: item.classId || "",
        className: item.className || "",
        extracurricularId: item.extracurricularId,
        extracurricularName: item.extracurricularName || "",
        pembinaId: item.pembinaId || currentUserId,
        pembinaName: item.pembinaName || currentUserName,
        penanggungJawabUid: item.penanggungJawabUid || currentUserId,
        studentId: item.studentId,
        studentName: item.studentName || "",
        studentNis: item.studentNis || "",
        isParticipating: item.isParticipating !== undefined ? item.isParticipating : true,
        participationStatus: item.participationStatus || "Aktif",
        progress: (item.progress || "").trim(),
        notes: (item.notes || "").trim(),
        grade: trimmedGrade,
        status: isComplete ? "LENGKAP" : "BELUM_LENGKAP",
        validationStatus: item.validationStatus || "DRAFT",
        createdAt: item.createdAt || nowStr,
        createdBy: item.createdBy || currentUserName,
        createdByUid: item.createdByUid || currentUserId,
        updatedAt: nowStr,
        updatedBy: currentUserName,
        updatedByUid: currentUserId
      };

      batch.set(docRef, payload, { merge: true });
    }

    await batch.commit();
  },

  // ----------------------------------------------------
  // 6. HOMEROOM VERIFICATION & LOCKING
  // ----------------------------------------------------
  async getClassVerification(academicYearId: string, semesterId: string, classId: string): Promise<ERaporClassVerification | null> {
    try {
      const docId = buildClassVerificationDocId(academicYearId, semesterId, classId);
      const docRef = doc(db, COLLECTION_VERIFICATIONS, docId);
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        return { id: snap.id, ...snap.data() } as ERaporClassVerification;
      }
      const legacyId = `${academicYearId}_${semesterId}_${classId}`;
      if (legacyId !== docId && !legacyId.includes("/")) {
        const legacySnap = await getDoc(doc(db, COLLECTION_VERIFICATIONS, legacyId));
        if (legacySnap.exists()) {
          return { id: legacySnap.id, ...legacySnap.data() } as ERaporClassVerification;
        }
      }
      return null;
    } catch (e) {
      console.error("Error fetching class verification:", e);
      throw new Error(
        formatFirestoreErrorMessage(e, "memeriksa status verifikasi/kunci rapor kelas")
      );
    }
  },

  async verifyAndLockClass(
    academicYearId: string,
    semesterId: string,
    classId: string,
    className: string,
    homeroomTeacherId: string,
    homeroomTeacherName: string,
    targetStatus: "TERVERIFIKASI" | "LOCKED",
    notes: string,
    isCheckOnly: boolean = false
  ): Promise<{ success: boolean; message: string; uncompletedBreakdown?: string[] }> {
    const schedulesRef = collection(db, "schedules");
    const schedQuery = query(
      schedulesRef,
      where("academicYearId", "==", academicYearId),
      where("semesterId", "==", semesterId),
      where("classId", "==", classId)
    );
    const schedSnap = await getDocs(schedQuery);

    const subjectMap = new Map<string, { name: string; type: "UMUM" | "PONDOK" }>();
    
    // Fetch all subjects to check type
    const subjSnap = await getDocs(collection(db, "subjects"));
    const subjectMasterMap = new Map<string, Subject>();
    subjSnap.forEach((d) => {
      const data = d.data();
      const fallbackType: "UMUM" | "PONDOK" = classifySubjectType(data);
      subjectMasterMap.set(d.id, { id: d.id, ...data, subjectType: fallbackType } as Subject);
    });

    schedSnap.forEach((d) => {
      const data = d.data();
      if (data.subjectId) {
        const masterSubj = subjectMasterMap.get(data.subjectId);
        // Exclude subjects that are set to TIDAK_TAMPIL_RAPOR
        if (masterSubj && !isSubjectReportVisible(masterSubj)) {
          return;
        }
        const subjType = classifySubjectType(masterSubj);
        subjectMap.set(data.subjectId, {
          name: masterSubj?.name || data.subjectName || "Mata Pelajaran",
          type: subjType
        });
      }
    });

    const studentsRef = collection(db, "students");
    const studentQuery = query(studentsRef, where("classId", "==", classId));
    const studentSnap = await getDocs(studentQuery);
    const studentIds: string[] = [];
    studentSnap.forEach((d) => {
      const st = { id: d.id, ...d.data() } as Student;
      if (isStudentActive(st)) {
        studentIds.push(d.id);
      }
    });

    if (studentIds.length === 0) {
      return { success: false, message: `Tidak ada siswa aktif terdaftar di kelas ${className}.` };
    }

    const currentSettings = await this.getSettings();
    const uncompletedBreakdown: string[] = [];

    for (const [subjId, meta] of Array.from(subjectMap.entries())) {
      if (meta.type === "PONDOK") {
        const [pAss, activeScheme] = await Promise.all([
          this.getPondokAssessmentsForClassSubject(academicYearId, semesterId, classId, subjId, studentIds),
          this.getPondokScheme(academicYearId, semesterId, classId, subjId)
        ]);
        const pMap = new Map<string, ERaporPondokAssessment>();
        pAss.forEach((a) => pMap.set(a.studentId, applyPondokSchemeToAssessment(a, activeScheme)));

        let missing = 0;
        studentIds.forEach((sId) => {
          const ass = pMap.get(sId);
          if (!ass || ass.status !== "LENGKAP") missing++;
        });

        if (missing > 0) {
          uncompletedBreakdown.push(`[Pondok] ${meta.name}: ${missing} santri belum memiliki nilai/ketercapaian lengkap.`);
        }
      } else {
        const assessments = await this.getAssessmentsForClassSubject(academicYearId, semesterId, classId, subjId, studentIds);
        const assessmentMap = new Map<string, ERaporAssessment>();
        assessments.forEach((a) => assessmentMap.set(a.studentId, applyUmumSettingsToAssessment(a, currentSettings)));

        let missing = 0;
        studentIds.forEach((sId) => {
          const ass = assessmentMap.get(sId);
          if (!ass || ass.status !== "LENGKAP") missing++;
        });

        if (missing > 0) {
          uncompletedBreakdown.push(`[Umum] ${meta.name}: ${missing} santri belum memiliki nilai TP/UTS/SAS lengkap.`);
        }
      }
    }

    if (uncompletedBreakdown.length > 0) {
      return {
        success: false,
        message: `Rapor kelas ${className} belum dapat diverifikasi karena masih terdapat ${uncompletedBreakdown.length} mata pelajaran yang belum lengkap.`,
        uncompletedBreakdown
      };
    }

    if (isCheckOnly) {
      return { success: true, message: `Seluruh nilai kelas ${className} telah 100% LENGKAP dan siap diverifikasi/dikunci.` };
    }

    const docId = buildClassVerificationDocId(academicYearId, semesterId, classId);
    const docRef = doc(db, COLLECTION_VERIFICATIONS, docId);
    const payload: ERaporClassVerification = {
      academicYearId,
      semesterId,
      classId,
      className,
      homeroomTeacherId,
      homeroomTeacherName,
      status: targetStatus,
      verifiedAt: new Date().toISOString(),
      verifiedBy: homeroomTeacherName,
      notes,
      updatedAt: new Date().toISOString()
    };

    await setDoc(docRef, payload, { merge: true });

    return {
      success: true,
      message: `Status kelas ${className} berhasil diubah menjadi ${targetStatus}.`
    };
  },

  /**
   * Unlock a previously verified or locked class back to DRAFT.
   * Authorized for Homeroom Teachers (Wali Kelas) and Administrators.
   * Records audit trail of who unlocked the class and when.
   */
  async unlockClassVerification(
    academicYearId: string,
    semesterId: string,
    classId: string,
    unlockedById: string,
    unlockedByName: string,
    reason: string = "Buka kunci untuk perbaikan nilai"
  ): Promise<{ success: boolean; message: string }> {
    const docId = buildClassVerificationDocId(academicYearId, semesterId, classId);
    const docRef = doc(db, COLLECTION_VERIFICATIONS, docId);
    const existingSnap = await getDoc(docRef);

    if (!existingSnap.exists()) {
      return { success: false, message: "Dokumen verifikasi kelas tidak ditemukan." };
    }

    const currentData = existingSnap.data() as ERaporClassVerification;
    const nowStr = new Date().toISOString();

    const payload: Partial<ERaporClassVerification> & {
      unlockedAt?: string;
      unlockedBy?: string;
      unlockedByName?: string;
      unlockReason?: string;
    } = {
      status: "DRAFT",
      updatedAt: nowStr,
      unlockedAt: nowStr,
      unlockedBy: unlockedById,
      unlockedByName: unlockedByName,
      unlockReason: reason,
      notes: reason ? `[DIBUKA KEMBALI]: ${reason}` : currentData.notes
    };

    await setDoc(docRef, payload, { merge: true });

    return {
      success: true,
      message: `Status verifikasi kelas ${currentData.className || classId} berhasil dibuka kembali menjadi DRAFT.`
    };
  },

  /**
   * Validates whether a specific teacher is authorized to input assessments for a given subject & class.
   * SSOT: Uses teacherAssignmentService.resolveTeacherAssignmentSync
   */
  isTeacherAuthorizedForSubject(
    teacherId: string,
    academicYearId: string,
    semesterId: string,
    classId: string,
    subjectId: string,
    assignments: TeacherAssignment[]
  ): boolean {
    if (!teacherId || !academicYearId || !semesterId || !classId || !subjectId) {
      return false;
    }
    const resolved = teacherAssignmentService.resolveTeacherAssignmentSync({
      academicYearId,
      semesterId,
      classId,
      subjectId,
      preloadedAssignments: assignments
    });
    return Boolean(resolved && resolved.teacherId === teacherId);
  },

  // ----------------------------------------------------
  // 7. GRADE CHANGE REQUEST FLOW
  // ----------------------------------------------------
  async requestGradeChange(req: Omit<ERaporGradeChangeRequest, "id" | "status" | "requestedAt">): Promise<void> {
    await addDoc(collection(db, COLLECTION_GRADE_REQUESTS), {
      ...req,
      status: "PENDING",
      requestedAt: new Date().toISOString()
    });
  },

  async getPendingGradeRequests(classId?: string, teacherId?: string): Promise<ERaporGradeChangeRequest[]> {
    const colRef = collection(db, COLLECTION_GRADE_REQUESTS);
    let q = query(colRef, where("status", "==", "PENDING"));
    if (classId) {
      q = query(colRef, where("classId", "==", classId), where("status", "==", "PENDING"));
    }
    const snap = await getDocs(q);
    const requests: ERaporGradeChangeRequest[] = [];
    snap.forEach((d) => {
      requests.push({ id: d.id, ...d.data() } as ERaporGradeChangeRequest);
    });
    return requests;
  },

  async processGradeChangeRequest(
    requestId: string,
    status: "APPROVED" | "REJECTED",
    processedBy: string,
    notes?: string
  ): Promise<void> {
    const docRef = doc(db, COLLECTION_GRADE_REQUESTS, requestId);
    await updateDoc(docRef, {
      status,
      processedBy,
      processedAt: new Date().toISOString(),
      notes: notes || ""
    });
  },

  // ----------------------------------------------------
  // 8. HOMEROOM MONITORING DATA
  // ----------------------------------------------------
  async getHomeroomMonitoringData(
    academicYearId: string,
    semesterId: string,
    classId: string
  ): Promise<{
    generalCompleteness: ERaporSubjectCompleteness[];
    pondokCompleteness: ERaporSubjectCompleteness[];
    extracurricularCompleteness: any[];
    studentCompleteness: ERaporStudentCompleteness[];
    isClassVerified: boolean;
    verificationStatus: ERaporClassVerificationStatus;
  }> {
    const ver = await this.getClassVerification(academicYearId, semesterId, classId);
    const verificationStatus = ver?.status || "DRAFT";
    const isClassVerified = verificationStatus === "TERVERIFIKASI" || verificationStatus === "LOCKED";

    const studentsRef = collection(db, "students");
    const sQuery = query(studentsRef, where("classId", "==", classId));
    const sSnap = await getDocs(sQuery);
    const students: Student[] = [];
    sSnap.forEach((d) => {
      const st = { id: d.id, ...d.data() } as Student;
      if (isStudentActive(st)) {
        students.push(st);
      }
    });

    // Subject master map
    const subjSnap = await getDocs(collection(db, "subjects"));
    const subjectMasterMap = new Map<string, Subject>();
    subjSnap.forEach((d) => {
      const data = d.data();
      const fallbackType: "UMUM" | "PONDOK" = classifySubjectType(data);
      subjectMasterMap.set(d.id, { id: d.id, ...data, subjectType: fallbackType } as Subject);
    });

    const schedRef = collection(db, "schedules");
    const schedQ = query(
      schedRef,
      where("academicYearId", "==", academicYearId),
      where("semesterId", "==", semesterId),
      where("classId", "==", classId)
    );
    const schedSnap = await getDocs(schedQ);
    const subjectsMap = new Map<string, { subjectName: string; teacherId: string; teacherName: string; type: "UMUM" | "PONDOK" }>();

    schedSnap.forEach((d) => {
      const data = d.data();
      if (data.subjectId && !subjectsMap.has(data.subjectId)) {
        const masterSubj = subjectMasterMap.get(data.subjectId);
        // Exclude subjects that are set to TIDAK_TAMPIL_RAPOR from report card completeness monitoring
        if (masterSubj && !isSubjectReportVisible(masterSubj)) {
          return;
        }
        const subjType = classifySubjectType(masterSubj);
        subjectsMap.set(data.subjectId, {
          subjectName: masterSubj?.name || data.subjectName || "Mata Pelajaran",
          teacherId: data.teacherId || "",
          teacherName: data.teacherName || "Guru Pengampu",
          type: subjType
        });
      }
    });

    const currentSettings = await this.getSettings();
    const generalCompleteness: ERaporSubjectCompleteness[] = [];
    const pondokCompleteness: ERaporSubjectCompleteness[] = [];

    const studentIds = students.map((s) => s.id!).filter(Boolean);

    for (const [subjId, meta] of Array.from(subjectsMap.entries())) {
      if (meta.type === "PONDOK") {
        const [pAss, activeScheme] = await Promise.all([
          this.getPondokAssessmentsForClassSubject(academicYearId, semesterId, classId, subjId, studentIds),
          this.getPondokScheme(academicYearId, semesterId, classId, subjId)
        ]);
        const pMap = new Map<string, ERaporPondokAssessment>();
        pAss.forEach((a) => pMap.set(a.studentId, applyPondokSchemeToAssessment(a, activeScheme)));

        let completedCount = 0;
        let phFilled = 0;
        let utsFilled = 0;
        let sasFilled = 0;
        students.forEach((st) => {
          const ass = pMap.get(st.id!);
          if (ass) {
            if (ass.status === "LENGKAP") completedCount++;
            const dailyList = Array.isArray(ass.dailyScores) ? ass.dailyScores : [];
            if (dailyList.some((s) => { const n = normalizeRaporScore(s); return n !== null && n > 0; })) phFilled++;
            const utsN = normalizeRaporScore(ass.utsScore);
            if (utsN !== null && utsN > 0) utsFilled++;
            const semN = normalizeRaporScore(ass.semesterScore);
            if (semN !== null && semN > 0) sasFilled++;
          }
        });

        const isComplete = students.length > 0 && completedCount === students.length;
        pondokCompleteness.push({
          subjectId: subjId,
          subjectName: meta.subjectName,
          teacherId: meta.teacherId,
          teacherName: meta.teacherName,
          totalStudents: students.length,
          completedStudents: completedCount,
          tpFilledCount: phFilled,
          tpTotalCount: students.length,
          utsFilledCount: utsFilled,
          sasFilledCount: sasFilled,
          isComplete,
          statusText: isComplete ? "LENGKAP" : "BELUM_LENGKAP"
        });
      } else {
        const assessments = await this.getAssessmentsForClassSubject(academicYearId, semesterId, classId, subjId, studentIds);
        const assMap = new Map<string, ERaporAssessment>();
        assessments.forEach((a) => assMap.set(a.studentId, applyUmumSettingsToAssessment(a, currentSettings)));

        let completedCount = 0;
        let tpFilled = 0;
        let tpTotal = 0;
        let utsFilled = 0;
        let sasFilled = 0;

        students.forEach((st) => {
          const ass = assMap.get(st.id!);
          if (ass) {
            if (ass.status === "LENGKAP") completedCount++;
            const utsN = normalizeRaporScore(ass.utsScore);
            if (utsN !== null && utsN > 0) utsFilled++;
            const sasN = normalizeRaporScore(ass.sasScore);
            if (sasN !== null && sasN > 0) sasFilled++;
            if (ass.tpScores) {
              tpTotal += ass.tpScores.length;
              tpFilled += ass.tpScores.filter((t) => normalizeRaporScore(t?.score) !== null).length;
            }
          }
        });

        const isSubjComplete = students.length > 0 && completedCount === students.length;
        generalCompleteness.push({
          subjectId: subjId,
          subjectName: meta.subjectName,
          teacherId: meta.teacherId,
          teacherName: meta.teacherName,
          totalStudents: students.length,
          completedStudents: completedCount,
          tpFilledCount: tpFilled,
          tpTotalCount: tpTotal || (students.length * 4),
          utsFilledCount: utsFilled,
          sasFilledCount: sasFilled,
          isComplete: isSubjComplete,
          statusText: isSubjComplete ? "LENGKAP" : "BELUM_LENGKAP"
        });
      }
    }

    return {
      generalCompleteness,
      pondokCompleteness,
      extracurricularCompleteness: [],
      studentCompleteness: [],
      isClassVerified,
      verificationStatus
    };
  },

  // ----------------------------------------------------
  // 9. EXECUTIVE DASHBOARD MONITORING
  // ----------------------------------------------------
  async getExecutiveMonitoringData(academicYearId: string, semesterId: string): Promise<{
    summary: {
      totalTeachers: number;
      completedTeachers: number;
      totalSubjects: number;
      completedSubjects: number;
      totalClasses: number;
      completedClasses: number;
      totalStudents: number;
      tpPercentage: number;
      utsPercentage: number;
      sasPercentage: number;
      overallPercentage: number;
    };
    drilldownItems: ERaporExecutiveDrilldownItem[];
  }> {
    const schedRef = collection(db, "schedules");
    const q = query(schedRef, where("academicYearId", "==", academicYearId), where("semesterId", "==", semesterId));
    const pondokSchemesQ = query(
      collection(db, COLLECTION_PONDOK_SCHEMES),
      where("academicYearId", "==", academicYearId),
      where("semesterId", "==", semesterId)
    );
    const [snap, subjSnap, pondokSchemesSnap, currentSettings] = await Promise.all([
      getDocs(q),
      getDocs(collection(db, "subjects")),
      getDocs(pondokSchemesQ).catch(() => null),
      this.getSettings()
    ]);

    const subjectMasterMap = new Map<string, any>();
    subjSnap.forEach((d) => {
      subjectMasterMap.set(d.id, d.data());
    });

    const pondokSchemeMap = new Map<string, ERaporPondokScheme>();
    if (pondokSchemesSnap) {
      pondokSchemesSnap.forEach((d) => {
        const sc = { id: d.id, ...d.data() } as ERaporPondokScheme;
        if (sc.classId && sc.subjectId) {
          pondokSchemeMap.set(`${sc.classId}_${sc.subjectId}`, sc);
        }
      });
    }

    const classSubjectMap = new Map<string, { classId: string; className: string; subjectId: string; subjectName: string; teacherId: string; teacherName: string; type: "UMUM" | "PONDOK" }>();
    const teacherIds = new Set<string>();
    const subjectIds = new Set<string>();
    const classIds = new Set<string>();

    snap.forEach((d) => {
      const data = d.data();
      if (data.classId && data.subjectId) {
        const key = `${data.classId}_${data.subjectId}`;
        const masterSubj = subjectMasterMap.get(data.subjectId);
        if (!classSubjectMap.has(key)) {
          classSubjectMap.set(key, {
            classId: data.classId,
            className: data.className || "Kelas",
            subjectId: data.subjectId,
            subjectName: masterSubj?.name || data.subjectName || "Mapel",
            teacherId: data.teacherId || "",
            teacherName: data.teacherName || "Guru",
            type: classifySubjectType(masterSubj)
          });
        }
        if (data.teacherId) teacherIds.add(data.teacherId);
        if (data.subjectId) subjectIds.add(data.subjectId);
        if (data.classId) classIds.add(data.classId);
      }
    });

    const studentsRef = collection(db, "students");
    const stSnap = await getDocs(studentsRef);
    const studentsByClass = new Map<string, Student[]>();
    stSnap.forEach((d) => {
      const st = { id: d.id, ...d.data() } as Student;
      if (st.classId && isStudentActive(st)) {
        if (!studentsByClass.has(st.classId)) studentsByClass.set(st.classId, []);
        studentsByClass.get(st.classId)!.push(st);
      }
    });

    let totalStudents = 0;
    Array.from(studentsByClass.values()).forEach((list) => { totalStudents += list.length; });

    let totalPairs = classSubjectMap.size;
    let completedPairs = 0;

    const drilldownItems: ERaporExecutiveDrilldownItem[] = [];

    for (const item of Array.from(classSubjectMap.values())) {
      const classStudents = studentsByClass.get(item.classId) || [];
      if (classStudents.length === 0) continue;

      const activeStudentIds = classStudents.map((s) => s.id!).filter(Boolean);
      const activeStudentSet = new Set(activeStudentIds);

      let completedStudentsCount = 0;
      if (item.type === "PONDOK") {
        const pAss = await this.getPondokAssessmentsForClassSubject(
          academicYearId,
          semesterId,
          item.classId,
          item.subjectId,
          activeStudentIds
        );
        const scheme = pondokSchemeMap.get(`${item.classId}_${item.subjectId}`) || null;
        completedStudentsCount = pAss
          .filter((a) => activeStudentSet.has(a.studentId))
          .map((a) => applyPondokSchemeToAssessment(a, scheme))
          .filter((a) => a.status === "LENGKAP").length;
      } else {
        const assessments = await this.getAssessmentsForClassSubject(
          academicYearId,
          semesterId,
          item.classId,
          item.subjectId,
          activeStudentIds
        );
        completedStudentsCount = assessments
          .filter((a) => activeStudentSet.has(a.studentId))
          .map((a) => applyUmumSettingsToAssessment(a, currentSettings))
          .filter((a) => a.status === "LENGKAP").length;
      }

      const isComplete = completedStudentsCount === classStudents.length;

      if (isComplete) {
        completedPairs++;
      } else {
        drilldownItems.push({
          teacherId: item.teacherId,
          teacherName: item.teacherName,
          classId: item.classId,
          className: item.className,
          subjectId: item.subjectId,
          subjectName: item.subjectName,
          missingParts: ["Nilai/Ketercapaian belum 100% terisi"]
        });
      }
    }

    const overallPercentage = totalPairs > 0 ? Math.round((completedPairs / totalPairs) * 100) : 100;

    return {
      summary: {
        totalTeachers: teacherIds.size,
        completedTeachers: Math.round(teacherIds.size * (overallPercentage / 100)),
        totalSubjects: subjectIds.size,
        completedSubjects: Math.round(subjectIds.size * (overallPercentage / 100)),
        totalClasses: classIds.size,
        completedClasses: Math.round(classIds.size * (overallPercentage / 100)),
        totalStudents,
        tpPercentage: overallPercentage,
        utsPercentage: overallPercentage,
        sasPercentage: overallPercentage,
        overallPercentage
      },
      drilldownItems
    };
  },

  // ----------------------------------------------------
  // 10. REPORT CARD COMPILER FOR PRINTING
  // ----------------------------------------------------
  async getReportCardDataForStudent(
    academicYearId: string,
    semesterId: string,
    classId: string,
    studentId: string
  ): Promise<{
    student: Student | null;
    classId: string;
    className: string;
    gradeLevel: string;
    homeroomTeacherId: string;
    homeroomTeacherName: string;
    homeroomTeacherNiy: string;
    identity: AppConfig | null;
    generalSubjects: {
      subjectName: string;
      group: string;
      finalScore: number | null;
      tpAverage: number | null;
      utsScore: number | null;
      sasScore: number | null;
      description: string;
    }[];
    umumSubjects?: {
      subjectName: string;
      group: string;
      finalScore: number | null;
      tpAverage: number | null;
      utsScore: number | null;
      sasScore: number | null;
      description: string;
    }[];
    pondokSubjects: {
      subjectName: string;
      finalScore: number | null;
      score: number | null;
      ketercapaian: string;
    }[];
    extracurriculars: {
      id?: string;
      name: string;
      extracurricularName: string;
      grade?: string;
      participationStatus: string;
      progress: string;
      notes?: string;
      validationStatus?: string;
    }[];
    unvalidatedExtracurriculars: {
      id?: string;
      extracurricularName: string;
      validationStatus?: string;
    }[];
    homeroomNote: ERaporHomeroomNote | null;
    musrifDevelopment: MusrifStudentDevelopment | null;
    verification: ERaporClassVerification | null;
  }> {
    const studentDoc = await getDoc(doc(db, "students", studentId));
    const student = studentDoc.exists() ? ({ id: studentDoc.id, ...studentDoc.data() } as Student) : null;

    const classDoc = await getDoc(doc(db, "classes", classId));
    const classData = classDoc.data();
    const className = classData?.name || "Kelas";
    const gradeLevel = classData?.gradeLevel || classData?.grade || "";
    const homeroomTeacherId = classData?.homeroomTeacherId || classData?.waliKelasId || "";
    const homeroomTeacherName = classData?.homeroomTeacherName || "Wali Kelas";
    let homeroomTeacherNiy = "";
    if (homeroomTeacherId) {
      try {
        const teacherSnap = await getDoc(doc(db, "teachers", homeroomTeacherId));
        if (teacherSnap.exists() && teacherSnap.data()?.isDeleted !== true) {
          homeroomTeacherNiy = teacherSnap.data()?.niy || "";
        }
      } catch {
        // Safe fallback if teacher doc lookup fails
      }
    }

    const verification = await this.getClassVerification(academicYearId, semesterId, classId);

    let identity: AppConfig | null = APP_CONFIG;
    try {
      const idenSnap = await getDoc(doc(db, "school_settings", "identity"));
      if (idenSnap.exists()) {
        identity = { ...APP_CONFIG, ...idenSnap.data() } as AppConfig;
      }
    } catch (e) {
      console.warn("Could not load school identity:", e);
    }

    // Load subjects
    const subjSnap = await getDocs(collection(db, "subjects"));
    const subjectMasterMap = new Map<string, Subject>();
    subjSnap.forEach((d) => {
      const data = d.data();
      const fallbackType: "UMUM" | "PONDOK" = classifySubjectType(data);
      subjectMasterMap.set(d.id, { id: d.id, ...data, subjectType: fallbackType } as Subject);
    });

    const schedRef = collection(db, "schedules");
    const schedQ = query(
      schedRef,
      where("academicYearId", "==", academicYearId),
      where("semesterId", "==", semesterId),
      where("classId", "==", classId)
    );
    const schedSnap = await getDocs(schedQ);
    const subjectsMap = new Map<string, { subjectName: string; group: string; type: "UMUM" | "PONDOK"; kkm?: number }>();

    schedSnap.forEach((d) => {
      const data = d.data();
      if (data.subjectId && !subjectsMap.has(data.subjectId)) {
        const masterSubj = subjectMasterMap.get(data.subjectId);
        // Exclude subjects that are set to TIDAK_TAMPIL_RAPOR from student report card
        if (masterSubj && !isSubjectReportVisible(masterSubj)) {
          return;
        }
        subjectsMap.set(data.subjectId, {
          subjectName: sanitizeSubjectDisplayName(masterSubj?.name || data.subjectName, data.subjectId),
          group: masterSubj?.group || data.group || "A",
          type: classifySubjectType(masterSubj),
          kkm: masterSubj?.kkm
        });
      }
    });

    const currentSettings = await this.getSettings();

    // Load authoritative TPs by subjectId so cross-subject TP contamination can never occur
    const validTpIdsBySubject = new Map<string, Set<string>>();
    try {
      const tpSnap = await getDocs(
        query(
          collection(db, COLLECTION_TPS),
          where("academicYearId", "==", academicYearId),
          where("semesterId", "==", semesterId)
        )
      );
      tpSnap.forEach((d) => {
        const tpData = d.data() as ERaporTp;
        if (!tpData?.subjectId) return;
        if (!validTpIdsBySubject.has(tpData.subjectId)) {
          validTpIdsBySubject.set(tpData.subjectId, new Set<string>());
        }
        validTpIdsBySubject.get(tpData.subjectId)!.add(d.id);
      });
    } catch (e) {
      console.warn("Could not load TP ownership map for report card:", e);
    }

    const generalSubjectsRaw: any[] = [];
    const pondokSubjectsRaw: any[] = [];

    for (const [subjId, meta] of Array.from(subjectsMap.entries())) {
      const rawDocId = `${academicYearId}_${semesterId}_${classId}_${subjId}_${studentId}`;

      if (meta.type === "PONDOK") {
        const safeDocId = buildPondokAssessmentDocId(academicYearId, semesterId, classId, subjId, studentId);
        let pSnap = await getDoc(doc(db, COLLECTION_PONDOK_ASSESSMENTS, safeDocId));
        if (!pSnap.exists() && rawDocId !== safeDocId && !rawDocId.includes("/")) {
          pSnap = await getDoc(doc(db, COLLECTION_PONDOK_ASSESSMENTS, rawDocId));
        }
        if (pSnap.exists()) {
          const rawData = { id: pSnap.id, ...pSnap.data() } as ERaporPondokAssessment;
          const activeScheme = await this.getPondokScheme(academicYearId, semesterId, classId, subjId).catch(() => null);
          const data = applyPondokSchemeToAssessment(rawData, activeScheme);
          const scoreVal = data.finalScore ?? data.score ?? null;
          pondokSubjectsRaw.push({
            subjectId: subjId,
            subjectName: meta.subjectName,
            kkm: meta.kkm,
            finalScore: scoreVal,
            score: scoreVal,
            ketercapaian: resolvePondokKetercapaianDescription({
              storedKetercapaian: data.ketercapaian,
              subjectName: meta.subjectName,
              subjectId: subjId,
              finalScore: scoreVal
            })
          });
        } else {
          pondokSubjectsRaw.push({
            subjectId: subjId,
            subjectName: meta.subjectName,
            kkm: meta.kkm,
            finalScore: null,
            score: null,
            ketercapaian: "Belum ada penilaian."
          });
        }
      } else {
        const safeDocId = buildAssessmentDocId(academicYearId, semesterId, classId, subjId, studentId);
        let assSnap = await getDoc(doc(db, COLLECTION_ASSESSMENTS, safeDocId));
        if (!assSnap.exists() && rawDocId !== safeDocId && !rawDocId.includes("/")) {
          assSnap = await getDoc(doc(db, COLLECTION_ASSESSMENTS, rawDocId));
        }
        if (assSnap.exists()) {
          const rawAss = { id: assSnap.id, ...assSnap.data() } as ERaporAssessment;
          const ass = applyUmumSettingsToAssessment(rawAss, currentSettings);
          generalSubjectsRaw.push({
            subjectId: subjId,
            subjectName: meta.subjectName,
            group: meta.group,
            kkm: meta.kkm,
            finalScore: ass.finalScore,
            tpAverage: ass.tpAverage,
            utsScore: ass.utsScore,
            sasScore: ass.sasScore,
            description: resolveReportCompetencyDescription({
              storedDescription: ass.description,
              tpScores: ass.tpScores || [],
              subjectName: meta.subjectName,
              subjectId: subjId,
              finalScore: ass.finalScore,
              kkm: meta.kkm,
              validTpIds: validTpIdsBySubject.get(subjId) || null
            })
          });
        } else {
          generalSubjectsRaw.push({
            subjectId: subjId,
            subjectName: meta.subjectName,
            group: meta.group,
            kkm: meta.kkm,
            finalScore: null,
            tpAverage: null,
            utsScore: null,
            sasScore: null,
            description: "Belum ada penilaian."
          });
        }
      }
    }

    const generalSubjects = applySubjectOrder(generalSubjectsRaw, currentSettings.subjectOrderUmum);
    const pondokSubjects = applySubjectOrder(pondokSubjectsRaw, currentSettings.subjectOrderPondok);

    // Load Extracurriculars for student (STRICTLY validated-only for official Rapor Sekolah output, NO fake Pramuka fallback)
    const ekskulCol = collection(db, COLLECTION_EXTRACURRICULAR_ASSESSMENTS);
    const ekskulQ = query(
      ekskulCol,
      where("academicYearId", "==", academicYearId),
      where("semesterId", "==", semesterId),
      where("classId", "==", classId),
      where("studentId", "==", studentId)
    );
    const ekskulSnap = await getDocs(ekskulQ);

    const extracurriculars: {
      id?: string;
      name: string;
      extracurricularName: string;
      grade?: string;
      participationStatus: string;
      progress: string;
      notes?: string;
      validationStatus?: string;
    }[] = [];
    const unvalidatedExtracurriculars: {
      id?: string;
      extracurricularName: string;
      validationStatus?: string;
    }[] = [];

    ekskulSnap.forEach((d) => {
      const data = d.data() as ERaporExtracurricularAssessment;
      if (data.isParticipating === false) return;
      if (data.validationStatus === "TERVALIDASI") {
        extracurriculars.push({
          id: d.id,
          name: data.extracurricularName,
          extracurricularName: data.extracurricularName,
          grade: data.grade,
          participationStatus: data.participationStatus,
          progress: data.progress,
          notes: data.notes,
          validationStatus: data.validationStatus
        });
      } else {
        unvalidatedExtracurriculars.push({
          id: d.id,
          extracurricularName: data.extracurricularName,
          validationStatus: data.validationStatus || "DRAFT"
        });
      }
    });

    extracurriculars.sort((a, b) => (a.extracurricularName || "").localeCompare(b.extracurricularName || ""));

    // Load real Catatan Wali Kelas and Musrif Perkembangan Santri in parallel
    const [homeroomNote, musrifDevelopment] = await Promise.all([
      homeroomNotesService.getNoteForStudent(academicYearId, semesterId, classId, studentId),
      musrifDevelopmentService.getDevelopmentForStudent(academicYearId, semesterId, studentId)
    ]);

    return {
      student,
      classId,
      className,
      gradeLevel,
      homeroomTeacherId,
      homeroomTeacherName,
      homeroomTeacherNiy,
      identity,
      generalSubjects,
      umumSubjects: generalSubjects,
      pondokSubjects,
      extracurriculars,
      unvalidatedExtracurriculars,
      homeroomNote,
      musrifDevelopment,
      verification
    };
  },

  /**
   * Unified read-only class report card compiler (Single Source of Truth for both Single & All Students
   * across Preview, Direct Print, and PDF Download). Loads shared class metadata once and compiles
   * every student strictly isolated by studentId & subjectId, reporting any per-student load failure explicitly.
   */
  async getReportCardDataForClass(
    academicYearId: string,
    semesterId: string,
    classId: string,
    targetStudents: Student[],
    options?: {
      reportType?: "UMUM" | "PONDOK" | "BOTH";
      onProgress?: (loaded: number, total: number) => void;
    }
  ): Promise<{
    classId: string;
    className: string;
    gradeLevel: string;
    homeroomTeacherId: string;
    homeroomTeacherName: string;
    homeroomTeacherNiy: string;
    identity: AppConfig | null;
    printConfig: ERaporSettingsConfig;
    verification: ERaporClassVerification | null;
    reports: Array<{
      student: Student;
      classId: string;
      className: string;
      gradeLevel: string;
      homeroomTeacherId: string;
      homeroomTeacherName: string;
      homeroomTeacherNiy: string;
      identity: AppConfig | null;
      generalSubjects: {
        subjectId?: string;
        subjectName: string;
        group: string;
        kkm?: number;
        finalScore: number | null;
        tpAverage: number | null;
        utsScore: number | null;
        sasScore: number | null;
        description: string;
      }[];
      umumSubjects: {
        subjectId?: string;
        subjectName: string;
        group: string;
        kkm?: number;
        finalScore: number | null;
        tpAverage: number | null;
        utsScore: number | null;
        sasScore: number | null;
        description: string;
      }[];
      pondokSubjects: {
        subjectId?: string;
        subjectName: string;
        kkm?: number;
        finalScore: number | null;
        score: number | null;
        ketercapaian: string;
      }[];
      extracurriculars: {
        id?: string;
        name: string;
        extracurricularName: string;
        participationStatus: string;
        progress: string;
        notes?: string;
        validationStatus?: string;
      }[];
      unvalidatedExtracurriculars: {
        id?: string;
        extracurricularName: string;
        validationStatus?: string;
      }[];
      homeroomNote: ERaporHomeroomNote | null;
      musrifDevelopment: MusrifStudentDevelopment | null;
      verification: ERaporClassVerification | null;
    }>;
    failures: Array<{
      studentId: string;
      studentName: string;
      reason: string;
    }>;
  }> {
    const mode = options?.reportType || "BOTH";
    const [
      classDoc,
      verification,
      currentSettings,
      subjSnap,
      schedSnap
    ] = await Promise.all([
      getDoc(doc(db, "classes", classId)),
      this.getClassVerification(academicYearId, semesterId, classId),
      this.getSettings(),
      getDocs(collection(db, "subjects")),
      getDocs(
        query(
          collection(db, "schedules"),
          where("academicYearId", "==", academicYearId),
          where("semesterId", "==", semesterId),
          where("classId", "==", classId)
        )
      )
    ]);

    const classData = classDoc.data();
    const className = classData?.name || "Kelas";
    const gradeLevel = classData?.gradeLevel || classData?.grade || "";
    const homeroomTeacherId = classData?.homeroomTeacherId || classData?.waliKelasId || "";
    const homeroomTeacherName = classData?.homeroomTeacherName || "Wali Kelas";
    let homeroomTeacherNiy = "";
    if (homeroomTeacherId) {
      try {
        const teacherSnap = await getDoc(doc(db, "teachers", homeroomTeacherId));
        if (teacherSnap.exists() && teacherSnap.data()?.isDeleted !== true) {
          homeroomTeacherNiy = teacherSnap.data()?.niy || "";
        }
      } catch {
        // Safe fallback if teacher doc lookup fails
      }
    }

    let identity: AppConfig | null = APP_CONFIG;
    try {
      const idenSnap = await getDoc(doc(db, "school_settings", "identity"));
      if (idenSnap.exists()) {
        identity = { ...APP_CONFIG, ...idenSnap.data() } as AppConfig;
      }
    } catch (e) {
      console.warn("Could not load school identity:", e);
    }

    const subjectMasterMap = new Map<string, Subject>();
    subjSnap.forEach((d) => {
      const data = d.data();
      const fallbackType: "UMUM" | "PONDOK" = classifySubjectType(data);
      subjectMasterMap.set(d.id, { id: d.id, ...data, subjectType: fallbackType } as Subject);
    });

    const subjectsMap = new Map<
      string,
      { subjectName: string; group: string; type: "UMUM" | "PONDOK"; kkm?: number }
    >();

    schedSnap.forEach((d) => {
      const data = d.data();
      if (data.subjectId && !subjectsMap.has(data.subjectId)) {
        const masterSubj = subjectMasterMap.get(data.subjectId);
        if (masterSubj && !isSubjectReportVisible(masterSubj)) {
          return;
        }
        subjectsMap.set(data.subjectId, {
          subjectName: sanitizeSubjectDisplayName(masterSubj?.name || data.subjectName, data.subjectId),
          group: masterSubj?.group || data.group || "A",
          type: classifySubjectType(masterSubj),
          kkm: masterSubj?.kkm
        });
      }
    });

    const subjectEntries = Array.from(subjectsMap.entries());
    const umumEntries = subjectEntries.filter(([, meta]) => meta.type !== "PONDOK");
    const pondokEntries = subjectEntries.filter(([, meta]) => meta.type === "PONDOK");

    // Load shared class-level auxiliary records once
    const validTpIdsBySubject = new Map<string, Set<string>>();
    const pondokSchemesBySubject = new Map<string, ERaporPondokScheme | null>();
    const ekskulByStudent = new Map<
      string,
      {
        validated: Array<{
          id?: string;
          name: string;
          extracurricularName: string;
          grade?: string;
          participationStatus: string;
          progress: string;
          notes?: string;
          validationStatus?: string;
        }>;
        unvalidated: Array<{
          id?: string;
          extracurricularName: string;
          validationStatus?: string;
        }>;
      }
    >();
    const notesByStudent = new Map<string, ERaporHomeroomNote>();
    const musrifByStudent = new Map<string, MusrifStudentDevelopment>();

    await Promise.all([
      // 1. TP ownership map (only needed when UMUM is included)
      mode === "PONDOK"
        ? Promise.resolve()
        : getDocs(
            query(
              collection(db, COLLECTION_TPS),
              where("academicYearId", "==", academicYearId),
              where("semesterId", "==", semesterId)
            )
          )
            .then((tpSnap) => {
              tpSnap.forEach((d) => {
                const tpData = d.data() as ERaporTp;
                if (!tpData?.subjectId) return;
                if (!validTpIdsBySubject.has(tpData.subjectId)) {
                  validTpIdsBySubject.set(tpData.subjectId, new Set<string>());
                }
                validTpIdsBySubject.get(tpData.subjectId)!.add(d.id);
              });
            })
            .catch((e) => console.warn("Could not load TP ownership map:", e)),

      // 2. Pondok schemes once per pondok subject
      mode === "UMUM"
        ? Promise.resolve()
        : Promise.all(
            pondokEntries.map(async ([subjId]) => {
              const scheme = await this.getPondokScheme(
                academicYearId,
                semesterId,
                classId,
                subjId
              ).catch(() => null);
              pondokSchemesBySubject.set(subjId, scheme);
            })
          ),

      // 3. Class extracurriculars once (only needed when UMUM is included)
      mode === "PONDOK"
        ? Promise.resolve()
        : getDocs(
            query(
              collection(db, COLLECTION_EXTRACURRICULAR_ASSESSMENTS),
              where("academicYearId", "==", academicYearId),
              where("semesterId", "==", semesterId),
              where("classId", "==", classId)
            )
          )
            .then((ekSnap) => {
              ekSnap.forEach((d) => {
                const data = d.data() as ERaporExtracurricularAssessment;
                if (!data.studentId || data.isParticipating === false) return;
                if (!ekskulByStudent.has(data.studentId)) {
                  ekskulByStudent.set(data.studentId, { validated: [], unvalidated: [] });
                }
                const bucket = ekskulByStudent.get(data.studentId)!;
                if (data.validationStatus === "TERVALIDASI") {
                  bucket.validated.push({
                    id: d.id,
                    name: data.extracurricularName,
                    extracurricularName: data.extracurricularName,
                    grade: data.grade,
                    participationStatus: data.participationStatus,
                    progress: data.progress,
                    notes: data.notes,
                    validationStatus: data.validationStatus
                  });
                } else {
                  bucket.unvalidated.push({
                    id: d.id,
                    extracurricularName: data.extracurricularName,
                    validationStatus: data.validationStatus || "DRAFT"
                  });
                }
              });
            })
            .catch((e) => console.warn("Could not load class extracurriculars:", e)),

      // 4. Class homeroom notes once (only needed when UMUM is included)
      mode === "PONDOK"
        ? Promise.resolve()
        : homeroomNotesService
            .getNotesForClass(academicYearId, semesterId, classId)
            .then((list) => {
              list.forEach((n) => {
                if (n.studentId) notesByStudent.set(n.studentId, n);
              });
            })
            .catch((e) => console.warn("Could not load class homeroom notes:", e)),

      // 5. Class musrif developments once (only needed when PONDOK is included)
      mode === "UMUM"
        ? Promise.resolve()
        : musrifDevelopmentService
            .getDevelopmentsForClass(academicYearId, semesterId, classId)
            .then((list) => {
              list.forEach((m) => {
                if (m.studentId) musrifByStudent.set(m.studentId, m);
              });
            })
            .catch((e) => console.warn("Could not load class musrif developments:", e))
    ]);

    const orderedStudents = (targetStudents || []).filter((st) => Boolean(st?.id));
    const reports: Array<{
      student: Student;
      classId: string;
      className: string;
      gradeLevel: string;
      homeroomTeacherId: string;
      homeroomTeacherName: string;
      homeroomTeacherNiy: string;
      identity: AppConfig | null;
      generalSubjects: any[];
      umumSubjects: any[];
      pondokSubjects: any[];
      extracurriculars: any[];
      unvalidatedExtracurriculars: any[];
      homeroomNote: ERaporHomeroomNote | null;
      musrifDevelopment: MusrifStudentDevelopment | null;
      verification: ERaporClassVerification | null;
    }> = [];
    const failures: Array<{ studentId: string; studentName: string; reason: string }> = [];

    const total = orderedStudents.length;
    let processed = 0;
    const CHUNK_SIZE = 5;

    for (let i = 0; i < orderedStudents.length; i += CHUNK_SIZE) {
      const chunk = orderedStudents.slice(i, i + CHUNK_SIZE);
      const chunkResults = await Promise.all(
        chunk.map(async (st) => {
          const studentId = st.id!;
          try {
            const generalSubjectsRaw =
              mode === "PONDOK"
                ? []
                : await Promise.all(
                    umumEntries.map(async ([subjId, meta]) => {
                      const rawDocId = `${academicYearId}_${semesterId}_${classId}_${subjId}_${studentId}`;
                      const safeDocId = buildAssessmentDocId(
                        academicYearId,
                        semesterId,
                        classId,
                        subjId,
                        studentId
                      );
                      let assSnap = await getDoc(doc(db, COLLECTION_ASSESSMENTS, safeDocId));
                      if (!assSnap.exists() && rawDocId !== safeDocId && !rawDocId.includes("/")) {
                        assSnap = await getDoc(doc(db, COLLECTION_ASSESSMENTS, rawDocId));
                      }
                      if (assSnap.exists()) {
                        const rawAss = { id: assSnap.id, ...assSnap.data() } as ERaporAssessment;
                        const ass = applyUmumSettingsToAssessment(rawAss, currentSettings);
                        return {
                          subjectId: subjId,
                          subjectName: meta.subjectName,
                          group: meta.group,
                          kkm: meta.kkm,
                          finalScore: ass.finalScore,
                          tpAverage: ass.tpAverage,
                          utsScore: ass.utsScore,
                          sasScore: ass.sasScore,
                          description: resolveReportCompetencyDescription({
                            storedDescription: ass.description,
                            tpScores: ass.tpScores || [],
                            subjectName: meta.subjectName,
                            subjectId: subjId,
                            finalScore: ass.finalScore,
                            kkm: meta.kkm,
                            validTpIds: validTpIdsBySubject.get(subjId) || null
                          })
                        };
                      }
                      return {
                        subjectId: subjId,
                        subjectName: meta.subjectName,
                        group: meta.group,
                        kkm: meta.kkm,
                        finalScore: null,
                        tpAverage: null,
                        utsScore: null,
                        sasScore: null,
                        description: "Belum ada penilaian."
                      };
                    })
                  );

            const pondokSubjectsRaw =
              mode === "UMUM"
                ? []
                : await Promise.all(
                    pondokEntries.map(async ([subjId, meta]) => {
                      const rawDocId = `${academicYearId}_${semesterId}_${classId}_${subjId}_${studentId}`;
                      const safeDocId = buildPondokAssessmentDocId(
                        academicYearId,
                        semesterId,
                        classId,
                        subjId,
                        studentId
                      );
                      let pSnap = await getDoc(doc(db, COLLECTION_PONDOK_ASSESSMENTS, safeDocId));
                      if (!pSnap.exists() && rawDocId !== safeDocId && !rawDocId.includes("/")) {
                        pSnap = await getDoc(doc(db, COLLECTION_PONDOK_ASSESSMENTS, rawDocId));
                      }
                      if (pSnap.exists()) {
                        const rawData = { id: pSnap.id, ...pSnap.data() } as ERaporPondokAssessment;
                        const activeScheme = pondokSchemesBySubject.get(subjId) ?? null;
                        const data = applyPondokSchemeToAssessment(rawData, activeScheme);
                        const scoreVal = data.finalScore ?? data.score ?? null;
                        return {
                          subjectId: subjId,
                          subjectName: meta.subjectName,
                          kkm: meta.kkm,
                          finalScore: scoreVal,
                          score: scoreVal,
                          ketercapaian: resolvePondokKetercapaianDescription({
                            storedKetercapaian: data.ketercapaian,
                            subjectName: meta.subjectName,
                            subjectId: subjId,
                            finalScore: scoreVal
                          })
                        };
                      }
                      return {
                        subjectId: subjId,
                        subjectName: meta.subjectName,
                        kkm: meta.kkm,
                        finalScore: null,
                        score: null,
                        ketercapaian: "Belum ada penilaian."
                      };
                    })
                  );

            const generalSubjects = applySubjectOrder(
              generalSubjectsRaw,
              currentSettings.subjectOrderUmum
            );
            const pondokSubjects = applySubjectOrder(
              pondokSubjectsRaw,
              currentSettings.subjectOrderPondok
            );

            const studentEkskul = ekskulByStudent.get(studentId) || {
              validated: [],
              unvalidated: []
            };
            const sortedValidatedEkskul = [...studentEkskul.validated].sort((a, b) =>
              (a.extracurricularName || "").localeCompare(b.extracurricularName || "")
            );

            // Fallback lookup if musrif development was stored without matching classId
            let musrifDev = musrifByStudent.get(studentId) || null;
            if (!musrifDev && mode !== "UMUM") {
              musrifDev = await musrifDevelopmentService
                .getDevelopmentForStudent(academicYearId, semesterId, studentId)
                .catch(() => null);
            }

            return {
              ok: true as const,
              report: {
                student: st,
                classId,
                className,
                gradeLevel,
                homeroomTeacherId,
                homeroomTeacherName,
                homeroomTeacherNiy,
                identity,
                generalSubjects,
                umumSubjects: generalSubjects,
                pondokSubjects,
                extracurriculars: sortedValidatedEkskul,
                unvalidatedExtracurriculars: studentEkskul.unvalidated,
                homeroomNote: notesByStudent.get(studentId) || null,
                musrifDevelopment: musrifDev,
                verification
              }
            };
          } catch (err: any) {
            return {
              ok: false as const,
              failure: {
                studentId,
                studentName: st.name || "Santri",
                reason: formatFirestoreErrorMessage(
                  err,
                  `memuat data rapor ${st.name || studentId}`
                )
              }
            };
          }
        })
      );

      for (const item of chunkResults) {
        processed++;
        if (item.ok) {
          reports.push(item.report);
        } else {
          failures.push(item.failure);
        }
      }
      options?.onProgress?.(processed, total);
    }

    return {
      classId,
      className,
      gradeLevel,
      homeroomTeacherId,
      homeroomTeacherName,
      homeroomTeacherNiy,
      identity,
      printConfig: currentSettings,
      verification,
      reports,
      failures
    };
  },

  // ----------------------------------------------------
  // 12. LEGER MANAGEMENT & HISTORICAL ASSESSMENTS
  // ----------------------------------------------------
  async saveLegerConfig(config: ERaporLegerConfig, userId: string = "system"): Promise<void> {
    const current = await this.getSettings();
    const updated: ERaporSettingsConfig = {
      ...current,
      legerConfig: config,
      updatedAt: new Date().toISOString(),
      updatedBy: userId
    };
    await this.saveSettings(updated);
  },

  async getLegerSemesterColumns(
    maxSemestersOrOptions?:
      | number
      | {
          maxSemesters?: number;
          gradeLevel?: string | null;
          anchorAcademicYearId?: string | null;
        }
  ): Promise<ERaporLegerSemesterColumn[]> {
    const settings = await this.getSettings();
    const configuredMax = settings.legerConfig?.maxSemesters || 6;

    const opts =
      typeof maxSemestersOrOptions === "number"
        ? { maxSemesters: maxSemestersOrOptions }
        : maxSemestersOrOptions || {};

    const maxSemesters = opts.maxSemesters || configuredMax;

    // Fetch all academic years & semesters
    const [academicYears, semesters] = await Promise.all([
      academicYearService.getAcademicYears(),
      semesterService.getSemesters()
    ]);

    return buildGradeAwareLegerColumns({
      gradeLevel: opts.gradeLevel,
      academicYears,
      semesters,
      anchorAcademicYearId: opts.anchorAcademicYearId,
      maxSemesters
    });
  },

  async getHistoricalAssessments(classId?: string, subjectId?: string): Promise<ERaporHistoricalAssessment[]> {
    try {
      const colRef = collection(db, COLLECTION_HISTORICAL_ASSESSMENTS);
      let q = query(colRef);
      if (classId) {
        q = query(colRef, where("classId", "==", classId));
      }
      const snap = await getDocs(q);
      const items: ERaporHistoricalAssessment[] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data() as ERaporHistoricalAssessment;
        if (!subjectId || data.subjectId === subjectId) {
          items.push({ id: docSnap.id, ...data });
        }
      });
      return items;
    } catch (error) {
      console.error("Failed to fetch historical assessments:", error);
      return [];
    }
  },

  async saveHistoricalAssessment(
    payload: {
      academicYearId?: string;
      semesterId?: string;
      semesterSequence: number;
      classId: string;
      className?: string;
      subjectId: string;
      subjectName?: string;
      studentId: string;
      studentName?: string;
      score: number;
    },
    userId: string,
    userName: string,
    reason?: string
  ): Promise<void> {
    if (payload.score < 0 || payload.score > 100 || isNaN(payload.score)) {
      throw new Error("Nilai harus angka antara 0 dan 100!");
    }

    const docId = `HIST_${payload.classId}_${payload.subjectId}_${payload.studentId}_SEQ${payload.semesterSequence}`;
    const docRef = doc(db, COLLECTION_HISTORICAL_ASSESSMENTS, docId);

    let oldScore: number | null = null;
    try {
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists()) {
        oldScore = existingSnap.data().score ?? null;
      }
    } catch (e) {
      console.warn("Could not read existing historical assessment", e);
    }

    const now = new Date().toISOString();
    const historicalDoc: ERaporHistoricalAssessment = {
      id: docId,
      academicYearId: payload.academicYearId || "HISTORICAL_AY",
      semesterId: payload.semesterId || "HISTORICAL_SEM",
      semesterSequence: payload.semesterSequence,
      classId: payload.classId,
      className: payload.className || "",
      subjectId: payload.subjectId,
      subjectName: payload.subjectName || "",
      studentId: payload.studentId,
      studentName: payload.studentName || "",
      score: Number(payload.score),
      source: "HISTORICAL",
      enteredBy: userId,
      enteredByName: userName,
      enteredAt: now,
      updatedAt: now,
      updatedBy: userId,
      reason: reason || "Input/Edit Nilai Historis Leger"
    };

    await setDoc(docRef, historicalDoc, { merge: true });

    // Audit log entry
    try {
      const auditRef = doc(collection(db, COLLECTION_HISTORICAL_AUDIT_LOGS));
      const auditData: ERaporHistoricalAuditLog = {
        id: auditRef.id,
        studentId: payload.studentId,
        studentName: payload.studentName,
        subjectId: payload.subjectId,
        subjectName: payload.subjectName,
        semesterId: payload.semesterId || "HISTORICAL_SEM",
        semesterSequence: payload.semesterSequence,
        oldScore,
        newScore: Number(payload.score),
        changedBy: userId,
        changedByName: userName,
        changedAt: now,
        reason: reason || "Input/Edit Nilai Historis Leger"
      };
      await setDoc(auditRef, auditData);
    } catch (auditErr) {
      console.error("Failed to write historical audit log:", auditErr);
    }
  },

  async getLegerData(options: {
    classId: string;
    gradeLevel?: string | null;
    anchorAcademicYearId?: string | null;
    allowedSubjectIds?: string[];
    subjectTypeFilter?: "ALL" | "UMUM" | "PONDOK";
    maxSemesters?: number;
  }) {
    const {
      classId,
      gradeLevel: explicitGradeLevel,
      anchorAcademicYearId,
      allowedSubjectIds,
      subjectTypeFilter = "ALL",
      maxSemesters
    } = options;

    // Resolve authoritative class metadata for grade-aware semester mapping & subject scoping
    let classDocData: any = null;
    try {
      const classSnap = await getDoc(doc(db, "classes", classId));
      if (classSnap.exists()) {
        classDocData = { id: classSnap.id, classId: classSnap.id, ...classSnap.data() };
      }
    } catch (err) {
      console.warn("[eRaporService.getLegerData] Could not load class metadata:", err);
    }

    const resolvedGradeLevel =
      resolveLegerGradeToken(
        explicitGradeLevel,
        classDocData?.gradeLevel,
        classDocData?.grade,
        classDocData?.name,
        classId
      ) || undefined;

    const columns = await this.getLegerSemesterColumns({
      maxSemesters,
      gradeLevel: resolvedGradeLevel,
      anchorAcademicYearId
    });

    // Fetch students in class (active students only)
    const allStudents = await studentService.getStudents();
    const students = allStudents
      .filter(s => (s.classId === classId || s.className === classId) && isStudentActive(s))
      .sort((a, b) => (a.name || "").localeCompare(b.name || ""));

    // Fetch subjects
    const allSubjects = await subjectService.getSubjects();
    let subjects = allSubjects.filter(sub => isSubjectReportVisible(sub));

    if (allowedSubjectIds && allowedSubjectIds.length > 0) {
      subjects = subjects.filter(sub => allowedSubjectIds.includes(sub.id));
    }

    if (subjectTypeFilter !== "ALL") {
      subjects = subjects.filter(sub => classifySubjectType(sub) === subjectTypeFilter);
    }

    // Fetch latest settings + e-Rapor assessments, Pondok schemes & assessments for classId
    const currentSettings = await this.getSettings();
    let eRaporAssDocs: ERaporAssessment[] = [];
    let pondokAssDocs: ERaporPondokAssessment[] = [];
    const pondokSchemeMap = new Map<string, ERaporPondokScheme>();
    let historicalAssList: ERaporHistoricalAssessment[] = [];

    if (allowedSubjectIds && allowedSubjectIds.length > 0) {
      const periodPairs = Array.from(
        new Map<string, { ay: string; sem: string }>(
          columns
            .filter((c) => Boolean(c.academicYearId && c.semesterId))
            .map((c) => [
              `${c.academicYearId}_${c.semesterId}`,
              { ay: c.academicYearId!, sem: c.semesterId! }
            ] as [string, { ay: string; sem: string }])
        ).values()
      );

      const subjectById = new Map(allSubjects.map((s) => [s.id, s]));
      const studentIds = students.map((s) => s.id).filter(Boolean);

      const eQueries: Promise<ERaporAssessment[]>[] = [];
      const pQueries: Promise<ERaporPondokAssessment[]>[] = [];
      const psQueries: Promise<ERaporPondokScheme | null>[] = [];

      for (const pair of periodPairs) {
        for (const subjId of allowedSubjectIds) {
          const subjObj = subjectById.get(subjId);
          const subjType = classifySubjectType(subjObj);
          if (subjType === "PONDOK") {
            pQueries.push(
              this.getPondokAssessmentsForClassSubject(pair.ay, pair.sem, classId, subjId, studentIds).catch((err) => {
                if (isPermissionDeniedError(err)) return [];
                throw err;
              })
            );
            psQueries.push(
              this.getPondokScheme(pair.ay, pair.sem, classId, subjId).catch(() => null)
            );
          } else {
            eQueries.push(
              this.getAssessmentsForClassSubject(pair.ay, pair.sem, classId, subjId, studentIds).catch((err) => {
                if (isPermissionDeniedError(err)) return [];
                throw err;
              })
            );
          }
        }
      }

      const hQueries = allowedSubjectIds.map((subjId) =>
        getDocs(
          query(
            collection(db, COLLECTION_HISTORICAL_ASSESSMENTS),
            where("classId", "==", classId),
            where("subjectId", "==", subjId)
          )
        )
      );

      const [eResults, pResults, psResults, hSnaps] = await Promise.all([
        Promise.all(eQueries),
        Promise.all(pQueries),
        Promise.all(psQueries),
        Promise.all(hQueries)
      ]);

      eResults.forEach((list) => {
        eRaporAssDocs.push(...list);
      });
      pResults.forEach((list) => {
        pondokAssDocs.push(...list);
      });
      psResults.forEach((sc) => {
        if (sc) {
          pondokSchemeMap.set(`${sc.academicYearId}_${sc.semesterId}_${sc.subjectId}`, sc);
        }
      });
      hSnaps.forEach((snap) => {
        snap.forEach((d: any) =>
          historicalAssList.push({ id: d.id, ...(d.data() as ERaporHistoricalAssessment) })
        );
      });
    } else {
      const [eRaporAssSnap, pondokAssSnap, pondokSchemesSnap, histList] = await Promise.all([
        getDocs(query(collection(db, COLLECTION_ASSESSMENTS), where("classId", "==", classId))),
        getDocs(query(collection(db, COLLECTION_PONDOK_ASSESSMENTS), where("classId", "==", classId))),
        getDocs(query(collection(db, COLLECTION_PONDOK_SCHEMES), where("classId", "==", classId))).catch(() => null),
        this.getHistoricalAssessments(classId)
      ]);
      eRaporAssSnap.forEach((d) => eRaporAssDocs.push({ id: d.id, ...(d.data() as ERaporAssessment) }));
      pondokAssSnap.forEach((d) => pondokAssDocs.push({ id: d.id, ...(d.data() as ERaporPondokAssessment) }));
      if (pondokSchemesSnap) {
        pondokSchemesSnap.forEach((d) => {
          const sc = { id: d.id, ...(d.data() as ERaporPondokScheme) };
          pondokSchemeMap.set(`${sc.academicYearId}_${sc.semesterId}_${sc.subjectId}`, sc);
        });
      }
      historicalAssList = histList;
    }

    // Strict classId isolation + deterministic deduplication by latest updatedAt
    const dedupedUmum = deduplicateAssessmentByKey(
      eRaporAssDocs.filter((rawDoc) => !rawDoc.classId || rawDoc.classId === classId),
      (rawDoc) => `${rawDoc.academicYearId}_${rawDoc.semesterId}_${rawDoc.subjectId}_${rawDoc.studentId}`,
      (rawDoc) => {
        const applied = applyUmumSettingsToAssessment(rawDoc, currentSettings);
        return applied.finalScore !== null && applied.finalScore !== undefined;
      }
    );

    const dedupedPondok = deduplicateAssessmentByKey(
      pondokAssDocs.filter((rawDoc) => !rawDoc.classId || rawDoc.classId === classId),
      (rawDoc) => `${rawDoc.academicYearId}_${rawDoc.semesterId}_${rawDoc.subjectId}_${rawDoc.studentId}`,
      (rawDoc) => {
        const activeScheme = pondokSchemeMap.get(`${rawDoc.academicYearId}_${rawDoc.semesterId}_${rawDoc.subjectId}`);
        const applied = applyPondokSchemeToAssessment(rawDoc, activeScheme);
        const score = applied.finalScore ?? applied.score ?? null;
        return score !== null && score !== undefined;
      }
    );

    const eRaporMap = new Map<string, number>();
    const subjectsWithData = new Set<string>();

    dedupedUmum.forEach((rawDoc, key) => {
      const data = applyUmumSettingsToAssessment(rawDoc, currentSettings);
      if (data.finalScore !== null && data.finalScore !== undefined) {
        eRaporMap.set(key, data.finalScore);
        if (data.subjectId) subjectsWithData.add(data.subjectId);
      }
    });

    dedupedPondok.forEach((rawDoc, key) => {
      const activeScheme = pondokSchemeMap.get(`${rawDoc.academicYearId}_${rawDoc.semesterId}_${rawDoc.subjectId}`);
      const data = applyPondokSchemeToAssessment(rawDoc, activeScheme);
      const score = data.finalScore ?? data.score ?? null;
      if (score !== null && score !== undefined) {
        eRaporMap.set(key, score);
        if (data.subjectId) subjectsWithData.add(data.subjectId);
      }
    });

    const dedupedHistorical = deduplicateAssessmentByKey(
      historicalAssList.filter((item) => !item.classId || item.classId === classId),
      (item) => `${item.subjectId}_${item.studentId}_SEQ${item.semesterSequence}`,
      (item) => item.score !== null && item.score !== undefined
    );

    const historicalMap = new Map<string, number>();
    dedupedHistorical.forEach((item, key) => {
      if (item.score !== null && item.score !== undefined) {
        historicalMap.set(key, item.score);
        if (item.subjectId) subjectsWithData.add(item.subjectId);
      }
    });

    // Align displayed subjects with subjects offered in this class (plus any subject with saved scores)
    if (classDocData && (!allowedSubjectIds || allowedSubjectIds.length === 0)) {
      const [classSchedulesSnap, matrixSnap] = await Promise.all([
        getDocs(query(collection(db, "schedules"), where("classId", "==", classId))).catch(() => null),
        getDocs(collection(db, "curriculum_matrix")).catch(() => null)
      ]);
      const classSchedules: any[] = [];
      if (classSchedulesSnap) {
        classSchedulesSnap.forEach((d) => classSchedules.push({ id: d.id, ...d.data() }));
      }
      const curriculumMatrix: any[] = [];
      if (matrixSnap) {
        matrixSnap.forEach((d) => curriculumMatrix.push({ id: d.id, ...d.data() }));
      }
      const scopedSubjects = subjects.filter(
        (sub) =>
          subjectsWithData.has(sub.id) ||
          isSubjectOfferedInClass({
            cls: classDocData,
            subject: sub,
            curriculumMatrix,
            schedules: classSchedules
          })
      );
      if (scopedSubjects.length > 0) {
        subjects = scopedSubjects;
      }
    }

    // Apply consistent e-Rapor subject ordering (Umum order then Pondok order)
    const umumSubs = applySubjectOrder(
      subjects.filter((s) => classifySubjectType(s) === "UMUM"),
      currentSettings.subjectOrderUmum
    );
    const pondokSubs = applySubjectOrder(
      subjects.filter((s) => classifySubjectType(s) === "PONDOK"),
      currentSettings.subjectOrderPondok
    );
    subjects = [...umumSubs, ...pondokSubs];

    const entries: ERaporLegerEntry[] = [];
    const semesterCompletenessCount: { [seq: number]: { filled: number; total: number } } = {};

    columns.forEach(col => {
      semesterCompletenessCount[col.sequence] = { filled: 0, total: 0 };
    });

    for (const student of students) {
      for (const subject of subjects) {
        const semesterScores: { [seq: number]: ERaporLegerSemesterScore } = {};
        const subType = classifySubjectType(subject);

        columns.forEach(col => {
          let finalVal: number | null = null;
          let sourceVal: "ERAPOR" | "HISTORICAL" | "NONE" = "NONE";

          // Priority 1: Official e-Rapor
          if (col.academicYearId && col.semesterId) {
            const eRaporKey = `${col.academicYearId}_${col.semesterId}_${subject.id}_${student.id}`;
            if (eRaporMap.has(eRaporKey)) {
              finalVal = eRaporMap.get(eRaporKey)!;
              sourceVal = "ERAPOR";
            }
          }

          // Priority 2: Historical Assessment
          if (sourceVal === "NONE") {
            const histKey = `${subject.id}_${student.id}_SEQ${col.sequence}`;
            if (historicalMap.has(histKey)) {
              finalVal = historicalMap.get(histKey)!;
              sourceVal = "HISTORICAL";
            }
          }

          semesterScores[col.sequence] = {
            score: finalVal,
            source: sourceVal,
            academicYearId: col.academicYearId,
            semesterId: col.semesterId
          };

          semesterCompletenessCount[col.sequence].total += 1;
          if (sourceVal !== "NONE") {
            semesterCompletenessCount[col.sequence].filled += 1;
          }
        });

        entries.push({
          studentId: student.id,
          studentName: student.name,
          studentNis: student.nis || "",
          studentNisn: student.nisn || "",
          classId: classId,
          className: classDocData?.name || student.className || classId,
          subjectId: subject.id,
          subjectName: subject.name,
          subjectGroup: subject.group || "",
          subjectType: subType,
          semesterScores
        });
      }
    }

    const semesterCompleteness: { [seq: number]: number } = {};
    let totalFilledSlots = 0;
    let totalSlots = 0;

    columns.forEach(col => {
      const item = semesterCompletenessCount[col.sequence];
      const pct = item.total > 0 ? Math.round((item.filled / item.total) * 100) : 0;
      semesterCompleteness[col.sequence] = pct;
      totalFilledSlots += item.filled;
      totalSlots += item.total;
    });

    const completePercentage = totalSlots > 0 ? Math.round((totalFilledSlots / totalSlots) * 100) : 0;

    return {
      entries,
      columns,
      students,
      subjects,
      gradeLevel: resolvedGradeLevel || null,
      stats: {
        totalStudents: students.length,
        totalSubjects: subjects.length,
        totalEntries: entries.length,
        completePercentage,
        semesterCompleteness
      }
    };
  }
};

