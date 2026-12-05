import { Student } from "../types";

export interface StudentBiodataCompletenessResult {
  studentId: string;
  studentName: string;
  totalFields: number;
  filledFields: number;
  percentage: number; // 0 - 100
  status: "LENGKAP" | "SEBAGIAN" | "BELUM";
  statusLabel: string;
  statusBadgeColor: string;
  missingFields: string[];
}

/**
 * Mengonversi nilai field biodata menjadi string primitif yang aman untuk JSX dan input form.
 * Mendukung string, number, Date, dan Firestore Timestamp (seconds/toDate).
 */
export function safeBiodataString(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (typeof val === "string") return val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  if (val instanceof Date) {
    return isNaN(val.getTime()) ? "" : val.toISOString().split("T")[0];
  }
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if (typeof obj.toDate === "function") {
      try {
        const d = (obj.toDate as () => Date)();
        return d instanceof Date && !isNaN(d.getTime())
          ? d.toISOString().split("T")[0]
          : "";
      } catch {
        return "";
      }
    }
    if (typeof obj.seconds === "number") {
      const d = new Date(obj.seconds * 1000);
      return isNaN(d.getTime()) ? "" : d.toISOString().split("T")[0];
    }
    return "";
  }
  return "";
}

/**
 * Menormalkan kode jenis kelamin ke standar aplikasi ("L" | "P").
 */
export function normalizeStudentGenderCode(val: unknown): "L" | "P" {
  const s = safeBiodataString(val).trim().toLowerCase();
  if (s === "p" || s.startsWith("perempuan") || s === "wanita") {
    return "P";
  }
  return "L";
}

/**
 * Mengubah kode jenis kelamin menjadi label formal untuk tampilan detail/cetak.
 */
export function formatStudentGenderLabel(val: unknown): string {
  const s = safeBiodataString(val).trim().toLowerCase();
  if (!s) return "-";
  if (s === "p" || s.startsWith("perempuan") || s === "wanita") {
    return "Perempuan";
  }
  if (s === "l" || s.startsWith("laki") || s === "pria") {
    return "Laki-laki";
  }
  return safeBiodataString(val).trim() || "-";
}

/**
 * Real-time calculation of student biodata completeness.
 * Checks core required fields for e-Rapor print readiness.
 */
export function calculateStudentBiodataCompleteness(
  student: Student
): StudentBiodataCompletenessResult {
  const missing: string[] = [];
  let filled = 0;

  // Define required fields to check
  const requiredChecks = [
    { key: "name", label: "Nama Lengkap", val: safeBiodataString(student.name) },
    { key: "nis", label: "NIS", val: safeBiodataString(student.nis) },
    { key: "nisn", label: "NISN", val: safeBiodataString(student.nisn) },
    { key: "gender", label: "Jenis Kelamin", val: safeBiodataString(student.gender) },
    { key: "birthPlace", label: "Tempat Lahir", val: safeBiodataString(student.birthPlace) },
    { key: "birthDate", label: "Tanggal Lahir", val: safeBiodataString(student.birthDate) },
    { key: "address", label: "Alamat Jalan", val: safeBiodataString(student.address) },
    {
      key: "parents",
      label: "Nama Orang Tua / Wali",
      val:
        safeBiodataString(student.fatherName) ||
        safeBiodataString(student.motherName) ||
        safeBiodataString(student.guardianName)
    },
    { key: "parentPhone", label: "Kontak Orang Tua/Wali", val: safeBiodataString(student.parentPhone) },
    {
      key: "city",
      label: "Kabupaten / Kota",
      val:
        safeBiodataString(student.city) ||
        safeBiodataString(student.district) ||
        safeBiodataString(student.province)
    }
  ];

  requiredChecks.forEach((check) => {
    if (check.val && check.val.trim().length > 0) {
      filled++;
    } else {
      missing.push(check.label);
    }
  });

  const total = requiredChecks.length;
  const percentage = Math.round((filled / total) * 100);

  let status: "LENGKAP" | "SEBAGIAN" | "BELUM" = "BELUM";
  let statusLabel = "Belum Lengkap";
  let statusBadgeColor = "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400 border-rose-300";

  if (percentage === 100) {
    status = "LENGKAP";
    statusLabel = "Lengkap";
    statusBadgeColor = "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400 border-emerald-300";
  } else if (percentage >= 50) {
    status = "SEBAGIAN";
    statusLabel = "Sebagian Lengkap";
    statusBadgeColor = "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400 border-amber-300";
  }

  return {
    studentId: student.id,
    studentName: safeBiodataString(student.name),
    totalFields: total,
    filledFields: filled,
    percentage,
    status,
    statusLabel,
    statusBadgeColor,
    missingFields: missing
  };
}
