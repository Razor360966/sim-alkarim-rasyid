import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  writeBatch
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "../firebase/config";
import {
  ERaporExtracurricular,
  ERaporExtracurricularAssessment,
  ERaporExtracurricularValidationStatus
} from "../types/eRapor.types";
import { buildExtracurricularAssessmentDocId } from "../utils/docIdHelper";
import {
  isValidExtracurricularLetterGrade,
  validateExtracurricularLetterGrade
} from "../utils/extracurricularHelper";

const COLLECTION_MASTER = "e_rapor_extracurriculars";
const COLLECTION_ASSESSMENTS = "e_rapor_extracurricular_assessments";

class ExtracurricularValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExtracurricularValidationError";
  }
}

export function isPermissionDeniedError(error: unknown): boolean {
  const code = String((error as any)?.code || "").toLowerCase();
  const msg = String((error as any)?.message || "").toLowerCase();
  return (
    code === "permission-denied" ||
    code.includes("permission-denied") ||
    msg.includes("missing or insufficient permissions") ||
    msg.includes("permission-denied")
  );
}

export function formatExtracurricularUiError(error: unknown, fallback: string): string {
  if (error instanceof ExtracurricularValidationError) {
    return error.message;
  }
  const rawMessage = error instanceof Error ? error.message : String(error || "");
  if (isPermissionDeniedError(error)) {
    return "Missing or insufficient permissions: Anda tidak memiliki hak akses untuk membaca atau mengubah data ekstrakurikuler ini. Pastikan akun Anda aktif sebagai Wakasis/Admin atau Penanggung Jawab ekstrakurikuler terkait, atau Wali Kelas pada kelas tanggung jawab Anda.";
  }
  try {
    const parsed = JSON.parse(rawMessage);
    if (parsed && typeof parsed.error === "string") {
      const innerLower = parsed.error.toLowerCase();
      if (innerLower.includes("permission-denied") || innerLower.includes("missing or insufficient permissions")) {
        return "Missing or insufficient permissions: Anda tidak memiliki hak akses untuk membaca atau mengubah data ekstrakurikuler ini. Pastikan akun Anda aktif sebagai Wakasis/Admin atau Penanggung Jawab ekstrakurikuler terkait, atau Wali Kelas pada kelas tanggung jawab Anda.";
      }
      if (innerLower.includes("offline") || innerLower.includes("unavailable")) {
        return "Koneksi ke database sedang terganggu. Periksa jaringan internet Anda lalu coba lagi.";
      }
      return parsed.error || fallback;
    }
  } catch {
    // rawMessage is not JSON
  }
  return rawMessage || fallback;
}

export function isUserAssignedToExtracurricular(
  ekskul: ERaporExtracurricular,
  user: { uid?: string; userId?: string; teacherId?: string; name?: string } | null | undefined
): boolean {
  if (!user) return false;
  const candidateIds = new Set(
    [user.uid, user.userId, user.teacherId]
      .map((id) => (typeof id === "string" ? id.trim() : ""))
      .filter((id) => id.length > 0)
  );
  const pjUid = typeof ekskul.penanggungJawabUid === "string" ? ekskul.penanggungJawabUid.trim() : "";
  const pjId = typeof ekskul.penanggungJawabId === "string" ? ekskul.penanggungJawabId.trim() : "";
  const pembinaId = typeof ekskul.pembinaId === "string" ? ekskul.pembinaId.trim() : "";
  if (pjUid && candidateIds.has(pjUid)) return true;
  if (pjId && candidateIds.has(pjId)) return true;
  if (pembinaId && candidateIds.has(pembinaId)) return true;
  return false;
}

export interface SaveParticipatingAssessmentInput {
  academicYearId: string;
  semesterId: string;
  classId: string;
  className?: string;
  extracurricularId: string;
  extracurricularName: string;
  pembinaId: string;
  pembinaName: string;
  penanggungJawabUid?: string;
  studentId: string;
  studentName: string;
  studentNis?: string;
  grade?: string;
  allowEmptyGrade?: boolean;
  participationStatus?: ERaporExtracurricularAssessment["participationStatus"];
  progress?: string;
  notes?: string;
  validationStatus?: ERaporExtracurricularValidationStatus;
  preserveOwnerFields?: boolean;
}

export const extracurricularService = {
  // Master: Get all extracurricular activities (READ-ONLY, never silently seeds or hides permission errors)
  async getExtracurriculars(): Promise<ERaporExtracurricular[]> {
    try {
      const snap = await getDocs(query(collection(db, COLLECTION_MASTER)));
      const items: ERaporExtracurricular[] = [];
      snap.forEach((d) => {
        items.push({ id: d.id, ...d.data() } as ERaporExtracurricular);
      });
      return items.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    } catch (error) {
      return handleFirestoreError(error, OperationType.LIST, COLLECTION_MASTER);
    }
  },

  // Master: Create or Update Extracurricular & assign Penanggung Jawab (Wakasis / Admin / Operator)
  async saveExtracurricular(
    item: Partial<ERaporExtracurricular>,
    actorName: string,
    actorUid: string = ""
  ): Promise<string> {
    const targetPath = item.id ? `${COLLECTION_MASTER}/${item.id}` : COLLECTION_MASTER;
    try {
      const nowStr = new Date().toISOString();
      const trimmedName = (item.name || "").trim();
      if (!trimmedName) {
        throw new ExtracurricularValidationError("Nama kegiatan ekstrakurikuler wajib diisi.");
      }

      const resolvedPjId = (item.penanggungJawabId || item.pembinaId || "").trim();
      const resolvedPjUid = (item.penanggungJawabUid || "").trim();
      const resolvedPjName = (item.penanggungJawabName || item.pembinaName || "").trim();

      const payload: Partial<ERaporExtracurricular> = {
        name: trimmedName,
        category: (item.category || "Umum").trim(),
        description: (item.description || "").trim(),
        pembinaId: resolvedPjId || resolvedPjUid,
        pembinaName: resolvedPjName,
        penanggungJawabId: resolvedPjId,
        penanggungJawabUid: resolvedPjUid,
        penanggungJawabName: resolvedPjName,
        active: item.active !== undefined ? item.active : true,
        updatedAt: nowStr,
        updatedBy: actorName,
        updatedByUid: actorUid
      };

      if (item.id) {
        const docRef = doc(db, COLLECTION_MASTER, item.id);
        await updateDoc(docRef, payload);
        return item.id;
      } else {
        const createdRef = await addDoc(collection(db, COLLECTION_MASTER), {
          ...payload,
          createdAt: nowStr,
          createdBy: actorName,
          createdByUid: actorUid
        });
        return createdRef.id;
      }
    } catch (error) {
      if (error instanceof ExtracurricularValidationError) throw error;
      return handleFirestoreError(
        error,
        item.id ? OperationType.UPDATE : OperationType.CREATE,
        targetPath
      );
    }
  },

  async deleteExtracurricular(extracurricularId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, COLLECTION_MASTER, extracurricularId));
    } catch (error) {
      return handleFirestoreError(
        error,
        OperationType.DELETE,
        `${COLLECTION_MASTER}/${extracurricularId}`
      );
    }
  },

  // Assessments: Get assessments for an activity in a period (optional class filter)
  async getAssessmentsByActivity(
    academicYearId: string,
    semesterId: string,
    extracurricularId: string,
    classId?: string
  ): Promise<ERaporExtracurricularAssessment[]> {
    try {
      const colRef = collection(db, COLLECTION_ASSESSMENTS);
      const constraints = [
        where("academicYearId", "==", academicYearId),
        where("semesterId", "==", semesterId),
        where("extracurricularId", "==", extracurricularId)
      ];
      if (classId) {
        constraints.push(where("classId", "==", classId));
      }
      const snap = await getDocs(query(colRef, ...constraints));
      const results: ERaporExtracurricularAssessment[] = [];
      snap.forEach((d) => {
        const data = d.data() as ERaporExtracurricularAssessment;
        if (data.isParticipating === false) return;
        results.push({ id: d.id, ...data });
      });
      return results.sort((a, b) => (a.studentName || "").localeCompare(b.studentName || ""));
    } catch (error) {
      return handleFirestoreError(
        error,
        OperationType.LIST,
        `${COLLECTION_ASSESSMENTS}?extracurricularId=${extracurricularId}`
      );
    }
  },

  // Assessments: Get assessments for an activity scoped strictly to authorized classIds (for homeroom teachers)
  async getAssessmentsByActivityAndClasses(
    academicYearId: string,
    semesterId: string,
    extracurricularId: string,
    classIds: string[]
  ): Promise<ERaporExtracurricularAssessment[]> {
    const uniqueClassIds = Array.from(
      new Set((classIds || []).map((id) => (id || "").trim()).filter(Boolean))
    );
    if (uniqueClassIds.length === 0) return [];
    const lists = await Promise.all(
      uniqueClassIds.map((clsId) =>
        this.getAssessmentsByActivity(academicYearId, semesterId, extracurricularId, clsId)
      )
    );
    const byId = new Map<string, ERaporExtracurricularAssessment>();
    lists.forEach((items) => {
      items.forEach((item) => {
        const key = item.id || `${item.extracurricularId}_${item.studentId}`;
        if (!byId.has(key)) byId.set(key, item);
      });
    });
    return Array.from(byId.values()).sort((a, b) =>
      (a.studentName || "").localeCompare(b.studentName || "")
    );
  },

  // Assessments: Get all assessments in a period for Wakasis validation queue & monitoring
  async getAssessmentsByPeriod(
    academicYearId: string,
    semesterId: string
  ): Promise<ERaporExtracurricularAssessment[]> {
    try {
      const snap = await getDocs(
        query(
          collection(db, COLLECTION_ASSESSMENTS),
          where("academicYearId", "==", academicYearId),
          where("semesterId", "==", semesterId)
        )
      );
      const results: ERaporExtracurricularAssessment[] = [];
      snap.forEach((d) => {
        const data = d.data() as ERaporExtracurricularAssessment;
        if (data.isParticipating === false) return;
        results.push({ id: d.id, ...data });
      });
      return results;
    } catch (error) {
      return handleFirestoreError(
        error,
        OperationType.LIST,
        `${COLLECTION_ASSESSMENTS}?academicYearId=${academicYearId}&semesterId=${semesterId}`
      );
    }
  },

  // Assessments: Save or submit single participating student entry
  async saveParticipatingAssessment(
    item: SaveParticipatingAssessmentInput,
    actorUid: string,
    actorName: string
  ): Promise<ERaporExtracurricularAssessment> {
    const docId = buildExtracurricularAssessmentDocId(
      item.academicYearId,
      item.semesterId,
      item.extracurricularId,
      item.studentId
    );
    try {
      const docRef = doc(db, COLLECTION_ASSESSMENTS, docId);
      const existingSnap = await getDoc(docRef);
      const existingData = existingSnap.exists()
        ? (existingSnap.data() as ERaporExtracurricularAssessment)
        : undefined;
      const nowStr = new Date().toISOString();
      const nextValidationStatus: ERaporExtracurricularValidationStatus =
        item.validationStatus || "DRAFT";

      const rawGrade =
        item.grade !== undefined ? item.grade : existingData?.grade || "";
      const allowEmpty =
        item.allowEmptyGrade === true && nextValidationStatus !== "MENUNGGU_VALIDASI";
      const gradeCheck = validateExtracurricularLetterGrade(rawGrade, { allowEmpty });
      if (!gradeCheck.valid) {
        throw new ExtracurricularValidationError(
          gradeCheck.error || "Nilai huruf ekstrakurikuler tidak valid."
        );
      }

      if (
        nextValidationStatus === "MENUNGGU_VALIDASI" &&
        !isValidExtracurricularLetterGrade(gradeCheck.normalized)
      ) {
        throw new ExtracurricularValidationError(
          "Nilai huruf santri wajib diisi sebelum diajukan untuk validasi."
        );
      }

      const preservedParticipation: ERaporExtracurricularAssessment["participationStatus"] =
        item.participationStatus || existingData?.participationStatus || "Aktif";
      const preservedProgress =
        item.progress !== undefined
          ? item.progress.trim()
          : existingData?.progress || "";
      const preservedNotes =
        item.notes !== undefined
          ? item.notes.trim()
          : existingData?.notes || "";

      const preservedPembinaId = item.preserveOwnerFields
        ? existingData?.pembinaId || item.pembinaId || ""
        : item.pembinaId || actorUid;
      const preservedPembinaName = item.preserveOwnerFields
        ? existingData?.pembinaName || item.pembinaName || ""
        : item.pembinaName || actorName;
      const preservedPjUid = item.preserveOwnerFields
        ? existingData?.penanggungJawabUid || item.penanggungJawabUid || ""
        : item.penanggungJawabUid || actorUid;

      const payload: ERaporExtracurricularAssessment = {
        academicYearId: item.academicYearId,
        semesterId: item.semesterId,
        classId: item.classId,
        className: item.className || "",
        extracurricularId: item.extracurricularId,
        extracurricularName: item.extracurricularName,
        pembinaId: preservedPembinaId,
        pembinaName: preservedPembinaName,
        penanggungJawabUid: preservedPjUid,
        studentId: item.studentId,
        studentName: item.studentName,
        studentNis: item.studentNis || "",
        isParticipating: true,
        grade: gradeCheck.normalized,
        participationStatus: preservedParticipation,
        progress: preservedProgress,
        notes: preservedNotes,
        status: isValidExtracurricularLetterGrade(gradeCheck.normalized)
          ? "LENGKAP"
          : "BELUM_LENGKAP",
        validationStatus: nextValidationStatus,
        ...(nextValidationStatus === "MENUNGGU_VALIDASI"
          ? {
              submittedAt: nowStr,
              submittedBy: actorName,
              submittedByUid: actorUid
            }
          : {}),
        ...(existingSnap.exists()
          ? {}
          : {
              createdAt: nowStr,
              createdBy: actorName,
              createdByUid: actorUid
            }),
        updatedAt: nowStr,
        updatedBy: actorName,
        updatedByUid: actorUid
      };

      await setDoc(docRef, payload, { merge: true });
      return { id: docId, ...payload };
    } catch (error) {
      if (error instanceof ExtracurricularValidationError) throw error;
      return handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_ASSESSMENTS}/${docId}`);
    }
  },

  async saveBatchParticipatingAssessments(
    items: SaveParticipatingAssessmentInput[],
    actorUid: string,
    actorName: string
  ): Promise<void> {
    try {
      const batch = writeBatch(db);
      const nowStr = new Date().toISOString();

      for (const item of items) {
        const docId = buildExtracurricularAssessmentDocId(
          item.academicYearId,
          item.semesterId,
          item.extracurricularId,
          item.studentId
        );
        const docRef = doc(db, COLLECTION_ASSESSMENTS, docId);
        const nextValidationStatus: ERaporExtracurricularValidationStatus =
          item.validationStatus || "DRAFT";

        const allowEmpty =
          item.allowEmptyGrade === true && nextValidationStatus !== "MENUNGGU_VALIDASI";
        const gradeCheck = validateExtracurricularLetterGrade(item.grade, {
          allowEmpty
        });
        if (!gradeCheck.valid) {
          throw new ExtracurricularValidationError(
            `${item.studentName}: ${gradeCheck.error || "Nilai huruf tidak valid."}`
          );
        }

        if (
          nextValidationStatus === "MENUNGGU_VALIDASI" &&
          !isValidExtracurricularLetterGrade(gradeCheck.normalized)
        ) {
          throw new ExtracurricularValidationError(
            `Nilai huruf untuk ${item.studentName} wajib diisi sebelum diajukan untuk validasi.`
          );
        }

        const payload: Partial<ERaporExtracurricularAssessment> = {
          academicYearId: item.academicYearId,
          semesterId: item.semesterId,
          classId: item.classId,
          className: item.className || "",
          extracurricularId: item.extracurricularId,
          extracurricularName: item.extracurricularName,
          pembinaId: item.preserveOwnerFields ? item.pembinaId || "" : item.pembinaId || actorUid,
          pembinaName: item.preserveOwnerFields ? item.pembinaName || "" : item.pembinaName || actorName,
          penanggungJawabUid: item.preserveOwnerFields
            ? item.penanggungJawabUid || ""
            : item.penanggungJawabUid || actorUid,
          studentId: item.studentId,
          studentName: item.studentName,
          studentNis: item.studentNis || "",
          isParticipating: true,
          grade: gradeCheck.normalized,
          ...(item.participationStatus !== undefined
            ? { participationStatus: item.participationStatus }
            : {}),
          ...(item.progress !== undefined
            ? { progress: item.progress.trim() }
            : {}),
          ...(item.notes !== undefined
            ? { notes: item.notes.trim() }
            : {}),
          status: isValidExtracurricularLetterGrade(gradeCheck.normalized)
            ? "LENGKAP"
            : "BELUM_LENGKAP",
          validationStatus: nextValidationStatus,
          ...(nextValidationStatus === "MENUNGGU_VALIDASI"
            ? {
                submittedAt: nowStr,
                submittedBy: actorName,
                submittedByUid: actorUid
              }
            : {}),
          updatedAt: nowStr,
          updatedBy: actorName,
          updatedByUid: actorUid
        };

        batch.set(docRef, payload, { merge: true });
      }

      await batch.commit();
    } catch (error) {
      if (error instanceof ExtracurricularValidationError) throw error;
      return handleFirestoreError(error, OperationType.WRITE, COLLECTION_ASSESSMENTS);
    }
  },

  // Remove a student from an extracurricular (if wrongly added, before validation or by Wakasis/Admin)
  async removeParticipatingAssessment(assessmentId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, COLLECTION_ASSESSMENTS, assessmentId));
    } catch (error) {
      return handleFirestoreError(error, OperationType.DELETE, `${COLLECTION_ASSESSMENTS}/${assessmentId}`);
    }
  },

  // Wakasis / Admin Validation Action (TERVALIDASI or PERLU_REVISI)
  async validateExtracurricularAssessment(
    assessmentId: string,
    targetStatus: "TERVALIDASI" | "PERLU_REVISI",
    validatorUid: string,
    validatorName: string,
    validationNotes: string = ""
  ): Promise<void> {
    try {
      const docRef = doc(db, COLLECTION_ASSESSMENTS, assessmentId);
      const snap = await getDoc(docRef);
      if (!snap.exists()) {
        throw new ExtracurricularValidationError("Data ekstrakurikuler santri tidak ditemukan.");
      }
      const existing = snap.data() as ERaporExtracurricularAssessment;
      if (targetStatus === "TERVALIDASI" && !isValidExtracurricularLetterGrade(existing.grade)) {
        throw new ExtracurricularValidationError(
          "Tidak dapat memvalidasi data karena nilai huruf ekstrakurikuler belum diisi atau belum valid."
        );
      }

      const nowStr = new Date().toISOString();
      await updateDoc(docRef, {
        validationStatus: targetStatus,
        validationNotes: (validationNotes || "").trim(),
        validatedBy: validatorName,
        validatedByUid: validatorUid,
        validatedAt: nowStr,
        updatedAt: nowStr,
        updatedBy: validatorName,
        updatedByUid: validatorUid
      });
    } catch (error) {
      if (error instanceof ExtracurricularValidationError) throw error;
      return handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_ASSESSMENTS}/${assessmentId}`);
    }
  },

  async batchValidateExtracurricularAssessments(
    assessmentIds: string[],
    targetStatus: "TERVALIDASI" | "PERLU_REVISI",
    validatorUid: string,
    validatorName: string,
    validationNotes: string = ""
  ): Promise<void> {
    try {
      if (assessmentIds.length === 0) return;
      const batch = writeBatch(db);
      const nowStr = new Date().toISOString();
      assessmentIds.forEach((id) => {
        const ref = doc(db, COLLECTION_ASSESSMENTS, id);
        batch.update(ref, {
          validationStatus: targetStatus,
          validationNotes: (validationNotes || "").trim(),
          validatedBy: validatorName,
          validatedByUid: validatorUid,
          validatedAt: nowStr,
          updatedAt: nowStr,
          updatedBy: validatorName,
          updatedByUid: validatorUid
        });
      });
      await batch.commit();
    } catch (error) {
      return handleFirestoreError(error, OperationType.WRITE, COLLECTION_ASSESSMENTS);
    }
  }
};
