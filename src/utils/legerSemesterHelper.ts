import type { AcademicYear, Semester } from "../types";
import type { ERaporLegerSemesterColumn } from "../types/eRapor.types";
import { normalizeGradeLevel } from "./gradeLevelHelper";

export type SmpGradeToken = "VII" | "VIII" | "IX";
export type SemesterParity = "GANJIL" | "GENAP";

/**
 * Resolves a class grade value ("7", "VII", "Kelas 8A", "IX B", etc.)
 * into a canonical SMP grade token ("VII" | "VIII" | "IX") or null.
 */
export function resolveLegerGradeToken(
  ...candidates: Array<string | number | null | undefined>
): SmpGradeToken | null {
  for (const raw of candidates) {
    if (raw === null || raw === undefined) continue;
    const norm = normalizeGradeLevel(String(raw));
    if (norm === "VII" || norm === "VIII" || norm === "IX") {
      return norm;
    }
  }
  return null;
}

/**
 * Determines whether a Semester object represents Semester Ganjil (S1 / 1 / Ganjil)
 * or Semester Genap (S2 / 2 / Genap).
 */
export function resolveSemesterParity(
  semester: Pick<Semester, "code" | "name"> | null | undefined
): SemesterParity | null {
  if (!semester) return null;
  const code = String(semester.code || "").trim().toUpperCase();
  if (code === "S1" || code === "1" || code === "GANJIL") return "GANJIL";
  if (code === "S2" || code === "2" || code === "GENAP") return "GENAP";

  const name = String(semester.name || "").trim().toLowerCase();
  if (name.includes("ganjil") || /\b1\b/.test(name) || name.includes("s1")) {
    return "GANJIL";
  }
  if (name.includes("genap") || /\b2\b/.test(name) || name.includes("s2")) {
    return "GENAP";
  }
  return null;
}

/**
 * Maps an SMP grade level + semester parity (Ganjil/Genap) to the canonical
 * cumulative SMP semester sequence (1..6):
 * - Kelas VII  + Ganjil -> Semester 1 | Genap -> Semester 2
 * - Kelas VIII + Ganjil -> Semester 3 | Genap -> Semester 4
 * - Kelas IX   + Ganjil -> Semester 5 | Genap -> Semester 6
 */
export function getTargetSemesterSequenceForGrade(
  gradeLevel: SmpGradeToken | string | null | undefined,
  parity: SemesterParity
): number {
  const token = resolveLegerGradeToken(gradeLevel);
  const base = token === "IX" ? 5 : token === "VIII" ? 3 : 1;
  return parity === "GENAP" ? base + 1 : base;
}

/**
 * Returns the year offset (0 for VII, 1 for VIII, 2 for IX) within the 3-year SMP cycle.
 */
export function getGradeYearOffset(gradeLevel: SmpGradeToken | null): number {
  if (gradeLevel === "IX") return 2;
  if (gradeLevel === "VIII") return 1;
  return 0;
}

/**
 * Parses a sortable chronological key from an AcademicYear record (e.g. "2025/2026" -> 2025).
 */
export function getAcademicYearSortKey(ay: Pick<AcademicYear, "name" | "year" | "startDate">): number {
  const label = String(ay.name || ay.year || "").trim();
  const match = label.match(/\b(20\d{2})\b/);
  if (match) {
    return parseInt(match[1], 10);
  }
  if (ay.startDate) {
    const dt = Date.parse(ay.startDate);
    if (!Number.isNaN(dt)) return new Date(dt).getUTCFullYear();
  }
  return 0;
}

/**
 * Sorts academic years in chronological ascending order (oldest -> newest).
 */
export function sortAcademicYearsAscending(academicYears: AcademicYear[]): AcademicYear[] {
  return [...academicYears]
    .filter((ay) => ay.isDeleted !== true)
    .sort((a, b) => {
      const ka = getAcademicYearSortKey(a);
      const kb = getAcademicYearSortKey(b);
      if (ka !== kb) return ka - kb;
      return String(a.name || a.year || "").localeCompare(String(b.name || b.year || ""));
    });
}

/**
 * Finds the Ganjil (S1) and Genap (S2) semester records belonging to a specific academicYearId.
 */
export function findSemestersForAcademicYear(
  semesters: Semester[],
  academicYearId: string
): { ganjil?: Semester; genap?: Semester } {
  const aySems = semesters.filter(
    (s) => s.isDeleted !== true && s.academicYearId === academicYearId
  );
  const ganjil = aySems.find((s) => resolveSemesterParity(s) === "GANJIL");
  const genap = aySems.find((s) => resolveSemesterParity(s) === "GENAP");
  return { ganjil, genap };
}

export interface BuildGradeAwareLegerColumnsInput {
  gradeLevel?: string | null;
  academicYears: AcademicYear[];
  semesters: Semester[];
  anchorAcademicYearId?: string | null;
  maxSemesters?: number;
}

/**
 * Builds the 1..maxSemesters Leger columns accurately aligned to the selected class's
 * grade level and anchor (selected or active) academic year.
 *
 * Mapping guarantee for anchor academic year:
 * - Kelas VII  -> anchor AY maps to Sem 1 (Ganjil) & Sem 2 (Genap)
 * - Kelas VIII -> anchor AY maps to Sem 3 (Ganjil) & Sem 4 (Genap); prior AY (if any) maps to Sem 1-2
 * - Kelas IX   -> anchor AY maps to Sem 5 (Ganjil) & Sem 6 (Genap); prior AYs (if any) map to Sem 1-4
 *
 * If a prior or future academic year does not exist in `academicYears`, its column retains
 * `academicYearId: undefined` and `semesterId: undefined` (serving historical manual input only)
 * so active-year grades NEVER leak into the wrong semester sequence.
 */
export function buildGradeAwareLegerColumns(
  input: BuildGradeAwareLegerColumnsInput
): ERaporLegerSemesterColumn[] {
  const maxSemesters = Math.max(1, input.maxSemesters || 6);
  const sortedAYs = sortAcademicYearsAscending(input.academicYears || []);
  const gradeToken = resolveLegerGradeToken(input.gradeLevel);
  const gradeOffset = getGradeYearOffset(gradeToken);

  // Determine anchor Academic Year index
  let anchorIdx = -1;
  if (input.anchorAcademicYearId) {
    anchorIdx = sortedAYs.findIndex(
      (ay) => ay.id === input.anchorAcademicYearId || ay.academicYearId === input.anchorAcademicYearId
    );
  }
  if (anchorIdx < 0) {
    anchorIdx = sortedAYs.findIndex((ay) => ay.isActive === true);
  }
  if (anchorIdx < 0 && sortedAYs.length > 0) {
    anchorIdx = sortedAYs.length - 1;
  }

  const gradeLabels = ["Kelas VII", "Kelas VII", "Kelas VIII", "Kelas VIII", "Kelas IX", "Kelas IX"];
  const columns: ERaporLegerSemesterColumn[] = [];

  for (let seq = 1; seq <= maxSemesters; seq++) {
    const yearSlotIndex = Math.floor((seq - 1) / 2); // 0=VII, 1=VIII, 2=IX
    const parity: SemesterParity = seq % 2 === 1 ? "GANJIL" : "GENAP";
    const semTypeLabel = parity === "GANJIL" ? "Ganjil" : "Genap";
    const defaultGrade = gradeLabels[seq - 1] || `Tingkat ${yearSlotIndex + 1}`;

    let mappedAy: AcademicYear | undefined;
    let mappedSem: Semester | undefined;

    if (anchorIdx >= 0) {
      // If gradeToken is known, align anchor AY to the class's current grade slot.
      // If gradeToken is unknown (legacy fallback), map linearly from oldest AY as before.
      const targetAyIndex = gradeToken
        ? anchorIdx + (yearSlotIndex - gradeOffset)
        : yearSlotIndex;

      if (targetAyIndex >= 0 && targetAyIndex < sortedAYs.length) {
        mappedAy = sortedAYs[targetAyIndex];
        const ayId = mappedAy.id || mappedAy.academicYearId || "";
        const { ganjil, genap } = findSemestersForAcademicYear(input.semesters || [], ayId);
        mappedSem = parity === "GANJIL" ? ganjil : genap;
      }
    }

    const ayName = mappedAy?.name || mappedAy?.year;
    const subLabel = ayName
      ? `${defaultGrade} ${semTypeLabel} (${ayName})`
      : `${defaultGrade} ${semTypeLabel}`;

    columns.push({
      sequence: seq,
      label: `Sem ${seq}`,
      subLabel,
      academicYearId: mappedAy ? mappedAy.id || mappedAy.academicYearId : undefined,
      semesterId: mappedSem?.id,
      academicYearName: ayName,
      semesterName: mappedSem?.name
    });
  }

  return columns;
}

/**
 * Resolves which Leger semester sequence (1..6) corresponds to a specific
 * (academicYearId, semesterId) pair within the already-built grade-aware columns,
 * falling back to the grade+parity target sequence.
 */
export function resolveDefaultLegerSequence(params: {
  columns: ERaporLegerSemesterColumn[];
  gradeLevel?: string | null;
  academicYearId?: string | null;
  semester?: Pick<Semester, "id" | "code" | "name"> | null;
}): number {
  const { columns, gradeLevel, academicYearId, semester } = params;

  if (academicYearId && semester?.id) {
    const exact = columns.find(
      (c) => c.academicYearId === academicYearId && c.semesterId === semester.id
    );
    if (exact) return exact.sequence;
  }

  const parity = resolveSemesterParity(semester) || "GANJIL";
  const targetSeq = getTargetSemesterSequenceForGrade(gradeLevel, parity);
  const bySeq = columns.find((c) => c.sequence === targetSeq);
  return bySeq ? bySeq.sequence : columns[0]?.sequence || 1;
}

/**
 * Parses a comparable timestamp (ms) from updatedAt/createdAt for deterministic
 * deduplication when multiple assessment documents exist for the same key.
 */
export function parseRecordTimestampMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof value === "object" && value !== null) {
    const obj = value as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === "function") {
      try {
        return obj.toMillis();
      } catch {
        return 0;
      }
    }
    if (typeof obj.seconds === "number") {
      return obj.seconds * 1000;
    }
  }
  return 0;
}

/**
 * Deduplicates assessment records by a composite key, keeping the most recently updated
 * record (and preferring records with a non-null score when timestamps tie).
 */
export function deduplicateAssessmentByKey<T extends { updatedAt?: unknown; createdAt?: unknown }>(
  records: T[],
  getKey: (record: T) => string,
  hasValidScore?: (record: T) => boolean
): Map<string, T> {
  const map = new Map<string, T>();
  for (const rec of records) {
    const key = getKey(rec);
    if (!key) continue;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, rec);
      continue;
    }
    const existingTs = parseRecordTimestampMs(existing.updatedAt ?? existing.createdAt);
    const nextTs = parseRecordTimestampMs(rec.updatedAt ?? rec.createdAt);

    if (nextTs > existingTs) {
      map.set(key, rec);
    } else if (nextTs === existingTs && hasValidScore) {
      if (!hasValidScore(existing) && hasValidScore(rec)) {
        map.set(key, rec);
      }
    }
  }
  return map;
}
