import { 
  collection, 
  doc, 
  getDoc,
  getDocs, 
  setDoc,
  updateDoc, 
  query, 
  where,
  addDoc,
  serverTimestamp,
  writeBatch
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "../firebase/config";
import {
  TeacherAssignment,
  ActiveTeacherAssignmentPointer,
  ActiveSubjectTeachersPointer,
  CurriculumMatrix,
  Class
} from "../types";
import { semesterService } from "./semester.service";
import { normalizeGradeLevel } from "../utils/gradeLevelHelper";
import {
  sanitizeDocIdPart,
  buildAssignmentDocId,
  buildSubjectTeachersDocId,
  buildVersionedAssignmentDocId
} from "../utils/docIdHelper";
import { formatFirestoreErrorMessage } from "../utils/firestoreError";

export { sanitizeDocIdPart, buildAssignmentDocId, buildSubjectTeachersDocId, buildVersionedAssignmentDocId };

const COLLECTION_NAME = "teacher_assignments";
export const ACTIVE_COLLECTION_NAME = "active_teacher_assignments";
export const ACTIVE_SUBJECT_TEACHERS_COLLECTION = "active_subject_teachers";

/**
 * Helper to get today's date in YYYY-MM-DD format in Asia/Jakarta (WIB, UTC+7),
 * matching currentWibDateString() in firestore.rules.
 */
export function getTodayDateString(): string {
  const nowUtcMs = Date.now();
  const wibDate = new Date(nowUtcMs + 7 * 60 * 60 * 1000);
  const year = wibDate.getUTCFullYear();
  const month = String(wibDate.getUTCMonth() + 1).padStart(2, "0");
  const day = String(wibDate.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Helper to get the previous day in YYYY-MM-DD format (pure UTC date math, zero timezone skew).
 * Example: getPreviousDayString("2026-10-16") -> "2026-10-15"
 */
export function getPreviousDayString(dateStr: string): string {
  if (!dateStr || !dateStr.includes("-")) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  if (isNaN(y) || isNaN(m) || isNaN(d)) return "";
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() - 1);
  const prevY = date.getUTCFullYear();
  const prevM = String(date.getUTCMonth() + 1).padStart(2, "0");
  const prevD = String(date.getUTCDate()).padStart(2, "0");
  return `${prevY}-${prevM}-${prevD}`;
}

/**
 * Computes the deterministic active_teacher_assignments pointer document
 * for a single (academicYearId, semesterId, subjectId, classId) group.
 * Supports current active assignment, future effective-dated transitions,
 * expired assignments, and explicitly deactivated assignments.
 */
export function computeActiveAssignmentPointer(
  assignmentsForPair: TeacherAssignment[],
  todayStr: string = getTodayDateString(),
  updatedBy: string = "system"
): ActiveTeacherAssignmentPointer | null {
  if (!assignmentsForPair || assignmentsForPair.length === 0) return null;

  const sample = assignmentsForPair[0];
  const academicYearId = sample.academicYearId || "";
  const semesterId = sample.semesterId || "";
  const subjectId = sample.subjectId || "";
  const classId = sample.classId || "";

  if (!academicYearId || !semesterId || !subjectId || !classId) {
    return null;
  }

  const baseDocId = buildAssignmentDocId(academicYearId, semesterId, subjectId, classId);
  const now = new Date().toISOString();

  const sortAsc = (list: TeacherAssignment[]) =>
    [...list].sort((a, b) => {
      const effCmp = (a.effectiveFrom || "").localeCompare(b.effectiveFrom || "");
      if (effCmp !== 0) return effCmp;
      return (a.updatedAt || a.createdAt || "").localeCompare(b.updatedAt || b.createdAt || "");
    });

  const activeRecords = sortAsc(assignmentsForPair.filter((a) => a.isActive !== false));

  // All records explicitly deactivated -> block write access via pointer isActive: false
  if (activeRecords.length === 0) {
    const latestInactive = sortAsc(assignmentsForPair).slice(-1)[0];
    return {
      id: baseDocId,
      assignmentId: latestInactive?.id || baseDocId,
      academicYearId,
      semesterId,
      subjectId,
      subjectName: latestInactive?.subjectName || "",
      classId,
      className: latestInactive?.className || "",
      ...(latestInactive?.gradeLevel ? { gradeLevel: latestInactive.gradeLevel } : {}),
      teacherId: "",
      teacherName: "Belum Ditentukan",
      effectiveFrom: null,
      effectiveUntil: null,
      pendingAssignmentId: null,
      pendingTeacherId: null,
      pendingTeacherName: null,
      pendingEffectiveFrom: null,
      pendingEffectiveUntil: null,
      isActive: false,
      updatedAt: now,
      updatedBy
    };
  }

  const activeTodayCandidates = activeRecords.filter((a) => {
    const startOk = !a.effectiveFrom || a.effectiveFrom <= todayStr;
    const endOk = !a.effectiveUntil || a.effectiveUntil >= todayStr;
    return startOk && endOk;
  });

  const futureCandidates = activeRecords.filter(
    (a) => Boolean(a.effectiveFrom) && (a.effectiveFrom as string) > todayStr
  );

  const pastCandidates = activeRecords.filter(
    (a) => Boolean(a.effectiveUntil) && (a.effectiveUntil as string) < todayStr
  );

  // If all assignments have expired and no future replacement is scheduled, mark pointer inactive
  if (activeTodayCandidates.length === 0 && futureCandidates.length === 0 && pastCandidates.length > 0) {
    const latestExpired = pastCandidates[pastCandidates.length - 1];
    return {
      id: baseDocId,
      assignmentId: latestExpired.id || baseDocId,
      academicYearId,
      semesterId,
      subjectId,
      subjectName: latestExpired.subjectName || "",
      classId,
      className: latestExpired.className || "",
      ...(latestExpired.gradeLevel ? { gradeLevel: latestExpired.gradeLevel } : {}),
      teacherId: "",
      teacherName: "Belum Ditentukan",
      effectiveFrom: latestExpired.effectiveFrom || null,
      effectiveUntil: latestExpired.effectiveUntil || null,
      pendingAssignmentId: null,
      pendingTeacherId: null,
      pendingTeacherName: null,
      pendingEffectiveFrom: null,
      pendingEffectiveUntil: null,
      isActive: false,
      updatedAt: now,
      updatedBy
    };
  }

  const currentPrimary =
    activeTodayCandidates.length > 0
      ? activeTodayCandidates[activeTodayCandidates.length - 1]
      : activeRecords[0];

  const nextFuture = futureCandidates.length > 0 ? futureCandidates[0] : null;
  const includePending = Boolean(nextFuture && nextFuture.id !== currentPrimary.id);

  const cleanTeacherId =
    currentPrimary.teacherId &&
    currentPrimary.teacherId.trim() !== "" &&
    currentPrimary.teacherId.trim() !== "Belum Ditentukan" &&
    currentPrimary.teacherName !== "Belum Ditentukan"
      ? currentPrimary.teacherId.trim()
      : "";

  return {
    id: baseDocId,
    assignmentId: currentPrimary.id || baseDocId,
    academicYearId,
    semesterId,
    subjectId,
    subjectName: currentPrimary.subjectName || nextFuture?.subjectName || "",
    classId,
    className: currentPrimary.className || nextFuture?.className || "",
    ...(currentPrimary.gradeLevel || nextFuture?.gradeLevel
      ? { gradeLevel: currentPrimary.gradeLevel || nextFuture?.gradeLevel }
      : {}),
    teacherId: cleanTeacherId,
    teacherName: cleanTeacherId ? (currentPrimary.teacherName || "Guru Pengampu") : "Belum Ditentukan",
    effectiveFrom: currentPrimary.effectiveFrom || null,
    effectiveUntil: currentPrimary.effectiveUntil || null,
    pendingAssignmentId: includePending ? (nextFuture!.id || null) : null,
    pendingTeacherId:
      includePending &&
      nextFuture!.teacherId &&
      nextFuture!.teacherId.trim() !== "" &&
      nextFuture!.teacherId.trim() !== "Belum Ditentukan" &&
      nextFuture!.teacherName !== "Belum Ditentukan"
        ? nextFuture!.teacherId.trim()
        : null,
    pendingTeacherName: includePending ? (nextFuture!.teacherName || null) : null,
    pendingEffectiveFrom: includePending ? (nextFuture!.effectiveFrom || null) : null,
    pendingEffectiveUntil: includePending ? (nextFuture!.effectiveUntil || null) : null,
    isActive: true,
    updatedAt: now,
    updatedBy
  };
}

export interface TeacherDirectoryEntry {
  id: string;
  teacherId?: string;
  userId?: string;
  email?: string;
  isDeleted?: boolean;
}

function isWindowActiveForDate(
  effectiveFrom: string | null | undefined,
  effectiveUntil: string | null | undefined,
  todayStr: string
): boolean {
  const fromOk = !effectiveFrom || effectiveFrom.trim() === "" || todayStr >= effectiveFrom.trim();
  const untilOk = !effectiveUntil || effectiveUntil.trim() === "" || todayStr <= effectiveUntil.trim();
  return fromOk && untilOk;
}

/**
 * Computes the deterministic active_subject_teachers pointer document
 * for a single (academicYearId, semesterId, subjectId) across all classes (VII-IX).
 * Enables subject-scoped (non-class-restricted) Input Nilai authorization in Firestore Security Rules.
 */
export function computeActiveSubjectTeachersPointer(
  assignmentsForSubject: TeacherAssignment[],
  todayStr: string = getTodayDateString(),
  updatedBy: string = "system",
  teacherDirectory: TeacherDirectoryEntry[] = []
): ActiveSubjectTeachersPointer | null {
  if (!assignmentsForSubject || assignmentsForSubject.length === 0) return null;

  const sample = assignmentsForSubject.find(
    (a) => a.academicYearId && a.semesterId && a.subjectId
  );
  if (!sample) return null;

  const academicYearId = (sample.academicYearId || "").trim();
  const semesterId = (sample.semesterId || "").trim();
  const subjectId = (sample.subjectId || "").trim();
  if (!academicYearId || !semesterId || !subjectId) return null;

  const docId = buildSubjectTeachersDocId(academicYearId, semesterId, subjectId);
  const now = new Date().toISOString();

  const byClass = new Map<string, TeacherAssignment[]>();
  let subjectName = "";
  for (const a of assignmentsForSubject) {
    if (!subjectName && a.subjectName) subjectName = a.subjectName;
    const clsId = (a.classId || "").trim();
    if (!clsId) continue;
    const list = byClass.get(clsId) || [];
    list.push(a);
    byClass.set(clsId, list);
  }

  const rawTeacherIds = new Set<string>();
  const activeClassIds = new Set<string>();

  byClass.forEach((group, clsId) => {
    const ptr = computeActiveAssignmentPointer(group, todayStr, updatedBy);
    if (!ptr || ptr.isActive === false) return;

    const primaryTid = (ptr.teacherId || "").trim();
    if (
      primaryTid &&
      primaryTid !== "Belum Ditentukan" &&
      isWindowActiveForDate(ptr.effectiveFrom, ptr.effectiveUntil, todayStr)
    ) {
      rawTeacherIds.add(primaryTid);
      activeClassIds.add(clsId);
    }

    const pendingTid = (ptr.pendingTeacherId || "").trim();
    if (
      pendingTid &&
      pendingTid !== "Belum Ditentukan" &&
      isWindowActiveForDate(ptr.pendingEffectiveFrom, ptr.pendingEffectiveUntil, todayStr)
    ) {
      rawTeacherIds.add(pendingTid);
      activeClassIds.add(clsId);
    }
  });

  const teacherIds = new Set<string>(rawTeacherIds);
  const teacherUserIds = new Set<string>();
  const teacherEmails = new Set<string>();

  if (teacherDirectory.length > 0 && rawTeacherIds.size > 0) {
    const activeTeachers = teacherDirectory.filter((t) => t.isDeleted !== true);
    rawTeacherIds.forEach((tid) => {
      const matched = activeTeachers.find((t) => {
        const docKey = (t.id || "").trim();
        const codeKey = (t.teacherId || "").trim();
        const uidKey = (t.userId || "").trim();
        return docKey === tid || (codeKey !== "" && codeKey === tid) || (uidKey !== "" && uidKey === tid);
      });
      if (matched) {
        if (matched.id && matched.id.trim()) teacherIds.add(matched.id.trim());
        if (matched.teacherId && matched.teacherId.trim()) teacherIds.add(matched.teacherId.trim());
        if (matched.userId && matched.userId.trim()) teacherUserIds.add(matched.userId.trim());
        if (matched.email && matched.email.trim()) teacherEmails.add(matched.email.trim().toLowerCase());
      }
    });
  }

  const sortedTeacherIds = Array.from(teacherIds).sort();
  const sortedTeacherUserIds = Array.from(teacherUserIds).sort();
  const sortedTeacherEmails = Array.from(teacherEmails).sort();
  const sortedClassIds = Array.from(activeClassIds).sort();

  return {
    id: docId,
    academicYearId,
    semesterId,
    subjectId,
    subjectName,
    teacherIds: sortedTeacherIds,
    teacherUserIds: sortedTeacherUserIds,
    teacherEmails: sortedTeacherEmails,
    classIds: sortedClassIds,
    isActive: sortedTeacherIds.length > 0,
    updatedAt: now,
    updatedBy
  };
}

async function loadTeacherDirectorySafe(): Promise<TeacherDirectoryEntry[]> {
  try {
    const snap = await getDocs(collection(db, "teachers"));
    const entries: TeacherDirectoryEntry[] = [];
    snap.forEach((d) => {
      const data = d.data() as any;
      entries.push({
        id: d.id,
        teacherId: typeof data.teacherId === "string" ? data.teacherId : "",
        userId: typeof data.userId === "string" ? data.userId : "",
        email: typeof data.email === "string" ? data.email : "",
        isDeleted: data.isDeleted === true
      });
    });
    return entries;
  } catch {
    return [];
  }
}

async function writeSubjectTeachersPointerSafe(
  assignmentsForSubject: TeacherAssignment[],
  userId: string
): Promise<void> {
  try {
    const teacherDirectory = await loadTeacherDirectorySafe();
    const subjectPtr = computeActiveSubjectTeachersPointer(
      assignmentsForSubject,
      getTodayDateString(),
      userId,
      teacherDirectory
    );
    if (!subjectPtr) return;
    await setDoc(doc(db, ACTIVE_SUBJECT_TEACHERS_COLLECTION, subjectPtr.id), subjectPtr, { merge: true });
  } catch (err) {
    console.warn("[teacherAssignmentService] Non-fatal warning syncing active_subject_teachers pointer:", err);
  }
}

export interface TransitionTeacherAssignmentParams {
  academicYearId: string;
  semesterId: string;
  subjectId: string;
  subjectName?: string;
  classId: string;
  className?: string;
  gradeLevel?: "VII" | "VIII" | "IX";
  newTeacherId: string;
  newTeacherName: string;
  effectiveFrom: string; // YYYY-MM-DD
  notes?: string;
  userId?: string;
  userName?: string;
}

// Activity logging
async function logActivity(
  userId: string, 
  userName: string, 
  action: string, 
  docId: string, 
  description: string
) {
  try {
    const logsRef = collection(db, "activity_logs");
    await addDoc(logsRef, {
      userId,
      userName,
      action,
      collection: COLLECTION_NAME,
      documentId: docId,
      description,
      createdAt: serverTimestamp()
    });
  } catch (error) {
    console.error("Failed to write activity log for teacher assignment:", error);
  }
}

export const teacherAssignmentService = {
  /**
   * Create or upsert a teacher assignment
   */
  async createTeacherAssignment(
    data: Omit<TeacherAssignment, "id" | "createdAt" | "updatedAt">,
    userId: string = "system",
    userName: string = "System"
  ): Promise<TeacherAssignment> {
    const academicYearId = data.academicYearId || "";
    const semesterId = data.semesterId || "";
    const subjectId = data.subjectId || "";
    const classId = data.classId || "";

    if (!academicYearId || !semesterId || !subjectId || !classId) {
      throw new Error("academicYearId, semesterId, subjectId, dan classId wajib diisi!");
    }

    const docId = buildAssignmentDocId(academicYearId, semesterId, subjectId, classId);
    const docRef = doc(db, COLLECTION_NAME, docId);
    const now = new Date().toISOString();

    const assignmentPayload: TeacherAssignment = {
      ...data,
      id: docId,
      academicYearId,
      semesterId,
      subjectId,
      classId,
      isActive: data.isActive !== false,
      effectiveFrom: data.effectiveFrom || now.split("T")[0],
      effectiveUntil: data.effectiveUntil || null,
      createdAt: now,
      updatedAt: now,
      createdBy: userId,
      updatedBy: userId,
      createdByName: userName
    };

    try {
      const periodAssignments = await this.getTeacherAssignmentsByPeriod(academicYearId, semesterId);
      const siblingList = periodAssignments.filter(
        (a) => a.subjectId === subjectId && a.classId === classId && a.id !== docId
      );
      const pointer = computeActiveAssignmentPointer(
        [assignmentPayload, ...siblingList],
        getTodayDateString(),
        userId
      );

      const batch = writeBatch(db);
      batch.set(docRef, assignmentPayload, { merge: true });
      if (pointer) {
        const pointerRef = doc(db, ACTIVE_COLLECTION_NAME, docId);
        batch.set(pointerRef, pointer, { merge: true });
      }
      await batch.commit();

      const subjectAssignments = periodAssignments
        .filter((a) => a.subjectId === subjectId && a.id !== docId)
        .concat(assignmentPayload);
      await writeSubjectTeachersPointerSafe(subjectAssignments, userId);

      await logActivity(
        userId,
        userName,
        "ASSIGN_TEACHER_TO_CLASS",
        docId,
        `Menugaskan guru ${data.teacherName} pada mapel ${data.subjectName || subjectId} untuk kelas ${data.className || classId}`
      );
      return assignmentPayload;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTION_NAME);
      throw error;
    }
  },

  /**
   * Get all teacher assignments
   */
  async getTeacherAssignments(): Promise<TeacherAssignment[]> {
    const colRef = collection(db, COLLECTION_NAME);
    try {
      const snapshot = await getDocs(colRef);
      const items: TeacherAssignment[] = [];
      snapshot.forEach((d) => {
        items.push({ id: d.id, ...(d.data() as any) });
      });
      return items;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, COLLECTION_NAME);
      return [];
    }
  },

  /**
   * Get all deterministic active_teacher_assignments pointers
   */
  async getActiveTeacherAssignmentPointers(): Promise<ActiveTeacherAssignmentPointer[]> {
    const colRef = collection(db, ACTIVE_COLLECTION_NAME);
    try {
      const snapshot = await getDocs(colRef);
      const items: ActiveTeacherAssignmentPointer[] = [];
      snapshot.forEach((d) => {
        items.push({ id: d.id, ...(d.data() as any) });
      });
      return items;
    } catch (error) {
      console.error("Could not load active_teacher_assignments pointers:", error);
      throw new Error(
        formatFirestoreErrorMessage(
          error,
          "memuat penugasan guru aktif (active_teacher_assignments)"
        )
      );
    }
  },

  /**
   * Get teacher assignments by academic period
   */
  async getTeacherAssignmentsByPeriod(
    academicYearId: string,
    semesterId: string
  ): Promise<TeacherAssignment[]> {
    if (!academicYearId || !semesterId) return [];
    const colRef = collection(db, COLLECTION_NAME);
    try {
      const q = query(
        colRef,
        where("academicYearId", "==", academicYearId),
        where("semesterId", "==", semesterId)
      );
      const snapshot = await getDocs(q);
      const items: TeacherAssignment[] = [];
      snapshot.forEach((d) => {
        items.push({ id: d.id, ...(d.data() as any) });
      });
      return items;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, COLLECTION_NAME);
      return [];
    }
  },

  /**
   * Get deterministic active_teacher_assignments pointers by academic period
   */
  async getActiveTeacherAssignmentPointersByPeriod(
    academicYearId: string,
    semesterId: string
  ): Promise<ActiveTeacherAssignmentPointer[]> {
    if (!academicYearId || !semesterId) return [];
    const colRef = collection(db, ACTIVE_COLLECTION_NAME);
    try {
      const q = query(
        colRef,
        where("academicYearId", "==", academicYearId),
        where("semesterId", "==", semesterId)
      );
      const snapshot = await getDocs(q);
      const items: ActiveTeacherAssignmentPointer[] = [];
      snapshot.forEach((d) => {
        items.push({ id: d.id, ...(d.data() as any) });
      });
      return items;
    } catch (error) {
      console.error("Could not load active_teacher_assignments pointers by period:", error);
      throw new Error(
        formatFirestoreErrorMessage(
          error,
          "memuat penugasan guru aktif periode ini (active_teacher_assignments)"
        )
      );
    }
  },

  /**
   * Get deterministic active_subject_teachers pointers by academic period.
   * Gracefully returns [] if collection rules are not yet published on external Firestore.
   */
  async getActiveSubjectTeachersPointersByPeriod(
    academicYearId: string,
    semesterId: string
  ): Promise<ActiveSubjectTeachersPointer[]> {
    if (!academicYearId || !semesterId) return [];
    const colRef = collection(db, ACTIVE_SUBJECT_TEACHERS_COLLECTION);
    try {
      const q = query(
        colRef,
        where("academicYearId", "==", academicYearId),
        where("semesterId", "==", semesterId)
      );
      const snapshot = await getDocs(q);
      const items: ActiveSubjectTeachersPointer[] = [];
      snapshot.forEach((d) => {
        items.push({ id: d.id, ...(d.data() as any) });
      });
      return items;
    } catch (error) {
      console.warn("Could not load active_subject_teachers pointers by period:", error);
      return [];
    }
  },

  /**
   * Get teacher assignments for a specific class in a period
   */
  async getTeacherAssignmentsByClass(
    academicYearId: string,
    semesterId: string,
    classId: string
  ): Promise<TeacherAssignment[]> {
    if (!academicYearId || !semesterId || !classId) return [];
    const colRef = collection(db, COLLECTION_NAME);
    try {
      const q = query(
        colRef,
        where("academicYearId", "==", academicYearId),
        where("semesterId", "==", semesterId),
        where("classId", "==", classId)
      );
      const snapshot = await getDocs(q);
      const items: TeacherAssignment[] = [];
      snapshot.forEach((d) => {
        items.push({ id: d.id, ...(d.data() as any) });
      });
      return items;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, COLLECTION_NAME);
      return [];
    }
  },

  /**
   * Get teacher assignment for a specific subject and class in a period
   */
  async getTeacherAssignmentsBySubjectAndClass(
    academicYearId: string,
    semesterId: string,
    subjectId: string,
    classId: string
  ): Promise<TeacherAssignment | null> {
    if (!academicYearId || !semesterId || !subjectId || !classId) return null;
    const docId = buildAssignmentDocId(academicYearId, semesterId, subjectId, classId);
    try {
      const docSnap = await getDoc(doc(db, COLLECTION_NAME, docId));
      if (docSnap.exists()) {
        return { id: docSnap.id, ...(docSnap.data() as any) };
      }
      return null;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `${COLLECTION_NAME}/${docId}`);
      return null;
    }
  },

  /**
   * Get all teacher assignments (active and historical) for a specific subject and class in a period
   */
  async getAllTeacherAssignmentsBySubjectAndClass(
    academicYearId: string,
    semesterId: string,
    subjectId: string,
    classId: string
  ): Promise<TeacherAssignment[]> {
    if (!academicYearId || !semesterId || !subjectId || !classId) return [];
    const allInPeriod = await this.getTeacherAssignmentsByPeriod(academicYearId, semesterId);
    return allInPeriod
      .filter((a) => a.subjectId === subjectId && a.classId === classId && a.isActive !== false)
      .sort((a, b) => (a.effectiveFrom || "").localeCompare(b.effectiveFrom || ""));
  },

  /**
   * Update teacher assignment details and synchronize active_teacher_assignments pointer atomically.
   */
  async updateTeacherAssignment(
    id: string,
    updates: Partial<TeacherAssignment>,
    userId: string = "system",
    userName: string = "System"
  ): Promise<void> {
    const docRef = doc(db, COLLECTION_NAME, id);
    try {
      const now = new Date().toISOString();
      const updatePayload = {
        ...updates,
        updatedAt: now,
        updatedBy: userId
      };

      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists()) {
        const mergedTarget: TeacherAssignment = {
          id,
          ...(existingSnap.data() as TeacherAssignment),
          ...updatePayload
        };
        const periodAssignments =
          mergedTarget.academicYearId && mergedTarget.semesterId
            ? await this.getTeacherAssignmentsByPeriod(mergedTarget.academicYearId, mergedTarget.semesterId)
            : [];
        const siblings = periodAssignments.filter(
          (a) =>
            a.subjectId === mergedTarget.subjectId &&
            a.classId === mergedTarget.classId &&
            a.id !== id
        );
        const pointer = computeActiveAssignmentPointer(
          [mergedTarget, ...siblings],
          getTodayDateString(),
          userId
        );

        const batch = writeBatch(db);
        batch.update(docRef, updatePayload);
        if (pointer) {
          batch.set(doc(db, ACTIVE_COLLECTION_NAME, pointer.id), pointer, { merge: true });
        }
        await batch.commit();

        if (mergedTarget.subjectId) {
          const subjectAssignments = periodAssignments
            .filter((a) => a.subjectId === mergedTarget.subjectId && a.id !== id)
            .concat(mergedTarget);
          await writeSubjectTeachersPointerSafe(subjectAssignments, userId);
        }
      } else {
        await updateDoc(docRef, updatePayload);
      }

      await logActivity(
        userId,
        userName,
        "UPDATE_TEACHER_ASSIGNMENT",
        id,
        `Memperbarui penugasan guru (ID: ${id})`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${id}`);
      throw error;
    }
  },

  /**
   * Deactivate a teacher assignment (Soft-delete / nonaktif) and sync active pointer atomically.
   */
  async deactivateTeacherAssignment(
    id: string,
    userId: string = "system",
    userName: string = "System"
  ): Promise<void> {
    const docRef = doc(db, COLLECTION_NAME, id);
    try {
      const now = new Date().toISOString();
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists()) {
        const deactivatedTarget: TeacherAssignment = {
          id,
          ...(existingSnap.data() as TeacherAssignment),
          isActive: false,
          updatedAt: now,
          updatedBy: userId
        };
        const periodAssignments =
          deactivatedTarget.academicYearId && deactivatedTarget.semesterId
            ? await this.getTeacherAssignmentsByPeriod(
                deactivatedTarget.academicYearId,
                deactivatedTarget.semesterId
              )
            : [];
        const siblings = periodAssignments.filter(
          (a) =>
            a.subjectId === deactivatedTarget.subjectId &&
            a.classId === deactivatedTarget.classId &&
            a.id !== id
        );
        const pointer = computeActiveAssignmentPointer(
          [deactivatedTarget, ...siblings],
          getTodayDateString(),
          userId
        );

        const batch = writeBatch(db);
        batch.update(docRef, {
          isActive: false,
          updatedAt: now,
          updatedBy: userId
        });
        if (pointer) {
          batch.set(doc(db, ACTIVE_COLLECTION_NAME, pointer.id), pointer, { merge: true });
        }
        await batch.commit();

        if (deactivatedTarget.subjectId) {
          const subjectAssignments = periodAssignments
            .filter((a) => a.subjectId === deactivatedTarget.subjectId && a.id !== id)
            .concat(deactivatedTarget);
          await writeSubjectTeachersPointerSafe(subjectAssignments, userId);
        }
      } else {
        await updateDoc(docRef, {
          isActive: false,
          updatedAt: now,
          updatedBy: userId
        });
      }

      await logActivity(
        userId,
        userName,
        "DEACTIVATE_TEACHER_ASSIGNMENT",
        id,
        `Menonaktifkan penugasan guru (ID: ${id})`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${id}`);
      throw error;
    }
  },

  /**
   * TRANSITION TEACHER ASSIGNMENT (Tahap 4: Effective-Dated Assignment Versioning)
   * Replaces the active teacher for a subject and class starting on effectiveFrom (YYYY-MM-DD)
   * without deleting or overwriting historical assignment records.
   *
   * Logic:
   * 1. Validates inputs and effectiveFrom date format (YYYY-MM-DD).
   * 2. Checks existing assignments for (academicYearId, semesterId, subjectId, classId).
   * 3. Prevents duplicate assignment if the same transition parameters were already executed (Idempotent).
   * 4. Validates that newTeacherId is different from the active teacher.
   * 5. Checks for date collisions / overlaps:
   *    If any assignment starts on or after effectiveFrom (effectiveFrom >= targetEffectiveFrom),
   *    rejects with a clear error without overwriting.
   * 6. Closes the currently active assignment by setting its effectiveUntil = previousDay(effectiveFrom).
   * 7. Creates a new versioned assignment document with deterministic ID:
   *    buildVersionedAssignmentDocId(academicYearId, semesterId, subjectId, classId, effectiveFrom).
   * 8. Executes via writeBatch to guarantee atomicity.
   */
  async transitionTeacherAssignment(
    params: TransitionTeacherAssignmentParams
  ): Promise<TeacherAssignment> {
    const {
      academicYearId,
      semesterId,
      subjectId,
      classId,
      newTeacherId,
      newTeacherName,
      effectiveFrom,
      notes,
      userId = "system",
      userName = "System"
    } = params;

    if (!academicYearId || !semesterId || !subjectId || !classId) {
      throw new Error("academicYearId, semesterId, subjectId, dan classId wajib diisi!");
    }
    if (!newTeacherId || newTeacherId.trim() === "" || newTeacherName === "Belum Ditentukan") {
      throw new Error("Guru pengganti (newTeacherId) wajib dipilih!");
    }
    if (!effectiveFrom || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) {
      throw new Error("Format tanggal mulai pergantian guru (effectiveFrom) harus YYYY-MM-DD!");
    }

    // 1. Preload all assignments for this period and filter for this class + subject
    const periodAssignments = await this.getTeacherAssignmentsByPeriod(academicYearId, semesterId);
    const existing = periodAssignments.filter(
      (a) => a.subjectId === subjectId && a.classId === classId && a.isActive !== false
    );

    // 2. Duplicate Prevention / Idempotency check:
    // If an assignment already exists with this exact teacher and effectiveFrom, return it cleanly
    const exactDuplicate = existing.find(
      (a) => a.teacherId === newTeacherId && a.effectiveFrom === effectiveFrom
    );
    if (exactDuplicate) {
      return exactDuplicate;
    }

    // 3. Find the currently active assignment that covers effectiveFrom
    const activeCovering = existing.find((a) => {
      const startOk = !a.effectiveFrom || a.effectiveFrom <= effectiveFrom;
      const endOk = !a.effectiveUntil || a.effectiveUntil >= effectiveFrom;
      return startOk && endOk;
    });

    // 4. Validate that new teacher is not already the active teacher
    if (activeCovering && activeCovering.teacherId === newTeacherId) {
      throw new Error(`Guru pengganti (${newTeacherName}) sama dengan guru yang sedang aktif untuk kelas ini!`);
    }

    // 5. Overlap collision check:
    // Any existing assignment that starts on or after effectiveFrom is considered an illegal overlap
    const colliding = existing.find(
      (a) => a.effectiveFrom && a.effectiveFrom >= effectiveFrom && a.id !== activeCovering?.id
    );
    if (colliding) {
      throw new Error(
        `Tanggal mulai pergantian guru (${effectiveFrom}) bertabrakan dengan periode penugasan yang sudah ada (mulai ${colliding.effectiveFrom} oleh ${colliding.teacherName})!`
      );
    }

    // 6. Atomically close old assignment and create new versioned assignment
    const previousDay = getPreviousDayString(effectiveFrom);
    const now = new Date().toISOString();
    const batch = writeBatch(db);

    if (activeCovering && activeCovering.id) {
      const prevDocRef = doc(db, COLLECTION_NAME, activeCovering.id);
      batch.update(prevDocRef, {
        effectiveUntil: previousDay,
        updatedAt: now,
        updatedBy: userId
      });
    }

    const versionedDocId = buildVersionedAssignmentDocId(
      academicYearId,
      semesterId,
      subjectId,
      classId,
      effectiveFrom
    );
    const newDocRef = doc(db, COLLECTION_NAME, versionedDocId);

    const newAssignment: TeacherAssignment = {
      id: versionedDocId,
      academicYearId,
      semesterId,
      subjectId,
      subjectName: params.subjectName || activeCovering?.subjectName || "",
      classId,
      className: params.className || activeCovering?.className || "",
      ...(params.gradeLevel || activeCovering?.gradeLevel ? { gradeLevel: params.gradeLevel || activeCovering?.gradeLevel } : {}),
      teacherId: newTeacherId,
      teacherName: newTeacherName,
      effectiveFrom,
      effectiveUntil: null,
      isActive: true,
      notes: notes || `Pergantian guru dari ${activeCovering?.teacherName || "guru sebelumnya"} ke ${newTeacherName} mulai ${effectiveFrom}`,
      createdAt: now,
      updatedAt: now,
      createdBy: userId,
      updatedBy: userId,
      createdByName: userName
    };

    batch.set(newDocRef, newAssignment, { merge: true });

    // Compute updated active pointer for Firestore Security Rules & commit atomically
    const updatedPairList: TeacherAssignment[] = existing
      .map((a) =>
        activeCovering && a.id === activeCovering.id
          ? { ...a, effectiveUntil: previousDay, updatedAt: now, updatedBy: userId }
          : a
      )
      .concat(newAssignment);

    const pointer = computeActiveAssignmentPointer(updatedPairList, getTodayDateString(), userId);
    if (pointer) {
      batch.set(doc(db, ACTIVE_COLLECTION_NAME, pointer.id), pointer, { merge: true });
    }

    await batch.commit();

    const updatedSubjectAssignments: TeacherAssignment[] = periodAssignments
      .filter((a) => a.subjectId === subjectId)
      .map((a) =>
        activeCovering && a.id === activeCovering.id
          ? { ...a, effectiveUntil: previousDay, updatedAt: now, updatedBy: userId }
          : a
      )
      .concat(newAssignment);
    await writeSubjectTeachersPointerSafe(updatedSubjectAssignments, userId);

    await logActivity(
      userId,
      userName,
      "TRANSITION_TEACHER_ASSIGNMENT",
      versionedDocId,
      `Pergantian guru kelas ${newAssignment.className || classId} mapel ${newAssignment.subjectName || subjectId}: ${activeCovering?.teacherName || "Guru Lama"} -> ${newTeacherName} (Mulai: ${effectiveFrom})`
    );

    return newAssignment;
  },

  /**
   * CENTRAL TEACHER RESOLVER (Synchronous with preloaded assignments)
   * Resolves the teacher strictly following the 4-tier priority hierarchy:
   * 1. Priority 1: Active Teacher Assignment for (academicYearId + semesterId + subjectId + classId)
   *    - Date-aware if `date` (YYYY-MM-DD) is provided (effectiveFrom <= date && (!effectiveUntil || effectiveUntil >= date))
   *    - Current active assignment if `date` is omitted
   * 2. Priority 2: Grade-level legacy fallback from curriculum_matrix (teacherId_vii / viii / ix)
   * 3. Priority 3: Global legacy fallback from curriculum_matrix (teacherId)
   * 4. Priority 4: "Belum Ditentukan" (empty teacherId)
   */
  resolveTeacherAssignmentSync(params: {
    academicYearId?: string;
    semesterId?: string;
    subjectId: string;
    classId?: string;
    gradeLevel?: "VII" | "VIII" | "IX" | string;
    date?: string; // YYYY-MM-DD
    curriculumMatrixItem?: CurriculumMatrix | null;
    preloadedAssignments?: TeacherAssignment[];
  }): {
    teacherId: string;
    teacherName: string;
    source: "assignment" | "matrix_grade" | "matrix_global" | "unassigned";
    assignment?: TeacherAssignment;
  } {
    const {
      academicYearId,
      semesterId,
      subjectId,
      classId,
      gradeLevel,
      date,
      curriculumMatrixItem,
      preloadedAssignments = []
    } = params;

    // PRIORITAS 1: Cek teacher_assignments aktif
    if (classId && preloadedAssignments.length > 0) {
      const matching = preloadedAssignments.filter((a) => {
        const matchesSubject = a.subjectId === subjectId;
        const matchesClass = a.classId === classId;
        // If resolving for a specific date, allow past bounded periods (effectiveUntil set);
        // otherwise only include active records (a.isActive !== false)
        const matchesActive = Boolean(date) ? (a.isActive !== false || Boolean(a.effectiveUntil)) : a.isActive !== false;
        const matchesYear = !academicYearId || !a.academicYearId || a.academicYearId === academicYearId;
        const matchesSem = !semesterId || !a.semesterId || a.semesterId === semesterId;
        return matchesSubject && matchesClass && matchesActive && matchesYear && matchesSem;
      });

      if (matching.length > 0) {
        let matched: TeacherAssignment | undefined;

        if (date) {
          // Date-aware resolution: effectiveFrom <= date AND (!effectiveUntil || effectiveUntil >= date)
          const dateMatched = matching.filter((a) => {
            const startOk = !a.effectiveFrom || a.effectiveFrom <= date;
            const endOk = !a.effectiveUntil || a.effectiveUntil >= date;
            return startOk && endOk;
          });

          if (dateMatched.length > 0) {
            // Sort by latest effectiveFrom (prefer versioned assignment over legacy assignment)
            dateMatched.sort((a, b) => (b.effectiveFrom || "").localeCompare(a.effectiveFrom || ""));
            matched = dateMatched[0];
          }
        } else {
          // No date provided: strictly require an assignment active today (effectiveFrom <= today && (!effectiveUntil || effectiveUntil >= today))
          // Never leak future (effectiveFrom > today) or expired (effectiveUntil < today) records as active!
          const today = getTodayDateString();
          const activeToday = matching.filter((a) => {
            const startOk = !a.effectiveFrom || a.effectiveFrom <= today;
            const endOk = !a.effectiveUntil || a.effectiveUntil >= today;
            return startOk && endOk;
          });

          if (activeToday.length > 0) {
            activeToday.sort((a, b) => (b.effectiveFrom || "").localeCompare(a.effectiveFrom || ""));
            matched = activeToday[0];
          } else {
            return {
              teacherId: "",
              teacherName: "Belum Ditentukan",
              source: "unassigned",
              assignment: matching[0]
            };
          }
        }

        if (matched) {
          const cleanTid = matched.teacherId ? matched.teacherId.trim() : "";
          if (cleanTid !== "" && cleanTid !== "Belum Ditentukan" && matched.teacherName !== "Belum Ditentukan") {
            return {
              teacherId: cleanTid,
              teacherName: matched.teacherName || "Guru Pengampu",
              source: "assignment",
              assignment: matched
            };
          }
          // Assignment exists but teacher not yet selected (draft/unassigned)
          return {
            teacherId: "",
            teacherName: "Belum Ditentukan",
            source: "unassigned",
            assignment: matched
          };
        }
      }
    }

    // PRIORITAS 2: Cek fallback jenjang curriculum_matrix (teacherId_vii / viii / ix)
    if (curriculumMatrixItem) {
      const normGrade = normalizeGradeLevel(gradeLevel);

      if (curriculumMatrixItem.useDifferentTeachers) {
        if (normGrade === "VIII" && curriculumMatrixItem.teacherId_viii) {
          return {
            teacherId: curriculumMatrixItem.teacherId_viii,
            teacherName: curriculumMatrixItem.teacherName_viii || "Guru Pengampu",
            source: "matrix_grade"
          };
        }
        if (normGrade === "VII" && curriculumMatrixItem.teacherId_vii) {
          return {
            teacherId: curriculumMatrixItem.teacherId_vii,
            teacherName: curriculumMatrixItem.teacherName_vii || "Guru Pengampu",
            source: "matrix_grade"
          };
        }
        if (normGrade === "IX" && curriculumMatrixItem.teacherId_ix) {
          return {
            teacherId: curriculumMatrixItem.teacherId_ix,
            teacherName: curriculumMatrixItem.teacherName_ix || "Guru Pengampu",
            source: "matrix_grade"
          };
        }
      }

      // PRIORITAS 3: Cek fallback global curriculum_matrix (teacherId)
      if (curriculumMatrixItem.teacherId) {
        return {
          teacherId: curriculumMatrixItem.teacherId,
          teacherName: curriculumMatrixItem.teacherName || "Guru Pengampu",
          source: "matrix_global"
        };
      }
    }

    // PRIORITAS 4: Belum Ditentukan
    return {
      teacherId: "",
      teacherName: "Belum Ditentukan",
      source: "unassigned"
    };
  },

  /**
   * CENTRAL TEACHER RESOLVER (Asynchronous with Firestore fallback)
   */
  async resolveTeacherAssignment(params: {
    academicYearId?: string;
    semesterId?: string;
    subjectId: string;
    classId?: string;
    gradeLevel?: "VII" | "VIII" | "IX" | string;
    date?: string; // YYYY-MM-DD
    curriculumMatrixItem?: CurriculumMatrix | null;
    preloadedAssignments?: TeacherAssignment[];
  }): Promise<{
    teacherId: string;
    teacherName: string;
    source: "assignment" | "matrix_grade" | "matrix_global" | "unassigned";
    assignment?: TeacherAssignment;
  }> {
    // 1. If preloaded assignments exist, try sync resolution first
    if (params.preloadedAssignments && params.preloadedAssignments.length > 0) {
      const syncResult = this.resolveTeacherAssignmentSync(params);
      if (syncResult.source === "assignment" || (syncResult.source === "unassigned" && syncResult.assignment)) {
        return syncResult;
      }
    }

    // 2. Direct query by academic period (preloads all assignments in period to resolve synchronously)
    if (params.academicYearId && params.semesterId && params.classId) {
      const periodAssignments = await this.getTeacherAssignmentsByPeriod(
        params.academicYearId,
        params.semesterId
      );
      const syncResult = this.resolveTeacherAssignmentSync({
        ...params,
        preloadedAssignments: periodAssignments
      });
      if (syncResult.source === "assignment" || (syncResult.source === "unassigned" && syncResult.assignment)) {
        return syncResult;
      }
    }

    // 3. Fallback to sync resolver for Priorities 2, 3, and 4
    return this.resolveTeacherAssignmentSync(params);
  },

  /**
   * UTILITY / HELPER: Synchronize / generate missing assignments from CurriculumMatrix for all classes.
   * Strictly non-destructive: SKIPS any class-subject pair that already has an assignment!
   * System does NOT guess teachers; newly provisioned assignments have teacherName: "Belum Ditentukan".
   */
  async generateAssignmentsFromCurriculumMatrix(
    academicYearId: string,
    semesterId: string,
    classes: Class[],
    curriculumMatrix: CurriculumMatrix[],
    userId: string = "system",
    userName: string = "System"
  ): Promise<{ createdCount: number; skippedCount: number }> {
    if (!academicYearId || !semesterId || !classes.length || !curriculumMatrix.length) {
      return { createdCount: 0, skippedCount: 0 };
    }

    // 1. Preload existing assignments for this period in memory (avoid N+1 Firestore queries)
    const existing = await this.getTeacherAssignmentsByPeriod(academicYearId, semesterId);
    const existingMap = new Set(existing.map((a) => `${a.subjectId}_${a.classId}`));

    let createdCount = 0;
    let skippedCount = 0;

    const newAssignments: TeacherAssignment[] = [];
    const now = new Date().toISOString();

    for (const cls of classes) {
      if (cls.status !== "Aktif" || cls.isDeleted) continue;
      const classId = cls.id || cls.classId;
      const grade = cls.gradeLevel;

      for (const m of curriculumMatrix) {
        const key = `${m.subjectId}_${classId}`;
        // RULE: If assignment already exists, SKIP! Never overwrite existing assignments!
        if (existingMap.has(key)) {
          skippedCount++;
          continue;
        }

        const jp = grade === "VII" ? m.jp_vii : grade === "VIII" ? m.jp_viii : m.jp_ix;
        if (jp <= 0) continue; // Subject is not taught in this grade

        const docId = buildAssignmentDocId(academicYearId, semesterId, m.subjectId, classId);

        newAssignments.push({
          id: docId,
          academicYearId,
          semesterId,
          subjectId: m.subjectId,
          subjectName: m.subjectName,
          classId,
          className: cls.name,
          gradeLevel: grade,
          teacherId: "",
          teacherName: "Belum Ditentukan",
          isActive: true,
          effectiveFrom: null,
          effectiveUntil: null,
          notes: "Otomatis disiapkan via Sinkronisasi Matriks Kurikulum",
          createdAt: now,
          updatedAt: now,
          createdBy: userId,
          updatedBy: userId,
          createdByName: userName
        });

        existingMap.add(key);
        createdCount++;
      }
    }

    // 2. Batch write new assignments + active pointers in chunks of 220 pairs (440 ops < 500 limit)
    if (newAssignments.length > 0) {
      const CHUNK_SIZE = 220;
      for (let i = 0; i < newAssignments.length; i += CHUNK_SIZE) {
        const chunk = newAssignments.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const item of chunk) {
          const docRef = doc(db, COLLECTION_NAME, item.id!);
          batch.set(docRef, item, { merge: true });
          const ptr = computeActiveAssignmentPointer([item], getTodayDateString(), userId);
          if (ptr) {
            batch.set(doc(db, ACTIVE_COLLECTION_NAME, ptr.id), ptr, { merge: true });
          }
        }
        await batch.commit();
      }

      await logActivity(
        userId,
        userName,
        "SYNC_TEACHER_ASSIGNMENTS",
        `${academicYearId}_${semesterId}`,
        `Sinkronisasi otomatis membuat ${createdCount} penugasan rombel baru (Belum Ditentukan). ${skippedCount} penugasan dilewati (sudah ada).`
      );
    }

    return { createdCount, skippedCount };
  },

  /**
   * AUTOMATION: Automatically ensure teacher_assignments exist when a new class is created.
   * Finds all subjects in curriculum_matrix with JP > 0 for this class's grade level.
   * If assignment doesn't exist, creates with teacherId: "" and teacherName: "Belum Ditentukan".
   * Never overwrites existing assignments.
   */
  async ensureAssignmentsForClass(params: {
    classObj: Class;
    academicYearId?: string;
    semesterId?: string;
    userId?: string;
    userName?: string;
  }): Promise<{ createdCount: number; skippedCount: number }> {
    const { classObj, userId = "system", userName = "System" } = params;
    const classId = classObj.id || classObj.classId;
    const gradeLevel = classObj.gradeLevel;

    if (!classId || !gradeLevel) {
      return { createdCount: 0, skippedCount: 0 };
    }

    // Resolve period (academicYearId & semesterId)
    let academicYearId = params.academicYearId;
    let semesterId = params.semesterId;

    if (!academicYearId || !semesterId) {
      try {
        const semesters = await semesterService.getSemesters();
        const activeSem = semesters.find((s) => s.isActive) || semesters[0];
        if (activeSem) {
          academicYearId = academicYearId || activeSem.academicYearId;
          semesterId = semesterId || activeSem.id;
        }
      } catch (err) {
        console.warn("Could not retrieve active semester for class auto-assignment:", err);
      }
    }

    if (!academicYearId || !semesterId) {
      console.warn("No active academicYearId/semesterId found for ensureAssignmentsForClass");
      return { createdCount: 0, skippedCount: 0 };
    }

    // Fetch curriculum matrix
    const matrixColRef = collection(db, "curriculum_matrix");
    const matrixSnap = await getDocs(matrixColRef);
    const relevantSubjects: { subjectId: string; subjectName: string; jp: number }[] = [];

    matrixSnap.forEach((d) => {
      const data = d.data() as any;
      const jp = gradeLevel === "VII" ? (data.jp_vii || 0) : gradeLevel === "VIII" ? (data.jp_viii || 0) : (data.jp_ix || 0);
      if (jp > 0 && data.subjectId) {
        relevantSubjects.push({
          subjectId: data.subjectId,
          subjectName: data.subjectName || "",
          jp
        });
      }
    });

    if (relevantSubjects.length === 0) {
      return { createdCount: 0, skippedCount: 0 };
    }

    // Preload existing assignments for this class & period to avoid duplicates/overwrite
    const existing = await this.getTeacherAssignmentsByPeriod(academicYearId, semesterId);
    const existingKeys = new Set(existing.map((a) => `${a.subjectId}_${a.classId}`));

    let createdCount = 0;
    let skippedCount = 0;
    const now = new Date().toISOString();
    const batch = writeBatch(db);

    for (const subj of relevantSubjects) {
      const key = `${subj.subjectId}_${classId}`;
      if (existingKeys.has(key)) {
        skippedCount++;
        continue;
      }

      const docId = buildAssignmentDocId(academicYearId, semesterId, subj.subjectId, classId);
      const docRef = doc(db, COLLECTION_NAME, docId);

      const payload: TeacherAssignment = {
        id: docId,
        academicYearId,
        semesterId,
        subjectId: subj.subjectId,
        subjectName: subj.subjectName,
        classId,
        className: classObj.name,
        gradeLevel,
        teacherId: "",
        teacherName: "Belum Ditentukan",
        isActive: true,
        effectiveFrom: null,
        effectiveUntil: null,
        notes: "Otomatis dibuat saat penambahan rombel baru",
        createdAt: now,
        updatedAt: now,
        createdBy: userId,
        updatedBy: userId,
        createdByName: userName
      };

      batch.set(docRef, payload, { merge: true });
      const ptr = computeActiveAssignmentPointer([payload], getTodayDateString(), userId);
      if (ptr) {
        batch.set(doc(db, ACTIVE_COLLECTION_NAME, ptr.id), ptr, { merge: true });
      }
      existingKeys.add(key);
      createdCount++;
    }

    if (createdCount > 0) {
      await batch.commit();
      await logActivity(
        userId,
        userName,
        "AUTO_ASSIGN_NEW_CLASS",
        classId,
        `Otomatis menyiapkan ${createdCount} penugasan mata pelajaran (Belum Ditentukan) untuk kelas baru "${classObj.name}".`
      );
    }

    return { createdCount, skippedCount };
  },

  /**
   * AUTOMATION: Automatically ensure teacher_assignments exist when JP is added/updated for a grade in curriculum_matrix.
   * Detects all active classes in that grade level.
   * For any missing assignment, creates with teacherId: "" and teacherName: "Belum Ditentukan".
   * Never overwrites existing assignments.
   */
  async ensureAssignmentsForSubjectJP(params: {
    subjectId: string;
    subjectName: string;
    gradeLevel: "VII" | "VIII" | "IX";
    academicYearId?: string;
    semesterId?: string;
    userId?: string;
    userName?: string;
  }): Promise<{ createdCount: number; skippedCount: number }> {
    const { subjectId, subjectName, gradeLevel, userId = "system", userName = "System" } = params;

    if (!subjectId || !gradeLevel) {
      return { createdCount: 0, skippedCount: 0 };
    }

    // Resolve period
    let academicYearId = params.academicYearId;
    let semesterId = params.semesterId;

    if (!academicYearId || !semesterId) {
      try {
        const semesters = await semesterService.getSemesters();
        const activeSem = semesters.find((s) => s.isActive) || semesters[0];
        if (activeSem) {
          academicYearId = academicYearId || activeSem.academicYearId;
          semesterId = semesterId || activeSem.id;
        }
      } catch (err) {
        console.warn("Could not retrieve active semester for subject JP auto-assignment:", err);
      }
    }

    if (!academicYearId || !semesterId) {
      return { createdCount: 0, skippedCount: 0 };
    }

    // Fetch active classes for this grade level
    const classColRef = collection(db, "classes");
    const classSnap = await getDocs(classColRef);
    const targetClasses: Class[] = [];

    classSnap.forEach((d) => {
      const data = d.data() as any;
      if (data.isDeleted !== true && data.status !== "Nonaktif") {
        const clsNormGrade = normalizeGradeLevel(data.gradeLevel) !== "INVALID_GRADE_LEVEL"
          ? normalizeGradeLevel(data.gradeLevel)
          : normalizeGradeLevel(data.name);

        if (clsNormGrade === gradeLevel) {
          targetClasses.push({
            id: d.id,
            classId: d.id,
            ...data,
            name: data.name,
            gradeLevel: gradeLevel,
            status: data.status,
          } as Class);
        }
      }
    });

    if (targetClasses.length === 0) {
      return { createdCount: 0, skippedCount: 0 };
    }

    // Preload existing assignments for this period
    const existing = await this.getTeacherAssignmentsByPeriod(academicYearId, semesterId);
    const existingKeys = new Set(existing.map((a) => `${a.subjectId}_${a.classId}`));

    let createdCount = 0;
    let skippedCount = 0;
    const now = new Date().toISOString();
    const batch = writeBatch(db);

    for (const cls of targetClasses) {
      const classId = cls.id || cls.classId;
      const key = `${subjectId}_${classId}`;
      if (existingKeys.has(key)) {
        skippedCount++;
        continue;
      }

      const docId = buildAssignmentDocId(academicYearId, semesterId, subjectId, classId);
      const docRef = doc(db, COLLECTION_NAME, docId);

      const payload: TeacherAssignment = {
        id: docId,
        academicYearId,
        semesterId,
        subjectId,
        subjectName,
        classId,
        className: cls.name,
        gradeLevel,
        teacherId: "",
        teacherName: "Belum Ditentukan",
        isActive: true,
        effectiveFrom: null,
        effectiveUntil: null,
        notes: "Otomatis dibuat saat penambahan JP struktur kurikulum",
        createdAt: now,
        updatedAt: now,
        createdBy: userId,
        updatedBy: userId,
        createdByName: userName
      };

      batch.set(docRef, payload, { merge: true });
      const ptr = computeActiveAssignmentPointer([payload], getTodayDateString(), userId);
      if (ptr) {
        batch.set(doc(db, ACTIVE_COLLECTION_NAME, ptr.id), ptr, { merge: true });
      }
      existingKeys.add(key);
      createdCount++;
    }

    if (createdCount > 0) {
      await batch.commit();
      await logActivity(
        userId,
        userName,
        "AUTO_ASSIGN_SUBJECT_JP",
        subjectId,
        `Otomatis menyiapkan ${createdCount} penugasan untuk mapel "${subjectName}" (Tingkat ${gradeLevel}).`
      );
    }

    return { createdCount, skippedCount };
  },

  /**
   * Non-destructive, idempotent backfill/sync for active_teacher_assignments pointers
   * from existing & versioned teacher_assignments in a period.
   * Never modifies or deletes documents in teacher_assignments.
   */
  async syncActiveTeacherAssignmentPointers(
    academicYearId: string,
    semesterId: string,
    userId: string = "system"
  ): Promise<{ syncedCount: number; skippedCount: number }> {
    if (!academicYearId || !semesterId) {
      return { syncedCount: 0, skippedCount: 0 };
    }

    const periodAssignments = await this.getTeacherAssignmentsByPeriod(academicYearId, semesterId);
    if (periodAssignments.length === 0) {
      return { syncedCount: 0, skippedCount: 0 };
    }

    const existingPtrSnap = await getDocs(
      query(
        collection(db, ACTIVE_COLLECTION_NAME),
        where("academicYearId", "==", academicYearId),
        where("semesterId", "==", semesterId)
      )
    );
    const existingPtrMap = new Map<string, ActiveTeacherAssignmentPointer>();
    existingPtrSnap.forEach((d) => {
      existingPtrMap.set(d.id, { id: d.id, ...(d.data() as any) });
    });

    const grouped = new Map<string, TeacherAssignment[]>();
    for (const a of periodAssignments) {
      if (!a.academicYearId || !a.semesterId || !a.subjectId || !a.classId) continue;
      const key = buildAssignmentDocId(a.academicYearId, a.semesterId, a.subjectId, a.classId);
      const list = grouped.get(key) || [];
      list.push(a);
      grouped.set(key, list);
    }

    const todayStr = getTodayDateString();
    const toWrite: ActiveTeacherAssignmentPointer[] = [];
    let skippedCount = 0;

    grouped.forEach((group, baseDocId) => {
      const computed = computeActiveAssignmentPointer(group, todayStr, userId);
      if (!computed) return;
      const existing = existingPtrMap.get(baseDocId);
      const isIdentical =
        existing &&
        existing.assignmentId === computed.assignmentId &&
        (existing.teacherId || "") === (computed.teacherId || "") &&
        (existing.effectiveFrom || null) === (computed.effectiveFrom || null) &&
        (existing.effectiveUntil || null) === (computed.effectiveUntil || null) &&
        (existing.pendingAssignmentId || null) === (computed.pendingAssignmentId || null) &&
        (existing.pendingTeacherId || null) === (computed.pendingTeacherId || null) &&
        (existing.pendingEffectiveFrom || null) === (computed.pendingEffectiveFrom || null) &&
        (existing.pendingEffectiveUntil || null) === (computed.pendingEffectiveUntil || null) &&
        Boolean(existing.isActive) === Boolean(computed.isActive);

      if (isIdentical) {
        skippedCount++;
      } else {
        toWrite.push(computed);
      }
    });

    const CHUNK_SIZE = 400;
    for (let i = 0; i < toWrite.length; i += CHUNK_SIZE) {
      const chunk = toWrite.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const ptr of chunk) {
        batch.set(doc(db, ACTIVE_COLLECTION_NAME, ptr.id), ptr, { merge: true });
      }
      await batch.commit();
    }

    // Secondary non-blocking backfill for subject-scoped cross-class pointers (active_subject_teachers)
    try {
      const [teacherDirectory, existingSubPtrs] = await Promise.all([
        loadTeacherDirectorySafe(),
        this.getActiveSubjectTeachersPointersByPeriod(academicYearId, semesterId)
      ]);
      const existingSubPtrMap = new Map<string, ActiveSubjectTeachersPointer>();
      existingSubPtrs.forEach((p) => {
        existingSubPtrMap.set(p.id, p);
      });

      const groupedBySubject = new Map<string, TeacherAssignment[]>();
      for (const a of periodAssignments) {
        if (!a.academicYearId || !a.semesterId || !a.subjectId) continue;
        const subKey = buildSubjectTeachersDocId(a.academicYearId, a.semesterId, a.subjectId);
        const list = groupedBySubject.get(subKey) || [];
        list.push(a);
        groupedBySubject.set(subKey, list);
      }

      const subPtrsToWrite: ActiveSubjectTeachersPointer[] = [];
      const arraysEqual = (a?: string[], b?: string[]) => {
        const left = a || [];
        const right = b || [];
        return left.length === right.length && left.every((v, idx) => v === right[idx]);
      };

      groupedBySubject.forEach((group, subDocId) => {
        const computed = computeActiveSubjectTeachersPointer(group, todayStr, userId, teacherDirectory);
        if (!computed) return;
        const existing = existingSubPtrMap.get(subDocId);
        const isIdentical =
          existing &&
          Boolean(existing.isActive) === Boolean(computed.isActive) &&
          arraysEqual(existing.teacherIds, computed.teacherIds) &&
          arraysEqual(existing.teacherUserIds, computed.teacherUserIds) &&
          arraysEqual(existing.teacherEmails, computed.teacherEmails) &&
          arraysEqual(existing.classIds, computed.classIds);
        if (!isIdentical) {
          subPtrsToWrite.push(computed);
        }
      });

      for (let i = 0; i < subPtrsToWrite.length; i += CHUNK_SIZE) {
        const chunk = subPtrsToWrite.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const ptr of chunk) {
          batch.set(doc(db, ACTIVE_SUBJECT_TEACHERS_COLLECTION, ptr.id), ptr, { merge: true });
        }
        await batch.commit();
      }
    } catch (subSyncErr) {
      console.warn("[teacherAssignmentService] Non-fatal warning backfilling active_subject_teachers:", subSyncErr);
    }

    return { syncedCount: toWrite.length, skippedCount };
  },

  /**
   * Alias for createTeacherAssignment (upsert)
   */
  async setTeacherAssignment(
    data: Omit<TeacherAssignment, "id" | "createdAt" | "updatedAt">,
    userId: string = "system",
    userName: string = "System"
  ): Promise<TeacherAssignment> {
    return this.createTeacherAssignment(data, userId, userName);
  },

  buildAssignmentDocId(
    academicYearId: string,
    semesterId: string,
    subjectId: string,
    classId: string
  ): string {
    return buildAssignmentDocId(academicYearId, semesterId, subjectId, classId);
  }
};

export const resolveTeacherAssignmentSync = teacherAssignmentService.resolveTeacherAssignmentSync.bind(teacherAssignmentService);
export const resolveTeacherAssignment = teacherAssignmentService.resolveTeacherAssignment.bind(teacherAssignmentService);
export const transitionTeacherAssignment = teacherAssignmentService.transitionTeacherAssignment.bind(teacherAssignmentService);
