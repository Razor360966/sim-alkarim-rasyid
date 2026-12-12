import { 
  collection, 
  getDocs, 
  writeBatch, 
  doc, 
  addDoc, 
  serverTimestamp,
  query,
  where,
  updateDoc,
  deleteDoc
} from "firebase/firestore";
import { db, auth, handleFirestoreError, OperationType } from "../firebase/config";
import { classService } from "./classService";
import { curriculumMatrixService } from "./curriculumMatrixService";
import { lessonPeriodService } from "./lessonPeriod.service";
import { schoolSettingsService } from "./schoolSettings.service";
import { academicYearService } from "./academicYear.service";
import { semesterService } from "./semester.service";
import { teacherService } from "./teacherService";
import { subjectService } from "./subjectService";
import { teacherAssignmentService } from "./teacherAssignment.service";
import { Schedule, TeacherAssignment, LessonPeriod, LessonPeriodType, CurriculumMatrix, Class } from "../types";
import {
  normalizeGradeLevel,
  getTargetJPFromMatrix,
  getCanonicalClassId,
  getCanonicalSlotKey,
  isSameSlot,
  isClassMatch,
  isScheduleForClass,
  formsContiguousSession
} from "../utils/gradeLevelHelper";

const COLLECTION_NAME = "schedules";

/**
 * Calculates the day before a given date string YYYY-MM-DD
 */
export function getPreviousDay(dateStr: string): string {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() - 1);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Resolves the active teacher for a schedule slot on a specific date YYYY-MM-DD
 * based on effective dates (effectiveFrom and effectiveUntil).
 * Prioritizes SSOT teacher_assignments collection when preloaded assignments are provided.
 * Fallback to embedded schedule.teacherAssignments and schedule.teacherId / schedule.teacherName for backward compatibility.
 */
export function resolveTeacherForScheduleDate(
  schedule: Schedule,
  dateStr: string,
  preloadedTeacherAssignments?: TeacherAssignment[]
): { teacherId: string; teacherName: string; assignment?: TeacherAssignment } {
  if (!schedule) {
    return { teacherId: "", teacherName: "" };
  }

  // 1. Check SSOT (teacher_assignments collection) if preloaded
  if (preloadedTeacherAssignments && preloadedTeacherAssignments.length > 0 && schedule.subjectId && schedule.classId) {
    const resolved = teacherAssignmentService.resolveTeacherAssignmentSync({
      academicYearId: schedule.academicYearId,
      semesterId: schedule.semesterId,
      subjectId: schedule.subjectId,
      classId: schedule.classId,
      date: dateStr,
      preloadedAssignments: preloadedTeacherAssignments
    });
    if (resolved.source === "assignment" && resolved.teacherId && resolved.teacherName !== "Belum Ditentukan") {
      return {
        teacherId: resolved.teacherId,
        teacherName: resolved.teacherName,
        assignment: resolved.assignment
      };
    }
  }

  const assignments = schedule.teacherAssignments;
  if (Array.isArray(assignments) && assignments.length > 0) {
    // PATCH 4: Only consider assignments matching current schedule's subject if subjectId is specified
    const matchingAssignments = assignments.filter(a => !a.subjectId || !schedule.subjectId || a.subjectId === schedule.subjectId);

    if (matchingAssignments.length > 0) {
      // Sort assignments: newest effectiveFrom first
      const sorted = [...matchingAssignments].sort((a, b) => (b.effectiveFrom || "").localeCompare(a.effectiveFrom || ""));

      // Find assignment matching target date
      const matched = sorted.find(a => {
        const isAfterStart = !a.effectiveFrom || a.effectiveFrom <= dateStr;
        const isBeforeEnd = !a.effectiveUntil || a.effectiveUntil >= dateStr;
        return isAfterStart && isBeforeEnd;
      });

      if (matched && matched.teacherId) {
        return {
          teacherId: matched.teacherId,
          teacherName: matched.teacherName,
          assignment: matched
        };
      }
    }
  }

  return {
    teacherId: schedule.teacherId || "",
    teacherName: schedule.teacherName || ""
  };
}

/**
 * Checks if a specific teacher is active for a schedule on a given date
 */
export function isTeacherActiveForScheduleOnDate(
  schedule: Schedule,
  teacherId: string,
  dateStr: string
): boolean {
  if (!schedule || !teacherId) return false;
  const resolved = resolveTeacherForScheduleDate(schedule, dateStr);
  return resolved.teacherId === teacherId;
}

/**
 * Validates that a new assignment does not overlap with existing assignments
 */
export function validateNoAssignmentOverlap(
  existingAssignments: TeacherAssignment[] = [],
  newAssignment: { teacherId: string; effectiveFrom: string; effectiveUntil?: string | null },
  excludeIndex?: number
): { isValid: boolean; error?: string } {
  const newStart = newAssignment.effectiveFrom;
  const newEnd = newAssignment.effectiveUntil || "9999-12-31";

  if (newAssignment.effectiveUntil && newAssignment.effectiveUntil < newStart) {
    return {
      isValid: false,
      error: `Tanggal selesai (${newAssignment.effectiveUntil}) tidak boleh lebih awal dari tanggal mulai (${newStart}).`
    };
  }

  for (let i = 0; i < existingAssignments.length; i++) {
    if (excludeIndex !== undefined && i === excludeIndex) continue;
    const existing = existingAssignments[i];
    const exStart = existing.effectiveFrom;
    const exEnd = existing.effectiveUntil || "9999-12-31";

    // Overlap condition: max(start1, start2) <= min(end1, end2)
    const maxStart = newStart > exStart ? newStart : exStart;
    const minEnd = newEnd < exEnd ? newEnd : exEnd;

    if (maxStart <= minEnd) {
      return {
        isValid: false,
        error: `Penugasan baru (${newStart} s/d ${newAssignment.effectiveUntil || "seterusnya"}) bentrok dengan penugasan yang sudah ada (${existing.teacherName}: ${exStart} s/d ${existing.effectiveUntil || "seterusnya"}).`
      };
    }
  }

  return { isValid: true };
}

// Log schedule activities to "activity_logs" collection
export async function logScheduleActivity(
  userId: string, 
  userName: string, 
  action: string, 
  description: string
) {
  try {
    const logsRef = collection(db, "activity_logs");
    await addDoc(logsRef, {
      userId,
      userName,
      action,
      collection: COLLECTION_NAME,
      description,
      createdAt: serverTimestamp()
    });
  } catch (error) {
    console.error("Failed to write schedule activity log:", error);
  }
}

export interface ScheduleMetrics {
  totalTeachers: number;
  totalClasses: number;
  totalSubjects: number;
  totalJpScheduled: number;
  totalJpRequired: number;
  totalSlots: number;
  teacherConflicts: number;
  classConflicts: number;
  emptySlots: number;
  schedulePercentage: number;
  qualityScore: number;
  unassignedTasks: any[];
}

export const scheduleService = {
  // 1. Get all schedules for active Academic Year & Semester (SSoT: 1 Slot = 1 Canonical Schedule)
  async getSchedules(academicYearId?: string, semesterId?: string): Promise<Schedule[]> {
    if (!auth?.currentUser) return [];
    try {
      let q = query(collection(db, COLLECTION_NAME));
      if (academicYearId) {
        q = query(collection(db, COLLECTION_NAME), where("academicYearId", "==", academicYearId));
      }
      const [querySnapshot, classes] = await Promise.all([
        getDocs(q),
        classService.getClasses().catch(() => [] as Class[])
      ]);

      const rawSchedules: Schedule[] = [];
      querySnapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (!semesterId || data.semesterId === semesterId) {
          rawSchedules.push({
            id: docSnap.id,
            ...data
          } as Schedule);
        }
      });

      // Canonical slot deduplication: 1 real slot = 1 schedule instance
      const slotMap = new Map<string, Schedule>();
      rawSchedules.forEach((sch) => {
        const slotKey = getCanonicalSlotKey(sch, classes);
        if (!slotMap.has(slotKey)) {
          slotMap.set(slotKey, sch);
        } else {
          const current = slotMap.get(slotKey)!;
          // Selection heuristic for duplicate documents in Firestore:
          // 1. Prefer locked schedule
          // 2. Prefer schedule with assigned subject & teacher
          // 3. Prefer newer updatedAt / createdAt
          let preferNew = false;
          if (!current.isLocked && sch.isLocked) {
            preferNew = true;
          } else if (current.isLocked === sch.isLocked) {
            const curComplete = Boolean(current.subjectId && current.teacherId);
            const schComplete = Boolean(sch.subjectId && sch.teacherId);
            if (!curComplete && schComplete) {
              preferNew = true;
            } else if (curComplete === schComplete) {
              const curTime = current.updatedAt || current.createdAt || "";
              const schTime = sch.updatedAt || sch.createdAt || "";
              if (schTime > curTime) {
                preferNew = true;
              }
            }
          }
          if (preferNew) {
            slotMap.set(slotKey, sch);
          }
        }
      });

      return Array.from(slotMap.values());
    } catch (error) {
      return handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
    }
  },

  // 1b. Self-healing maintenance utility: cleans duplicate schedules in Firestore
  async cleanDuplicateSchedules(
    academicYearId: string,
    semesterId: string,
    operatorId: string = "system",
    operatorName: string = "System Maintenance"
  ): Promise<{ cleanedCount: number; duplicateSlotsCount: number }> {
    try {
      const q = query(
        collection(db, COLLECTION_NAME),
        where("academicYearId", "==", academicYearId)
      );
      const [snapshot, classes] = await Promise.all([
        getDocs(q),
        classService.getClasses().catch(() => [] as Class[])
      ]);

      const slotGroups = new Map<string, { id: string; ref: any; data: Schedule }[]>();

      snapshot.docs.forEach((docSnap) => {
        const data = docSnap.data() as Schedule;
        if (!semesterId || data.semesterId === semesterId) {
          const slotKey = getCanonicalSlotKey(data, classes);
          if (!slotGroups.has(slotKey)) {
            slotGroups.set(slotKey, []);
          }
          slotGroups.get(slotKey)!.push({ id: docSnap.id, ref: docSnap.ref, data });
        }
      });

      let cleanedCount = 0;
      let duplicateSlotsCount = 0;
      const batchOps: Array<(batch: any) => void> = [];

      slotGroups.forEach((docs, slotKey) => {
        if (docs.length > 1) {
          duplicateSlotsCount++;
          // Sort to determine canonical winner
          docs.sort((a, b) => {
            if (a.data.isLocked && !b.data.isLocked) return -1;
            if (!a.data.isLocked && b.data.isLocked) return 1;
            const aComp = (a.data.subjectId && a.data.teacherId) ? 1 : 0;
            const bComp = (b.data.subjectId && b.data.teacherId) ? 1 : 0;
            if (aComp !== bComp) return bComp - aComp;
            const aTime = a.data.updatedAt || a.data.createdAt || "";
            const bTime = b.data.updatedAt || b.data.createdAt || "";
            return bTime.localeCompare(aTime);
          });

          // Winner is docs[0]; delete all redundant duplicates docs[1..n]
          for (let i = 1; i < docs.length; i++) {
            const toDelete = docs[i];
            batchOps.push((batch) => batch.delete(toDelete.ref));
            cleanedCount++;
          }
        }
      });

      if (batchOps.length > 0) {
        const chunkSize = 400;
        for (let i = 0; i < batchOps.length; i += chunkSize) {
          const chunk = batchOps.slice(i, i + chunkSize);
          const batchWrite = writeBatch(db);
          chunk.forEach((op) => op(batchWrite));
          await batchWrite.commit();
        }

        await logScheduleActivity(
          operatorId,
          operatorName,
          "CLEAN_DUPLICATES",
          `Membersihkan ${cleanedCount} dokumen jadwal terduplikasi dari ${duplicateSlotsCount} slot rombel.`
        );
      }

      return { cleanedCount, duplicateSlotsCount };
    } catch (error) {
      return handleFirestoreError(error, OperationType.WRITE, COLLECTION_NAME);
    }
  },

  // 2. Toggle locked state of a single schedule
  async toggleLockSchedule(id: string, isLocked: boolean, operatorId: string, operatorName: string): Promise<void> {
    try {
      const docRef = doc(db, COLLECTION_NAME, id);
      await updateDoc(docRef, {
        isLocked,
        updatedAt: new Date().toISOString()
      });
      
      await logScheduleActivity(
        operatorId,
        operatorName,
        isLocked ? "LOCK_SCHEDULE" : "UNLOCK_SCHEDULE",
        `Mengubah status kunci jadwal ${id} menjadi ${isLocked ? "TERKUNCI" : "TERBUKA"}.`
      );
    } catch (error) {
      return handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_NAME}/${id}`);
    }
  },

  // 3. Reset schedules for active Academic Year & Semester (keeping locked ones)
  async resetSchedules(
    academicYearId: string, 
    semesterId: string, 
    operatorId: string, 
    operatorName: string,
    classId?: string
  ): Promise<void> {
    try {
      const q = query(
        collection(db, COLLECTION_NAME), 
        where("academicYearId", "==", academicYearId),
        where("semesterId", "==", semesterId)
      );
      const snapshot = await getDocs(q);
      const deleteBatch = writeBatch(db);
      let count = 0;

      snapshot.docs.forEach((docSnap) => {
        const data = docSnap.data();
        const matchesClass = !classId || data.classId === classId;
        if (matchesClass && !data.isLocked) {
          deleteBatch.delete(docSnap.ref);
          count++;
        }
      });

      if (count > 0) {
        await deleteBatch.commit();
      }

      await logScheduleActivity(
        operatorId,
        operatorName,
        "RESET_SCHEDULE",
        classId 
          ? `Mereset ${count} slot jadwal untuk Kelas ${classId} (mempertahankan slot terkunci).`
          : `Mereset ${count} slot jadwal sekolah seluruh kelas (mempertahankan slot terkunci).`
      );
    } catch (error) {
      return handleFirestoreError(error, OperationType.DELETE, COLLECTION_NAME);
    }
  },

  // 4. Save bulk schedules using intelligent diff / upsert with Canonical Slot SSoT
  async saveSchedules(
    schedules: Schedule[], 
    academicYearId: string, 
    semesterId: string, 
    operatorId: string, 
    operatorName: string,
    classIdToOverwrite?: string,
    mode?: 'manual-edit' | 'auto-generate'
  ): Promise<void> {
    try {
      // 1. Query existing schedules in Firestore & classes for canonical resolution
      const q = query(
        collection(db, COLLECTION_NAME),
        where("academicYearId", "==", academicYearId)
      );
      const [snapshot, classes] = await Promise.all([
        getDocs(q),
        classService.getClasses().catch(() => [] as Class[])
      ]);
      
      // Filter by semesterId in memory
      const allExistingDocs = snapshot.docs.filter(docSnap => {
        const d = docSnap.data();
        return !semesterId || d.semesterId === semesterId;
      });

      // 2. Determine target existing docs scope based on classIdToOverwrite (SSOT isClassMatch)
      const targetExistingDocs = allExistingDocs.filter(docSnap => {
        const d = docSnap.data();
        if (!classIdToOverwrite || classIdToOverwrite === "ALL") return true;
        return isClassMatch(d.classId, classIdToOverwrite, classes);
      });

      // Group existing docs by canonical slot key: 1 slot may have legacy duplicates
      const existingDocsBySlot = new Map<string, { id: string; ref: any; data: Schedule }[]>();
      targetExistingDocs.forEach(docSnap => {
        const d = { id: docSnap.id, ...docSnap.data() } as Schedule;
        const slotKey = getCanonicalSlotKey(d, classes);
        if (!existingDocsBySlot.has(slotKey)) {
          existingDocsBySlot.set(slotKey, []);
        }
        existingDocsBySlot.get(slotKey)!.push({ id: docSnap.id, ref: docSnap.ref, data: d });
      });

      // 3. Determine target incoming schedules scope (SSOT isClassMatch)
      const filteredIncoming = schedules.filter(s => {
        const matchesAy = !s.academicYearId || s.academicYearId === academicYearId;
        const matchesSem = !s.semesterId || s.semesterId === semesterId;
        const matchesClass = !classIdToOverwrite || classIdToOverwrite === "ALL" || isClassMatch(s.classId, classIdToOverwrite, classes);
        return matchesAy && matchesSem && matchesClass;
      });

      // Deduplicate incoming schedules by canonical slot: 1 slot = 1 incoming item
      const incomingBySlot = new Map<string, Schedule>();
      filteredIncoming.forEach(s => {
        const slotKey = getCanonicalSlotKey(s, classes);
        if (!incomingBySlot.has(slotKey)) {
          incomingBySlot.set(slotKey, s);
        } else {
          // If incoming has duplicate, prefer locked or more complete
          const current = incomingBySlot.get(slotKey)!;
          if (!current.isLocked && s.isLocked) {
            incomingBySlot.set(slotKey, s);
          } else if (!current.subjectId && s.subjectId) {
            incomingBySlot.set(slotKey, s);
          }
        }
      });

      const claimedExistingDocIds = new Set<string>();
      const batchOps: Array<(batch: any) => void> = [];
      let updatedCount = 0;
      let addedCount = 0;
      let deletedCount = 0;

      // 4. Process incoming schedules (Match existing slot or create new)
      incomingBySlot.forEach((sched, slotKey) => {
        const existingDocsForSlot = existingDocsBySlot.get(slotKey) || [];

        // Determine matching canonical class entity to store canonical classId and proper name
        const matchedClass = classes.find(c => isClassMatch(c.id, sched.classId, classes));
        const canonicalClassId = matchedClass ? getCanonicalClassId(matchedClass) : (sched.classId || "");
        const canonicalClassName = matchedClass?.name || sched.className || "";

        let targetDocId = sched.id;
        let targetRef: any = null;
        let isExistingLocked = false;
        let existingAssignments: TeacherAssignment[] = [];
        let existingSubjectId = "";

        if (existingDocsForSlot.length > 0) {
          // Pick winner existing doc: prefer doc with exact ID match, or locked doc, or first doc
          const winnerDoc = existingDocsForSlot.find(d => d.id === sched.id) ||
                            existingDocsForSlot.find(d => d.data.isLocked) ||
                            existingDocsForSlot[0];
          
          targetDocId = winnerDoc.id;
          targetRef = winnerDoc.ref;
          isExistingLocked = Boolean(winnerDoc.data.isLocked);
          existingAssignments = winnerDoc.data.teacherAssignments || [];
          existingSubjectId = winnerDoc.data.subjectId || "";
          claimedExistingDocIds.add(winnerDoc.id);

          // Delete any extra duplicate documents that existed for this same slot in Firestore!
          for (const extraDoc of existingDocsForSlot) {
            if (extraDoc.id !== winnerDoc.id) {
              claimedExistingDocIds.add(extraDoc.id);
              batchOps.push((batch) => batch.delete(extraDoc.ref));
              deletedCount++;
            }
          }
        }

        // PATCH 3: Jika subjectId schedule baru BERBEDA dengan subjectId schedule sebelumnya,
        // JANGAN mewariskan teacherAssignments lama dari mata pelajaran sebelumnya.
        const isSubjectChanged = Boolean(
          existingSubjectId &&
          sched.subjectId &&
          existingSubjectId !== sched.subjectId
        );

        let finalTeacherAssignments: TeacherAssignment[] = [];
        if (sched.teacherAssignments && sched.teacherAssignments.length > 0) {
          finalTeacherAssignments = sched.teacherAssignments;
        } else if (!isSubjectChanged) {
          finalTeacherAssignments = existingAssignments;
        } else {
          // Subject changed: filter out any assignments that belonged to old subject
          finalTeacherAssignments = existingAssignments.filter(a => a.subjectId === sched.subjectId);
        }

        const cleanPayload = {
          academicYearId: sched.academicYearId || academicYearId,
          semesterId: sched.semesterId || semesterId,
          classId: canonicalClassId,
          className: canonicalClassName,
          day: sched.day || "",
          sequence: sched.sequence || 1,
          jp: sched.jp || `JP ${sched.sequence || 1}`,
          subjectId: sched.subjectId || "",
          subjectName: sched.subjectName || "",
          teacherId: sched.teacherId || "",
          teacherName: sched.teacherName || "",
          teacherAssignments: finalTeacherAssignments,
          isLocked: sched.isLocked || isExistingLocked,
          lessonPeriodId: sched.lessonPeriodId || "LPERIOD_FALLBACK",
          createdBy: sched.createdBy || operatorId,
          createdAt: sched.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

        if (targetRef) {
          // Update existing doc
          sched.id = targetDocId;
          batchOps.push((batch) => {
            batch.set(targetRef, { ...cleanPayload, id: targetDocId }, { merge: true });
          });
          updatedCount++;
        } else {
          // Create new doc
          const newDocRef = doc(collection(db, COLLECTION_NAME));
          sched.id = newDocRef.id;
          batchOps.push((batch) => {
            batch.set(newDocRef, {
              ...cleanPayload,
              id: newDocRef.id
            });
          });
          addedCount++;
        }
      });

      // 5. Identify deletions: docs in target scope that were NOT claimed by any incoming slot
      targetExistingDocs.forEach(docSnap => {
        if (!claimedExistingDocIds.has(docSnap.id)) {
          const data = docSnap.data();
          // Do NOT delete locked schedules unless explicitly reset
          if (!data.isLocked) {
            batchOps.push((batch) => batch.delete(docSnap.ref));
            deletedCount++;
          }
        }
      });

      // 6. Execute Batch Operations in Chunks (max 400 per batch)
      const chunkSize = 400;
      for (let i = 0; i < batchOps.length; i += chunkSize) {
        const chunk = batchOps.slice(i, i + chunkSize);
        const batchWrite = writeBatch(db);
        chunk.forEach(op => op(batchWrite));
        await batchWrite.commit();
      }

      const desc = mode === 'auto-generate' || (classIdToOverwrite && classIdToOverwrite !== "ALL")
        ? `Menyimpan jadwal hasil sinkronisasi (${addedCount} baru, ${updatedCount} diperbarui, ${deletedCount} dibersihkan/dihapus).`
        : `Menyimpan perubahan jadwal pelajaran (${updatedCount} diperbarui, ${addedCount} ditambahkan, ${deletedCount} dibersihkan/dihapus).`;

      await logScheduleActivity(
        operatorId,
        operatorName,
        "SAVE_SCHEDULE",
        desc
      );
    } catch (error) {
      return handleFirestoreError(error, OperationType.WRITE, COLLECTION_NAME);
    }
  },

  // 4b. Change teacher assignment with effective date for single or multiple slots
  async changeTeacherAssignment(params: {
    scheduleIds?: string[];
    classIds?: string[];
    subjectId?: string;
    academicYearId?: string;
    semesterId?: string;
    newTeacherId: string;
    newTeacherName: string;
    effectiveFrom: string; // YYYY-MM-DD
    effectiveUntil?: string | null;
    notes?: string;
    operatorId: string;
    operatorName: string;
  }): Promise<{ updatedCount: number }> {
    try {
      const {
        scheduleIds,
        classIds,
        subjectId,
        academicYearId,
        semesterId,
        newTeacherId,
        newTeacherName,
        effectiveFrom,
        effectiveUntil,
        notes,
        operatorId,
        operatorName
      } = params;

      // 1. Fetch relevant schedules
      const allSchedules = await this.getSchedules(academicYearId, semesterId);
      const targetSchedules = allSchedules.filter(s => {
        if (scheduleIds && scheduleIds.length > 0) {
          return scheduleIds.includes(s.id!);
        }
        const matchSubject = !subjectId || s.subjectId === subjectId;
        const matchClass = !classIds || classIds.length === 0 || classIds.includes(s.classId);
        return matchSubject && matchClass;
      });

      if (targetSchedules.length === 0) {
        throw new Error("Tidak ditemukan jadwal yang sesuai untuk pergantian guru pengampu.");
      }

      const todayStr = new Date().toISOString().split("T")[0];
      const previousDay = getPreviousDay(effectiveFrom);
      const timestamp = new Date().toISOString();
      const batch = writeBatch(db);
      let updatedCount = 0;

      for (const sched of targetSchedules) {
        if (!sched.id) continue;
        const currentAssignments: TeacherAssignment[] = Array.isArray(sched.teacherAssignments) 
          ? [...sched.teacherAssignments] 
          : [];

        // If there were no prior assignments in history, create baseline assignment from the schedule's original teacher
        if (currentAssignments.length === 0 && sched.teacherId) {
          currentAssignments.push({
            id: `assign_base_${sched.id}`,
            teacherId: sched.teacherId,
            teacherName: sched.teacherName,
            effectiveFrom: "2000-01-01", // Baseline
            effectiveUntil: previousDay,
            createdAt: sched.createdAt || timestamp,
            createdBy: sched.createdBy || operatorId,
            notes: "Penugasan awal semester"
          });
        } else {
          // Close out any currently active open assignment
          currentAssignments.forEach(a => {
            if (!a.effectiveUntil || a.effectiveUntil >= effectiveFrom) {
              if (a.effectiveFrom < effectiveFrom) {
                a.effectiveUntil = previousDay;
              }
            }
          });
        }

        // Add the new assignment
        const newAssignment: TeacherAssignment = {
          id: `assign_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          teacherId: newTeacherId,
          teacherName: newTeacherName,
          effectiveFrom,
          effectiveUntil: effectiveUntil || null,
          createdAt: timestamp,
          createdBy: operatorId,
          createdByName: operatorName,
          notes: notes || "Pergantian guru pengampu di tengah periode"
        };

        currentAssignments.push(newAssignment);

        // Sort assignments by effectiveFrom
        currentAssignments.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));

        // Determine active teacher for today to update base teacherId/teacherName for instant display
        const activeNow = resolveTeacherForScheduleDate({
          ...sched,
          teacherAssignments: currentAssignments
        }, todayStr);

        const docRef = doc(db, COLLECTION_NAME, sched.id);
        batch.update(docRef, {
          teacherAssignments: currentAssignments,
          teacherId: activeNow.teacherId || newTeacherId,
          teacherName: activeNow.teacherName || newTeacherName,
          updatedAt: timestamp
        });

        updatedCount++;
      }

      await batch.commit();

      // Sync transition to SSOT teacher_assignments collection
      const processedPairs = new Set<string>();
      for (const sched of targetSchedules) {
        if (sched.academicYearId && sched.semesterId && sched.subjectId && sched.classId) {
          const pairKey = `${sched.academicYearId}_${sched.semesterId}_${sched.subjectId}_${sched.classId}`;
          if (!processedPairs.has(pairKey)) {
            processedPairs.add(pairKey);
            try {
              await teacherAssignmentService.transitionTeacherAssignment({
                academicYearId: sched.academicYearId,
                semesterId: sched.semesterId,
                subjectId: sched.subjectId,
                subjectName: sched.subjectName,
                classId: sched.classId,
                className: sched.className,
                newTeacherId,
                newTeacherName,
                effectiveFrom,
                notes: notes || "Pergantian guru pengampu jadwal di tengah periode",
                userId: operatorId,
                userName: operatorName
              });
            } catch (syncErr) {
              console.warn(`Could not sync transitionTeacherAssignment for schedule pair ${pairKey}:`, syncErr);
            }
          }
        }
      }

      await logScheduleActivity(
        operatorId,
        operatorName,
        "CHANGE_TEACHER_ASSIGNMENT",
        `Mengganti guru pengampu menjadi ${newTeacherName} berlaku mulai ${effectiveFrom} untuk ${updatedCount} slot jadwal.`
      );

      return { updatedCount };
    } catch (error) {
      return handleFirestoreError(error, OperationType.WRITE, COLLECTION_NAME);
    }
  },

  // 4c. Delete assignment record from a schedule's history
  async deleteTeacherAssignment(
    scheduleId: string,
    assignmentId: string,
    operatorId: string,
    operatorName: string
  ): Promise<void> {
    try {
      const docRef = doc(db, COLLECTION_NAME, scheduleId);
      const snap = await getDocs(query(collection(db, COLLECTION_NAME), where("__name__", "==", scheduleId)));
      if (snap.empty) throw new Error("Jadwal tidak ditemukan.");
      const sched = { id: snap.docs[0].id, ...snap.docs[0].data() } as Schedule;
      
      const currentAssignments = (sched.teacherAssignments || []).filter(a => (a.id || a.effectiveFrom) !== assignmentId);
      const todayStr = new Date().toISOString().split("T")[0];
      const activeNow = resolveTeacherForScheduleDate({
        ...sched,
        teacherAssignments: currentAssignments
      }, todayStr);

      await updateDoc(docRef, {
        teacherAssignments: currentAssignments,
        teacherId: activeNow.teacherId || sched.teacherId,
        teacherName: activeNow.teacherName || sched.teacherName,
        updatedAt: new Date().toISOString()
      });

      await logScheduleActivity(
        operatorId,
        operatorName,
        "DELETE_TEACHER_ASSIGNMENT",
        `Menghapus riwayat penugasan guru pada jadwal ${scheduleId}.`
      );
    } catch (error) {
      return handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_NAME}/${scheduleId}`);
    }
  },

  // 5. Publish Schedules Log
  async publishSchedules(operatorId: string, operatorName: string, description: string): Promise<void> {
    await logScheduleActivity(operatorId, operatorName, "PUBLISH_SCHEDULE", description);
  },

  // 6. Core Scheduling algorithm (Pre-calculation & backtracking)
  async previewSchedule(
    academicYearId: string,
    semesterId: string,
    targetClassId?: string, // Optional: for generating a single class
    optimize?: boolean,
    customRules?: string
  ): Promise<{ schedules: Schedule[]; metrics: ScheduleMetrics }> {
    
    // --- STEP 1: FETCH ALL MASTER DATA ---
    const [
      classesList,
      teachersList,
      subjectsList,
      matrixList,
      periodsList,
      settings,
      assignmentsList
    ] = await Promise.all([
      classService.getClasses(),
      teacherService.getTeachers(),
      subjectService.getSubjects(),
      curriculumMatrixService.getCurriculumMatrix(),
      lessonPeriodService.getLessonPeriods(),
      schoolSettingsService.getSettings(),
      teacherAssignmentService.getTeacherAssignmentsByPeriod(academicYearId, semesterId)
    ]);

    // --- STEP 1b: PARSE CUSTOM RULES ---
    const teacherOffDays = new Map<string, Set<string>>();
    const subjectOffDays = new Map<string, Set<string>>();
    const subjectMorningPriority = new Set<string>();
    const customTeacherMaxHours = new Map<string, number>();

    if (customRules) {
      const lines = customRules.split("\n");
      const daysList = ["senin", "selasa", "rabu", "kamis", "jumat", "sabtu", "ahad"];
      
      lines.forEach(line => {
        const lowerLine = line.trim().toLowerCase();
        if (!lowerLine) return;
        
        // Find if any day is mentioned in this line
        const mentionedDays = daysList.filter(d => lowerLine.includes(d));
        
        // Match teachers
        teachersList.forEach(t => {
          const tNameLower = t.name.toLowerCase();
          if (lowerLine.includes(tNameLower)) {
            // Check if it's an off-day rule: e.g. "tidak mengajar", "libur", "dilarang", "jangan di hari", "off"
            if (mentionedDays.length > 0 && (lowerLine.includes("tidak") || lowerLine.includes("libur") || lowerLine.includes("jangan") || lowerLine.includes("dilarang") || lowerLine.includes("bukan") || lowerLine.includes("off"))) {
              if (!teacherOffDays.has(t.id)) teacherOffDays.set(t.id, new Set());
              mentionedDays.forEach(d => teacherOffDays.get(t.id)!.add(d));
            }
            
            // Check if it's a max JP rule: e.g. "maksimal 4 jp", "max 4 jp", "maksimum 4"
            const maxMatch = lowerLine.match(/(?:maksimal|maksimum|max|paling banyak|jam mengajar)\s*(\d+)/);
            if (maxMatch) {
              const limit = parseInt(maxMatch[1], 10);
              if (!isNaN(limit)) {
                customTeacherMaxHours.set(t.id, limit);
              }
            }
          }
        });

        // Match subjects
        subjectsList.forEach(s => {
          const sNameLower = s.name.toLowerCase();
          if (lowerLine.includes(sNameLower)) {
            // Check if off-day rule
            if (mentionedDays.length > 0 && (lowerLine.includes("tidak") || lowerLine.includes("dilarang") || lowerLine.includes("jangan") || lowerLine.includes("bukan") || lowerLine.includes("off"))) {
              if (!subjectOffDays.has(s.id)) subjectOffDays.set(s.id, new Set());
              mentionedDays.forEach(d => subjectOffDays.get(s.id)!.add(d));
            }
            // Check morning priority: e.g. "pagi", "awal", "prioritas"
            if (lowerLine.includes("pagi") || lowerLine.includes("awal") || lowerLine.includes("prioritas")) {
              subjectMorningPriority.add(s.id);
            }
          }
        });
      });
    }

    // Active Day filtering
    const activeDays = settings.activeDays || ["Sabtu", "Minggu", "Senin", "Selasa", "Rabu", "Kamis"];
    
    // Filtering down active/non-deleted classes and active lesson periods
    const classes = classesList.filter(c => c.status === "Aktif" && !c.isDeleted);
    const lessonPeriods = periodsList.filter(p => 
      p.type === LessonPeriodType.LESSON && 
      p.instructional &&
      activeDays.some(ad => ad.toLowerCase() === p.day.toLowerCase())
    );

    // Fetch existing schedules to implement Rule 21 (preserve locked) and Rule 22 (class specific)
    const existingSchedules = await this.getSchedules(academicYearId, semesterId);

    // --- STEP 2: BUILD CONSTRAINTS GRIDS ---
    // Track occupied slots in maps
    // key: classId_day_sequence -> subjectId
    const classOccupation = new Map<string, string>();
    // key: teacherId_day_sequence -> classId
    const teacherOccupation = new Map<string, string>();
    // key: teacherId_day -> current hours of teaching
    const teacherDailyHours = new Map<string, number>();

    // Lock schedules that we should preserve (deduplicated by canonical slot)
    const preservedSchedules: Schedule[] = [];
    const preservedSlotKeys = new Set<string>();

    existingSchedules.forEach((sched) => {
      // Determine if this schedule should be locked (preserved)
      let shouldPreserve = false;
      if (sched.isLocked || optimize) {
        shouldPreserve = true;
      } else if (targetClassId && !isClassMatch(sched.classId, targetClassId, classes)) {
        // Rule 22: Generate specific class leaves all other classes untouched
        shouldPreserve = true;
      }

      if (shouldPreserve) {
        const canonSlot = getCanonicalSlotKey(sched, classes);
        if (!preservedSlotKeys.has(canonSlot)) {
          preservedSlotKeys.add(canonSlot);
          preservedSchedules.push(sched);
          
          const dayLower = sched.day.toLowerCase();
          const canonClassId = getCanonicalClassId(sched.classId, classes);

          classOccupation.set(`${sched.classId}_${dayLower}_${sched.sequence}`, sched.subjectId);
          classOccupation.set(`${canonClassId}_${dayLower}_${sched.sequence}`, sched.subjectId);

          const matchedClassEntity = classes.find(c => isClassMatch(sched.classId, c, classes));
          if (matchedClassEntity?.name) {
            classOccupation.set(`${matchedClassEntity.name.toLowerCase()}_${dayLower}_${sched.sequence}`, sched.subjectId);
          }

          const teachSlotKey = `${sched.teacherId}_${dayLower}_${sched.sequence}`;
          teacherOccupation.set(teachSlotKey, canonClassId);

          const teachDayKey = `${sched.teacherId}_${dayLower}`;
          const currentHours = teacherDailyHours.get(teachDayKey) || 0;
          teacherDailyHours.set(teachDayKey, currentHours + 1);
        }
      }
    });

    // --- STEP 3: PREPARE SCHEDULING TASKS (Decomposition into blocks) ---
    interface SchedulingTask {
      classId: string;
      className: string;
      gradeLevel: string;
      subjectId: string;
      subjectName: string;
      teacherId: string;
      teacherName: string;
      totalJpRequired: number;
      assignedJpCount: number; // already assigned via locked schedules
      remainingJpCount: number; // to schedule
    }

    const tasksRaw: SchedulingTask[] = [];

    // Filter classes to schedule
    const classesToSchedule = targetClassId 
      ? classes.filter(c => isClassMatch(targetClassId, c, classes))
      : classes;

    // For each class, find curriculum matrix requirements
    classesToSchedule.forEach((cls) => {
      const normGrade = normalizeGradeLevel(cls.gradeLevel) !== "INVALID_GRADE_LEVEL"
        ? normalizeGradeLevel(cls.gradeLevel)
        : normalizeGradeLevel(cls.name);
      if (normGrade === "INVALID_GRADE_LEVEL") {
        console.warn(`[AutoScheduler] Class ${cls.name} has invalid gradeLevel "${cls.gradeLevel}". Skipping task creation.`);
        return;
      }
      const canonicalClassId = getCanonicalClassId(cls);
      
      // Get curriculum matrix items for this grade level
      const classMatrix = matrixList.filter(item => {
        const target = getTargetJPFromMatrix(item, normGrade);
        return target !== "INVALID_GRADE_LEVEL" && target > 0;
      });

      classMatrix.forEach((m) => {
        const reqJp = getTargetJPFromMatrix(m, normGrade);
        if (reqJp === "INVALID_GRADE_LEVEL" || reqJp <= 0) return;
        
        // Count how many JPs are already assigned to locked schedules for this class + subject
        const lockedJpCount = preservedSchedules.filter(s => 
          isScheduleForClass(s, cls, classes) && 
          s.subjectId === m.subjectId
        ).length;

        const remainingJp = Math.max(0, reqJp - lockedJpCount);

        // SSOT: Central Resolver with 4-tier hierarchy (teacher_assignments -> matrix_grade -> matrix_global -> fallback)
        const resolved = teacherAssignmentService.resolveTeacherAssignmentSync({
          academicYearId,
          semesterId,
          subjectId: m.subjectId,
          classId: canonicalClassId,
          gradeLevel: normGrade,
          curriculumMatrixItem: m,
          preloadedAssignments: assignmentsList
        });

        const resolvedTeacherId = resolved.teacherId || "GURU_ALM_01";
        const resolvedTeacherName = resolved.teacherName || "Guru Pengampu";

        // SSOT: Resolve active subject name from Master Subjects with safe fallback to curriculum_matrix snapshot
        const masterSubj = subjectsList.find(s => s.id === m.subjectId);
        const displaySubjectName = masterSubj?.name || m.subjectName;

        if (remainingJp > 0) {
          tasksRaw.push({
            classId: canonicalClassId,
            className: cls.name,
            gradeLevel: normGrade,
            subjectId: m.subjectId,
            subjectName: displaySubjectName,
            teacherId: resolvedTeacherId,
            teacherName: resolvedTeacherName,
            totalJpRequired: reqJp,
            assignedJpCount: lockedJpCount,
            remainingJpCount: remainingJp
          });
        }
      });
    });

    // Decompose tasks into blocks of size 1, 2, or 3
    interface BlockTask {
      classId: string;
      className: string;
      subjectId: string;
      subjectName: string;
      teacherId: string;
      teacherName: string;
      blockSize: number;
      isCore: boolean;
    }

    const decomposeJP = (jpCount: number, fallback: boolean): number[] => {
      if (jpCount <= 0) return [];
      if (jpCount === 1) return [1];
      if (jpCount === 2) return [2]; // Rule 4: Mapel 2 JP WAJIB berurutan
      if (jpCount === 3) return fallback ? [2, 1] : [3]; // Rule 5: 3 JP prioritizes 3, fallback 2+1
      if (jpCount === 4) return fallback ? [2, 1, 1] : [2, 2]; // Rule 6: 4 JP prioritizes 2+2
      if (jpCount === 5) return fallback ? [2, 2, 1] : [3, 2]; // Rule 7: 5 JP prioritizes 3+2
      if (jpCount === 6) return fallback ? [2, 2, 2] : [3, 3]; // Rule 8: 6 JP prioritizes 3+3, fallback 2+2+2
      
      // General decomposition for other larger blocks
      const list: number[] = [];
      let rem = jpCount;
      while (rem > 0) {
        if (rem >= 3) { list.push(3); rem -= 3; }
        else if (rem >= 2) { list.push(2); rem -= 2; }
        else { list.push(1); rem -= 1; }
      }
      return list;
    };

    // Helper to check core subject (Matematika, IPA, Bahasa Inggris)
    const isCoreSubject = (name: string): boolean => {
      const lower = name.toLowerCase();
      return lower.includes("matematika") || lower.includes("ipa") || lower.includes("sains") || lower.includes("inggris") || lower.includes("english");
    };

    // Construct the actual Block Tasks list
    let blockTasks: BlockTask[] = [];
    tasksRaw.forEach((task) => {
      const blockSizes = decomposeJP(task.remainingJpCount, false);
      const isCore = isCoreSubject(task.subjectName);
      blockSizes.forEach((size) => {
        blockTasks.push({
          classId: task.classId,
          className: task.className,
          subjectId: task.subjectId,
          subjectName: task.subjectName,
          teacherId: task.teacherId,
          teacherName: task.teacherName,
          blockSize: size,
          isCore
        });
      });
    });

    // Core Subject morning priority setting in settings:
    // If not explicitly set, default to true
    const corePriorityEnabled = (settings as any).prioritizeCoreSubjectsMorning !== false;

    // Sort block tasks:
    // 1. Largest block size first (Rule of thumb)
    // 2. Core subjects first
    // 3. Teachers with higher overall load (makes backtracking highly efficient)
    const teacherTotalRequirements = new Map<string, number>();
    blockTasks.forEach(bt => {
      teacherTotalRequirements.set(bt.teacherId, (teacherTotalRequirements.get(bt.teacherId) || 0) + bt.blockSize);
    });

    blockTasks.sort((a, b) => {
      if (a.blockSize !== b.blockSize) {
        return b.blockSize - a.blockSize; // Larger blocks first
      }
      if (a.isCore !== b.isCore) {
        return a.isCore ? -1 : 1; // Core subjects first
      }
      const loadA = teacherTotalRequirements.get(a.teacherId) || 0;
      const loadB = teacherTotalRequirements.get(b.teacherId) || 0;
      return loadB - loadA; // Higher total load first
    });

    // --- STEP 4: BACKTRACKING SOLVER ENGINE ---
    // Gather all valid lesson periods per day to find valid contiguous slots
    const periodsByDay = new Map<string, LessonPeriod[]>();
    activeDays.forEach(day => {
      const dayPeriods = lessonPeriods
        .filter(p => p.day.toLowerCase() === day.toLowerCase())
        .sort((a, b) => a.sequence - b.sequence);
      periodsByDay.set(day.toLowerCase(), dayPeriods);
    });

    const maxTeacherDailyJp = (settings as any).maxTeacherJp || 8; // Rule 10: Teacher daily maximum

    interface Placement {
      day: string;
      periods: LessonPeriod[];
    }

    // Find all valid contiguous placements for a task
    const findValidPlacementsForBlock = (task: BlockTask): Placement[] => {
      const validPlacements: Placement[] = [];

      activeDays.forEach((day) => {
        const dayLower = day.toLowerCase();
        const dayPeriods = periodsByDay.get(dayLower) || [];
        
        // --- Custom Rules Constraints ---
        // 1. Teacher off-day check
        const tOff = teacherOffDays.get(task.teacherId);
        if (tOff && tOff.has(dayLower)) {
          return;
        }
        
        // 2. Subject off-day check
        const sOff = subjectOffDays.get(task.subjectId);
        if (sOff && sOff.has(dayLower)) {
          return;
        }

        // Check Rule 9: Mapel yang sama tidak boleh muncul sebagai 2 sesi terpisah dalam satu hari.
        // Check existing occurrences of this subject on this day for this class
        const existingSequencesOnDay: number[] = [];
        for (let idx = 0; idx < dayPeriods.length; idx++) {
          const checkKey = `${task.classId}_${dayLower}_${dayPeriods[idx].sequence}`;
          if (classOccupation.get(checkKey) === task.subjectId) {
            existingSequencesOnDay.push(dayPeriods[idx].sequence);
          }
        }

        // If subject is already on this day and the incoming task is multi-block (>1 JP),
        // placing it would create either an over-budget session or disjoint sessions.
        if (existingSequencesOnDay.length > 0 && task.blockSize > 1) {
          return;
        }

        // Check if teacher has enough budget for the day (Rule 10 with Custom Rule priority limit)
        const teachDayKey = `${task.teacherId}_${dayLower}`;
        const currentTeacherHours = teacherDailyHours.get(teachDayKey) || 0;
        const teacherMaxLimit = customTeacherMaxHours.get(task.teacherId) ?? maxTeacherDailyJp;
        if (currentTeacherHours + task.blockSize > teacherMaxLimit) {
          return;
        }

        // Loop through starting indexes
        for (let i = 0; i <= dayPeriods.length - task.blockSize; i++) {
          const candidatePeriods: LessonPeriod[] = [];
          let isValid = true;

          for (let j = 0; j < task.blockSize; j++) {
            const currentPeriod = dayPeriods[i + j];
            
            // Check consecutive sequence number contiguity
            if (j > 0 && currentPeriod.sequence !== dayPeriods[i + j - 1].sequence + 1) {
              isValid = false;
              break;
            }

            // Exclude fixed activities: BREAK (Istirahat), ROUTINE, or non-instructional
            const isFixedActivity = currentPeriod.type === LessonPeriodType.ROUTINE ||
                                    currentPeriod.type === LessonPeriodType.BREAK ||
                                    !currentPeriod.instructional ||
                                    currentPeriod.title.toLowerCase().includes("istirahat") ||
                                    currentPeriod.title.toLowerCase().includes("apel") ||
                                    currentPeriod.title.toLowerCase().includes("upacara") ||
                                    currentPeriod.title.toLowerCase().includes("dhuha") ||
                                    currentPeriod.title.toLowerCase().includes("senam");
            if (isFixedActivity) {
              isValid = false;
              break;
            }

            // Check if slot is occupied for Class or Teacher
            const canonTaskClassId = getCanonicalClassId(task.classId, classes);
            const slotKey = `${task.classId}_${dayLower}_${currentPeriod.sequence}`;
            const canonSlotKey = `${canonTaskClassId}_${dayLower}_${currentPeriod.sequence}`;
            const teachSlotKey = `${task.teacherId}_${dayLower}_${currentPeriod.sequence}`;

            if (classOccupation.has(slotKey) || classOccupation.has(canonSlotKey) || teacherOccupation.has(teachSlotKey)) {
              isValid = false;
              break;
            }

            candidatePeriods.push(currentPeriod);
          }

          // If subject was already scheduled on this day, ensure candidate block forms
          // a contiguous single session (e.g. 1 JP + 1 JP = 2 JP session) without gaps
          if (isValid && existingSequencesOnDay.length > 0) {
            const candidateSeqs = candidatePeriods.map(p => p.sequence);
            const isContiguous = formsContiguousSession(existingSequencesOnDay, candidateSeqs);
            const totalCombined = existingSequencesOnDay.length + candidateSeqs.length;
            if (!isContiguous || totalCombined > 3) {
              isValid = false;
            }
          }

          if (isValid) {
            validPlacements.push({
              day,
              periods: candidatePeriods
            });
          }
        }
      });

      return validPlacements;
    };

    // Sort candidates using heuristics (Morning core priority, teacher balance)
    const sortPlacementsForBlock = (placements: Placement[], task: BlockTask) => {
      placements.sort((a, b) => {
        const teachDayKeyA = `${task.teacherId}_${a.day.toLowerCase()}`;
        const teachDayKeyB = `${task.teacherId}_${b.day.toLowerCase()}`;
        const hoursA = teacherDailyHours.get(teachDayKeyA) || 0;
        const hoursB = teacherDailyHours.get(teachDayKeyB) || 0;

        // Rule 11 Heuristic: Prefer days where the teacher is less busy to distribute load evenly!
        if (hoursA !== hoursB) {
          return hoursA - hoursB;
        }

        // Rule 12 Heuristic: Core subjects / Morning priority subjects prefer early sequences
        const firstSeqA = a.periods[0].sequence;
        const firstSeqB = b.periods[0].sequence;

        if (subjectMorningPriority.has(task.subjectId) || (corePriorityEnabled && task.isCore)) {
          return firstSeqA - firstSeqB; // Morning priority (lower sequence first)
        }

        return firstSeqA - firstSeqB; // Default to natural chronological order
      });
    };

    // Apply placements in state
    const applyPlacement = (task: BlockTask, placement: Placement, assignedList: Schedule[]) => {
      const dayLower = placement.day.toLowerCase();
      const canonClassId = getCanonicalClassId(task.classId, classes);
      
      placement.periods.forEach((period) => {
        const slotKey = `${task.classId}_${dayLower}_${period.sequence}`;
        const canonSlotKey = `${canonClassId}_${dayLower}_${period.sequence}`;
        const teachSlotKey = `${task.teacherId}_${dayLower}_${period.sequence}`;
        
        classOccupation.set(slotKey, task.subjectId);
        classOccupation.set(canonSlotKey, task.subjectId);
        teacherOccupation.set(teachSlotKey, canonClassId);

        const teachDayKey = `${task.teacherId}_${dayLower}`;
        teacherDailyHours.set(teachDayKey, (teacherDailyHours.get(teachDayKey) || 0) + 1);

        // Append to schedule list
        assignedList.push({
          academicYearId,
          semesterId,
          classId: canonClassId,
          className: task.className,
          day: placement.day,
          lessonPeriodId: period.id || "LPERIOD_FALLBACK",
          sequence: period.sequence,
          jp: period.title,
          subjectId: task.subjectId,
          subjectName: task.subjectName,
          teacherId: task.teacherId,
          teacherName: task.teacherName,
          isLocked: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          createdBy: "system"
        });
      });
    };

    // Remove placement from state
    const removePlacement = (task: BlockTask, placement: Placement, assignedList: Schedule[]) => {
      const dayLower = placement.day.toLowerCase();
      const canonClassId = getCanonicalClassId(task.classId, classes);
      const sequenceSet = new Set(placement.periods.map(p => p.sequence));

      placement.periods.forEach((period) => {
        const slotKey = `${task.classId}_${dayLower}_${period.sequence}`;
        const canonSlotKey = `${canonClassId}_${dayLower}_${period.sequence}`;
        const teachSlotKey = `${task.teacherId}_${dayLower}_${period.sequence}`;
        
        classOccupation.delete(slotKey);
        classOccupation.delete(canonSlotKey);
        teacherOccupation.delete(teachSlotKey);

        const teachDayKey = `${task.teacherId}_${dayLower}`;
        const currHours = teacherDailyHours.get(teachDayKey) || 1;
        teacherDailyHours.set(teachDayKey, currHours - 1);
      });

      // Filter in-place with isClassMatch to ensure clean rollback
      for (let i = assignedList.length - 1; i >= 0; i--) {
        const s = assignedList[i];
        if (isClassMatch(s.classId, task.classId, classes) && s.day.toLowerCase() === dayLower && sequenceSet.has(s.sequence)) {
          assignedList.splice(i, 1);
        }
      }
    };

    let bestAssignment: Schedule[] = [];
    let bestUnassigned: BlockTask[] = [];
    let bestSuccessCount = -1;

    let iterations = 0;
    const MAX_ITERATIONS = 3000;

    // Standard recursive backtracking
    const solve = (taskIdx: number, currentAssigned: Schedule[], skippedTasks: BlockTask[]): boolean => {
      iterations++;

      // Track the best partial solution found so far (most blocks placed)
      const successCount = currentAssigned.length;
      if (successCount > bestSuccessCount) {
        bestSuccessCount = successCount;
        bestAssignment = [...currentAssigned];
        bestUnassigned = [...skippedTasks, ...blockTasks.slice(taskIdx)];
      }

      // Base cases
      if (taskIdx >= blockTasks.length) {
        return true; // All tasks scheduled successfully!
      }

      if (iterations > MAX_ITERATIONS) {
        return false; // Iteration limit reached, halt to prevent locks
      }

      const task = blockTasks[taskIdx];
      const placements = findValidPlacementsForBlock(task);
      sortPlacementsForBlock(placements, task);

      for (const placement of placements) {
        applyPlacement(task, placement, currentAssigned);

        if (solve(taskIdx + 1, currentAssigned, skippedTasks)) {
          return true;
        }

        removePlacement(task, placement, currentAssigned);
      }

      // Best-Effort Relaxed Branch: allow skipping a block if it cannot be placed!
      // This is crucial to prevent hard blockages and find near-optimal layouts.
      // We skip with a maximum allowable skip budget or allow it generally with backtracking pruning.
      if (skippedTasks.length < 15) { // Cap on skipped blocks to avoid excessive recursion depth
        if (solve(taskIdx + 1, currentAssigned, [...skippedTasks, task])) {
          return true;
        }
      }

      return false;
    };

    // --- PASS 1: SOLVE WITH STRICT/PREFERRED BLOCK DECOMPOSITION ---
    const currentList = [...preservedSchedules];
    const initialSkipped: BlockTask[] = [];

    const isSolvedPass1 = solve(0, currentList, initialSkipped);
    const pass1Schedules = bestAssignment.length > 0 ? bestAssignment : currentList;

    // --- STAGE 5: TWO-PASS AUTO SCHEDULER LOGIC ([3] -> [2, 1] FALLBACK) ---
    // Identify subjects that still have remaining unfulfilled JP requirements after Pass 1
    const pass2BlockTasks: BlockTask[] = [];

    tasksRaw.forEach((task) => {
      const scheduledCount = pass1Schedules.filter(s => 
        isClassMatch(s.classId, task.classId, classes) && 
        s.subjectId === task.subjectId
      ).length;

      const missingJp = Math.max(0, task.totalJpRequired - scheduledCount);
      if (missingJp > 0) {
        // Fallback decomposition: 3 JP -> [2, 1], 4 JP -> [2, 1, 1], 5 JP -> [2, 2, 1], etc.
        const fallbackSizes = decomposeJP(missingJp, true);
        const isCore = isCoreSubject(task.subjectName);
        fallbackSizes.forEach((size) => {
          pass2BlockTasks.push({
            classId: task.classId,
            className: task.className,
            subjectId: task.subjectId,
            subjectName: task.subjectName,
            teacherId: task.teacherId,
            teacherName: task.teacherName,
            blockSize: size,
            isCore
          });
        });
      }
    });

    let pass2Schedules = pass1Schedules;

    if (pass2BlockTasks.length > 0) {
      // Re-populate occupancy maps based on pass1Schedules
      classOccupation.clear();
      teacherOccupation.clear();
      teacherDailyHours.clear();

      pass1Schedules.forEach((sched) => {
        const slotKey = `${sched.classId}_${sched.day.toLowerCase()}_${sched.sequence}`;
        classOccupation.set(slotKey, sched.subjectId);

        const matchedClassEntity = classes.find(c => isClassMatch(sched.classId, c, classes));
        if (matchedClassEntity) {
          const canonKey = `${getCanonicalClassId(matchedClassEntity)}_${sched.day.toLowerCase()}_${sched.sequence}`;
          classOccupation.set(canonKey, sched.subjectId);
        }

        const teachSlotKey = `${sched.teacherId}_${sched.day.toLowerCase()}_${sched.sequence}`;
        teacherOccupation.set(teachSlotKey, sched.classId);

        const teachDayKey = `${sched.teacherId}_${sched.day.toLowerCase()}`;
        const currentHours = teacherDailyHours.get(teachDayKey) || 0;
        teacherDailyHours.set(teachDayKey, currentHours + 1);
      });

      // Sort pass2BlockTasks: larger blocks first, core subjects first
      const pass2TeacherLoads = new Map<string, number>();
      pass2BlockTasks.forEach(bt => {
        pass2TeacherLoads.set(bt.teacherId, (pass2TeacherLoads.get(bt.teacherId) || 0) + bt.blockSize);
      });

      pass2BlockTasks.sort((a, b) => {
        if (a.blockSize !== b.blockSize) return b.blockSize - a.blockSize;
        if (a.isCore !== b.isCore) return a.isCore ? -1 : 1;
        const loadA = pass2TeacherLoads.get(a.teacherId) || 0;
        const loadB = pass2TeacherLoads.get(b.teacherId) || 0;
        return loadB - loadA;
      });

      // Reset solver trackers for Pass 2
      bestAssignment = [...pass1Schedules];
      bestSuccessCount = pass1Schedules.length;
      bestUnassigned = [];
      iterations = 0;

      const solvePass2 = (
        taskIdx: number, 
        currentAssigned: Schedule[], 
        skippedTasks: BlockTask[]
      ): boolean => {
        iterations++;

        const successCount = currentAssigned.length;
        if (successCount > bestSuccessCount) {
          bestSuccessCount = successCount;
          bestAssignment = [...currentAssigned];
          bestUnassigned = [...skippedTasks, ...pass2BlockTasks.slice(taskIdx)];
        }

        if (taskIdx >= pass2BlockTasks.length) {
          return true;
        }

        if (iterations > MAX_ITERATIONS) {
          return false;
        }

        const task = pass2BlockTasks[taskIdx];
        const placements = findValidPlacementsForBlock(task);
        sortPlacementsForBlock(placements, task);

        for (const placement of placements) {
          applyPlacement(task, placement, currentAssigned);

          if (solvePass2(taskIdx + 1, currentAssigned, skippedTasks)) {
            return true;
          }

          removePlacement(task, placement, currentAssigned);
        }

        if (skippedTasks.length < 20) {
          if (solvePass2(taskIdx + 1, currentAssigned, [...skippedTasks, task])) {
            return true;
          }
        }

        return false;
      };

      solvePass2(0, [...pass1Schedules], []);
      pass2Schedules = bestAssignment.length > 0 ? bestAssignment : pass1Schedules;
    }

    // Choose the best assignment
    const finalSchedules = pass2Schedules;

    // --- STEP 5: COMPUTE PREVIEW METRICS & QUALITY SCORE ---
    const teachersMap = new Map<string, string>();
    teachersList.forEach(t => teachersMap.set(t.id, t.name));

    // Calculate unique totals
    const uniqueTeachersAssigned = new Set(finalSchedules.map(s => s.teacherId));
    const uniqueClassesAssigned = new Set(finalSchedules.map(s => s.classId));
    const uniqueSubjectsAssigned = new Set(finalSchedules.map(s => s.subjectId));

    // Calculate slots
    const totalLessonSlots = classes.length * lessonPeriods.length;
    const totalJpScheduled = finalSchedules.length - preservedSchedules.length + preservedSchedules.filter(s => targetClassId ? s.classId === targetClassId : true).length;
    const emptySlotsCount = totalLessonSlots - finalSchedules.length;

    // Calculate required JPs in curriculum matrix for this academic run
    let totalJpRequired = 0;
    classesToSchedule.forEach((cls) => {
      const normGrade = normalizeGradeLevel(cls.gradeLevel);
      if (normGrade !== "INVALID_GRADE_LEVEL") {
        matrixList.forEach((m) => {
          const req = getTargetJPFromMatrix(m, normGrade);
          if (req !== "INVALID_GRADE_LEVEL") {
            totalJpRequired += req;
          }
        });
      }
    });

    // Check conflicts (as double insurance)
    let teacherConflicts = 0;
    let classConflicts = 0;
    let teacherOverloads = 0;

    const teacherDaySlotMap = new Map<string, { classId: string; className: string }[]>();
    const classDaySlotMap = new Map<string, string[]>();
    const teacherDailyHoursMap = new Map<string, number>();

    finalSchedules.forEach((s) => {
      const key = `${s.day.toLowerCase()}_${s.sequence}`;
      const canonClassId = getCanonicalClassId(s.classId, classes);
      
      // Teacher conflicts
      const teachKey = `${s.teacherId}_${key}`;
      if (!teacherDaySlotMap.has(teachKey)) {
        teacherDaySlotMap.set(teachKey, []);
      }
      teacherDaySlotMap.get(teachKey)!.push({ classId: canonClassId, className: s.className });

      // Class conflicts
      const classKey = `${canonClassId}_${key}`;
      if (!classDaySlotMap.has(classKey)) {
        classDaySlotMap.set(classKey, []);
      }
      classDaySlotMap.get(classKey)!.push(s.subjectName);

      // Daily hours check for overloads
      const teachDayKey = `${s.teacherId}_${s.day.toLowerCase()}`;
      teacherDailyHoursMap.set(teachDayKey, (teacherDailyHoursMap.get(teachDayKey) || 0) + 1);
    });

    teacherDaySlotMap.forEach((slots, key) => {
      // Teacher conflict ONLY occurs if teaching DIFFERENT classes at the same time:
      const distinctClasses = new Set(slots.map(s => s.classId));
      if (distinctClasses.size > 1) {
        teacherConflicts += (distinctClasses.size - 1);
      }
    });

    classDaySlotMap.forEach((subjects, key) => {
      if (subjects.length > 1) {
        classConflicts += (subjects.length - 1);
      }
    });

    teacherDailyHoursMap.forEach((hours, key) => {
      if (hours > maxTeacherDailyJp) {
        teacherOverloads++;
      }
    });

    // Unassigned required hours calculation
    const schedulePercentage = totalJpRequired > 0 
      ? Math.min(100, Math.round((totalJpScheduled / totalJpRequired) * 100))
      : 100;

    // QUALITY SCORE (Rule evaluation out of 100)
    let qualityScore = 100;
    
    // Deduct for conflicts
    qualityScore -= (teacherConflicts * 15);
    qualityScore -= (classConflicts * 15);
    
    // Deduct for missing target JP
    const missingJpCount = Math.max(0, totalJpRequired - totalJpScheduled);
    qualityScore -= (missingJpCount * 2);

    // Deduct for teacher overload
    qualityScore -= (teacherOverloads * 5);

    // Deduct for uneven teacher distribution
    // Compute teacher daily workload variance
    let varianceDeduction = 0;
    uniqueTeachersAssigned.forEach((tId) => {
      const dailyLoads: number[] = [];
      activeDays.forEach(day => {
        dailyLoads.push(teacherDailyHoursMap.get(`${tId}_${day.toLowerCase()}`) || 0);
      });
      // Standard deviation of daily hours
      const mean = dailyLoads.reduce((sum, v) => sum + v, 0) / dailyLoads.length;
      if (mean > 0) {
        const variance = dailyLoads.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / dailyLoads.length;
        const stdDev = Math.sqrt(variance);
        if (stdDev > 2) {
          varianceDeduction += 1; // minor deduction for high variance
        }
      }
    });
    qualityScore -= Math.min(15, varianceDeduction);

    // Restrict score boundaries
    qualityScore = Math.max(0, Math.min(100, Math.round(qualityScore)));

    const metrics: ScheduleMetrics = {
      totalTeachers: teachersList.length,
      totalClasses: classes.length,
      totalSubjects: subjectsList.length,
      totalJpScheduled,
      totalJpRequired,
      totalSlots: totalLessonSlots,
      teacherConflicts,
      classConflicts,
      emptySlots: emptySlotsCount,
      schedulePercentage,
      qualityScore,
      unassignedTasks: bestUnassigned.map(task => ({
        classId: task.classId,
        className: task.className,
        subjectId: task.subjectId,
        subjectName: task.subjectName,
        teacherId: task.teacherId,
        teacherName: task.teacherName,
        blockSize: task.blockSize
      }))
    };

    return {
      schedules: finalSchedules,
      metrics
    };
  }
};
