import { ERaporHomeroomPrintConfig, ERaporSettingsConfig } from "../types/eRapor.types";

const INDONESIAN_MONTHS = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember"
];

export const MAX_RAPOR_SIGNATURE_FILE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_RAPOR_SETTINGS_PAYLOAD_BYTES = 850 * 1024; // Safety margin below Firestore 1 MiB limit

/**
 * Formats an ISO date string (YYYY-MM-DD) or human date into Indonesian format
 * (e.g. "2026-12-20" -> "20 Desember 2026") deterministically without timezone shift.
 * Never falls back to computer date.
 */
export function formatIndonesianReportDate(rawDate?: string | null): string {
  if (rawDate === null || rawDate === undefined) return "";
  const trimmed = String(rawDate).trim();
  if (!trimmed || /^(undefined|null|-)$/i.test(trimmed)) return "";

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (
      Number.isInteger(year) &&
      Number.isInteger(month) &&
      Number.isInteger(day) &&
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= 31
    ) {
      return `${day} ${INDONESIAN_MONTHS[month - 1]} ${year}`;
    }
    return "";
  }

  return trimmed;
}

/**
 * Resolves the formatted issuance date for Rapor Umum or Rapor Pondok independently.
 * Never substitutes the computer's current date.
 */
export function resolveReportDateString(params: {
  reportType: "UMUM" | "PONDOK";
  printConfig?: ERaporSettingsConfig;
  fallbackPrintDate?: string | null;
}): string {
  const { reportType, printConfig, fallbackPrintDate } = params;
  const rawConfigured =
    reportType === "PONDOK"
      ? printConfig?.pesantrenReportDate
      : printConfig?.generalReportDate;

  const formattedConfigured = formatIndonesianReportDate(rawConfigured);
  if (formattedConfigured) {
    return formattedConfigured;
  }

  return formatIndonesianReportDate(fallbackPrintDate);
}

/**
 * Resolves the report issuance city/regency strictly from school identity (school_settings/identity.regency).
 * Never substitutes a hardcoded city like "Solok" when empty or unset.
 */
export function resolveReportPlaceName(
  identity?: Pick<{ regency?: unknown }, "regency"> | null
): string {
  const raw = identity?.regency;
  if (raw === null || raw === undefined) return "";
  const trimmed = String(raw).trim();
  if (!trimmed || /^(undefined|null|-)$/i.test(trimmed)) return "";
  return trimmed;
}

/**
 * Formats "[Kabupaten/Kota], [Tanggal Rapor]" safely when either or both values are empty.
 */
export function formatReportPlaceAndDate(
  reportPlace?: string | null,
  printDate?: string | null
): string {
  const cleanPlace = resolveReportPlaceName({ regency: reportPlace });
  const rawDate = printDate === null || printDate === undefined ? "" : String(printDate).trim();
  const cleanDate = !rawDate || /^(undefined|null|-)$/i.test(rawDate) ? "" : rawDate;

  if (cleanPlace && cleanDate) {
    return `${cleanPlace}, ${cleanDate}`;
  }
  if (cleanPlace) {
    return `${cleanPlace},`;
  }
  if (cleanDate) {
    return cleanDate;
  }
  return "";
}

/**
 * Formats an optional NIP/NIY/NUPTK string consistently for report card printouts.
 * Returns "" when empty or placeholder so "undefined", "null", or fake dashes never appear.
 */
export function formatRaporNipNiy(raw?: unknown): string {
  if (raw === null || raw === undefined) return "";
  const trimmed = String(raw).trim();
  if (!trimmed || /^(undefined|null|-|niy\.?\s*-|nip\.?\s*-)$/i.test(trimmed)) {
    return "";
  }
  if (/^(NIY|NIP|NUPTK|NRG)\b/i.test(trimmed)) {
    return trimmed;
  }
  return `NIY. ${trimmed}`;
}

/**
 * Resolves homeroom teacher signature & NIY strictly scoped by canonical classId.
 * Classes across VII, VIII, and IX are strictly isolated and never fall back to another class.
 */
export function resolveHomeroomSignatoryForClass(params: {
  classId?: string | null;
  printConfig?: ERaporSettingsConfig;
  homeroomTeacherName?: string | null;
  homeroomTeacherNiy?: string | null;
}): {
  homeroomTeacherName: string;
  homeroomNipNiy: string;
  homeroomSignatureUrl: string;
} {
  const cleanClassId = (params.classId || "").trim();
  const map: Record<string, ERaporHomeroomPrintConfig> | undefined =
    params.printConfig?.homeroomPrintSettings;

  const entry =
    cleanClassId && map && Object.prototype.hasOwnProperty.call(map, cleanClassId)
      ? map[cleanClassId]
      : undefined;

  const homeroomSignatureUrl =
    typeof entry?.signatureUrl === "string" ? entry.signatureUrl.trim() : "";

  const resolvedNiyRaw =
    entry && entry.niy !== undefined ? entry.niy : params.homeroomTeacherNiy;

  return {
    homeroomTeacherName:
      (params.homeroomTeacherName || entry?.homeroomTeacherName || "Wali Kelas").trim() ||
      "Wali Kelas",
    homeroomNipNiy: formatRaporNipNiy(resolvedNiyRaw),
    homeroomSignatureUrl
  };
}

/**
 * Validates signature image file type (PNG, JPG, JPEG) and file size (<= 2MB).
 */
export function validateSignatureImageFile(file: {
  type?: string;
  name?: string;
  size?: number;
}): { valid: boolean; error?: string } {
  const type = (file.type || "").toLowerCase();
  const name = (file.name || "").toLowerCase();
  const isAllowedMime =
    type === "image/png" || type === "image/jpeg" || type === "image/jpg";
  const isAllowedExt = /\.(png|jpe?g)$/i.test(name);

  if (!isAllowedMime && !isAllowedExt) {
    return {
      valid: false,
      error: "Format file tanda tangan harus PNG, JPG, atau JPEG."
    };
  }

  const size = typeof file.size === "number" ? file.size : 0;
  if (size <= 0) {
    return {
      valid: false,
      error: "File gambar tanda tangan kosong atau tidak valid."
    };
  }
  if (size > MAX_RAPOR_SIGNATURE_FILE_BYTES) {
    return {
      valid: false,
      error: "Ukuran file tanda tangan maksimal 2MB."
    };
  }

  return { valid: true };
}
