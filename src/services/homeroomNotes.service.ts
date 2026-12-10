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
import { ERaporHomeroomNote } from "../types/eRapor.types";
import { buildHomeroomNoteDocId } from "../utils/docIdHelper";

export const COLLECTION_HOMEROOM_NOTES = "e_rapor_homeroom_notes";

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
      "Missing or insufficient permissions: Anda tidak memiliki izin untuk mengakses atau menyimpan Catatan Wali Kelas."
    );
  }
  return error instanceof Error ? error : new Error(fallback);
}

export const homeroomNotesService = {
  async getNotesForClass(
    academicYearId: string,
    semesterId: string,
    classId: string
  ): Promise<ERaporHomeroomNote[]> {
    try {
      const snap = await getDocs(
        query(
          collection(db, COLLECTION_HOMEROOM_NOTES),
          where("academicYearId", "==", academicYearId),
          where("semesterId", "==", semesterId),
          where("classId", "==", classId)
        )
      );
      const list: ERaporHomeroomNote[] = [];
      snap.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as ERaporHomeroomNote);
      });
      return list;
    } catch (error) {
      throw formatReadableError(error, "Gagal memuat daftar Catatan Wali Kelas.");
    }
  },

  async getNoteForStudent(
    academicYearId: string,
    semesterId: string,
    classId: string,
    studentId: string
  ): Promise<ERaporHomeroomNote | null> {
    try {
      const docId = buildHomeroomNoteDocId(academicYearId, semesterId, classId, studentId);
      const snap = await getDoc(doc(db, COLLECTION_HOMEROOM_NOTES, docId));
      if (snap.exists()) {
        return { id: snap.id, ...snap.data() } as ERaporHomeroomNote;
      }
      return null;
    } catch (error) {
      throw formatReadableError(error, "Gagal memuat Catatan Wali Kelas santri.");
    }
  },

  async saveNoteForStudent(
    input: {
      academicYearId: string;
      semesterId: string;
      classId: string;
      className?: string;
      studentId: string;
      studentName: string;
      studentNis?: string;
      note: string;
    },
    actorUid: string,
    actorName: string
  ): Promise<ERaporHomeroomNote> {
    try {
      const docId = buildHomeroomNoteDocId(
        input.academicYearId,
        input.semesterId,
        input.classId,
        input.studentId
      );
      const docRef = doc(db, COLLECTION_HOMEROOM_NOTES, docId);
      const existingSnap = await getDoc(docRef);
      const nowStr = new Date().toISOString();

      const payload: ERaporHomeroomNote = {
        academicYearId: input.academicYearId,
        semesterId: input.semesterId,
        classId: input.classId,
        className: input.className || "",
        studentId: input.studentId,
        studentName: input.studentName,
        studentNis: input.studentNis || "",
        note: (input.note || "").trim(),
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
      throw formatReadableError(error, "Gagal menyimpan Catatan Wali Kelas.");
    }
  }
};
