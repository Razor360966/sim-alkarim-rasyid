export interface ExtracurricularGradeInputTarget {
  grade?: string | null;
  progress?: string | null;
  notes?: string | null;
  participationStatus?: string | null;
}

export interface ExtracurricularGradeValidationResult {
  valid: boolean;
  normalized: string;
  error?: string;
}

/**
 * Valid letter grade format:
 * 1 to 3 alphabetic characters with optional trailing '+' or '-' (e.g. A, B, C, D, E, A+, A-, B+, B-, AB, BC, SB).
 * Rejects numbers (e.g. "85"), placeholders ("-"), and prose descriptions ("Sangat baik dalam berlatih").
 */
const LETTER_GRADE_PATTERN = /^[A-Za-z]{1,3}[+-]?$/;

export function isValidExtracurricularLetterGrade(rawGrade?: string | null): boolean {
  if (typeof rawGrade !== "string") return false;
  const trimmed = rawGrade.trim();
  if (!trimmed) return false;
  return LETTER_GRADE_PATTERN.test(trimmed);
}

export function validateExtracurricularLetterGrade(
  rawGrade?: string | null,
  options?: { allowEmpty?: boolean }
): ExtracurricularGradeValidationResult {
  const trimmed = typeof rawGrade === "string" ? rawGrade.trim() : "";

  if (!trimmed) {
    if (options?.allowEmpty) {
      return { valid: true, normalized: "" };
    }
    return {
      valid: false,
      normalized: "",
      error: "Nilai huruf wajib diisi (contoh: A, B, C, A-, B+)."
    };
  }

  if (/\d/.test(trimmed)) {
    return {
      valid: false,
      normalized: trimmed,
      error: "Nilai ekstrakurikuler harus berupa nilai huruf dari pengampu, bukan angka."
    };
  }

  if (!LETTER_GRADE_PATTERN.test(trimmed)) {
    return {
      valid: false,
      normalized: trimmed,
      error: "Format nilai harus berupa nilai huruf (1-3 huruf dengan opsional +/-, contoh: A, B+, AB), bukan deskripsi."
    };
  }

  // Return exact trimmed letter grade provided by instructor without altering case or converting to description.
  return {
    valid: true,
    normalized: trimmed
  };
}

/**
 * Resolves the display value for the "Nilai" column in HTML & PDF report cards.
 * Strictly returns the exact instructor-entered letter grade if valid, or "-" otherwise.
 * Never falls back to legacy description/progress/notes/participationStatus.
 */
export function resolveExtracurricularDisplayGrade(
  item?: ExtracurricularGradeInputTarget | null
): string {
  if (!item) return "-";
  if (isValidExtracurricularLetterGrade(item.grade)) {
    return item.grade!.trim();
  }
  return "-";
}

/**
 * Detects legacy description-only assessments that were stored before the letter-grade update.
 */
export function isLegacyExtracurricularAssessment(
  item?: ExtracurricularGradeInputTarget | null
): boolean {
  if (!item) return false;
  if (isValidExtracurricularLetterGrade(item.grade)) return false;
  return Boolean(
    (typeof item.progress === "string" && item.progress.trim().length > 0) ||
      (typeof item.notes === "string" && item.notes.trim().length > 0) ||
      (typeof item.participationStatus === "string" && item.participationStatus.trim().length > 0)
  );
}
