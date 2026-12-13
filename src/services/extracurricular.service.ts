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
import { db } from "../firebase/config";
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

function isPermissionDeniedError(error: unknown): boolean {
  const code = String((error as any)?.code || "").toLowerCase();
  const msg = String((error as any)?.message || "").toLowerCase();
  return (
    code === "permission-denied" ||
    code.includes("permission-denied") ||
    msg.includes("missing or insufficient permissions") ||
    msg.includes("permission-denied")
  );
}

function formatReadableError(error: unknown, fallback: string): Error {
  if (isPermissionDeniedError(error)) {
    return new Error(
      "Missing or insufficient permissions: Anda tidak memiliki hak akses untuk membaca atau mengubah data ekstrakurikuler ini."
    );
  }
  return error instanceof Error ? error : new Error(fallback);
}

export function isUserAssignedToExtracurricular(
  ekskul: ERaporExtracurricular,
  user: { uid?: string; userId?: string; teacherId?: string; name?: string } | null | undefined
): boolean {
  if (!user) return false;
  const candidateIds = new Set(
    [user.uid, user.userId, user.teacherId]
      .filter((id): id is string => Boolean(id && id.trim().length > 0))
  );
  if (ekskul.penanggungJawabUid && candidateIds.has(ekskul.penanggungJawabUid)) return true;
  if (ekskul.penanggungJawabId && candidateIds.has(ekskul.penanggungJawabId)) return true;
  if (ekskul.pembinaId && candidateIds.has(ekskul.pembinaId)) return true;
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
      throw formatReadableError(error, "Gagal memuat daftar kegiatan ekstrakurikuler.");
    }
  },

  // Master: Create or Update Extracurricular & assign Penanggung Jawab (Wakasis / Admin / Operator)
  async saveExtracurricular(
    item: Partial<ERaporExtracurricular>,
    actorName: string,
    actorUid: string = ""
  ): Promise<string> {
    try {
      const nowStr = new Date().toISOString();
      const trimmedName = (item.name || "").trim();
      if (!trimmedName) {
        throw new Error("Nama kegiatan ekstrakurikuler wajib diisi.");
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
      throw formatReadableError(error, "Gagal menyimpan master kegiatan ekstrakurikuler.");
    }
  },

  async deleteExtracurricular(extracurricularId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, COLLECTION_MASTER, extracurricularId));
    } catch (error) {
      throw formatReadableError(error, "Gagal menghapus kegiatan ekstrakurikuler.");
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
      throw formatReadableError(error, "Gagal memuat data penilaian ekstrakurikuler.");
    }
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
      throw formatReadableError(error, "Gagal memuat monitoring validasi ekstrakurikuler.");
    }
  },

  // Assessments: Save or submit single participating student entry
  async saveParticipatingAssessment(
    item: SaveParticipatingAssessmentInput,
    actorUid: string,
    actorName: string
  ): Promise<ERaporExtracurricularAssessment> {
    try {
      const docId = buildExtracurricularAssessmentDocId(
        item.academicYearId,
        item.semesterId,
        item.extracurricularId,
        item.studentId
      );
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
        throw new Error(
          gradeCheck.error || "Nilai huruf ekstrakurikuler tidak valid."
        );
      }

      if (
        nextValidationStatus === "MENUNGGU_VALIDASI" &&
        !isValidExtracurricularLetterGrade(gradeCheck.normalized)
      ) {
        throw new Error(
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

      const payload: ERaporExtracurricularAssessment = {
        academicYearId: item.academicYearId,
        semesterId: item.semesterId,
        classId: item.classId,
        className: item.className || "",
        extracurricularId: item.extracurricularId,
        extracurricularName: item.extracurricularName,
        pembinaId: item.pembinaId || actorUid,
        pembinaName: item.pembinaName || actorName,
        penanggungJawabUid: item.penanggungJawabUid || actorUid,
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
      throw formatReadableError(error, "Gagal menyimpan penilaian ekstrakurikuler santri.");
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
          throw new Error(
            `${item.studentName}: ${gradeCheck.error || "Nilai huruf tidak valid."}`
          );
        }

        if (
          nextValidationStatus === "MENUNGGU_VALIDASI" &&
          !isValidExtracurricularLetterGrade(gradeCheck.normalized)
        ) {
          throw new Error(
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
          pembinaId: item.pembinaId || actorUid,
          pembinaName: item.pembinaName || actorName,
          penanggungJawabUid: item.penanggungJawabUid || actorUid,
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
      throw formatReadableError(error, "Gagal menyimpan daftar peserta ekstrakurikuler.");
    }
  },

  // Remove a student from an extracurricular (if wrongly added, before validation or by Wakasis/Admin)
  async removeParticipatingAssessment(assessmentId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, COLLECTION_ASSESSMENTS, assessmentId));
    } catch (error) {
      throw formatReadableError(error, "Gagal menghapus santri dari daftar ekstrakurikuler.");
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
        throw new Error("Data ekstrakurikuler santri tidak ditemukan.");
      }
      const existing = snap.data() as ERaporExtracurricularAssessment;
      if (targetStatus === "TERVALIDASI" && !isValidExtracurricularLetterGrade(existing.grade)) {
        throw new Error(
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
      throw formatReadableError(error, "Gagal memproses validasi ekstrakurikuler.");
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
      throw formatReadableError(error, "Gagal memvalidasi massal data ekstrakurikuler.");
    }
  }
};
