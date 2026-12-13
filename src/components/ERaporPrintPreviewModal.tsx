import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Layers,
  Printer,
  RefreshCw,
  User,
  Users,
  X
} from "lucide-react";
import {
  ERaporPrintStyleTag,
  ERaporReportSheet,
  ERaporStudentPrintPayload,
  resolveERaporPaperSpec
} from "./ERaporPrintable";
import {
  downloadRaporPdf,
  RaporPdfStudentFailure
} from "../utils/raporPdfGenerator";
import { RaporPrintScope, RaporType } from "../utils/raporPrintScopeHelper";

export interface ERaporPreviewReportEntry extends ERaporStudentPrintPayload {
  unvalidatedExtracurriculars?: Array<{
    id?: string;
    extracurricularName: string;
    validationStatus?: string;
  }>;
}

export interface ERaporPrintPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  reportType: RaporType;
  scope: RaporPrintScope;
  className: string;
  academicYear: string;
  semester: string;
  reports: ERaporPreviewReportEntry[];
  loadFailures: Array<{ studentId: string; studentName: string; reason: string }>;
  isLoading: boolean;
  loadProgress?: { loaded: number; total: number } | null;
  onNotify?: (message: string, type: "success" | "error" | "info") => void;
}

export const ERaporPrintPreviewModal: React.FC<ERaporPrintPreviewModalProps> = ({
  isOpen,
  onClose,
  reportType,
  scope,
  className,
  academicYear,
  semester,
  reports,
  loadFailures,
  isLoading,
  loadProgress,
  onNotify
}) => {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [viewMode, setViewMode] = useState<"SINGLE_PAGE" | "ALL_SCROLL">("SINGLE_PAGE");
  const [isPreparingPrint, setIsPreparingPrint] = useState<boolean>(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState<boolean>(false);
  const [pdfProgress, setPdfProgress] = useState<{
    current: number;
    total: number;
    studentName: string;
  } | null>(null);
  const [pdfFailures, setPdfFailures] = useState<RaporPdfStudentFailure[]>([]);

  // Reset pagination & PDF failure state whenever modal opens or reports change
  useEffect(() => {
    if (isOpen) {
      setActiveIndex(0);
      setPdfFailures([]);
      setPdfProgress(null);
      setViewMode(scope === "ALL" ? "SINGLE_PAGE" : "ALL_SCROLL");
    }
  }, [isOpen, scope, reportType, reports.length]);

  // Body print isolation class & Ctrl+P scroll reset safety
  useEffect(() => {
    if (typeof document === "undefined" || !isOpen) return;

    document.body.classList.add("erapor-print-portal-open");

    const resetScrollTop = () => {
      try {
        window.scrollTo(0, 0);
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = 0;
        }
      } catch {
        // Ignore non-scrollable contexts
      }
    };

    const handleBeforePrint = () => {
      document.body.classList.add("erapor-print-portal-open");
      resetScrollTop();
    };

    window.addEventListener("beforeprint", handleBeforePrint);

    return () => {
      window.removeEventListener("beforeprint", handleBeforePrint);
      document.body.classList.remove("erapor-print-portal-open");
    };
  }, [isOpen]);

  const activePaper = useMemo(
    () => resolveERaporPaperSpec(reports[0]?.printConfig, reportType),
    [reports, reportType]
  );

  const totalUnvalidatedEkskulCount = useMemo(() => {
    if (reportType !== "UMUM") return 0;
    return reports.reduce(
      (sum, item) => sum + (item.unvalidatedExtracurriculars?.length || 0),
      0
    );
  }, [reports, reportType]);

  const safeActiveIndex = Math.min(activeIndex, Math.max(0, reports.length - 1));
  const canExecuteFinalActions =
    !isLoading && reports.length > 0 && !isPreparingPrint && !isGeneratingPdf;

  const handleDirectPrint = async () => {
    if (!canExecuteFinalActions) return;
    setIsPreparingPrint(true);
    try {
      // Ensure all web fonts and signature images inside the portal are fully decoded before printing
      if (typeof document !== "undefined") {
        if (document.fonts && typeof document.fonts.ready?.then === "function") {
          await Promise.race([
            document.fonts.ready.catch(() => undefined),
            new Promise((resolve) => setTimeout(resolve, 1000))
          ]);
        }

        const portal = document.getElementById("erapor-print-portal-root");
        if (portal) {
          const images = Array.from(portal.querySelectorAll<HTMLImageElement>("img"));
          await Promise.all(
            images.map((img) => {
              if (img.complete && img.naturalWidth > 0) return Promise.resolve();
              if (typeof img.decode === "function") {
                return Promise.race([
                  img.decode().catch(() => undefined),
                  new Promise((resolve) => setTimeout(resolve, 1500))
                ]);
              }
              return new Promise<void>((resolve) => {
                img.onload = () => resolve();
                img.onerror = () => resolve();
                setTimeout(resolve, 1500);
              });
            })
          );
        }

        // Reset scroll positions to guarantee Page 1 top identity block is never offset/clipped
        window.scrollTo(0, 0);
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = 0;
        }
        document.body.classList.add("erapor-print-portal-open");
      }

      await new Promise((resolve) => setTimeout(resolve, 80));
      window.print();
    } catch (err: any) {
      console.error("Failed preparing direct print:", err);
      onNotify?.(err?.message || "Gagal menyiapkan cetak langsung.", "error");
    } finally {
      setIsPreparingPrint(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!canExecuteFinalActions) return;
    setIsGeneratingPdf(true);
    setPdfFailures([]);
    setPdfProgress({
      current: 0,
      total: reports.length,
      studentName: reports[0]?.student?.name || ""
    });

    try {
      const result = await downloadRaporPdf({
        reports,
        reportType,
        scope,
        className,
        semester,
        academicYear,
        onProgress: (current, total, studentName) => {
          setPdfProgress({ current, total, studentName });
        }
      });

      if (result.failedStudents.length > 0) {
        setPdfFailures(result.failedStudents);
        onNotify?.(
          `PDF selesai diunduh (${result.renderedCount}/${reports.length} siswa berhasil, ${result.failedStudents.length} gagal). Periksa daftar peringatan.`,
          "info"
        );
      } else {
        onNotify?.(
          `PDF ${reportType === "PONDOK" ? "Rapor Pondok" : "Rapor Umum"} (${result.renderedCount} siswa, ${result.pageCount} halaman) berhasil diunduh.`,
          "success"
        );
      }
    } catch (err: any) {
      console.error("Failed generating Rapor PDF:", err);
      onNotify?.(err?.message || "Gagal membuat dokumen PDF rapor.", "error");
    } finally {
      setIsGeneratingPdf(false);
      setPdfProgress(null);
    }
  };

  if (!isOpen || typeof document === "undefined") return null;

  const reportTypeLabel = reportType === "PONDOK" ? "Rapor Pondok" : "Rapor Umum (Sekolah)";
  const scopeLabel =
    scope === "ALL"
      ? `Semua Siswa (${reports.length} santri)`
      : `Satu Siswa — ${reports[0]?.student?.name || "Memuat..."}`;

  return createPortal(
    <div
      id="erapor-print-portal-root"
      role="dialog"
      aria-modal="true"
      aria-label={`Pratinjau ${reportTypeLabel}`}
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-start justify-center p-2 sm:p-4 overflow-y-auto"
    >
      {/* Inject single scoped @media print + @page stylesheet for the active report type & paper size */}
      <ERaporPrintStyleTag paper={activePaper} />

      <div className="erapor-print-modal-card bg-white dark:bg-zinc-900 rounded-2xl max-w-5xl w-full p-4 sm:p-5 shadow-2xl border border-slate-200 dark:border-zinc-800 my-2 sm:my-4 flex flex-col max-h-[94vh] print:max-h-none print:block print:my-0 print:p-0 print:border-0 print:shadow-none">
        {/* TOP TOOLBAR (HIDDEN ON PRINT) */}
        <div className="erapor-print-hidden print:hidden flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 dark:border-zinc-800 pb-3.5 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-[11px] font-bold ${
                  reportType === "PONDOK"
                    ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                    : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                {reportTypeLabel}
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300">
                {scope === "ALL" ? <Users className="w-3 h-3" /> : <User className="w-3 h-3" />}
                {scopeLabel}
              </span>
              <span className="px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400">
                Kertas {activePaper.paperSize} ({activePaper.orientation === "landscape" ? "Landscape" : "Portrait"}) • Skala 100%
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
              Kelas <strong className="text-slate-700 dark:text-zinc-200">{className}</strong> •{" "}
              Semester <strong className="text-slate-700 dark:text-zinc-200">{semester}</strong> •{" "}
              TA <strong className="text-slate-700 dark:text-zinc-200">{academicYear}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDirectPrint}
              disabled={!canExecuteFinalActions}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-xl text-xs flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
            >
              {isPreparingPrint ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Printer className="w-4 h-4" />
              )}
              {isPreparingPrint ? "Menyiapkan Cetak..." : "Cetak Langsung"}
            </button>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={!canExecuteFinalActions}
              className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-xl text-xs flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
            >
              {isGeneratingPdf ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              {isGeneratingPdf && pdfProgress
                ? `Menyusun PDF (${pdfProgress.current}/${pdfProgress.total})...`
                : "Unduh PDF"}
            </button>

            <button
              type="button"
              onClick={onClose}
              disabled={isGeneratingPdf}
              aria-label="Tutup Pratinjau Rapor"
              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 font-semibold rounded-xl text-xs flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
            >
              <X className="w-4 h-4" />
              Tutup
            </button>
          </div>
        </div>

        {/* MULTI-STUDENT PREVIEW NAVIGATION BAR (HIDDEN ON PRINT) */}
        {!isLoading && scope === "ALL" && reports.length > 1 && (
          <div className="erapor-print-hidden print:hidden mt-3 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-zinc-800/70 px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 shrink-0">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setViewMode("SINGLE_PAGE")}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  viewMode === "SINGLE_PAGE"
                    ? "bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                    : "bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700"
                }`}
              >
                Per Santri
              </button>
              <button
                type="button"
                onClick={() => setViewMode("ALL_SCROLL")}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                  viewMode === "ALL_SCROLL"
                    ? "bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                    : "bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700"
                }`}
              >
                <Layers className="w-3 h-3" />
                Semua ({reports.length})
              </button>
            </div>

            {viewMode === "SINGLE_PAGE" && (
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setActiveIndex((prev) => Math.max(0, prev - 1))}
                  disabled={safeActiveIndex <= 0}
                  aria-label="Santri Sebelumnya"
                  className="p-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <select
                  aria-label="Pilih santri pada pratinjau"
                  value={safeActiveIndex}
                  onChange={(e) => setActiveIndex(Number(e.target.value))}
                  className="text-xs px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 font-semibold text-slate-800 dark:text-zinc-100 max-w-[260px]"
                >
                  {reports.map((item, idx) => (
                    <option key={item.student?.id || idx} value={idx}>
                      {idx + 1}/{reports.length} — {item.student?.name || "Santri"}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() =>
                    setActiveIndex((prev) => Math.min(reports.length - 1, prev + 1))
                  }
                  disabled={safeActiveIndex >= reports.length - 1}
                  aria-label="Santri Berikutnya"
                  className="p-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            <span className="text-[11px] text-slate-500 dark:text-zinc-400">
              Cetak Langsung & Unduh PDF memproses seluruh <strong>{reports.length} santri</strong> dalam urutan ini.
            </span>
          </div>
        )}

        {/* PDF PROGRESS BAR (HIDDEN ON PRINT) */}
        {isGeneratingPdf && pdfProgress && (
          <div className="erapor-print-hidden print:hidden mt-3 p-3 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-xl space-y-1.5 shrink-0">
            <div className="flex items-center justify-between text-xs font-semibold text-indigo-800 dark:text-indigo-200">
              <span>
                Menyusun PDF ({pdfProgress.current} dari {pdfProgress.total}): {pdfProgress.studentName}
              </span>
              <span>
                {Math.round((pdfProgress.current / Math.max(1, pdfProgress.total)) * 100)}%
              </span>
            </div>
            <div className="w-full h-2 bg-indigo-100 dark:bg-indigo-900 rounded-full overflow-hidden">
              <div
                className="h-full bg-indigo-600 transition-all duration-150"
                style={{
                  width: `${Math.round(
                    (pdfProgress.current / Math.max(1, pdfProgress.total)) * 100
                  )}%`
                }}
              />
            </div>
          </div>
        )}

        {/* EXPLICIT WARNING BANNERS (HIDDEN ON PRINT) */}
        {!isLoading && (loadFailures.length > 0 || pdfFailures.length > 0) && (
          <div className="erapor-print-hidden print:hidden mt-3 p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-800 dark:text-rose-200 space-y-1 shrink-0">
            <div className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Sebagian data siswa gagal diproses ({loadFailures.length + pdfFailures.length} siswa):
            </div>
            <ul className="list-disc list-inside space-y-0.5 text-[11px]">
              {loadFailures.map((f) => (
                <li key={`load-${f.studentId}`}>
                  <strong>{f.studentName}</strong>: {f.reason}
                </li>
              ))}
              {pdfFailures.map((f) => (
                <li key={`pdf-${f.studentId}`}>
                  <strong>{f.studentName}</strong> (PDF): {f.reason}
                </li>
              ))}
            </ul>
          </div>
        )}

        {!isLoading && reportType === "UMUM" && totalUnvalidatedEkskulCount > 0 && (
          <div className="erapor-print-hidden print:hidden mt-3 p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2 shrink-0">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              Terdapat <strong>{totalUnvalidatedEkskulCount}</strong> data ekstrakurikuler yang
              belum berstatus <strong>TERVALIDASI</strong> oleh Wakasis sehingga otomatis tidak
              dicetak pada Rapor Umum.
            </div>
          </div>
        )}

        {/* PREVIEW & PRINT BODY */}
        <div
          ref={scrollContainerRef}
          className="erapor-print-scroll-body mt-3 flex-1 overflow-y-auto border border-slate-200 dark:border-zinc-800 p-3 sm:p-5 bg-slate-100 dark:bg-zinc-950 rounded-xl print:mt-0 print:flex-none print:max-h-none print:overflow-visible print:border-0 print:p-0 print:bg-white"
        >
          {isLoading ? (
            <div className="erapor-print-hidden print:hidden py-16 text-center text-slate-500 flex flex-col items-center gap-3">
              <RefreshCw className="w-7 h-7 animate-spin text-emerald-600" />
              <div className="space-y-1">
                <p className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                  Menyiapkan pratinjau {reportTypeLabel}...
                </p>
                {loadProgress && loadProgress.total > 0 && (
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                    Memuat data santri ({loadProgress.loaded} dari {loadProgress.total})
                  </p>
                )}
              </div>
            </div>
          ) : reports.length === 0 ? (
            <div className="erapor-print-hidden print:hidden py-16 text-center text-slate-500 space-y-2">
              <AlertTriangle className="w-8 h-8 mx-auto text-amber-500" />
              <p className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                Tidak ada dokumen rapor yang dapat ditampilkan.
              </p>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                Pastikan kelas memiliki santri aktif dan data rapor dapat dimuat.
              </p>
            </div>
          ) : (
            <div className="erapor-print-sheets-container space-y-6 print:space-y-0">
              {reports.map((entry, idx) => {
                const isVisibleOnScreen =
                  viewMode === "ALL_SCROLL" || idx === safeActiveIndex;
                return (
                  <div
                    key={entry.student?.id || `sheet-${idx}`}
                    className={`erapor-student-sheet ${
                      isVisibleOnScreen ? "block" : "hidden print:block"
                    }`}
                  >
                    {scope === "ALL" && viewMode === "ALL_SCROLL" && (
                      <div className="erapor-print-hidden print:hidden max-w-[794px] mx-auto mb-1.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-zinc-400 px-1">
                        <span className="font-semibold">
                          Santri {idx + 1} dari {reports.length}: {entry.student?.name || "-"}
                        </span>
                        <span>NISN: {entry.student?.nisn || "-"}</span>
                      </div>
                    )}
                    <ERaporReportSheet
                      student={entry.student}
                      classId={entry.classId}
                      className={entry.className}
                      gradeLevel={entry.gradeLevel}
                      homeroomTeacherId={entry.homeroomTeacherId}
                      homeroomTeacherName={entry.homeroomTeacherName}
                      homeroomTeacherNiy={entry.homeroomTeacherNiy}
                      identity={entry.identity}
                      academicYear={entry.academicYear}
                      semester={entry.semester}
                      subjectsWithScores={entry.subjectsWithScores}
                      umumSubjects={entry.umumSubjects || entry.generalSubjects}
                      generalSubjects={entry.generalSubjects}
                      pondokSubjects={entry.pondokSubjects}
                      extracurriculars={entry.extracurriculars}
                      homeroomNote={entry.homeroomNote}
                      musrifDevelopment={entry.musrifDevelopment}
                      verification={entry.verification}
                      printDate={entry.printDate}
                      printConfig={entry.printConfig}
                      reportType={reportType}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
