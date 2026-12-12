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
import { safeBiodataString } from "../utils/studentBiodata.utils";
import { applySubjectOrder } from "../utils/subjectOrderHelper";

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
  participationStatus?: string;
  progress?: string;
  notes?: string;
  validationStatus?: string;
}

interface ERaporPrintableProps {
  student: Student | null;
  className: string;
  gradeLevel?: string;
  fase?: string;
  homeroomTeacherName: string;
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
  forcedReportType?: "UMUM" | "PONDOK";
  onReportTypeChange?: (nextType: "UMUM" | "PONDOK") => void;
}

export const ERaporPrintable: React.FC<ERaporPrintableProps> = ({
  student,
  className,
  gradeLevel: _gradeLevel,
  fase: _fase,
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
  verification: _verification,
  printDate = new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }),
  printConfig,
  forcedReportType,
  onReportTypeChange
}) => {
  const [reportType, setReportType] = React.useState<"UMUM" | "PONDOK">(
    forcedReportType || "UMUM"
  );

  React.useEffect(() => {
    if (forcedReportType) {
      setReportType(forcedReportType);
    }
  }, [forcedReportType]);

  if (!student) return null;

  const handleSwitchType = (next: "UMUM" | "PONDOK") => {
    setReportType(next);
    if (onReportTypeChange) {
      onReportTypeChange(next);
    }
  };

  const isPondokMode = reportType === "PONDOK";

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
    printConfig?.pesantrenReportHeader?.address?.trim() ||
    "-";

  const activeInstitutionName = isPondokMode
    ? pondokInstitutionName
    : schoolInstitutionName;
  const activeInstitutionAddress = isPondokMode
    ? pondokInstitutionAddress
    : schoolInstitutionAddress;

  const activePaper = isPondokMode
    ? (printConfig?.pesantrenReport || { paperSize: "F4", orientation: "portrait" })
    : (printConfig?.generalReport || { paperSize: "A4", orientation: "portrait" });

  const paperSizeStyle = activePaper.paperSize === "F4" ? "215mm 330mm" : "210mm 297mm";

  // Signatory resolution (Kepala Sekolah preserved, Pimpinan Pondok added for Rapor Pondok)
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
  const headmasterNipNiy = identity?.principalNipNiy || "NIY. -";

  const pimpinanPondokTitle =
    printConfig?.pimpinanPondokTitle?.trim() ||
    identity?.pimpinanPondokTitle?.trim() ||
    "Pimpinan Pondok";
  const pimpinanPondokName =
    printConfig?.pimpinanPondokName?.trim() ||
    identity?.pimpinanPondokName?.trim() ||
    "";
  const pimpinanPondokNipNiy =
    printConfig?.pimpinanPondokNipNiy?.trim() ||
    identity?.pimpinanPondokNipNiy?.trim() ||
    "";
  const pimpinanPondokSignatureUrl =
    printConfig?.pimpinanPondokSignatureUrl ||
    identity?.pimpinanPondokSignatureUrl ||
    "";

  const rawUmum = generalSubjects || umumSubjects || subjectsWithScores || [];
  const rawPondok = pondokSubjects || [];
  const hasCustomUmumOrder = Boolean(
    printConfig?.subjectOrderUmum && printConfig.subjectOrderUmum.length > 0
  );
  const effectiveUmum = hasCustomUmumOrder
    ? applySubjectOrder(rawUmum, printConfig?.subjectOrderUmum)
    : rawUmum;
  const effectivePondok =
    printConfig?.subjectOrderPondok && printConfig.subjectOrderPondok.length > 0
      ? applySubjectOrder(rawPondok, printConfig.subjectOrderPondok)
      : rawPondok;

  const groupA = hasCustomUmumOrder
    ? effectiveUmum
    : effectiveUmum.filter((s) => s.group === "A" || !s.group);
  const groupB = hasCustomUmumOrder
    ? []
    : effectiveUmum.filter((s) => s.group === "B" || s.group === "C");

  // Defensive filter: only validated extracurricular records if validationStatus is supplied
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

  return (
    <div className="space-y-4 print:space-y-0">
      {/* Dynamic Print Page CSS Rule Injection */}
      <style>{`
        @media print {
          @page {
            size: ${paperSizeStyle} ${activePaper.orientation};
            margin: 12mm 14mm;
          }
          html,
          body {
            background: #ffffff !important;
            color: #000000 !important;
            margin: 0 !important;
            padding: 0 !important;
            height: auto !important;
            overflow: visible !important;
          }
          .printable-rapor {
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            box-shadow: none !important;
            box-sizing: border-box !important;
            transform: none !important;
            zoom: 1 !important;
          }
          .printable-rapor table {
            width: 100% !important;
            table-layout: auto !important;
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
        }
      `}</style>

      {/* Document Type Switcher Controls (Hidden when printing) */}
      <div className="print:hidden flex flex-wrap items-center justify-between gap-3 bg-slate-100 dark:bg-zinc-800 p-3 rounded-xl border border-slate-200 dark:border-zinc-700">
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
            Rapor Sekolah / Umum ({printConfig?.generalReport?.paperSize || "A4"})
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
            Rapor Pondok / Pesantren ({printConfig?.pesantrenReport?.paperSize || "F4"})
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

      {/* PRINTABLE SHEET */}
      <div className="printable-rapor text-black font-sans p-6 sm:p-8 bg-white max-w-4xl mx-auto border border-slate-300 print:border-none print:p-0 print:m-0 print:max-w-full print:w-full print:shadow-none">
        {/* IDENTITAS PESERTA DIDIK (FORMAT RINGKAS TANPA KOP) */}
        <div className="mb-4 rapor-keep-together print:break-inside-avoid">
          <table className="w-full text-xs border-collapse font-sans">
            <tbody>
              <tr>
                <td className="py-0.5 pr-2 w-[19%] whitespace-nowrap font-medium text-slate-800 align-top">Nama Peserta Didik</td>
                <td className="py-0.5 px-1 w-[2%] font-medium text-slate-800 align-top">:</td>
                <td className="py-0.5 pr-5 w-[42%] font-bold text-slate-900 uppercase align-top">{resolvedStudentName}</td>
                <td className="py-0.5 pr-2 w-[16%] whitespace-nowrap font-medium text-slate-800 align-top">Kelas</td>
                <td className="py-0.5 px-1 w-[2%] font-medium text-slate-800 align-top">:</td>
                <td className="py-0.5 w-[19%] font-semibold text-slate-900 align-top">{resolvedClassName}</td>
              </tr>
              <tr>
                <td className="py-0.5 pr-2 whitespace-nowrap font-medium text-slate-800 align-top">NISN</td>
                <td className="py-0.5 px-1 font-medium text-slate-800 align-top">:</td>
                <td className="py-0.5 pr-5 font-semibold text-slate-900 align-top">{resolvedNisn}</td>
                <td className="py-0.5 pr-2 whitespace-nowrap font-medium text-slate-800 align-top">Semester</td>
                <td className="py-0.5 px-1 font-medium text-slate-800 align-top">:</td>
                <td className="py-0.5 font-semibold text-slate-900 align-top">{resolvedSemester}</td>
              </tr>
              <tr>
                <td className="py-0.5 pr-2 whitespace-nowrap font-medium text-slate-800 align-top">Nama Lembaga</td>
                <td className="py-0.5 px-1 font-medium text-slate-800 align-top">:</td>
                <td className="py-0.5 pr-5 font-semibold text-slate-900 align-top">{activeInstitutionName}</td>
                <td className="py-0.5 pr-2 whitespace-nowrap font-medium text-slate-800 align-top">Tahun Pelajaran</td>
                <td className="py-0.5 px-1 font-medium text-slate-800 align-top">:</td>
                <td className="py-0.5 font-semibold text-slate-900 align-top">{resolvedAcademicYear}</td>
              </tr>
              <tr>
                <td className="py-0.5 pr-2 whitespace-nowrap font-medium text-slate-800 align-top">Alamat</td>
                <td className="py-0.5 px-1 font-medium text-slate-800 align-top">:</td>
                <td className="py-0.5 pr-5 text-slate-900 leading-snug align-top">{activeInstitutionAddress}</td>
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
            <div className="mb-5">
              <h3 className="text-xs font-bold font-sans uppercase mb-2 border-b border-black pb-1">
                A. Capaian Kompetensi Mata Pelajaran Umum
              </h3>

              <table className="w-full text-xs border-collapse border border-black font-sans">
                <thead>
                  <tr className="bg-slate-100 border-b border-black text-center font-bold">
                    <th className="p-2 border-r border-black w-9">No</th>
                    <th className="p-2 border-r border-black w-[26%] text-left">Mata Pelajaran</th>
                    <th className="p-2 border-r border-black w-14">Nilai Akhir</th>
                    <th className="p-2 text-left">Capaian Kompetensi / Deskripsi Tujuan Pembelajaran</th>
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
                        <tr key={`a-${item.subjectId || idx}`} className="border-b border-black print:break-inside-avoid">
                          <td className="p-2 border-r border-black text-center align-top">{idx + 1}</td>
                          <td className="p-2 border-r border-black font-semibold align-top break-words">{item.subjectName}</td>
                          <td className="p-2 border-r border-black text-center font-bold text-sm align-top">
                            {item.finalScore !== null && item.finalScore !== undefined ? item.finalScore : "-"}
                          </td>
                          <td className="p-2 text-[11px] leading-relaxed align-top break-words">{item.description || "-"}</td>
                        </tr>
                      ))}

                      {groupB.length > 0 && (
                        <>
                          <tr className="bg-slate-50 font-bold border-b border-black">
                            <td colSpan={4} className="p-1.5 pl-3 text-slate-700">Muatan Lokal & Pilihan</td>
                          </tr>
                          {groupB.map((item, idx) => (
                            <tr key={`b-${item.subjectId || idx}`} className="border-b border-black print:break-inside-avoid">
                              <td className="p-2 border-r border-black text-center align-top">{groupA.length + idx + 1}</td>
                              <td className="p-2 border-r border-black font-semibold align-top break-words">{item.subjectName}</td>
                              <td className="p-2 border-r border-black text-center font-bold text-sm align-top">
                                {item.finalScore !== null && item.finalScore !== undefined ? item.finalScore : "-"}
                              </td>
                              <td className="p-2 text-[11px] leading-relaxed align-top break-words">{item.description || "-"}</td>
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
            <div className="mb-4 rapor-keep-together print:break-inside-avoid">
              <h3 className="text-xs font-bold font-sans uppercase mb-2 border-b border-black pb-1">
                B. Kegiatan Ekstrakurikuler
              </h3>

              <table className="w-full text-xs border-collapse border border-black font-sans">
                <thead>
                  <tr className="bg-slate-100 border-b border-black text-center font-bold">
                    <th className="p-2 border-r border-black w-10">No.</th>
                    <th className="p-2 border-r border-black w-[30%] text-left">Kegiatan Ekstrakurikuler</th>
                    <th className="p-2 text-left">Keterangan</th>
                  </tr>
                </thead>
                <tbody>
                  {validatedExtracurriculars.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="p-3 text-center italic text-slate-600">
                        Belum mengikuti kegiatan ekstrakurikuler
                      </td>
                    </tr>
                  ) : (
                    validatedExtracurriculars.map((ek, idx) => {
                      const title = ek.extracurricularName || ek.name || "Ekstrakurikuler";
                      const statusLabel = ek.participationStatus ? `[${ek.participationStatus}] ` : "";
                      const desc = ek.progress || "-";
                      const extraNotes = ek.notes && ek.notes.trim() !== "" && ek.notes.trim() !== "-" ? ` (Catatan: ${ek.notes.trim()})` : "";
                      return (
                        <tr key={ek.id || `ek-${idx}`} className="border-b border-black print:break-inside-avoid">
                          <td className="p-2 border-r border-black text-center align-top">{idx + 1}</td>
                          <td className="p-2 border-r border-black font-semibold align-top break-words">{title}</td>
                          <td className="p-2 text-[11px] leading-relaxed align-top break-words">
                            {statusLabel && <span className="font-semibold">{statusLabel}</span>}
                            {desc}
                            {extraNotes}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* C & D. KETIDAKHADIRAN & CATATAN WALI KELAS */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 text-xs font-sans mb-4 rapor-keep-together print:grid-cols-12 print:break-inside-avoid">
              <div className="sm:col-span-4 print:col-span-4 border border-black p-3">
                <h4 className="font-bold border-b border-black pb-1 mb-2 uppercase text-[11px]">
                  C. Ketidakhadiran
                </h4>
                <div className="space-y-1">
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

              <div className="sm:col-span-8 print:col-span-8 border border-black p-3 flex flex-col justify-between">
                <div>
                  <h4 className="font-bold border-b border-black pb-1 mb-2 uppercase text-[11px]">
                    D. Catatan Wali Kelas
                  </h4>
                  {resolvedHomeroomNote ? (
                    <p className="text-[11px] leading-relaxed text-slate-900 whitespace-pre-line break-words">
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
            <div className="border border-black p-3 text-xs font-sans mb-5 rapor-keep-together print:break-inside-avoid">
              <h4 className="font-bold border-b border-black pb-1 mb-2 uppercase text-[11px]">
                E. Catatan Orang Tua / Wali Santri
              </h4>
              <div className="min-h-[76px] w-full flex flex-col justify-between">
                <div className="border-b border-dotted border-slate-300 h-6" />
                <div className="border-b border-dotted border-slate-300 h-6" />
                <div className="border-b border-dotted border-slate-300 h-6" />
              </div>
            </div>

            {/* F. TANDA TANGAN RAPOR SEKOLAH */}
            <div className="grid grid-cols-3 gap-4 text-center text-xs font-sans pt-3 border-t border-slate-300 rapor-keep-together print:break-inside-avoid">
              <div>
                <p>Mengetahui,</p>
                <p className="font-semibold mb-14">Orang Tua / Wali Santri</p>
                <p className="border-b border-black w-40 mx-auto mb-1"></p>
                <p className="text-[10px] text-slate-500">(Tanda Tangan & Nama Terang)</p>
              </div>

              <div>
                <p>Solok, {printDate}</p>
                <p className="font-semibold mb-14">Wali Kelas {resolvedClassName}</p>
                <p className="font-bold underline">{homeroomTeacherName || "Wali Kelas"}</p>
                <p className="text-[10px] text-slate-500">NIY. -</p>
              </div>

              <div>
                <p>Mengetahui,</p>
                <p className="font-semibold mb-2">Kepala Sekolah</p>
                {headmasterSignatureUrl ? (
                  <div className="h-14 flex items-center justify-center my-1">
                    <img
                      src={headmasterSignatureUrl}
                      alt="Tanda Tangan Kepala Sekolah"
                      className="max-h-14 object-contain"
                    />
                  </div>
                ) : (
                  <div className="h-14"></div>
                )}
                <p className="font-bold underline">{headmasterName}</p>
                <p className="text-[10px] text-slate-500">{headmasterNipNiy}</p>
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
            <div className="mb-6">
              <h3 className="text-xs font-bold font-sans uppercase mb-2 border-b border-black pb-1">
                A. Capaian Mata Pelajaran Kepesantrenan
              </h3>

              <table className="w-full text-xs border-collapse border border-black font-sans">
                <thead>
                  <tr className="bg-slate-100 border-b border-black text-center font-bold">
                    <th className="p-2 border-r border-black w-9">No</th>
                    <th className="p-2 border-r border-black w-[26%] text-left">Mata Pelajaran Kepesantrenan</th>
                    <th className="p-2 border-r border-black w-14">Nilai Akhir</th>
                    <th className="p-2 text-left">Ketercapaian Kompetensi Santri</th>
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
                      <tr key={`p-${item.subjectId || idx}`} className="border-b border-black print:break-inside-avoid">
                        <td className="p-2 border-r border-black text-center align-top">{idx + 1}</td>
                        <td className="p-2 border-r border-black font-semibold align-top break-words">{item.subjectName}</td>
                        <td className="p-2 border-r border-black text-center font-bold text-sm align-top">
                          {item.finalScore !== null && item.finalScore !== undefined
                            ? item.finalScore
                            : item.score !== null && item.score !== undefined
                            ? item.score
                            : "-"}
                        </td>
                        <td className="p-2 text-[11px] leading-relaxed align-top break-words">
                          {item.ketercapaian || item.description || "-"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* B. PERKEMBANGAN SANTRI SELAMA DI PESANTREN (3 BARIS TETAP) */}
            <div className="mb-5 rapor-keep-together print:break-inside-avoid">
              <h3 className="text-xs font-bold font-sans uppercase mb-2 border-b border-black pb-1">
                B. PERKEMBANGAN SANTRI SELAMA DI PESANTREN
              </h3>

              <table className="w-full text-xs border-collapse border border-black font-sans">
                <thead>
                  <tr className="bg-slate-100 border-b border-black text-center font-bold">
                    <th className="p-2 border-r border-black w-10">No.</th>
                    <th className="p-2 border-r border-black w-48 text-left">Aspek Perkembangan</th>
                    <th className="p-2 text-left">Capaian dan Deskripsi Perkembangan</th>
                  </tr>
                </thead>
                <tbody>
                  {/* Baris 1: Kemajuan Al-Qur'an */}
                  <tr className="border-b border-black print:break-inside-avoid">
                    <td className="p-2.5 border-r border-black text-center align-top font-semibold">1</td>
                    <td className="p-2.5 border-r border-black font-semibold align-top">
                      Kemajuan Al-Qur'an
                    </td>
                    <td className="p-2.5 text-[11px] leading-relaxed align-top">
                      {(quranTahfidz || quranTilawah) && (
                        <div className="mb-1 space-y-0.5 text-slate-900">
                          {quranTahfidz && (
                            <div>
                              <span className="font-semibold">Capaian Hafalan / Tahfidz:</span> {quranTahfidz}
                            </div>
                          )}
                          {quranTilawah && (
                            <div>
                              <span className="font-semibold">Kemampuan Baca / Tilawah:</span> {quranTilawah}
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
                    <td className="p-2.5 border-r border-black text-center align-top font-semibold">2</td>
                    <td className="p-2.5 border-r border-black font-semibold align-top">
                      Ibadah Harian
                    </td>
                    <td className="p-2.5 text-[11px] leading-relaxed align-top">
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
                    <td className="p-2.5 border-r border-black text-center align-top font-semibold">3</td>
                    <td className="p-2.5 border-r border-black font-semibold align-top">
                      Adab dan Sikap
                    </td>
                    <td className="p-2.5 text-[11px] leading-relaxed align-top">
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
            <div className="grid grid-cols-3 gap-4 text-center text-xs font-sans pt-4 border-t border-slate-300 rapor-keep-together print:break-inside-avoid">
              <div>
                <p>Mengetahui,</p>
                <p className="font-semibold mb-2">Orang Tua</p>
                <div className="h-14 my-1"></div>
                <p className="border-b border-black w-36 mx-auto mb-1"></p>
                <p className="text-[10px] text-slate-500">(Tanda Tangan & Nama Terang)</p>
              </div>

              <div>
                <p>Mengetahui,</p>
                <p className="font-semibold mb-2">Kepala Madrasah</p>
                {headmasterSignatureUrl ? (
                  <div className="h-14 flex items-center justify-center my-1">
                    <img
                      src={headmasterSignatureUrl}
                      alt="Tanda Tangan Kepala Madrasah"
                      className="max-h-14 object-contain"
                    />
                  </div>
                ) : (
                  <div className="h-14 my-1"></div>
                )}
                <p className="font-bold underline">{headmasterName}</p>
                <p className="text-[10px] text-slate-500">{headmasterNipNiy}</p>
              </div>

              <div>
                <p>Mengesahkan,</p>
                <p className="font-semibold mb-2">{pimpinanPondokTitle}</p>
                {pimpinanPondokSignatureUrl ? (
                  <div className="h-14 flex items-center justify-center my-1">
                    <img
                      src={pimpinanPondokSignatureUrl}
                      alt={`Tanda Tangan ${pimpinanPondokTitle}`}
                      className="max-h-14 object-contain"
                    />
                  </div>
                ) : (
                  <div className="h-14 my-1"></div>
                )}
                <p className="font-bold underline">
                  {pimpinanPondokName || "........................................"}
                </p>
                <p className="text-[10px] text-slate-500">
                  {pimpinanPondokNipNiy || "NIY. -"}
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
