import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { academicYearService } from "../services/academicYearService";
import { semesterService } from "../services/semester.service";
import { classService } from "../services/classService";
import { resolveTeacherIdentityProfile } from "../services/homeroom.service";
import {
  ClassMonitoringResult,
  GradeMonitoringStatus,
  gradeCompletenessMonitoringService,
  ReportMonitoringKind,
  StudentMonitoringRow,
  StudentSubjectCompletenessDetail,
  SubjectMonitoringRow
} from "../services/gradeCompletenessMonitoring.service";
import {
  isPrivilegedRaporRole,
  resolveAuthorizedRaporClasses
} from "../utils/raporAccess";
import { normalizeSemesterLabel } from "../utils/gradeLevelHelper";
import { formatFirestoreErrorMessage } from "../utils/firestoreError";
import { AcademicYear, Class, Semester } from "../types";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  Info,
  LayoutDashboard,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  UserCheck,
  Users
} from "lucide-react";
import { exportGradeCompletenessExcel } from "../utils/excel/gradeCompletenessMonitoring.export";

type CategoryFilter = "ALL" | "UMUM" | "KEPESANTRENAN";
type StatusFilter = "ALL" | GradeMonitoringStatus;
type DrilldownState =
  | { mode: "NONE" }
  | { mode: "SUBJECT"; subjectId: string }
  | { mode: "STUDENT"; studentId: string };

function getStatusBadgeInfo(
  status: GradeMonitoringStatus,
  isCellLevel: boolean = false
): { label: string; className: string } {
  if (status === "LENGKAP") {
    return {
      label: isCellLevel ? "Sudah diinput" : "Lengkap",
      className:
        "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800"
    };
  }
  if (status === "BELUM_LENGKAP") {
    return {
      label: "Belum lengkap",
      className:
        "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800"
    };
  }
  return {
    label: "Belum diinput",
    className:
      "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800"
  };
}

function formatScoreDisplay(val: number | string | null | undefined): string {
  if (val === null || val === undefined || val === "") return "—";
  return String(val);
}

export default function GradeCompletenessMonitoring() {
  const { user, activeRole } = useAuth();
  const { toast } = useToast();

  // Master data
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [allMasterClasses, setAllMasterClasses] = useState<Class[]>([]);
  const [canonicalTeacherId, setCanonicalTeacherId] = useState<string | null>(null);
  const [extraCandidateIds, setExtraCandidateIds] = useState<string[]>([]);
  const [isMasterLoaded, setIsMasterLoaded] = useState<boolean>(false);

  // Selected filters
  const [reportKind, setReportKind] = useState<ReportMonitoringKind>("RAPOR_SEMESTER");
  const [selectedAcademicYearId, setSelectedAcademicYearId] = useState<string>("");
  const [selectedSemesterId, setSelectedSemesterId] = useState<string>("");
  const [selectedClassId, setSelectedClassId] = useState<string>("");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("ALL");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [searchTerm, setSearchTerm] = useState<string>("");

  // Drilldown & tab state
  const [drilldown, setDrilldown] = useState<DrilldownState>({ mode: "NONE" });
  const [detailStatusFilter, setDetailStatusFilter] = useState<StatusFilter>("ALL");
  const [detailSearchTerm, setDetailSearchTerm] = useState<string>("");

  // Monitoring data
  const [monitoringData, setMonitoringData] = useState<ClassMonitoringResult | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isExportingExcel, setIsExportingExcel] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const isPrivilegedUser = useMemo(
    () => isPrivilegedRaporRole(user, activeRole),
    [user, activeRole]
  );

  // 1. Load Master Data
  useEffect(() => {
    let active = true;
    async function initMasters() {
      setErrorMessage(null);
      try {
        const [years, sems, allClasses, identityProfile] = await Promise.all([
          academicYearService.getAcademicYears(),
          semesterService.getSemesters(),
          classService.getClasses(),
          resolveTeacherIdentityProfile(user)
        ]);

        if (!active) return;
        setAcademicYears(years);
        setSemesters(sems);
        setAllMasterClasses(allClasses);
        setCanonicalTeacherId(identityProfile.canonicalTeacherId);
        setExtraCandidateIds(identityProfile.extraCandidateIds);

        const activeYr = years.find((y) => y.isActive) || years[0];
        const activeSem = sems.find((s) => s.isActive) || sems[0];

        if (activeYr) setSelectedAcademicYearId((prev) => prev || activeYr.id!);
        if (activeSem) setSelectedSemesterId((prev) => prev || activeSem.id!);
        setIsMasterLoaded(true);
      } catch (err) {
        console.error("Error loading monitoring filters:", err);
        if (active) {
          const msg = formatFirestoreErrorMessage(
            err,
            "memuat data master monitoring kelengkapan nilai",
            "Pastikan akun Anda aktif dan terdaftar sebagai Wali Kelas atau memiliki peran Admin/Kurikulum."
          );
          setErrorMessage(msg);
          toast(msg, "error");
          setIsMasterLoaded(true);
        }
      }
    }
    initMasters();
    return () => {
      active = false;
    };
  }, [user, reloadNonce]);

  const selectedAcademicYear = useMemo(
    () => academicYears.find((y) => y.id === selectedAcademicYearId) || null,
    [academicYears, selectedAcademicYearId]
  );

  const selectedSemester = useMemo(
    () => semesters.find((s) => s.id === selectedSemesterId) || null,
    [semesters, selectedSemesterId]
  );

  // Resolve authorized classes for current user & active role
  const authorizedClasses = useMemo(() => {
    if (!isMasterLoaded) return [];
    return resolveAuthorizedRaporClasses({
      user,
      activeRole,
      allClasses: allMasterClasses,
      targetAcademicYear: selectedAcademicYear,
      canonicalTeacherId,
      extraCandidateIds
    }).allowedClasses;
  }, [
    isMasterLoaded,
    user,
    activeRole,
    allMasterClasses,
    selectedAcademicYear,
    canonicalTeacherId,
    extraCandidateIds
  ]);

  // Lock/sync selectedClassId strictly inside authorizedClasses
  useEffect(() => {
    if (!isMasterLoaded) return;
    if (authorizedClasses.length > 0) {
      if (!authorizedClasses.some((c) => (c.id || c.classId) === selectedClassId)) {
        const firstId = authorizedClasses[0].id || authorizedClasses[0].classId || "";
        setSelectedClassId(firstId);
      }
    } else {
      setSelectedClassId("");
      setMonitoringData(null);
    }
  }, [isMasterLoaded, authorizedClasses, selectedClassId]);

  // Reset drilldown when primary context changes
  useEffect(() => {
    setDrilldown({ mode: "NONE" });
    setDetailStatusFilter("ALL");
    setDetailSearchTerm("");
  }, [selectedClassId, selectedAcademicYearId, selectedSemesterId, reportKind]);

  // 2. Fetch Class Monitoring Data (Strictly Read-Only & Authorized)
  useEffect(() => {
    let active = true;
    async function loadMonitoring() {
      if (
        !isMasterLoaded ||
        !selectedAcademicYearId ||
        !selectedSemesterId ||
        !selectedClassId
      ) {
        return;
      }

      if (
        !isPrivilegedUser &&
        !authorizedClasses.some((c) => (c.id || c.classId) === selectedClassId)
      ) {
        setMonitoringData(null);
        setErrorMessage(
          "Akses Ditolak: Anda hanya dapat memantau kelengkapan nilai kelas tanggung jawab Anda sebagai Wali Kelas."
        );
        return;
      }

      setIsLoading(true);
      setErrorMessage(null);
      try {
        const result = await gradeCompletenessMonitoringService.getClassMonitoring({
          academicYearId: selectedAcademicYearId,
          semesterId: selectedSemesterId,
          classId: selectedClassId,
          reportKind,
          currentUser: user,
          activeRole,
          canonicalTeacherId,
          extraCandidateIds,
          targetAcademicYear: selectedAcademicYear,
          academicYearName: selectedAcademicYear?.name || selectedAcademicYear?.year,
          semesterName: selectedSemester?.name
        });

        if (active) {
          setMonitoringData(result);
        }
      } catch (err: any) {
        console.error("Error loading monitoring data:", err);
        if (active) {
          const msg = formatFirestoreErrorMessage(
            err,
            "memuat data monitoring kelengkapan nilai",
            "Pastikan akun Anda aktif dan terdaftar sebagai Wali Kelas kelas ini atau Admin/Kurikulum."
          );
          setErrorMessage(msg);
          setMonitoringData(null);
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    loadMonitoring();
    return () => {
      active = false;
    };
  }, [
    isMasterLoaded,
    selectedAcademicYearId,
    selectedSemesterId,
    selectedClassId,
    reportKind,
    isPrivilegedUser,
    authorizedClasses,
    user,
    activeRole,
    canonicalTeacherId,
    selectedAcademicYear,
    selectedSemester,
    reloadNonce
  ]);

  // Compute category-aware subject & student views consistently
  const scopedView = useMemo(() => {
    if (!monitoringData) return null;

    const categorySubjects =
      categoryFilter === "ALL"
        ? monitoringData.subjects
        : monitoringData.subjects.filter((s) => s.category === categoryFilter);

    const allowedSubjectIds = new Set(categorySubjects.map((s) => s.subjectId));

    // Recompute student rows consistently with active category filter
    const categoryStudents: StudentMonitoringRow[] = monitoringData.students.map((st) => {
      const relevantDetails = st.subjectDetails.filter((d) =>
        allowedSubjectIds.has(d.subjectId)
      );
      let completedSubjectsCount = 0;
      let partialSubjectsCount = 0;
      let notInputSubjectsCount = 0;

      relevantDetails.forEach((d) => {
        if (d.status === "LENGKAP") completedSubjectsCount++;
        else if (d.status === "BELUM_LENGKAP") partialSubjectsCount++;
        else notInputSubjectsCount++;
      });

      const totalRequiredSubjects = relevantDetails.length;
      const incompleteSubjectsCount = totalRequiredSubjects - completedSubjectsCount;
      const completenessPercentage =
        totalRequiredSubjects > 0
          ? Math.round((completedSubjectsCount / totalRequiredSubjects) * 100)
          : 0;

      let status: GradeMonitoringStatus = "BELUM_DIINPUT";
      if (totalRequiredSubjects > 0) {
        if (completedSubjectsCount === totalRequiredSubjects) status = "LENGKAP";
        else if (completedSubjectsCount === 0 && partialSubjectsCount === 0)
          status = "BELUM_DIINPUT";
        else status = "BELUM_LENGKAP";
      }

      return {
        ...st,
        totalRequiredSubjects,
        completedSubjectsCount,
        incompleteSubjectsCount,
        partialSubjectsCount,
        notInputSubjectsCount,
        completenessPercentage,
        status,
        subjectDetails: relevantDetails
      };
    });

    const totalStudents = categoryStudents.length;
    const totalRequiredSubjects = categorySubjects.length;
    const completedSubjectsCount = categorySubjects.filter(
      (s) => s.status === "LENGKAP"
    ).length;
    const partialSubjectsCount = categorySubjects.filter(
      (s) => s.status === "BELUM_LENGKAP"
    ).length;
    const notStartedSubjectsCount = categorySubjects.filter(
      (s) => s.status === "BELUM_DIINPUT"
    ).length;
    const incompleteSubjectsCount = totalRequiredSubjects - completedSubjectsCount;

    const totalExpectedCellsCount = totalStudents * totalRequiredSubjects;
    const completedCellsCount = categorySubjects.reduce(
      (acc, s) => acc + s.filledStudentsCount,
      0
    );
    const completenessPercentage =
      totalExpectedCellsCount > 0
        ? Math.round((completedCellsCount / totalExpectedCellsCount) * 100)
        : 0;

    return {
      summary: {
        totalStudents,
        totalRequiredSubjects,
        completedSubjectsCount,
        incompleteSubjectsCount,
        partialSubjectsCount,
        notStartedSubjectsCount,
        completenessPercentage,
        completedCellsCount,
        totalExpectedCellsCount
      },
      subjects: categorySubjects,
      students: categoryStudents
    };
  }, [monitoringData, categoryFilter]);

  // Apply search & status filter to Section 2 (Subjects) & Section 3 (Students)
  const filteredSubjects = useMemo(() => {
    if (!scopedView) return [];
    const q = searchTerm.trim().toLowerCase();
    return scopedView.subjects.filter((s) => {
      if (statusFilter !== "ALL" && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.subjectName.toLowerCase().includes(q) ||
        s.subjectCode.toLowerCase().includes(q) ||
        s.teacherName.toLowerCase().includes(q) ||
        s.categoryLabel.toLowerCase().includes(q)
      );
    });
  }, [scopedView, searchTerm, statusFilter]);

  const filteredStudents = useMemo(() => {
    if (!scopedView) return [];
    const q = searchTerm.trim().toLowerCase();
    return scopedView.students.filter((st) => {
      if (statusFilter !== "ALL" && st.status !== statusFilter) return false;
      if (!q) return true;
      return (
        st.studentName.toLowerCase().includes(q) ||
        st.studentNis.toLowerCase().includes(q) ||
        st.studentNisn.toLowerCase().includes(q)
      );
    });
  }, [scopedView, searchTerm, statusFilter]);

  // Selected Subject / Student for Section 4 Drill-Down
  const selectedSubjectRow: SubjectMonitoringRow | null = useMemo(() => {
    if (drilldown.mode !== "SUBJECT" || !scopedView) return null;
    return (
      scopedView.subjects.find((s) => s.subjectId === drilldown.subjectId) || null
    );
  }, [drilldown, scopedView]);

  const selectedStudentRow: StudentMonitoringRow | null = useMemo(() => {
    if (drilldown.mode !== "STUDENT" || !scopedView) return null;
    return (
      scopedView.students.find((st) => st.studentId === drilldown.studentId) || null
    );
  }, [drilldown, scopedView]);

  const filteredSubjectDrilldownRows: StudentSubjectCompletenessDetail[] = useMemo(() => {
    if (!selectedSubjectRow) return [];
    const q = detailSearchTerm.trim().toLowerCase();
    return selectedSubjectRow.studentDetails.filter((item) => {
      if (detailStatusFilter !== "ALL" && item.status !== detailStatusFilter) return false;
      if (!q) return true;
      return (
        item.studentName.toLowerCase().includes(q) ||
        item.studentNis.toLowerCase().includes(q)
      );
    });
  }, [selectedSubjectRow, detailStatusFilter, detailSearchTerm]);

  const filteredStudentDrilldownRows: StudentSubjectCompletenessDetail[] = useMemo(() => {
    if (!selectedStudentRow) return [];
    const q = detailSearchTerm.trim().toLowerCase();
    return selectedStudentRow.subjectDetails.filter((item) => {
      if (detailStatusFilter !== "ALL" && item.status !== detailStatusFilter) return false;
      if (!q) return true;
      return (
        item.subjectName.toLowerCase().includes(q) ||
        item.teacherName.toLowerCase().includes(q) ||
        item.categoryLabel.toLowerCase().includes(q)
      );
    });
  }, [selectedStudentRow, detailStatusFilter, detailSearchTerm]);

  const handleExportCsv = () => {
    if (!monitoringData || !scopedView) return;

    const escapeCsv = (val: unknown) => {
      const str = String(val ?? "");
      if (str.includes(",") || str.includes('"') || str.includes("\n")) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const lines: string[] = [];
    lines.push(
      `Monitoring Kelengkapan Nilai - ${monitoringData.className} - ${
        reportKind === "RAPOR_BAYANGAN" ? "Rapor Bayangan / UTS" : "e-Rapor Semester"
      }`
    );
    lines.push(
      `Tahun Pelajaran: ${monitoringData.academicYearName},Semester: ${normalizeSemesterLabel(
        monitoringData.semesterName
      )},Wali Kelas: ${monitoringData.homeroomTeacherName}`
    );
    lines.push("");
    lines.push(
      "No,Mata Pelajaran,Kategori,Guru Pengampu,Total Santri,Nilai Terisi,Belum Terisi,Status"
    );

    scopedView.subjects.forEach((subj, idx) => {
      const badge = getStatusBadgeInfo(subj.status, false);
      lines.push(
        [
          idx + 1,
          escapeCsv(subj.subjectName),
          escapeCsv(subj.categoryLabel),
          escapeCsv(subj.teacherName),
          subj.totalStudents,
          subj.filledStudentsCount,
          subj.unfilledStudentsCount,
          escapeCsv(badge.label)
        ].join(",")
      );
    });

    lines.push("");
    lines.push(
      "No,NIS,Nama Santri,Total Mapel Wajib,Mapel Lengkap,Mapel Belum Lengkap,Status"
    );

    scopedView.students.forEach((st, idx) => {
      const badge = getStatusBadgeInfo(st.status, false);
      lines.push(
        [
          idx + 1,
          escapeCsv(st.studentNis || "-"),
          escapeCsv(st.studentName),
          st.totalRequiredSubjects,
          st.completedSubjectsCount,
          st.incompleteSubjectsCount,
          escapeCsv(badge.label)
        ].join(",")
      );
    });

    const blob = new Blob(["\uFEFF" + lines.join("\n")], {
      type: "text/csv;charset=utf-8;"
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Monitoring_Nilai_${monitoringData.className.replace(
      /\s+/g,
      "_"
    )}_${reportKind}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast("Rekap monitoring berhasil diunduh (CSV).", "success");
  };

  const handleExportExcel = async () => {
    if (!selectedAcademicYearId || !selectedSemesterId || !selectedClassId) {
      toast("Pilih Tahun Pelajaran, Semester, dan Kelas terlebih dahulu.", "error");
      return;
    }

    if (
      !isPrivilegedUser &&
      !authorizedClasses.some((c) => (c.id || c.classId) === selectedClassId)
    ) {
      toast(
        "Akses Ditolak: Anda hanya dapat mengunduh rekap kelas tanggung jawab Anda sebagai Wali Kelas.",
        "error"
      );
      return;
    }

    setIsExportingExcel(true);
    try {
      const canReuseCurrent =
        monitoringData !== null &&
        monitoringData.reportKind === "RAPOR_SEMESTER" &&
        monitoringData.classId === selectedClassId &&
        monitoringData.academicYearId === selectedAcademicYearId &&
        monitoringData.semesterId === selectedSemesterId;

      const semesterResult = canReuseCurrent
        ? monitoringData
        : await gradeCompletenessMonitoringService.getClassMonitoring({
            academicYearId: selectedAcademicYearId,
            semesterId: selectedSemesterId,
            classId: selectedClassId,
            reportKind: "RAPOR_SEMESTER",
            currentUser: user,
            activeRole,
            canonicalTeacherId,
            targetAcademicYear: selectedAcademicYear,
            academicYearName: selectedAcademicYear?.name || selectedAcademicYear?.year,
            semesterName: selectedSemester?.name
          });

      const fileName = await exportGradeCompletenessExcel(semesterResult);
      toast(`Rekap Excel berhasil diunduh (${fileName}).`, "success");
    } catch (err: any) {
      console.error("Error exporting monitoring Excel:", err);
      toast(err?.message || "Gagal membuat file Excel rekap kelengkapan nilai.", "error");
    } finally {
      setIsExportingExcel(false);
    }
  };

  // Master load error state (do not masquerade as unauthorized homeroom state)
  if (isMasterLoaded && errorMessage && authorizedClasses.length === 0) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-4">
        <div className="bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-900 rounded-2xl max-w-lg w-full p-8 text-center shadow-lg space-y-5">
          <div className="w-16 h-16 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-2xl flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-900">
            <AlertTriangle className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-bold text-slate-800 dark:text-zinc-100">
              Tidak Dapat Memuat Data Monitoring
            </h2>
            <p className="text-sm text-rose-700 dark:text-rose-300 leading-relaxed">
              {errorMessage}
            </p>
          </div>
          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="w-full sm:w-auto px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              <RefreshCw className="w-4 h-4" />
              Coba Lagi
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Unauthorized empty state for non-privileged user without active homeroom assignment
  if (isMasterLoaded && !errorMessage && !isPrivilegedUser && authorizedClasses.length === 0) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-4">
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl max-w-lg w-full p-8 text-center shadow-lg space-y-5">
          <div className="w-16 h-16 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-2xl flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-900">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-bold text-slate-800 dark:text-zinc-100">
              Akses Monitoring Terbatas
            </h2>
            <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
              Anda belum ditugaskan sebagai <strong>Wali Kelas</strong> aktif pada tahun pelajaran terpilih, sehingga tidak memiliki kelas yang dapat dipantau.
            </p>
          </div>
          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              to="/e-rapor/input"
              className="w-full sm:w-auto px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              <BookOpen className="w-4 h-4" />
              Input Nilai Mapel
            </Link>
            <Link
              to="/"
              className="w-full sm:w-auto px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <LayoutDashboard className="w-4 h-4" />
              Ke Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto pb-24">
      {/* Header */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-slate-200 dark:border-zinc-800 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5">
          <div className="p-3 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-xl shrink-0">
            <ClipboardCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-slate-800 dark:text-zinc-100">
                Monitoring Kelengkapan Nilai
              </h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700">
                <Eye className="w-3 h-3" />
                Mode Baca (Read-Only)
              </span>
              {!isPrivilegedUser && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  <Lock className="w-3 h-3" />
                  Khusus Kelas Wali Kelas
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
              Pantau progres penginputan nilai mata pelajaran Umum &amp; Kepesantrenan secara real-time per mapel dan per santri sebelum rapor diterbitkan.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            disabled={isLoading}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 hover:bg-slate-100 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-xs font-bold text-slate-700 dark:text-zinc-200 flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            Muat Ulang
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={
              isLoading ||
              isExportingExcel ||
              !selectedClassId ||
              !selectedAcademicYearId ||
              !selectedSemesterId
            }
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-50"
          >
            {isExportingExcel ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5" />
            )}
            Unduh Rekap Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!monitoringData || isLoading}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white hover:bg-slate-50 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200 text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Unduh Rekap CSV
          </button>
        </div>
      </div>

      {/* Filters Panel */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-5 border border-slate-200 dark:border-zinc-800 shadow-sm space-y-4">
        {/* Report Kind Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-zinc-800">
          <div className="space-y-0.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 block">
              Jenis Rapor yang Dipantau
            </span>
            <p className="text-xs text-slate-600 dark:text-zinc-400">
              {reportKind === "RAPOR_SEMESTER"
                ? "Mapel Umum & Kepesantrenan dinyatakan lengkap jika minimal 1 nilai PH/TP terisi (> 0) sehingga rata-rata dapat dihitung, serta nilai STS/UTS (> 0) dan SAS/Semesteran (> 0) wajib terisi (khusus Kepesantrenan mengikuti skema aktif & ketercapaian)."
                : "Memeriksa kelengkapan nilai UTS murni untuk Rapor Bayangan / Rapor Tengah Semester."}
            </p>
          </div>

          <div className="flex bg-slate-100 dark:bg-zinc-800 p-1 rounded-xl border border-slate-200 dark:border-zinc-700 shrink-0">
            <button
              type="button"
              onClick={() => setReportKind("RAPOR_SEMESTER")}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                reportKind === "RAPOR_SEMESTER"
                  ? "bg-white dark:bg-zinc-900 text-emerald-600 dark:text-emerald-400 shadow-sm"
                  : "text-slate-600 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200"
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              e-Rapor Semester
            </button>
            <button
              type="button"
              onClick={() => setReportKind("RAPOR_BAYANGAN")}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                reportKind === "RAPOR_BAYANGAN"
                  ? "bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-sm"
                  : "text-slate-600 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200"
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Rapor Bayangan / UTS
            </button>
          </div>
        </div>

        {/* Selectors Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          {/* Tahun Pelajaran */}
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 flex items-center gap-1">
              <Calendar className="w-3 h-3" /> Tahun Pelajaran
            </label>
            <select
              value={selectedAcademicYearId}
              onChange={(e) => setSelectedAcademicYearId(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs font-bold text-slate-800 dark:text-zinc-100 outline-none focus:ring-2 focus:ring-emerald-500/30"
            >
              {academicYears.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.name || y.year} {y.isActive ? "(Aktif)" : ""}
                </option>
              ))}
            </select>
          </div>

          {/* Semester */}
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 flex items-center gap-1">
              <BookOpen className="w-3 h-3" /> Semester
            </label>
            <select
              value={selectedSemesterId}
              onChange={(e) => setSelectedSemesterId(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs font-bold text-slate-800 dark:text-zinc-100 outline-none focus:ring-2 focus:ring-emerald-500/30"
            >
              {semesters.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name || `Semester ${normalizeSemesterLabel(s)}`}
                </option>
              ))}
            </select>
          </div>

          {/* Kelas */}
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 flex items-center gap-1">
              <Users className="w-3 h-3" /> Kelas {!isPrivilegedUser && "(Terkunci)"}
            </label>
            <select
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              disabled={!isPrivilegedUser && authorizedClasses.length <= 1}
              className={`w-full px-3 py-2 border rounded-xl text-xs font-bold outline-none ${
                !isPrivilegedUser && authorizedClasses.length <= 1
                  ? "bg-slate-100 dark:bg-zinc-800/60 border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-400 cursor-not-allowed"
                  : "bg-slate-50 dark:bg-zinc-800 border-slate-200 dark:border-zinc-700 text-slate-800 dark:text-zinc-100 focus:ring-2 focus:ring-emerald-500/30"
              }`}
            >
              {authorizedClasses.map((c) => {
                const cid = c.id || c.classId || "";
                return (
                  <option key={cid} value={cid}>
                    {c.name} {c.gradeLevel ? `(${c.gradeLevel})` : ""}
                  </option>
                );
              })}
            </select>
          </div>

          {/* Kategori Mapel */}
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 flex items-center gap-1">
              <Filter className="w-3 h-3" /> Kategori Mapel
            </label>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as CategoryFilter)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs font-bold text-slate-800 dark:text-zinc-100 outline-none focus:ring-2 focus:ring-emerald-500/30"
            >
              <option value="ALL">Semua Kategori</option>
              <option value="UMUM">Umum</option>
              <option value="KEPESANTRENAN">Kepesantrenan</option>
            </select>
          </div>

          {/* Filter Status */}
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" /> Filter Status
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs font-bold text-slate-800 dark:text-zinc-100 outline-none focus:ring-2 focus:ring-emerald-500/30"
            >
              <option value="ALL">Semua Status</option>
              <option value="LENGKAP">Lengkap</option>
              <option value="BELUM_LENGKAP">Belum lengkap</option>
              <option value="BELUM_DIINPUT">Belum diinput</option>
            </select>
          </div>

          {/* Pencarian */}
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 flex items-center gap-1">
              <Search className="w-3 h-3" /> Pencarian
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari mapel, guru, santri, NIS..."
                className="w-full pl-8 pr-3 py-2 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs text-slate-800 dark:text-zinc-100 outline-none focus:ring-2 focus:ring-emerald-500/30"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Error State */}
      {errorMessage && (
        <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 rounded-2xl p-5 flex items-start gap-3 text-rose-700 dark:text-rose-300">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed">
            <p className="font-bold text-sm">Tidak Dapat Memuat Data Monitoring</p>
            <p className="mt-1">{errorMessage}</p>
          </div>
        </div>
      )}

      {/* Loading State */}
      {isLoading && (
        <div className="bg-white dark:bg-zinc-900 rounded-2xl p-12 border border-slate-200 dark:border-zinc-800 text-center space-y-3">
          <RefreshCw className="w-7 h-7 animate-spin text-emerald-600 mx-auto" />
          <p className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
            Memeriksa kelengkapan nilai kelas...
          </p>
        </div>
      )}

      {/* Main Content */}
      {!isLoading && monitoringData && scopedView && (
        <>
          {/* Class Context Banner */}
          <div className="bg-slate-900 dark:bg-zinc-900 text-white rounded-2xl p-4 sm:p-5 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-extrabold">{monitoringData.className}</span>
                <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-white/10 text-emerald-300">
                  Tingkat {monitoringData.gradeLevel}
                </span>
                <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-white/10 text-slate-200">
                  {reportKind === "RAPOR_BAYANGAN"
                    ? "Rapor Bayangan / UTS"
                    : "e-Rapor Semester"}
                </span>
              </div>
              <p className="text-xs text-slate-300">
                TP {monitoringData.academicYearName} &bull; Semester{" "}
                {normalizeSemesterLabel(monitoringData.semesterName)} &bull; Wali Kelas:{" "}
                <strong className="text-white">{monitoringData.homeroomTeacherName}</strong>
              </p>
            </div>
            {categoryFilter !== "ALL" && (
              <div className="text-xs px-3 py-1.5 rounded-xl bg-amber-500/20 text-amber-200 border border-amber-400/30 font-semibold">
                Menampilkan khusus kategori:{" "}
                {categoryFilter === "UMUM" ? "Mata Pelajaran Umum" : "Kepesantrenan"}
              </div>
            )}
          </div>

          {/* Excluded Midterm Info Banner */}
          {reportKind === "RAPOR_BAYANGAN" &&
            monitoringData.excludedMidtermSubjects.length > 0 && (
              <div className="bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/60 rounded-2xl p-4 flex items-start gap-3">
                <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                <div className="text-xs text-indigo-900 dark:text-indigo-200 space-y-1">
                  <p className="font-bold">
                    {monitoringData.excludedMidtermSubjects.length} Mata Pelajaran Tidak Diwajibkan pada Rapor Bayangan / UTS:
                  </p>
                  <p className="text-[11px] text-indigo-700 dark:text-indigo-300">
                    {monitoringData.excludedMidtermSubjects
                      .map((e) => `${e.subjectName} (${e.reason})`)
                      .join(" • ")}
                  </p>
                </div>
              </div>
            )}

          {/* SECTION 4: DRILL-DOWN VIEW (IF ACTIVE) */}
          {drilldown.mode === "SUBJECT" && selectedSubjectRow && (
            <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-emerald-200 dark:border-emerald-900/60 shadow-sm overflow-hidden">
              <div className="p-5 bg-emerald-50/70 dark:bg-emerald-950/20 border-b border-emerald-100 dark:border-emerald-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => setDrilldown({ mode: "NONE" })}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer mb-1"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Kembali ke Ringkasan &amp; Monitoring Kelas
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                      Rincian Per Mapel: {selectedSubjectRow.subjectName}
                    </h2>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                        selectedSubjectRow.category === "KEPESANTRENAN"
                          ? "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
                          : "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
                      }`}
                    >
                      {selectedSubjectRow.categoryLabel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-zinc-400">
                    Guru Pengampu: <strong>{selectedSubjectRow.teacherName}</strong> &bull; Terisi:{" "}
                    <strong>{selectedSubjectRow.filledStudentsCount}</strong> /{" "}
                    {selectedSubjectRow.totalStudents} santri ({selectedSubjectRow.completenessPercentage}%)
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={detailStatusFilter}
                    onChange={(e) => setDetailStatusFilter(e.target.value as StatusFilter)}
                    className="px-3 py-2 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs font-bold text-slate-700 dark:text-zinc-200 outline-none"
                  >
                    <option value="ALL">Semua Status ({selectedSubjectRow.studentDetails.length})</option>
                    <option value="LENGKAP">Sudah diinput ({selectedSubjectRow.filledStudentsCount})</option>
                    <option value="BELUM_LENGKAP">Belum lengkap ({selectedSubjectRow.partialStudentsCount})</option>
                    <option value="BELUM_DIINPUT">Belum diinput ({selectedSubjectRow.notInputStudentsCount})</option>
                  </select>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={detailSearchTerm}
                      onChange={(e) => setDetailSearchTerm(e.target.value)}
                      placeholder="Cari nama santri / NIS..."
                      className="pl-8 pr-3 py-2 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs text-slate-800 dark:text-zinc-100 outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-zinc-800/80 text-slate-600 dark:text-zinc-300 font-bold border-b border-slate-200 dark:border-zinc-700">
                    <tr>
                      <th className="p-3 w-12 text-center">No.</th>
                      <th className="p-3 w-28">NIS</th>
                      <th className="p-3 min-w-[200px]">Nama Santri</th>
                      <th className="p-3 min-w-[260px]">Rincian Komponen (Mode Baca)</th>
                      <th className="p-3 w-24 text-center">
                        {reportKind === "RAPOR_BAYANGAN" ? "Nilai UTS" : "Nilai Akhir"}
                      </th>
                      <th className="p-3 min-w-[160px]">Komponen Belum Diisi</th>
                      <th className="p-3 w-36 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {filteredSubjectDrilldownRows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="p-8 text-center text-slate-400">
                          Tidak ada data santri yang cocok dengan filter.
                        </td>
                      </tr>
                    ) : (
                      filteredSubjectDrilldownRows.map((row, idx) => {
                        const badge = getStatusBadgeInfo(row.status, true);
                        return (
                          <tr
                            key={row.studentId}
                            className="hover:bg-slate-50/80 dark:hover:bg-zinc-800/40 transition-colors"
                          >
                            <td className="p-3 text-center text-slate-500 font-medium">{idx + 1}</td>
                            <td className="p-3 font-mono text-[11px] text-slate-600 dark:text-zinc-400">
                              {row.studentNis || "—"}
                            </td>
                            <td className="p-3 font-bold text-slate-800 dark:text-zinc-100">
                              {row.studentName}
                            </td>
                            <td className="p-3">
                              <div className="flex flex-wrap gap-1.5">
                                {row.components.map((comp) => {
                                  const isOptional = comp.isRequired === false;
                                  const chipTone = isOptional
                                    ? "bg-slate-50/60 text-slate-500 border-slate-200/80 dark:bg-zinc-800/50 dark:text-zinc-400 dark:border-zinc-700/70"
                                    : comp.isFilled
                                    ? "bg-slate-50 text-slate-700 border-slate-200 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700"
                                    : "bg-rose-50/70 text-rose-600 border-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-900";

                                  return (
                                    <span
                                      key={comp.key}
                                      title={
                                        isOptional
                                          ? "Komponen tambahan bersifat opsional (minimal 1 nilai PH/TP sudah terpenuhi)"
                                          : undefined
                                      }
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${chipTone}`}
                                    >
                                      <span>{comp.label}:</span>
                                      <span className="font-bold">
                                        {comp.key === "ketercapaian"
                                          ? comp.isFilled
                                            ? "Terisi"
                                            : "Kosong"
                                          : formatScoreDisplay(comp.value)}
                                      </span>
                                    </span>
                                  );
                                })}
                              </div>
                            </td>
                            <td className="p-3 text-center font-extrabold text-slate-800 dark:text-zinc-100">
                              {formatScoreDisplay(row.finalScore)}
                            </td>
                            <td className="p-3 text-[11px] text-slate-600 dark:text-zinc-400">
                              {row.missingComponents.length > 0 ? (
                                <span className="text-rose-600 dark:text-rose-400 font-medium">
                                  {row.missingComponents.join(", ")}
                                </span>
                              ) : (
                                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                  Semua komponen terpenuhi
                                </span>
                              )}
                            </td>
                            <td className="p-3 text-center">
                              <span
                                className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-bold border ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {drilldown.mode === "STUDENT" && selectedStudentRow && (
            <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-indigo-200 dark:border-indigo-900/60 shadow-sm overflow-hidden">
              <div className="p-5 bg-indigo-50/70 dark:bg-indigo-950/20 border-b border-indigo-100 dark:border-indigo-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => setDrilldown({ mode: "NONE" })}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700 dark:text-indigo-400 hover:underline cursor-pointer mb-1"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Kembali ke Ringkasan &amp; Monitoring Kelas
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                      Rincian Per Santri: {selectedStudentRow.studentName}
                    </h2>
                    {selectedStudentRow.studentNis && (
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-white dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700">
                        NIS: {selectedStudentRow.studentNis}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-zinc-400">
                    Mapel Lengkap: <strong>{selectedStudentRow.completedSubjectsCount}</strong> /{" "}
                    {selectedStudentRow.totalRequiredSubjects} mapel (
                    {selectedStudentRow.completenessPercentage}%)
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={detailStatusFilter}
                    onChange={(e) => setDetailStatusFilter(e.target.value as StatusFilter)}
                    className="px-3 py-2 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs font-bold text-slate-700 dark:text-zinc-200 outline-none"
                  >
                    <option value="ALL">Semua Status ({selectedStudentRow.subjectDetails.length})</option>
                    <option value="LENGKAP">Sudah diinput ({selectedStudentRow.completedSubjectsCount})</option>
                    <option value="BELUM_LENGKAP">Belum lengkap ({selectedStudentRow.partialSubjectsCount})</option>
                    <option value="BELUM_DIINPUT">Belum diinput ({selectedStudentRow.notInputSubjectsCount})</option>
                  </select>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={detailSearchTerm}
                      onChange={(e) => setDetailSearchTerm(e.target.value)}
                      placeholder="Cari mapel atau guru..."
                      className="pl-8 pr-3 py-2 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 rounded-xl text-xs text-slate-800 dark:text-zinc-100 outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-zinc-800/80 text-slate-600 dark:text-zinc-300 font-bold border-b border-slate-200 dark:border-zinc-700">
                    <tr>
                      <th className="p-3 w-12 text-center">No.</th>
                      <th className="p-3 min-w-[180px]">Mata Pelajaran</th>
                      <th className="p-3 w-32">Kategori</th>
                      <th className="p-3 min-w-[180px]">Guru Pengampu</th>
                      <th className="p-3 min-w-[240px]">Rincian Komponen (Mode Baca)</th>
                      <th className="p-3 w-24 text-center">
                        {reportKind === "RAPOR_BAYANGAN" ? "Nilai UTS" : "Nilai Akhir"}
                      </th>
                      <th className="p-3 min-w-[150px]">Kekurangan</th>
                      <th className="p-3 w-36 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {filteredStudentDrilldownRows.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="p-8 text-center text-slate-400">
                          Tidak ada mata pelajaran yang cocok dengan filter.
                        </td>
                      </tr>
                    ) : (
                      filteredStudentDrilldownRows.map((row, idx) => {
                        const badge = getStatusBadgeInfo(row.status, true);
                        return (
                          <tr
                            key={row.subjectId}
                            className="hover:bg-slate-50/80 dark:hover:bg-zinc-800/40 transition-colors"
                          >
                            <td className="p-3 text-center text-slate-500 font-medium">{idx + 1}</td>
                            <td className="p-3 font-bold text-slate-800 dark:text-zinc-100">
                              {row.subjectName}
                            </td>
                            <td className="p-3">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                                  row.category === "KEPESANTRENAN"
                                    ? "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
                                    : "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
                                }`}
                              >
                                {row.categoryLabel}
                              </span>
                            </td>
                            <td className="p-3 text-slate-700 dark:text-zinc-300 font-medium">
                              {row.teacherName}
                            </td>
                            <td className="p-3">
                              <div className="flex flex-wrap gap-1.5">
                                {row.components.map((comp) => {
                                  const isOptional = comp.isRequired === false;
                                  const chipTone = isOptional
                                    ? "bg-slate-50/60 text-slate-500 border-slate-200/80 dark:bg-zinc-800/50 dark:text-zinc-400 dark:border-zinc-700/70"
                                    : comp.isFilled
                                    ? "bg-slate-50 text-slate-700 border-slate-200 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700"
                                    : "bg-rose-50/70 text-rose-600 border-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-900";

                                  return (
                                    <span
                                      key={comp.key}
                                      title={
                                        isOptional
                                          ? "Komponen tambahan bersifat opsional (minimal 1 nilai PH/TP sudah terpenuhi)"
                                          : undefined
                                      }
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${chipTone}`}
                                    >
                                      <span>{comp.label}:</span>
                                      <span className="font-bold">
                                        {comp.key === "ketercapaian"
                                          ? comp.isFilled
                                            ? "Terisi"
                                            : "Kosong"
                                          : formatScoreDisplay(comp.value)}
                                      </span>
                                    </span>
                                  );
                                })}
                              </div>
                            </td>
                            <td className="p-3 text-center font-extrabold text-slate-800 dark:text-zinc-100">
                              {formatScoreDisplay(row.finalScore)}
                            </td>
                            <td className="p-3 text-[11px]">
                              {row.missingComponents.length > 0 ? (
                                <span className="text-rose-600 dark:text-rose-400 font-medium">
                                  {row.missingComponents.join(", ")}
                                </span>
                              ) : (
                                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                  Lengkap
                                </span>
                              )}
                            </td>
                            <td className="p-3 text-center">
                              <span
                                className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-bold border ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* OVERVIEW MODE: SECTION 1, 2, AND 3 */}
          {drilldown.mode === "NONE" && (
            <>
              {/* SECTION 1: DASHBOARD RINGKASAN */}
              <div className="space-y-3">
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                  <div className="bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-slate-200 dark:border-zinc-800 shadow-sm">
                    <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400 text-xs font-semibold">
                      <span>Total Santri</span>
                      <Users className="w-4 h-4 text-blue-500" />
                    </div>
                    <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
                      {scopedView.summary.totalStudents}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1">Santri aktif di kelas</p>
                  </div>

                  <div className="bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-slate-200 dark:border-zinc-800 shadow-sm">
                    <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400 text-xs font-semibold">
                      <span>Total Mapel Wajib</span>
                      <BookOpen className="w-4 h-4 text-indigo-500" />
                    </div>
                    <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
                      {scopedView.summary.totalRequiredSubjects}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Umum: {monitoringData.summary.umumSubjectsCount} &bull; Pesantren:{" "}
                      {monitoringData.summary.kepesantrenanSubjectsCount}
                    </p>
                  </div>

                  <div className="bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-slate-200 dark:border-zinc-800 shadow-sm">
                    <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400 text-xs font-semibold">
                      <span>Mapel Lengkap</span>
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    </div>
                    <p className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-2">
                      {scopedView.summary.completedSubjectsCount}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      100% santri sudah terisi
                    </p>
                  </div>

                  <div className="bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-slate-200 dark:border-zinc-800 shadow-sm">
                    <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400 text-xs font-semibold">
                      <span>Mapel Belum Lengkap</span>
                      <AlertTriangle className="w-4 h-4 text-amber-500" />
                    </div>
                    <p className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-2">
                      {scopedView.summary.incompleteSubjectsCount}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Sebagian: {scopedView.summary.partialSubjectsCount} &bull; Kosong:{" "}
                      {scopedView.summary.notStartedSubjectsCount}
                    </p>
                  </div>

                  <div className="col-span-2 lg:col-span-1 bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-slate-200 dark:border-zinc-800 shadow-sm">
                    <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400 text-xs font-semibold">
                      <span>Kelengkapan Nilai</span>
                      <ClipboardCheck className="w-4 h-4 text-emerald-600" />
                    </div>
                    <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
                      {scopedView.summary.completenessPercentage}%
                    </p>
                    <div className="w-full h-2 bg-slate-100 dark:bg-zinc-800 rounded-full overflow-hidden mt-2">
                      <div
                        className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                        style={{ width: `${scopedView.summary.completenessPercentage}%` }}
                      />
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">
                      {scopedView.summary.completedCellsCount} dari{" "}
                      {scopedView.summary.totalExpectedCellsCount} entri nilai santri lengkap
                    </p>
                  </div>
                </div>
              </div>

              {/* SECTION 2: MONITORING PER MATA PELAJARAN */}
              <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 shadow-sm overflow-hidden">
                <div className="p-5 border-b border-slate-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-800 dark:text-zinc-100">
                      Monitoring Per Mata Pelajaran
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                      Klik baris atau tombol <strong>Rincian</strong> untuk melihat santri mana yang sudah dan belum diinput nilainya oleh guru pengampu.
                    </p>
                  </div>
                  <span className="text-xs font-bold text-slate-500 dark:text-zinc-400">
                    Menampilkan {filteredSubjects.length} dari {scopedView.subjects.length} mapel
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-zinc-800/80 text-slate-600 dark:text-zinc-300 font-bold border-b border-slate-200 dark:border-zinc-700">
                      <tr>
                        <th className="p-3 w-12 text-center">No.</th>
                        <th className="p-3 min-w-[200px]">Mata Pelajaran</th>
                        <th className="p-3 w-36">Kategori</th>
                        <th className="p-3 min-w-[200px]">Guru Pengampu</th>
                        <th className="p-3 w-28 text-center">Nilai Terisi</th>
                        <th className="p-3 w-32 text-center">Belum Terisi</th>
                        <th className="p-3 w-36 text-center">Status</th>
                        <th className="p-3 w-28 text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                      {filteredSubjects.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="p-8 text-center text-slate-400">
                            {scopedView.subjects.length === 0
                              ? "Belum ada mata pelajaran terjadwal untuk kelas dan periode ini."
                              : "Tidak ada mata pelajaran yang cocok dengan filter pencarian."}
                          </td>
                        </tr>
                      ) : (
                        filteredSubjects.map((subj, idx) => {
                          const badge = getStatusBadgeInfo(subj.status, false);
                          return (
                            <tr
                              key={subj.subjectId}
                              onClick={() => {
                                setDetailStatusFilter("ALL");
                                setDetailSearchTerm("");
                                setDrilldown({
                                  mode: "SUBJECT",
                                  subjectId: subj.subjectId
                                });
                              }}
                              className="hover:bg-emerald-50/40 dark:hover:bg-zinc-800/60 transition-colors cursor-pointer"
                            >
                              <td className="p-3 text-center text-slate-500 font-medium">
                                {idx + 1}
                              </td>
                              <td className="p-3">
                                <div className="font-bold text-slate-800 dark:text-zinc-100">
                                  {subj.subjectName}
                                </div>
                                {subj.subjectCode && (
                                  <div className="text-[10px] text-slate-400 font-mono">
                                    {subj.subjectCode}
                                  </div>
                                )}
                              </td>
                              <td className="p-3">
                                <span
                                  className={`inline-flex px-2.5 py-0.5 rounded-md text-[11px] font-bold border ${
                                    subj.category === "KEPESANTRENAN"
                                      ? "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
                                      : "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
                                  }`}
                                >
                                  {subj.categoryLabel}
                                </span>
                              </td>
                              <td className="p-3">
                                <span
                                  className={`font-semibold ${
                                    subj.teacherName === "Belum Ditentukan"
                                      ? "text-rose-600 dark:text-rose-400 italic"
                                      : "text-slate-700 dark:text-zinc-200"
                                  }`}
                                >
                                  {subj.teacherName}
                                </span>
                              </td>
                              <td className="p-3 text-center">
                                <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                                  {subj.filledStudentsCount}
                                </span>
                                <span className="text-[10px] text-slate-400 ml-1">
                                  / {subj.totalStudents}
                                </span>
                              </td>
                              <td className="p-3 text-center">
                                <span
                                  className={`font-extrabold ${
                                    subj.unfilledStudentsCount > 0
                                      ? "text-rose-600 dark:text-rose-400"
                                      : "text-slate-400"
                                  }`}
                                >
                                  {subj.unfilledStudentsCount}
                                </span>
                                {subj.partialStudentsCount > 0 && (
                                  <div className="text-[10px] text-amber-600 dark:text-amber-400">
                                    ({subj.partialStudentsCount} parsial)
                                  </div>
                                )}
                              </td>
                              <td className="p-3 text-center">
                                <span
                                  className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-bold border ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                              </td>
                              <td className="p-3 text-center">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDetailStatusFilter("ALL");
                                    setDetailSearchTerm("");
                                    setDrilldown({
                                      mode: "SUBJECT",
                                      subjectId: subj.subjectId
                                    });
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-emerald-100 text-slate-700 hover:text-emerald-800 dark:bg-zinc-800 dark:hover:bg-emerald-950/50 dark:text-zinc-200 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  Rincian
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* SECTION 3: MONITORING PER SANTRI */}
              <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 shadow-sm overflow-hidden">
                <div className="p-5 border-b border-slate-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-800 dark:text-zinc-100">
                      Monitoring Per Santri
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                      Klik baris santri atau tombol <strong>Rincian</strong> untuk melihat daftar mata pelajaran yang sudah dan belum lengkap pada santri tersebut.
                    </p>
                  </div>
                  <span className="text-xs font-bold text-slate-500 dark:text-zinc-400">
                    Menampilkan {filteredStudents.length} dari {scopedView.students.length} santri
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-zinc-800/80 text-slate-600 dark:text-zinc-300 font-bold border-b border-slate-200 dark:border-zinc-700">
                      <tr>
                        <th className="p-3 w-12 text-center">No.</th>
                        <th className="p-3 w-28">NIS</th>
                        <th className="p-3 min-w-[220px]">Nama Santri</th>
                        <th className="p-3 w-44 text-center">Jumlah Mapel Lengkap</th>
                        <th className="p-3 w-48 text-center">Jumlah Mapel Belum Lengkap</th>
                        <th className="p-3 w-36 text-center">Status</th>
                        <th className="p-3 w-28 text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                      {filteredStudents.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-8 text-center text-slate-400">
                            {scopedView.students.length === 0
                              ? "Tidak ada santri aktif terdaftar di kelas ini."
                              : "Tidak ada santri yang cocok dengan filter pencarian."}
                          </td>
                        </tr>
                      ) : (
                        filteredStudents.map((st, idx) => {
                          const badge = getStatusBadgeInfo(st.status, false);
                          return (
                            <tr
                              key={st.studentId}
                              onClick={() => {
                                setDetailStatusFilter("ALL");
                                setDetailSearchTerm("");
                                setDrilldown({
                                  mode: "STUDENT",
                                  studentId: st.studentId
                                });
                              }}
                              className="hover:bg-indigo-50/40 dark:hover:bg-zinc-800/60 transition-colors cursor-pointer"
                            >
                              <td className="p-3 text-center text-slate-500 font-medium">
                                {idx + 1}
                              </td>
                              <td className="p-3 font-mono text-[11px] text-slate-600 dark:text-zinc-400">
                                {st.studentNis || "—"}
                              </td>
                              <td className="p-3 font-bold text-slate-800 dark:text-zinc-100">
                                {st.studentName}
                              </td>
                              <td className="p-3 text-center">
                                <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                                  {st.completedSubjectsCount}
                                </span>
                                <span className="text-[10px] text-slate-400 ml-1">
                                  / {st.totalRequiredSubjects}
                                </span>
                              </td>
                              <td className="p-3 text-center">
                                <span
                                  className={`font-extrabold ${
                                    st.incompleteSubjectsCount > 0
                                      ? "text-rose-600 dark:text-rose-400"
                                      : "text-slate-400"
                                  }`}
                                >
                                  {st.incompleteSubjectsCount}
                                </span>
                              </td>
                              <td className="p-3 text-center">
                                <span
                                  className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-bold border ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                              </td>
                              <td className="p-3 text-center">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDetailStatusFilter("ALL");
                                    setDetailSearchTerm("");
                                    setDrilldown({
                                      mode: "STUDENT",
                                      studentId: st.studentId
                                    });
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-700 hover:text-indigo-800 dark:bg-zinc-800 dark:hover:bg-indigo-950/50 dark:text-zinc-200 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  Rincian
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
