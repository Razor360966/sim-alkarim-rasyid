import { Student } from "../types";

export type RaporType = "UMUM" | "PONDOK";
export type RaporPrintScope = "ALL" | "SINGLE";

export interface RaporPrintSelectionState {
  reportType: RaporType;
  classId: string;
  scope: RaporPrintScope;
  selectedStudentId: string;
}

/**
 * Pure state transition when user changes class:
 * always resets selectedStudentId so no student from a previous class can leak across classes.
 */
export function transitionSelectionOnClassChange(
  prev: RaporPrintSelectionState,
  nextClassId: string
): RaporPrintSelectionState {
  if (prev.classId === nextClassId) return prev;
  return {
    ...prev,
    classId: nextClassId,
    selectedStudentId: ""
  };
}

/**
 * Pure state transition when user changes scope ("ALL" vs "SINGLE"):
 * clears selectedStudentId when switching to "ALL" so single-student state never lingers.
 */
export function transitionSelectionOnScopeChange(
  prev: RaporPrintSelectionState,
  nextScope: RaporPrintScope
): RaporPrintSelectionState {
  return {
    ...prev,
    scope: nextScope,
    selectedStudentId: nextScope === "ALL" ? "" : prev.selectedStudentId
  };
}

/**
 * Resolves the exact list of students that belong to the selected class and scope.
 * Strictly filters by classId to guarantee zero cross-class leakage.
 */
export function resolveScopedStudents(
  classStudents: Student[],
  classId: string,
  scope: RaporPrintScope,
  selectedStudentId?: string
): {
  students: Student[];
  error: string | null;
} {
  if (!classId) {
    return { students: [], error: "Silakan pilih kelas terlebih dahulu." };
  }

  const strictClassStudents = (classStudents || [])
    .filter((st) => Boolean(st?.id) && (!st.classId || st.classId === classId))
    .sort((a, b) => (a.name || "").localeCompare(b.name || "", "id-ID"));

  if (strictClassStudents.length === 0) {
    return {
      students: [],
      error: "Tidak ada siswa aktif pada kelas yang dipilih."
    };
  }

  if (scope === "ALL") {
    return { students: strictClassStudents, error: null };
  }

  if (!selectedStudentId) {
    return {
      students: [],
      error: "Silakan pilih satu siswa terlebih dahulu."
    };
  }

  const matched = strictClassStudents.find((st) => st.id === selectedStudentId);
  if (!matched) {
    return {
      students: [],
      error: "Siswa yang dipilih tidak ditemukan pada kelas aktif. Silakan pilih ulang."
    };
  }

  return { students: [matched], error: null };
}

/**
 * Sanitizes filename segments safely across Windows, macOS, Linux, and mobile browsers.
 */
export function sanitizeFilenameSegment(raw: string | null | undefined, fallback: string): string {
  const cleaned = (raw || "")
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/-+/g, "-")
    .replace(/^[_-]+|[_-]+$/g, "");
  return cleaned || fallback;
}

/**
 * Generates an informative, clean PDF filename for both single-student and all-student downloads.
 * Examples:
 * - Bulk Umum:   Rapor_Umum_Kelas_VII-A_Semester_Ganjil_2025-2026.pdf
 * - Single Umum: Rapor_Umum_Ahmad_Fauzan_Kelas_VII-A_Semester_Ganjil_2025-2026.pdf
 * - Bulk Pondok: Rapor_Pondok_Kelas_VII-A_Semester_Ganjil_2025-2026.pdf
 */
export function buildRaporPdfFilename(params: {
  reportType: RaporType;
  scope: RaporPrintScope;
  className: string;
  semester: string;
  academicYear: string;
  studentName?: string;
}): string {
  const typeLabel = params.reportType === "PONDOK" ? "Rapor_Pondok" : "Rapor_Umum";
  const cleanClass = sanitizeFilenameSegment(
    (params.className || "").replace(/^Kelas\s+/i, ""),
    "Kelas"
  );
  const cleanSemester = sanitizeFilenameSegment(
    (params.semester || "").replace(/^Semester\s+/i, ""),
    "Semester"
  );
  const cleanYear = sanitizeFilenameSegment(
    (params.academicYear || "").replace(/\//g, "-"),
    "Tahun_Ajaran"
  );

  if (params.scope === "SINGLE" && params.studentName?.trim()) {
    const cleanStudent = sanitizeFilenameSegment(params.studentName, "Siswa");
    return `${typeLabel}_${cleanStudent}_Kelas_${cleanClass}_Semester_${cleanSemester}_${cleanYear}.pdf`;
  }

  return `${typeLabel}_Kelas_${cleanClass}_Semester_${cleanSemester}_${cleanYear}.pdf`;
}
