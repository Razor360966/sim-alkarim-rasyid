import React from "react";
import { Student } from "../types";
import { AppConfig } from "../config/appConfig";
import {
  ERaporClassVerification,
  ERaporExtracurricularAssessment,
  ERaporHomeroomNote,
  ERaporSettingsConfig,
  MusrifStudentDevelopment
} from "../types/eRapor.types";
import { normalizeSemesterLabel } from "../utils/gradeLevelHelper";
import {
  formatRaporNipNiy,
  formatReportPlaceAndDate,
  resolveHomeroomSignatoryForClass,
  resolveReportDateString,
  resolveReportPlaceName
} from "../utils/raporPrintConfigHelper";
import { safeBiodataString } from "../utils/studentBiodata.utils";
import { applySubjectOrder } from "../utils/subjectOrderHelper";
import { resolveExtracurricularDisplayGrade } from "../utils/extracurricularHelper";

export interface SubjectWithScore {
  subjectId?: string;
  subjectName: string;
  group?: string;
  kkm?: number;
  finalScore: number | null;
  score?: number | null;
  tpAverage?: number | null;
  utsScore?: number | null;
  sasScore?: number | null;
  description?: string;
  ketercapaian?: string;
  notes?: string;
}

export interface PrintableExtracurricularItem {
  id?: string;
  name?: string;
  extracurricularName?: string;
  grade?: string;
  participationStatus?: string;
  progress?: string;
  notes?: string;
  validationStatus?: string;
}

export interface ERaporStudentPrintPayload {
  student: Student | null;
  classId?: string;
  className: string;
  gradeLevel?: string;
  fase?: string;
  homeroomTeacherId?: string;
  homeroomTeacherName: string;
  homeroomTeacherNiy?: string;
  identity: AppConfig | null;
  academicYear: string;
  semester: string;
  subjectsWithScores?: SubjectWithScore[];
  umumSubjects?: SubjectWithScore[];
  generalSubjects?: SubjectWithScore[];
  pondokSubjects?: SubjectWithScore[];
  extracurriculars?: Array<ERaporExtracurricularAssessment | PrintableExtracurricularItem>;
  homeroomNote?: ERaporHomeroomNote | null;
  musrifDevelopment?: MusrifStudentDevelopment | null;
  verification: ERaporClassVerification | null;
  printDate?: string;
  printConfig?: ERaporSettingsConfig;
}

export interface ERaporPaperSpec {
  paperSize: "A4" | "F4";
  orientation: "portrait" | "landscape";
  cssSize: string;
  widthMm: number;
  heightMm: number;
  marginTopBottomMm: number;
  marginLeftRightMm: number;
}

/**
 * Resolves paper size & printable geometry consistently across Preview, Direct Print, and PDF.
 */
export function resolveERaporPaperSpec(
  printConfig: ERaporSettingsConfig | undefined,
  reportType: "UMUM" | "PONDOK"
): ERaporPaperSpec {
  const isPondok = reportType === "PONDOK";
  const cfg = isPondok
    ? printConfig?.pesantrenReport || { paperSize: "A4", orientation: "portrait" }
    : printConfig?.generalReport || { paperSize: "A4", orientation: "portrait" };

  // Rapor Pondok is standardized to A4 (210 x 297 mm) matching Rapor Umum across Preview, Direct Print, and PDF.
  const paperSize: "A4" | "F4" = isPondok ? "A4" : cfg.paperSize === "F4" ? "F4" : "A4";
  const orientation: "portrait" | "landscape" =
    cfg.orientation === "landscape" ? "landscape" : "portrait";

  const baseW = paperSize === "F4" ? 215 : 210;
  const baseH = paperSize === "F4" ? 330 : 297;
  const widthMm = orientation === "landscape" ? baseH : baseW;
  const heightMm = orientation === "landscape" ? baseW : baseH;

  return {
    paperSize,
    orientation,
    cssSize: `${widthMm}mm ${heightMm}mm`,
    widthMm,
    heightMm,
    marginTopBottomMm: 10,
    marginLeftRightMm: 12
  };
}

export interface ResolvedERaporSheetModel {
  reportType: "UMUM" | "PONDOK";
  isPondokMode: boolean;
  paper: ERaporPaperSpec;
  resolvedStudentName: string;
  resolvedNisn: string;
  resolvedClassName: string;
  resolvedSemester: string;
  resolvedAcademicYear: string;
  activeInstitutionName: string;
  activeInstitutionAddress: string;
  headmasterName: string;
  headmasterSignatureUrl: string;
  headmasterNipNiy: string;
  pimpinanPondokTitle: string;
  pimpinanPondokName: string;
  pimpinanPondokNipNiy: string;
  pimpinanPondokSignatureUrl: string;
  homeroomTeacherName: string;
  homeroomNipNiy: string;
  homeroomSignatureUrl: string;
  reportPlace: string;
  printDate: string;
  hasCustomUmumOrder: boolean;
  effectiveUmum: SubjectWithScore[];
  groupA: SubjectWithScore[];
  groupB: SubjectWithScore[];
  effectivePondok: SubjectWithScore[];
  validatedExtracurriculars: Array<ERaporExtracurricularAssessment | PrintableExtracurricularItem>;
  resolvedHomeroomNote: string;
  quranText: string;
  quranTahfidz: string;
  quranTilawah: string;
  worshipText: string;
  attitudeText: string;
}

/**
 * Pure Single-Source-of-Truth view-model resolver shared by ERaporReportSheet (HTML Preview & Direct Print)
 * and raporPdfGenerator (A4/F4 PDF Download). Guarantees identical data, identity, ordering, and text.
 */
export function resolveERaporSheetModel(
  payload: ERaporStudentPrintPayload,
  reportType: "UMUM" | "PONDOK"
): ResolvedERaporSheetModel | null {
  const {
    student,
    className,
    homeroomTeacherName,
    identity,
    academicYear,
    semester,
    subjectsWithScores,
    umumSubjects,
    generalSubjects,
    pondokSubjects,
    extracurriculars = [],
    homeroomNote = null,
    musrifDevelopment = null,
    printDate: rawPrintDate,
    printConfig
  } = payload;

  if (!student) return null;

  const isPondokMode = reportType === "PONDOK";
  const paper = resolveERaporPaperSpec(printConfig, reportType);

  const schoolInstitutionName =
    printConfig?.generalReportHeader?.institutionName?.trim() ||
    identity?.schoolName?.trim() ||
    "SMP ALKARIM RASYID";
  const schoolInstitutionAddress =
    printConfig?.generalReportHeader?.address?.trim() ||
    identity?.address?.trim() ||
    "-";

  const pondokInstitutionName =
    printConfig?.pesantrenReportHeader?.institutionName?.trim() ||
    "PONDOK PESANTREN ALKARIM RASYID";
  const pondokInstitutionAddress =
    printConfig?.pesantrenReportHeader?.address?.trim() || "-";

  const activeInstitutionName = isPondokMode ? pondokInstitutionName : schoolInstitutionName;
  const activeInstitutionAddress = isPondokMode
    ? pondokInstitutionAddress
    : schoolInstitutionAddress;

  const headmasterName =
    printConfig?.headmasterName ||
    identity?.principalName ||
    identity?.headmasterName ||
    "H. Abdullah, M.Pd.";
  const headmasterSignatureUrl =
    printConfig?.headmasterSignatureUrl ||
    identity?.principalSignatureUrl ||
    identity?.headmasterSignatureUrl ||
    "";
  const rawHeadmasterNipNiy =
    printConfig?.headmasterNipNiy !== undefined
      ? printConfig.headmasterNipNiy
      : identity?.principalNipNiy;
  const headmasterNipNiy = formatRaporNipNiy(rawHeadmasterNipNiy);

  const pimpinanPondokTitle =
    printConfig?.pimpinanPondokTitle?.trim() ||
    identity?.pimpinanPondokTitle?.trim() ||
    "Pimpinan Pondok";
  const pimpinanPondokName =
    printConfig?.pimpinanPondokName?.trim() ||
    identity?.pimpinanPondokName?.trim() ||
    "";
  const rawPimpinanPondokNipNiy =
    printConfig?.pimpinanPondokNipNiy !== undefined
      ? printConfig.pimpinanPondokNipNiy
      : identity?.pimpinanPondokNipNiy;
  const pimpinanPondokNipNiy = formatRaporNipNiy(rawPimpinanPondokNipNiy);
  const pimpinanPondokSignatureUrl =
    printConfig?.pimpinanPondokSignatureUrl ||
    identity?.pimpinanPondokSignatureUrl ||
    "";

  const effectiveClassId = (
    payload.classId ||
    payload.verification?.classId ||
    payload.homeroomNote?.classId ||
    payload.musrifDevelopment?.classId ||
    student.classId ||
    ""
  ).trim();
  const homeroomSignatory = resolveHomeroomSignatoryForClass({
    classId: effectiveClassId,
    printConfig,
    homeroomTeacherName,
    homeroomTeacherNiy: payload.homeroomTeacherNiy
  });
  const reportPlace = resolveReportPlaceName(identity);
  const printDate = resolveReportDateString({
    reportType,
    printConfig,
    fallbackPrintDate: rawPrintDate
  });

  const rawUmum = generalSubjects || umumSubjects || subjectsWithScores || [];
  const rawPondok = pondokSubjects || [];
  const hasCustomUmumOrder = Boolean(
    printConfig?.subjectOrderUmum && printConfig.subjectOrderUmum.length > 0
  );
  const effectiveUmum = applySubjectOrder(rawUmum, printConfig?.subjectOrderUmum);
  const effectivePondok = applySubjectOrder(rawPondok, printConfig?.subjectOrderPondok);

  const groupA = hasCustomUmumOrder
    ? effectiveUmum
    : effectiveUmum.filter((s) => s.group !== "B" && s.group !== "C");
  const groupB = hasCustomUmumOrder
    ? []
    : effectiveUmum.filter((s) => s.group === "B" || s.group === "C");

  const validatedExtracurriculars = (extracurriculars || []).filter((ek) => {
    if ((ek as ERaporExtracurricularAssessment).isParticipating === false) return false;
    if (ek.validationStatus !== undefined) {
      return ek.validationStatus === "TERVALIDASI";
    }
    return true;
  });

  const resolvedStudentName = safeBiodataString(student.name) || "-";
  const resolvedNisn = safeBiodataString(student.nisn) || "-";
  const resolvedClassName =
    (className || safeBiodataString(student.className) || "-")
      .replace(/^Kelas\s+/i, "")
      .trim() || "-";
  const resolvedSemester = normalizeSemesterLabel(semester);
  const resolvedAcademicYear = (academicYear || "-").trim() || "-";

  const resolvedHomeroomNote = homeroomNote?.note?.trim() || "";
  const quranText = musrifDevelopment?.quranProgress?.description?.trim() || "";
  const quranTahfidz = musrifDevelopment?.quranProgress?.tahfidzAchievement?.trim() || "";
  const quranTilawah = musrifDevelopment?.quranProgress?.tilawahLevel?.trim() || "";
  const worshipText = musrifDevelopment?.dailyWorship?.description?.trim() || "";
  const attitudeText = musrifDevelopment?.characterAndAttitude?.description?.trim() || "";

  return {
    reportType,
    isPondokMode,
    paper,
    resolvedStudentName,
    resolvedNisn,
    resolvedClassName,
    resolvedSemester,
    resolvedAcademicYear,
    activeInstitutionName,
    activeInstitutionAddress,
    headmasterName,
    headmasterSignatureUrl,
    headmasterNipNiy,
    pimpinanPondokTitle,
    pimpinanPondokName,
    pimpinanPondokNipNiy,
    pimpinanPondokSignatureUrl,
    homeroomTeacherName: homeroomSignatory.homeroomTeacherName,
    homeroomNipNiy: homeroomSignatory.homeroomNipNiy,
    homeroomSignatureUrl: homeroomSignatory.homeroomSignatureUrl,
    reportPlace,
    printDate,
    hasCustomUmumOrder,
    effectiveUmum,
    groupA,
    groupB,
    effectivePondok,
    validatedExtracurriculars,
    resolvedHomeroomNote,
    quranText,
    quranTahfidz,
    quranTilawah,
    worshipText,
    attitudeText
  };
}

/**
 * Single scoped @media print + @page stylesheet for 1 or N report sheets.
 * Guarantees unclipped A4 100% scale, full identity visibility at top of Page 1,
 * clean wrapping without horizontal overflow, and page-break-before only between students (zero trailing blank page).
 */
export const ERaporPrintStyleTag: React.FC<{
  paper: ERaporPaperSpec;
}> = ({ paper }) => (
  <style>{`
    @media print {
      @page {
        size: ${paper.widthMm}mm ${paper.heightMm}mm;
        margin: ${paper.marginTopBottomMm}mm ${paper.marginLeftRightMm}mm;
      }
      html,
      body {
        background: #ffffff !important;
        color: #000000 !important;
        margin: 0 !important;
        padding: 0 !important;
        width: 100% !important;
        height: auto !important;
        overflow: visible !important;
        transform: none !important;
        zoom: 1 !important;
      }
      .printable-rapor {
        width: 100% !important;
        max-width: 100% !important;
        min-width: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        border: none !important;
        box-shadow: none !important;
        box-sizing: border-box !important;
        background: #ffffff !important;
        color: #000000 !important;
        font-size: 9.5pt !important;
        line-height: 1.32 !important;
        transform: none !important;
        zoom: 1 !important;
        overflow: visible !important;
      }
      .printable-rapor .rapor-identity-block {
        display: block !important;
        visibility: visible !important;
        opacity: 1 !important;
        position: static !important;
        margin-top: 0 !important;
        margin-bottom: 10px !important;
        break-inside: avoid !important;
        page-break-inside: avoid !important;
      }
      .printable-rapor table {
        width: 100% !important;
        max-width: 100% !important;
        border-collapse: collapse !important;
        table-layout: fixed !important;
      }
      .printable-rapor .rapor-identity-table td {
        padding: 1.5px 3px !important;
        font-size: 9.5pt !important;
        line-height: 1.3 !important;
        overflow-wrap: break-word !important;
        word-break: break-word !important;
      }
      .printable-rapor .rapor-data-table th,
      .printable-rapor .rapor-data-table td {
        padding: 4px 6px !important;
        font-size: 9pt !important;
        line-height: 1.3 !important;
        overflow-wrap: anywhere !important;
        word-break: break-word !important;
      }
      .printable-rapor thead {
        display: table-header-group;
      }
      .printable-rapor tr,
      .printable-rapor .rapor-keep-together {
        break-inside: avoid !important;
        page-break-inside: avoid !important;
      }
      .printable-rapor h3,
      .printable-rapor h4 {
        break-after: avoid !important;
        page-break-after: avoid !important;
      }
      .erapor-student-sheet + .erapor-student-sheet {
        break-before: page !important;
        page-break-before: always !important;
      }
    }
  `}</style>
);

export interface ERaporReportSheetProps extends ERaporStudentPrintPayload {
  reportType: "UMUM" | "PONDOK";
}

/**
 * Pure single-student A4/F4 report sheet (no toolbar, no duplicate <style>).
 * Used identically for Single Student Preview, Multi-Student Preview, and Direct Print.
 */
export const ERaporReportSheet: React.FC<ERaporReportSheetProps> = (props) => {
  const model = resolveERaporSheetModel(props, props.reportType);
  if (!model) return null;

  const {
    isPondokMode,
    resolvedStudentName,
    resolvedNisn,
    resolvedClassName,
    resolvedSemester,
    resolvedAcademicYear,
    activeInstitutionName,
    activeInstitutionAddress,
    headmasterName,
    headmasterSignatureUrl,
    headmasterNipNiy,
    pimpinanPondokTitle,
    pimpinanPondokName,
    pimpinanPondokNipNiy,
    pimpinanPondokSignatureUrl,
    homeroomTeacherName,
    homeroomNipNiy,
    homeroomSignatureUrl,
    reportPlace,
    printDate,
    effectiveUmum,
    groupA,
    groupB,
    effectivePondok,
    validatedExtracurriculars,
    resolvedHomeroomNote,
    quranText,
    quranTahfidz,
    quranTilawah,
    worshipText,
    attitudeText
  } = model;

  const placeAndDateText = formatReportPlaceAndDate(reportPlace, printDate);

  const previewMaxWidthClass =
    model.paper.orientation === "landscape" ? "max-w-[1123px]" : "max-w-[794px]";

  return (
    <div
      className={`printable-rapor text-black font-sans p-5 sm:p-7 bg-white w-full ${previewMaxWidthClass} mx-auto border border-slate-300 shadow-xs print:border-none print:p-0 print:m-0 print:max-w-full print:w-full print:shadow-none`}
      data-report-type={props.reportType}
      data-paper-size={model.paper.paperSize}
      data-paper-orientation={model.paper.orientation}
    >
      {/* IDENTITAS PESERTA DIDIK (FORMAT RINGKAS TANPA KOP) */}
      <div className="rapor-identity-block mb-3.5 rapor-keep-together print:break-inside-avoid">
        <table className="rapor-identity-table w-full text-xs border-collapse font-sans table-fixed">
          <colgroup>
            <col style={{ width: "20%" }} />
            <col style={{ width: "2%" }} />
            <col style={{ width: "39%" }} />
            <col style={{ width: "17%" }} />
            <col style={{ width: "2%" }} />
            <col style={{ width: "20%" }} />
          </colgroup>
          <tbody>
            <tr>
              <td className="py-0.5 pr-1 font-medium text-slate-800 align-top">Nama Peserta Didik</td>
              <td className="py-0.5 px-0.5 font-medium text-slate-800 align-top">:</td>
              <td className="py-0.5 pr-3 font-bold text-slate-900 uppercase align-top break-words">
                {resolvedStudentName}
              </td>
              <td className="py-0.5 pr-1 font-medium text-slate-800 align-top">Kelas</td>
              <td className="py-0.5 px-0.5 font-medium text-slate-800 align-top">:</td>
              <td className="py-0.5 font-semibold text-slate-900 align-top break-words">
                {resolvedClassName}
              </td>
            </tr>
            <tr>
              <td className="py-0.5 pr-1 font-medium text-slate-800 align-top">NISN</td>
              <td className="py-0.5 px-0.5 font-medium text-slate-800 align-top">:</td>
              <td className="py-0.5 pr-3 font-semibold text-slate-900 align-top break-words">
                {resolvedNisn}
              </td>
              <td className="py-0.5 pr-1 font-medium text-slate-800 align-top">Semester</td>
              <td className="py-0.5 px-0.5 font-medium text-slate-800 align-top">:</td>
              <td className="py-0.5 font-semibold text-slate-900 align-top break-words">
                {resolvedSemester}
              </td>
            </tr>
            <tr>
              <td className="py-0.5 pr-1 font-medium text-slate-800 align-top">Nama Lembaga</td>
              <td className="py-0.5 px-0.5 font-medium text-slate-800 align-top">:</td>
              <td className="py-0.5 pr-3 font-semibold text-slate-900 align-top break-words">
                {activeInstitutionName}
              </td>
              <td className="py-0.5 pr-1 font-medium text-slate-800 align-top">Tahun Pelajaran</td>
              <td className="py-0.5 px-0.5 font-medium text-slate-800 align-top">:</td>
              <td className="py-0.5 font-semibold text-slate-900 align-top break-words">
                {resolvedAcademicYear}
              </td>
            </tr>
            <tr>
              <td className="py-0.5 pr-1 font-medium text-slate-800 align-top">Alamat</td>
              <td className="py-0.5 px-0.5 font-medium text-slate-800 align-top">:</td>
              <td className="py-0.5 pr-3 text-slate-900 leading-snug align-top break-words">
                {activeInstitutionAddress}
              </td>
              <td className="py-0.5" colSpan={3}></td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* ================================================================ */}
      {/* MODE 1: RAPOR SEKOLAH / UMUM                                     */}
      {/* ================================================================ */}
      {!isPondokMode && (
        <>
          {/* A. CAPAIAN HASIL BELAJAR MATA PELAJARAN UMUM */}
          <div className="mb-3.5">
            <h3 className="text-xs font-bold font-sans uppercase mb-1.5 border-b border-black pb-1">
              A. Capaian Kompetensi Mata Pelajaran Umum
            </h3>

            <table className="rapor-data-table w-full text-xs border-collapse border border-black font-sans table-fixed">
              <colgroup>
                <col style={{ width: "6%" }} />
                <col style={{ width: "26%" }} />
                <col style={{ width: "10%" }} />
                <col style={{ width: "58%" }} />
              </colgroup>
              <thead>
                <tr className="bg-slate-100 border-b border-black text-center font-bold">
                  <th className="p-1.5 border-r border-black">No</th>
                  <th className="p-1.5 border-r border-black text-left">Mata Pelajaran</th>
                  <th className="p-1.5 border-r border-black">Nilai Akhir</th>
                  <th className="p-1.5 text-left">Capaian Kompetensi / Deskripsi Tujuan Pembelajaran</th>
                </tr>
              </thead>
              <tbody>
                {effectiveUmum.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-3 text-center italic text-slate-500">
                      Belum ada data nilai mata pelajaran umum.
                    </td>
                  </tr>
                ) : (
                  <>
                    {groupA.map((item, idx) => (
                      <tr
                        key={`a-${item.subjectId || idx}`}
                        className="border-b border-black print:break-inside-avoid"
                      >
                        <td className="p-1.5 border-r border-black text-center align-top">{idx + 1}</td>
                        <td className="p-1.5 border-r border-black font-semibold align-top break-words">
                          {item.subjectName}
                        </td>
                        <td className="p-1.5 border-r border-black text-center font-bold text-xs align-top">
                          {item.finalScore !== null && item.finalScore !== undefined ? item.finalScore : "-"}
                        </td>
                        <td className="p-1.5 text-[11px] leading-snug align-top break-words">
                          {item.description || "-"}
                        </td>
                      </tr>
                    ))}

                    {groupB.length > 0 && (
                      <>
                        <tr className="bg-slate-50 font-bold border-b border-black">
                          <td colSpan={4} className="p-1.5 pl-2.5 text-slate-700">
                            Muatan Lokal & Pilihan
                          </td>
                        </tr>
                        {groupB.map((item, idx) => (
                          <tr
                            key={`b-${item.subjectId || idx}`}
                            className="border-b border-black print:break-inside-avoid"
                          >
                            <td className="p-1.5 border-r border-black text-center align-top">
                              {groupA.length + idx + 1}
                            </td>
                            <td className="p-1.5 border-r border-black font-semibold align-top break-words">
                              {item.subjectName}
                            </td>
                            <td className="p-1.5 border-r border-black text-center font-bold text-xs align-top">
                              {item.finalScore !== null && item.finalScore !== undefined ? item.finalScore : "-"}
                            </td>
                            <td className="p-1.5 text-[11px] leading-snug align-top break-words">
                              {item.description || "-"}
                            </td>
                          </tr>
                        ))}
                      </>
                    )}
                  </>
                )}
              </tbody>
            </table>
          </div>

          {/* B. TABEL EKSTRAKURIKULER (NO FABRICATED DEFAULTS, VALIDATED ONLY) */}
          <div className="mb-3.5 rapor-keep-together print:break-inside-avoid">
            <h3 className="text-xs font-bold font-sans uppercase mb-1.5 border-b border-black pb-1">
              B. Kegiatan Ekstrakurikuler
            </h3>

            <table className="rapor-data-table w-full text-xs border-collapse border border-black font-sans table-fixed">
              <colgroup>
                <col style={{ width: "8%" }} />
                <col style={{ width: "72%" }} />
                <col style={{ width: "20%" }} />
              </colgroup>
              <thead>
                <tr className="bg-slate-100 border-b border-black text-center font-bold">
                  <th className="p-1.5 border-r border-black">No.</th>
                  <th className="p-1.5 border-r border-black text-left">Jenis Ekstrakurikuler</th>
                  <th className="p-1.5 text-center">Nilai</th>
                </tr>
              </thead>
              <tbody>
                {validatedExtracurriculars.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="p-2.5 text-center italic text-slate-600">
                      Belum mengikuti kegiatan ekstrakurikuler
                    </td>
                  </tr>
                ) : (
                  validatedExtracurriculars.map((ek, idx) => {
                    const title =
                      ek.extracurricularName ||
                      ("name" in ek ? ek.name : undefined) ||
                      "Ekstrakurikuler";
                    const gradeText = resolveExtracurricularDisplayGrade(ek);
                    return (
                      <tr
                        key={ek.id || `ek-${idx}`}
                        className="border-b border-black print:break-inside-avoid"
                      >
                        <td className="p-1.5 border-r border-black text-center align-top">{idx + 1}</td>
                        <td className="p-1.5 border-r border-black font-semibold align-top break-words">
                          {title}
                        </td>
                        <td className="p-1.5 text-center font-bold align-top">
                          {gradeText}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* C & D. KETIDAKHADIRAN & CATATAN WALI KELAS */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs font-sans mb-3.5 rapor-keep-together print:grid-cols-12 print:break-inside-avoid">
            <div className="sm:col-span-4 print:col-span-4 border border-black p-2.5">
              <h4 className="font-bold border-b border-black pb-1 mb-1.5 uppercase text-[11px]">
                C. Ketidakhadiran
              </h4>
              <div className="space-y-1 text-[11px]">
                <div className="flex justify-between">
                  <span>Sakit:</span> <span className="font-bold">0 Hari</span>
                </div>
                <div className="flex justify-between">
                  <span>Izin:</span> <span className="font-bold">0 Hari</span>
                </div>
                <div className="flex justify-between">
                  <span>Tanpa Keterangan:</span> <span className="font-bold">0 Hari</span>
                </div>
              </div>
            </div>

            <div className="sm:col-span-8 print:col-span-8 border border-black p-2.5 flex flex-col justify-between">
              <div>
                <h4 className="font-bold border-b border-black pb-1 mb-1.5 uppercase text-[11px]">
                  D. Catatan Wali Kelas
                </h4>
                {resolvedHomeroomNote ? (
                  <p className="text-[11px] leading-snug text-slate-900 whitespace-pre-line break-words">
                    {resolvedHomeroomNote}
                  </p>
                ) : (
                  <p className="italic text-[11px] text-slate-500">
                    Belum ada catatan wali kelas.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* E. CATATAN ORANG TUA / WALI SANTRI (KOLOM KOSONG UNTUK TULISAN TANGAN) */}
          <div className="border border-black p-2.5 text-xs font-sans mb-3.5 rapor-keep-together print:break-inside-avoid">
            <h4 className="font-bold border-b border-black pb-1 mb-1.5 uppercase text-[11px]">
              E. Catatan Orang Tua / Wali Santri
            </h4>
            <div className="min-h-[60px] w-full flex flex-col justify-between">
              <div className="border-b border-dotted border-slate-300 h-5" />
              <div className="border-b border-dotted border-slate-300 h-5" />
              <div className="border-b border-dotted border-slate-300 h-5" />
            </div>
          </div>

          {/* F. TANDA TANGAN RAPOR SEKOLAH */}
          <div className="grid grid-cols-3 gap-3 text-center text-xs font-sans pt-2.5 border-t border-slate-300 rapor-keep-together print:break-inside-avoid">
            <div>
              <p>Mengetahui,</p>
              <p className="font-semibold mb-1.5">Orang Tua / Wali Santri</p>
              <div className="h-12 my-0.5"></div>
              <p className="border-b border-black w-36 mx-auto mb-1"></p>
              <p className="text-[10px] text-slate-500">(Tanda Tangan & Nama Terang)</p>
            </div>

            <div>
              <p>{placeAndDateText || "\u00A0"}</p>
              <p className="font-semibold mb-1.5">Wali Kelas {resolvedClassName}</p>
              {homeroomSignatureUrl ? (
                <div className="h-12 flex items-center justify-center my-0.5">
                  <img
                    src={homeroomSignatureUrl}
                    alt={`Tanda Tangan Wali Kelas ${resolvedClassName}`}
                    className="max-h-12 object-contain"
                  />
                </div>
              ) : (
                <div className="h-12 my-0.5"></div>
              )}
              <p className="font-bold underline">{homeroomTeacherName}</p>
              {homeroomNipNiy && (
                <p className="text-[10px] text-slate-500">{homeroomNipNiy}</p>
              )}
            </div>

            <div>
              <p>Mengetahui,</p>
              <p className="font-semibold mb-1.5">Kepala Sekolah</p>
              {headmasterSignatureUrl ? (
                <div className="h-12 flex items-center justify-center my-0.5">
                  <img
                    src={headmasterSignatureUrl}
                    alt="Tanda Tangan Kepala Sekolah"
                    className="max-h-12 object-contain"
                  />
                </div>
              ) : (
                <div className="h-12 my-0.5"></div>
              )}
              <p className="font-bold underline">{headmasterName}</p>
              {headmasterNipNiy && (
                <p className="text-[10px] text-slate-500">{headmasterNipNiy}</p>
              )}
            </div>
          </div>
        </>
      )}

      {/* ================================================================ */}
      {/* MODE 2: RAPOR PONDOK / PESANTREN                                 */}
      {/* ================================================================ */}
      {isPondokMode && (
        <>
          {/* A. TABEL CAPAIAN MATA PELAJARAN KEPESANTRENAN */}
          <div className="mb-4">
            <h3 className="text-xs font-bold font-sans uppercase mb-1.5 border-b border-black pb-1">
              A. Capaian Mata Pelajaran Kepesantrenan
            </h3>

            <table className="rapor-data-table w-full text-xs border-collapse border border-black font-sans table-fixed">
              <colgroup>
                <col style={{ width: "6%" }} />
                <col style={{ width: "26%" }} />
                <col style={{ width: "10%" }} />
                <col style={{ width: "58%" }} />
              </colgroup>
              <thead>
                <tr className="bg-slate-100 border-b border-black text-center font-bold">
                  <th className="p-1.5 border-r border-black">No</th>
                  <th className="p-1.5 border-r border-black text-left">Mata Pelajaran Kepesantrenan</th>
                  <th className="p-1.5 border-r border-black">Nilai Akhir</th>
                  <th className="p-1.5 text-left">Ketercapaian Kompetensi Santri</th>
                </tr>
              </thead>
              <tbody>
                {effectivePondok.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-3 text-center italic text-slate-500">
                      Belum ada data nilai mata pelajaran kepesantrenan.
                    </td>
                  </tr>
                ) : (
                  effectivePondok.map((item, idx) => (
                    <tr
                      key={`p-${item.subjectId || idx}`}
                      className="border-b border-black print:break-inside-avoid"
                    >
                      <td className="p-1.5 border-r border-black text-center align-top">{idx + 1}</td>
                      <td className="p-1.5 border-r border-black font-semibold align-top break-words">
                        {item.subjectName}
                      </td>
                      <td className="p-1.5 border-r border-black text-center font-bold text-xs align-top">
                        {item.finalScore !== null && item.finalScore !== undefined
                          ? item.finalScore
                          : item.score !== null && item.score !== undefined
                          ? item.score
                          : "-"}
                      </td>
                      <td className="p-1.5 text-[11px] leading-snug align-top break-words">
                        {item.ketercapaian || item.description || "-"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* B. PERKEMBANGAN SANTRI SELAMA DI PESANTREN (3 BARIS TETAP) */}
          <div className="mb-4">
            <h3 className="text-xs font-bold font-sans uppercase mb-1.5 border-b border-black pb-1">
              B. PERKEMBANGAN SANTRI SELAMA DI PESANTREN
            </h3>

            <table className="rapor-data-table w-full text-xs border-collapse border border-black font-sans table-fixed">
              <colgroup>
                <col style={{ width: "6%" }} />
                <col style={{ width: "26%" }} />
                <col style={{ width: "68%" }} />
              </colgroup>
              <thead>
                <tr className="bg-slate-100 border-b border-black text-center font-bold">
                  <th className="p-1.5 border-r border-black">No.</th>
                  <th className="p-1.5 border-r border-black text-left">Aspek Perkembangan</th>
                  <th className="p-1.5 text-left">Capaian dan Deskripsi Perkembangan</th>
                </tr>
              </thead>
              <tbody>
                {/* Baris 1: Kemajuan Al-Qur'an */}
                <tr className="border-b border-black print:break-inside-avoid">
                  <td className="p-2 border-r border-black text-center align-top font-semibold">1</td>
                  <td className="p-2 border-r border-black font-semibold align-top">
                    Kemajuan Al-Qur'an
                  </td>
                  <td className="p-2 text-[11px] leading-snug align-top break-words">
                    {(quranTahfidz || quranTilawah) && (
                      <div className="mb-1 space-y-0.5 text-slate-900">
                        {quranTahfidz && (
                          <div>
                            <span className="font-semibold">Capaian Hafalan / Tahfidz:</span>{" "}
                            {quranTahfidz}
                          </div>
                        )}
                        {quranTilawah && (
                          <div>
                            <span className="font-semibold">Kemampuan Baca / Tilawah:</span>{" "}
                            {quranTilawah}
                          </div>
                        )}
                      </div>
                    )}
                    {quranText ? (
                      <p className="whitespace-pre-line">{quranText}</p>
                    ) : !quranTahfidz && !quranTilawah ? (
                      <span className="italic text-slate-500">
                        Belum ada catatan perkembangan dari Musrif.
                      </span>
                    ) : null}
                  </td>
                </tr>

                {/* Baris 2: Ibadah Harian */}
                <tr className="border-b border-black print:break-inside-avoid">
                  <td className="p-2 border-r border-black text-center align-top font-semibold">2</td>
                  <td className="p-2 border-r border-black font-semibold align-top">
                    Ibadah Harian
                  </td>
                  <td className="p-2 text-[11px] leading-snug align-top break-words">
                    {worshipText ? (
                      <p className="whitespace-pre-line">{worshipText}</p>
                    ) : (
                      <span className="italic text-slate-500">
                        Belum ada catatan perkembangan dari Musrif.
                      </span>
                    )}
                  </td>
                </tr>

                {/* Baris 3: Adab dan Sikap */}
                <tr className="border-b border-black print:break-inside-avoid">
                  <td className="p-2 border-r border-black text-center align-top font-semibold">3</td>
                  <td className="p-2 border-r border-black font-semibold align-top">
                    Adab dan Sikap
                  </td>
                  <td className="p-2 text-[11px] leading-snug align-top break-words">
                    {attitudeText ? (
                      <p className="whitespace-pre-line">{attitudeText}</p>
                    ) : (
                      <span className="italic text-slate-500">
                        Belum ada catatan perkembangan dari Musrif.
                      </span>
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* C. TANDA TANGAN RAPOR PONDOK (3 KOLOM SEJAJAR: ORANG TUA, KEPALA MADRASAH, PIMPINAN PONDOK) */}
          <div className="pt-3 border-t border-slate-300 rapor-keep-together print:break-inside-avoid">
            {printDate && placeAndDateText && (
              <div className="grid grid-cols-3 gap-3 text-center text-xs font-sans mb-0.5">
                <div></div>
                <div></div>
                <p>{placeAndDateText}</p>
              </div>
            )}
            <div className="grid grid-cols-3 gap-3 text-center text-xs font-sans">
              <div>
                <p>Mengetahui,</p>
                <p className="font-semibold mb-1.5">Orang Tua</p>
                <div className="h-12 my-0.5"></div>
                <p className="border-b border-black w-32 mx-auto mb-1"></p>
                <p className="text-[10px] text-slate-500">(Tanda Tangan & Nama Terang)</p>
              </div>

              <div>
                <p>Mengetahui,</p>
                <p className="font-semibold mb-1.5">Kepala Madrasah</p>
                {headmasterSignatureUrl ? (
                  <div className="h-12 flex items-center justify-center my-0.5">
                    <img
                      src={headmasterSignatureUrl}
                      alt="Tanda Tangan Kepala Madrasah"
                      className="max-h-12 object-contain"
                    />
                  </div>
                ) : (
                  <div className="h-12 my-0.5"></div>
                )}
                <p className="font-bold underline">{headmasterName}</p>
                {headmasterNipNiy && (
                  <p className="text-[10px] text-slate-500">{headmasterNipNiy}</p>
                )}
              </div>

              <div>
                <p>Mengesahkan,</p>
                <p className="font-semibold mb-1.5">{pimpinanPondokTitle}</p>
                {pimpinanPondokSignatureUrl ? (
                  <div className="h-12 flex items-center justify-center my-0.5">
                    <img
                      src={pimpinanPondokSignatureUrl}
                      alt={`Tanda Tangan ${pimpinanPondokTitle}`}
                      className="max-h-12 object-contain"
                    />
                  </div>
                ) : (
                  <div className="h-12 my-0.5"></div>
                )}
                <p className="font-bold underline">
                  {pimpinanPondokName || "........................................"}
                </p>
                {pimpinanPondokNipNiy && (
                  <p className="text-[10px] text-slate-500">
                    {pimpinanPondokNipNiy}
                  </p>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

interface ERaporPrintableProps extends ERaporStudentPrintPayload {
  forcedReportType?: "UMUM" | "PONDOK";
  onReportTypeChange?: (nextType: "UMUM" | "PONDOK") => void;
  hideToolbar?: boolean;
  disablePrintStyleInjection?: boolean;
}

export const ERaporPrintable: React.FC<ERaporPrintableProps> = (props) => {
  const {
    forcedReportType,
    onReportTypeChange,
    hideToolbar = false,
    disablePrintStyleInjection = false,
    printConfig
  } = props;

  const [reportType, setReportType] = React.useState<"UMUM" | "PONDOK">(
    forcedReportType || "UMUM"
  );

  React.useEffect(() => {
    if (forcedReportType) {
      setReportType(forcedReportType);
    }
  }, [forcedReportType]);

  if (!props.student) return null;

  const handleSwitchType = (next: "UMUM" | "PONDOK") => {
    setReportType(next);
    if (onReportTypeChange) {
      onReportTypeChange(next);
    }
  };

  const isPondokMode = reportType === "PONDOK";
  const activePaper = resolveERaporPaperSpec(printConfig, reportType);

  return (
    <div className="space-y-4 print:space-y-0">
      {!disablePrintStyleInjection && <ERaporPrintStyleTag paper={activePaper} />}

      {!hideToolbar && (
        <div className="print:hidden erapor-print-hidden flex flex-wrap items-center justify-between gap-3 bg-slate-100 dark:bg-zinc-800 p-3 rounded-xl border border-slate-200 dark:border-zinc-700">
          <div className="flex flex-wrap items-center gap-1.5 font-sans text-xs">
            <span className="font-bold text-slate-700 dark:text-zinc-300 mr-2">Dokumen Rapor:</span>
            <button
              type="button"
              onClick={() => handleSwitchType("UMUM")}
              className={`px-3.5 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                reportType === "UMUM"
                  ? "bg-emerald-600 text-white shadow"
                  : "bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 hover:bg-slate-200"
              }`}
            >
              Rapor Sekolah / Umum ({resolveERaporPaperSpec(printConfig, "UMUM").paperSize})
            </button>
            <button
              type="button"
              onClick={() => handleSwitchType("PONDOK")}
              className={`px-3.5 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                reportType === "PONDOK"
                  ? "bg-amber-600 text-white shadow"
                  : "bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 hover:bg-slate-200"
              }`}
            >
              Rapor Pondok / Pesantren ({resolveERaporPaperSpec(printConfig, "PONDOK").paperSize})
            </button>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-sans text-xs font-bold rounded-lg shadow flex items-center gap-2 cursor-pointer"
          >
            Cetak {isPondokMode ? "Rapor Pondok" : "Rapor Sekolah"} ({activePaper.paperSize})
          </button>
        </div>
      )}

      <div className="erapor-student-sheet">
        <ERaporReportSheet {...props} reportType={reportType} />
      </div>
    </div>
  );
};
