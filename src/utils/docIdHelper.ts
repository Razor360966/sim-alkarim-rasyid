/**
 * Shared deterministic Firestore document ID sanitization and builders.
 * Must stay 100% consistent with sanitizeIdPart() in firestore.rules.
 */

export function sanitizeDocIdPart(val?: string | null): string {
  if (!val || typeof val !== "string") return "UNKNOWN";
  const cleaned = val
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "");
  return cleaned || "UNKNOWN";
}

export function buildAssignmentDocId(
  academicYearId: string,
  semesterId: string,
  subjectId: string,
  classId: string
): string {
  return [
    sanitizeDocIdPart(academicYearId),
    sanitizeDocIdPart(semesterId),
    sanitizeDocIdPart(subjectId),
    sanitizeDocIdPart(classId)
  ].join("_");
}

export function buildSubjectTeachersDocId(
  academicYearId: string,
  semesterId: string,
  subjectId: string
): string {
  return [
    sanitizeDocIdPart(academicYearId),
    sanitizeDocIdPart(semesterId),
    sanitizeDocIdPart(subjectId)
  ].join("_");
}

export function buildVersionedAssignmentDocId(
  academicYearId: string,
  semesterId: string,
  subjectId: string,
  classId: string,
  effectiveFrom: string
): string {
  const baseDocId = buildAssignmentDocId(academicYearId, semesterId, subjectId, classId);
  const safeDate = sanitizeDocIdPart(effectiveFrom);
  return `${baseDocId}_${safeDate}`;
}

export function buildClassVerificationDocId(
  academicYearId: string,
  semesterId: string,
  classId: string
): string {
  return [
    sanitizeDocIdPart(academicYearId),
    sanitizeDocIdPart(semesterId),
    sanitizeDocIdPart(classId)
  ].join("_");
}

export function buildPondokSchemeDocId(
  academicYearId: string,
  semesterId: string,
  classId: string,
  subjectId: string
): string {
  return [
    sanitizeDocIdPart(academicYearId),
    sanitizeDocIdPart(semesterId),
    sanitizeDocIdPart(classId),
    sanitizeDocIdPart(subjectId)
  ].join("_");
}

export function buildPondokAssessmentDocId(
  academicYearId: string,
  semesterId: string,
  classId: string,
  subjectId: string,
  studentId: string
): string {
  return [
    sanitizeDocIdPart(academicYearId),
    sanitizeDocIdPart(semesterId),
    sanitizeDocIdPart(classId),
    sanitizeDocIdPart(subjectId),
    sanitizeDocIdPart(studentId)
  ].join("_");
}

export function buildAssessmentDocId(
  academicYearId: string,
  semesterId: string,
  classId: string,
  subjectId: string,
  studentId: string
): string {
  return [
    sanitizeDocIdPart(academicYearId),
    sanitizeDocIdPart(semesterId),
    sanitizeDocIdPart(classId),
    sanitizeDocIdPart(subjectId),
    sanitizeDocIdPart(studentId)
  ].join("_");
}

export function buildExtracurricularAssessmentDocId(
  academicYearId: string,
  semesterId: string,
  extracurricularId: string,
  studentId: string
): string {
  return [
    sanitizeDocIdPart(academicYearId),
    sanitizeDocIdPart(semesterId),
    sanitizeDocIdPart(extracurricularId),
    sanitizeDocIdPart(studentId)
  ].join("_");
}

export function buildHomeroomNoteDocId(
  academicYearId: string,
  semesterId: string,
  classId: string,
  studentId: string
): string {
  return [
    sanitizeDocIdPart(academicYearId),
    sanitizeDocIdPart(semesterId),
    sanitizeDocIdPart(classId),
    sanitizeDocIdPart(studentId)
  ].join("_");
}

export function buildMusrifDevelopmentDocId(
  academicYearId: string,
  semesterId: string,
  studentId: string
): string {
  return [
    sanitizeDocIdPart(academicYearId),
    sanitizeDocIdPart(semesterId),
    sanitizeDocIdPart(studentId)
  ].join("_");
}

