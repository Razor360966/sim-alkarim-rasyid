import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  query,
  where
} from "firebase/firestore";
import { db } from "../firebase/config";
import {
  MusrifDevelopmentCompleteness,
  MusrifStudentDevelopment,
  MusrifQuranProgress,
  MusrifAspectProgress
} from "../types/eRapor.types";
import { buildMusrifDevelopmentDocId } from "../utils/docIdHelper";

export const COLLECTION_MUSRIF_DEVELOPMENTS = "musrif_student_developments";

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
      "Missing or insufficient permissions: Anda tidak memiliki izin untuk membaca atau menyimpan data Perkembangan Santri."
    );
  }
  return error instanceof Error ? error : new Error(fallback);
}

/**
 * Computes completeness status strictly from the 3 mandatory Pesantren development aspects:
 * 1. Kemajuan Al-Qur'an
 * 2. Ibadah Harian
 * 3. Adab dan Sikap
 */
export function computeMusrifDevelopmentCompleteness(data: {
  quranProgress?: Partial<MusrifQuranProgress>;
  dailyWorship?: Partial<MusrifAspectProgress>;
  characterAndAttitude?: Partial<MusrifAspectProgress>;
}): { completenessStatus: MusrifDevelopmentCompleteness; filledAspectCount: number } {
  const hasQuran = Boolean(
    (data.quranProgress?.description && data.quranProgress.description.trim().length > 0) ||
      (data.quranProgress?.tahfidzAchievement && data.quranProgress.tahfidzAchievement.trim().length > 0) ||
      (data.quranProgress?.tilawahLevel && data.quranProgress.tilawahLevel.trim().length > 0)
  );
  const hasWorship = Boolean(
    data.dailyWorship?.description && data.dailyWorship.description.trim().length > 0
  );
  const hasCharacter = Boolean(
    data.characterAndAttitude?.description && data.characterAndAttitude.description.trim().length > 0
  );

  const count = [hasQuran, hasWorship, hasCharacter].filter(Boolean).length;
  if (count === 0) {
    return { completenessStatus: "BELUM_DIISI", filledAspectCount: 0 };
  }
  if (count === 3) {
    return { completenessStatus: "LENGKAP", filledAspectCount: 3 };
  }
  return { completenessStatus: "SEBAGIAN", filledAspectCount: count };
}

export const musrifDevelopmentService = {
  async getDevelopmentForStudent(
    academicYearId: string,
    semesterId: string,
    studentId: string
  ): Promise<MusrifStudentDevelopment | null> {
    try {
      const docId = buildMusrifDevelopmentDocId(academicYearId, semesterId, studentId);
      const snap = await getDoc(doc(db, COLLECTION_MUSRIF_DEVELOPMENTS, docId));
      if (snap.exists()) {
        return { id: snap.id, ...snap.data() } as MusrifStudentDevelopment;
      }
      return null;
    } catch (error) {
      throw formatReadableError(error, "Gagal memuat data Perkembangan Santri.");
    }
  },

  async getDevelopmentsForClass(
    academicYearId: string,
    semesterId: string,
    classId: string
  ): Promise<MusrifStudentDevelopment[]> {
    try {
      const snap = await getDocs(
        query(
          collection(db, COLLECTION_MUSRIF_DEVELOPMENTS),
          where("academicYearId", "==", academicYearId),
          where("semesterId", "==", semesterId),
          where("classId", "==", classId)
        )
      );
      const list: MusrifStudentDevelopment[] = [];
      snap.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as MusrifStudentDevelopment);
      });
      return list;
    } catch (error) {
      throw formatReadableError(error, "Gagal memuat daftar Perkembangan Santri kelas.");
    }
  },

  async getDevelopmentsForPeriod(
    academicYearId: string,
    semesterId: string
  ): Promise<MusrifStudentDevelopment[]> {
    try {
      const snap = await getDocs(
        query(
          collection(db, COLLECTION_MUSRIF_DEVELOPMENTS),
          where("academicYearId", "==", academicYearId),
          where("semesterId", "==", semesterId)
        )
      );
      const list: MusrifStudentDevelopment[] = [];
      snap.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as MusrifStudentDevelopment);
      });
      return list;
    } catch (error) {
      throw formatReadableError(error, "Gagal memuat data Perkembangan Santri semester ini.");
    }
  },

  /**
   * Deterministic upsert: guarantees strictly 1 document per (studentId, semesterId, academicYearId).
   * Re-opening and editing updates the exact same document without duplicating entries.
   */
  async saveDevelopment(
    input: {
      academicYearId: string;
      semesterId: string;
      classId: string;
      className?: string;
      gradeLevel?: string;
      studentId: string;
      studentName: string;
      studentNis?: string;
      studentNisn?: string;
      quranProgress: MusrifQuranProgress;
      dailyWorship: MusrifAspectProgress;
      characterAndAttitude: MusrifAspectProgress;
    },
    actorUid: string,
    actorName: string
  ): Promise<MusrifStudentDevelopment> {
    try {
      if (!input.academicYearId || !input.semesterId || !input.studentId || !input.classId) {
        throw new Error("Tahun ajaran, semester, kelas, dan identitas santri wajib dipilih.");
      }

      const normalizedQuran: MusrifQuranProgress = {
        tahfidzAchievement: (input.quranProgress?.tahfidzAchievement || "").trim(),
        tilawahLevel: (input.quranProgress?.tilawahLevel || "").trim(),
        description: (input.quranProgress?.description || "").trim()
      };
      const normalizedWorship: MusrifAspectProgress = {
        description: (input.dailyWorship?.description || "").trim()
      };
      const normalizedCharacter: MusrifAspectProgress = {
        description: (input.characterAndAttitude?.description || "").trim()
      };

      const { completenessStatus, filledAspectCount } = computeMusrifDevelopmentCompleteness({
        quranProgress: normalizedQuran,
        dailyWorship: normalizedWorship,
        characterAndAttitude: normalizedCharacter
      });

      const docId = buildMusrifDevelopmentDocId(
        input.academicYearId,
        input.semesterId,
        input.studentId
      );
      const docRef = doc(db, COLLECTION_MUSRIF_DEVELOPMENTS, docId);
      const existingSnap = await getDoc(docRef);
      const nowStr = new Date().toISOString();

      const payload: MusrifStudentDevelopment = {
        academicYearId: input.academicYearId,
        semesterId: input.semesterId,
        classId: input.classId,
        className: input.className || "",
        gradeLevel: input.gradeLevel || "",
        studentId: input.studentId,
        studentName: input.studentName,
        studentNis: input.studentNis || "",
        studentNisn: input.studentNisn || "",
        quranProgress: normalizedQuran,
        dailyWorship: normalizedWorship,
        characterAndAttitude: normalizedCharacter,
        completenessStatus,
        filledAspectCount,
        ...(existingSnap.exists()
          ? {}
          : {
              createdAt: nowStr,
              createdBy: actorName,
              createdByUid: actorUid,
              createdByName: actorName
            }),
        updatedAt: nowStr,
        updatedBy: actorName,
        updatedByUid: actorUid,
        updatedByName: actorName
      };

      await setDoc(docRef, payload, { merge: true });
      return { id: docId, ...payload };
    } catch (error) {
      throw formatReadableError(error, "Gagal menyimpan Perkembangan Santri.");
    }
  }
};
