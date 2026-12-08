import ExcelJS from "exceljs";
import {
  ClassMonitoringResult,
  isPositiveNumericScoreFilled,
  StudentSubjectCompletenessDetail
} from "../../services/gradeCompletenessMonitoring.service";
import { normalizeSemesterLabel } from "../gradeLevelHelper";
import {
  EXCEL_ALIGNMENTS,
  EXCEL_BORDERS,
  EXCEL_COLORS,
  EXCEL_FONTS,
  formatExcelCell
} from "./styles";

export type ExcelCompletenessLabel =
  | "Sudah Terisi"
  | "Belum Terisi (PH/TP)"
  | "Belum Terisi (UTS)"
  | "Belum Terisi (SAS)"
  | "Belum Terisi (UTS dan SAS)"
  | string;

export interface GradeCompletenessExcelRow {
  no: number;
  subjectId: string;
  subjectName: string;
  teacherName: string;
  keterangan: ExcelCompletenessLabel;
}

const UNASSIGNED_TEACHER_PLACEHOLDERS = new Set([
  "",
  "-",
  "belum ditentukan",
  "belum ditugaskan"
]);

/**
 * Normalizes teacher display name for Excel export.
 * Returns "Belum Ditugaskan" if no valid teacher is assigned.
 */
export function resolveExportTeacherName(
  teacherName: string | null | undefined,
  teacherId?: string | null
): string {
  const trimmedName = (teacherName || "").trim();
  const normalizedLower = trimmedName.toLowerCase();

  if (UNASSIGNED_TEACHER_PLACEHOLDERS.has(normalizedLower)) {
    return "Belum Ditugaskan";
  }
  if (!teacherId?.trim() && normalizedLower === "guru pengampu") {
    return "Belum Ditugaskan";
  }
  return trimmedName;
}

/**
 * Determines exact Excel "Keterangan" status for a subject from canonical completeness details
 * (PH/TP minimal 1 > 0, UTS > 0, SAS > 0, plus Pondok ketercapaian if applicable).
 */
export function resolveSubjectExportStatus(
  studentDetails: (Pick<StudentSubjectCompletenessDetail, "utsScore" | "sasScore"> &
    Partial<Pick<StudentSubjectCompletenessDetail, "status" | "missingComponents" | "tpAverage" | "dailyAverage">>)[]
): ExcelCompletenessLabel {
  if (!Array.isArray(studentDetails) || studentDetails.length === 0) {
    return "Belum Terisi (UTS dan SAS)";
  }

  const hasMissingArrays = studentDetails.some((d) => Array.isArray(d?.missingComponents));

  if (hasMissingArrays && studentDetails.every((d) => d?.status === "LENGKAP")) {
    return "Sudah Terisi";
  }

  const missingPhTp = hasMissingArrays
    ? studentDetails.some((d) =>
        (d?.missingComponents || []).some((m) => m.startsWith("PH") || m.startsWith("TP"))
      )
    : false;
  const missingUts = hasMissingArrays
    ? studentDetails.some((d) =>
        (d?.missingComponents || []).some((m) => m.startsWith("UTS"))
      )
    : studentDetails.some((d) => !isPositiveNumericScoreFilled(d?.utsScore));
  const missingSas = hasMissingArrays
    ? studentDetails.some((d) =>
        (d?.missingComponents || []).some((m) => m.startsWith("SAS") || m.startsWith("Semesteran"))
      )
    : studentDetails.some((d) => !isPositiveNumericScoreFilled(d?.sasScore));

  const missingLabels: string[] = [];
  if (missingPhTp) missingLabels.push("PH/TP");
  if (missingUts) missingLabels.push("UTS");
  if (missingSas) missingLabels.push("SAS");

  if (missingLabels.length === 0) {
    if (hasMissingArrays && studentDetails.some((d) => d?.status !== "LENGKAP")) {
      const missingOther = studentDetails.some((d) =>
        (d?.missingComponents || []).some((m) => m.toLowerCase().includes("ketercapaian"))
      );
      return missingOther ? "Belum Terisi (Ketercapaian)" : "Belum Terisi";
    }
    return "Sudah Terisi";
  }

  if (missingLabels.length === 1) {
    return `Belum Terisi (${missingLabels[0]})`;
  }
  if (missingLabels.length === 2) {
    return `Belum Terisi (${missingLabels[0]} dan ${missingLabels[1]})`;
  }
  return `Belum Terisi (${missingLabels.slice(0, -1).join(", ")}, dan ${missingLabels[missingLabels.length - 1]})`;
}

/**
 * Builds deduplicated 4-column export rows (No, Nama Mapel, Pengampu, Keterangan)
 * from a ClassMonitoringResult (e-Rapor Semester).
 */
export function buildGradeCompletenessExcelRows(
  monitoringResult: Pick<ClassMonitoringResult, "subjects">
): GradeCompletenessExcelRow[] {
  const seenSubjectIds = new Set<string>();
  const rows: GradeCompletenessExcelRow[] = [];

  for (const subj of monitoringResult.subjects || []) {
    const dedupeKey = (subj.subjectId || "").trim() || subj.subjectName.trim().toLowerCase();
    if (!dedupeKey || seenSubjectIds.has(dedupeKey)) {
      continue;
    }
    seenSubjectIds.add(dedupeKey);

    rows.push({
      no: rows.length + 1,
      subjectId: subj.subjectId,
      subjectName: (subj.subjectName || "Mata Pelajaran").trim(),
      teacherName: resolveExportTeacherName(subj.teacherName, subj.teacherId),
      keterangan: resolveSubjectExportStatus(subj.studentDetails || [])
    });
  }

  return rows;
}

function sanitizeFilenameSegment(raw: string | null | undefined, fallback: string): string {
  const cleaned = (raw || fallback)
    .trim()
    .replace(/[/\\?%*:|"<>]/g, "-")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || fallback;
}

/**
 * Generates standard export filename:
 * Rekap_Kelengkapan_Nilai_Kelas_[KELAS]_[SEMESTER]_[TAHUN_PELAJARAN].xlsx
 */
export function buildMonitoringExcelFilename(params: {
  className: string;
  semesterName: string;
  academicYearName: string;
}): string {
  const kelasSeg = sanitizeFilenameSegment(params.className, "Kelas");
  const normalizedSem = normalizeSemesterLabel(params.semesterName || "");
  const semesterSeg = sanitizeFilenameSegment(
    normalizedSem !== "-" ? normalizedSem : params.semesterName,
    "Semester"
  );
  const yearSeg = sanitizeFilenameSegment(params.academicYearName, "Tahun_Pelajaran");

  return `Rekap_Kelengkapan_Nilai_Kelas_${kelasSeg}_${semesterSeg}_${yearSeg}.xlsx`;
}

function getStatusCellStyle(label: ExcelCompletenessLabel): { fill: string; text: string } {
  if (label === "Sudah Terisi") {
    return { fill: "FFC6EFCE", text: "FF006100" };
  }
  if (label === "Belum Terisi (UTS dan SAS)" || label.includes(", dan ")) {
    return { fill: "FFFFD9D9", text: "FF9C0006" };
  }
  return { fill: "FFFFF2CC", text: "FF806000" };
}

/**
 * Builds an ExcelJS Workbook with strictly 4 table columns:
 * No | Nama Mapel | Pengampu | Keterangan
 */
export async function buildGradeCompletenessWorkbook(
  monitoringResult: ClassMonitoringResult
): Promise<ExcelJS.Workbook> {
  const rows = buildGradeCompletenessExcelRows(monitoringResult);
  const semesterLabel = normalizeSemesterLabel(monitoringResult.semesterName || "");
  const semesterDisplay =
    semesterLabel !== "-" ? semesterLabel : monitoringResult.semesterName || "-";

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "SIMAK SMP Alkarim Rasyid";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Rekap Kelengkapan Nilai", {
    views: [{ state: "frozen", ySplit: 9, showGridLines: true }]
  });

  // Dynamically compute readable widths strictly for the 4 columns (A..D)
  const maxSubjectLen = rows.reduce(
    (max, r) => Math.max(max, r.subjectName.length),
    "Nama Mapel".length
  );
  const maxTeacherLen = rows.reduce(
    (max, r) => Math.max(max, r.teacherName.length),
    "Pengampu".length
  );
  const maxStatusLen = rows.reduce(
    (max, r) => Math.max(max, r.keterangan.length),
    "Belum Terisi (UTS dan SAS)".length
  );

  sheet.columns = [
    { key: "no", width: 8 },
    { key: "subjectName", width: Math.max(30, Math.min(48, maxSubjectLen + 6)) },
    { key: "teacherName", width: Math.max(30, Math.min(48, maxTeacherLen + 6)) },
    { key: "keterangan", width: Math.max(28, Math.min(36, maxStatusLen + 6)) }
  ];

  // Row 1: Report Title (merged across A1:D1 — no extra columns)
  sheet.mergeCells("A1:D1");
  const titleRow = sheet.getRow(1);
  titleRow.height = 28;
  const titleCell = sheet.getCell("A1");
  titleCell.value = "REKAP KELENGKAPAN NILAI";
  formatExcelCell(titleCell, {
    font: { name: "Calibri", size: 15, bold: true, color: { argb: EXCEL_COLORS.PRIMARY_NAVY } },
    alignment: EXCEL_ALIGNMENTS.CENTER_MIDDLE
  });

  // Row 2: School Subtitle
  sheet.mergeCells("A2:D2");
  const subRow = sheet.getRow(2);
  subRow.height = 20;
  const subCell = sheet.getCell("A2");
  subCell.value = "SMP ALKARIM RASYID — MONITORING E-RAPOR SEMESTER";
  formatExcelCell(subCell, {
    font: EXCEL_FONTS.SUBTITLE,
    alignment: EXCEL_ALIGNMENTS.CENTER_MIDDLE
  });

  // Row 3: Spacer
  sheet.getRow(3).height = 8;

  // Rows 4-7: Class Identity Header Metadata (within columns A..D)
  const metaItems: Array<[string, string]> = [
    ["Kelas", `: ${monitoringResult.className || "-"}`],
    ["Semester", `: ${semesterDisplay}`],
    ["Tahun Pelajaran", `: ${monitoringResult.academicYearName || "-"}`],
    ["Wali Kelas", `: ${monitoringResult.homeroomTeacherName || "-"}`]
  ];

  metaItems.forEach(([label, val], idx) => {
    const rNum = 4 + idx;
    const row = sheet.getRow(rNum);
    row.height = 19;

    sheet.mergeCells(`B${rNum}:D${rNum}`);
    const labelCell = sheet.getCell(`A${rNum}`);
    const valCell = sheet.getCell(`B${rNum}`);

    labelCell.value = label;
    valCell.value = val;

    formatExcelCell(labelCell, {
      font: EXCEL_FONTS.BODY_BOLD,
      alignment: EXCEL_ALIGNMENTS.LEFT_MIDDLE
    });
    formatExcelCell(valCell, {
      font: EXCEL_FONTS.BODY,
      alignment: EXCEL_ALIGNMENTS.LEFT_MIDDLE
    });
  });

  // Row 8: Spacer
  sheet.getRow(8).height = 10;

  // Row 9: Table Header (strictly 4 columns: No, Nama Mapel, Pengampu, Keterangan)
  const HEADER_ROW_NUM = 9;
  const headerRow = sheet.getRow(HEADER_ROW_NUM);
  headerRow.height = 26;

  const headers = ["No", "Nama Mapel", "Pengampu", "Keterangan"];
  headers.forEach((hText, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = hText;
    formatExcelCell(cell, {
      font: EXCEL_FONTS.HEADER,
      fillColor: EXCEL_COLORS.PRIMARY_NAVY,
      alignment: idx === 0 || idx === 3 ? EXCEL_ALIGNMENTS.CENTER_MIDDLE : EXCEL_ALIGNMENTS.LEFT_MIDDLE,
      border: EXCEL_BORDERS.MEDIUM
    });
  });

  // Rows 10+: Subject Data Rows
  if (rows.length === 0) {
    const emptyRowNum = HEADER_ROW_NUM + 1;
    const emptyRow = sheet.getRow(emptyRowNum);
    emptyRow.height = 24;
    sheet.mergeCells(`A${emptyRowNum}:D${emptyRowNum}`);
    const emptyCell = sheet.getCell(`A${emptyRowNum}`);
    emptyCell.value = "Belum ada mata pelajaran terjadwal untuk kelas dan periode ini.";
    formatExcelCell(emptyCell, {
      font: EXCEL_FONTS.SMALL_ITALIC,
      alignment: EXCEL_ALIGNMENTS.CENTER_MIDDLE,
      border: EXCEL_BORDERS.THIN
    });
    for (let colIdx = 2; colIdx <= 4; colIdx++) {
      emptyRow.getCell(colIdx).border = EXCEL_BORDERS.THIN;
    }
  } else {
    rows.forEach((item, idx) => {
      const rowNum = HEADER_ROW_NUM + 1 + idx;
      const row = sheet.getRow(rowNum);
      row.height = 22;

      const rowBg = idx % 2 === 1 ? EXCEL_COLORS.ZEBRA_LIGHT : EXCEL_COLORS.WHITE;
      const statusPalette = getStatusCellStyle(item.keterangan);

      const cNo = row.getCell(1);
      cNo.value = item.no;
      formatExcelCell(cNo, {
        font: EXCEL_FONTS.BODY,
        fillColor: rowBg,
        alignment: EXCEL_ALIGNMENTS.CENTER_MIDDLE,
        border: EXCEL_BORDERS.THIN
      });

      const cSubject = row.getCell(2);
      cSubject.value = item.subjectName;
      formatExcelCell(cSubject, {
        font: EXCEL_FONTS.BODY_BOLD,
        fillColor: rowBg,
        alignment: EXCEL_ALIGNMENTS.LEFT_MIDDLE,
        border: EXCEL_BORDERS.THIN
      });

      const cTeacher = row.getCell(3);
      cTeacher.value = item.teacherName;
      formatExcelCell(cTeacher, {
        font:
          item.teacherName === "Belum Ditugaskan"
            ? { name: "Calibri", size: 10, italic: true, color: { argb: "FF9C0006" } }
            : EXCEL_FONTS.BODY,
        fillColor: rowBg,
        alignment: EXCEL_ALIGNMENTS.LEFT_MIDDLE,
        border: EXCEL_BORDERS.THIN
      });

      const cStatus = row.getCell(4);
      cStatus.value = item.keterangan;
      formatExcelCell(cStatus, {
        font: { name: "Calibri", size: 10, bold: true, color: { argb: statusPalette.text } },
        fillColor: statusPalette.fill,
        alignment: EXCEL_ALIGNMENTS.CENTER_MIDDLE,
        border: EXCEL_BORDERS.THIN
      });
    });
  }

  // Activate Excel AutoFilter on table header
  const lastTableRow = Math.max(HEADER_ROW_NUM, HEADER_ROW_NUM + rows.length);
  sheet.autoFilter = {
    from: { row: HEADER_ROW_NUM, column: 1 },
    to: { row: lastTableRow, column: 4 }
  };

  // Print-ready Page Setup (A4 Portrait, fit 1 page wide, repeat header row)
  sheet.pageSetup = {
    paperSize: 9,
    orientation: "portrait",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    margins: {
      left: 0.5,
      right: 0.5,
      top: 0.6,
      bottom: 0.6,
      header: 0.3,
      footer: 0.3
    },
    printTitlesRow: `${HEADER_ROW_NUM}:${HEADER_ROW_NUM}`,
    printArea: `A1:D${Math.max(lastTableRow, HEADER_ROW_NUM + 1)}`
  };

  return workbook;
}

/**
 * Generates and downloads the .xlsx file in browser.
 */
export async function exportGradeCompletenessExcel(
  monitoringResult: ClassMonitoringResult
): Promise<string> {
  const workbook = await buildGradeCompletenessWorkbook(monitoringResult);
  const buffer = await workbook.xlsx.writeBuffer();
  const fileName = buildMonitoringExcelFilename({
    className: monitoringResult.className,
    semesterName: monitoringResult.semesterName,
    academicYearName: monitoringResult.academicYearName
  });

  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.URL.revokeObjectURL(url);

  return fileName;
}
