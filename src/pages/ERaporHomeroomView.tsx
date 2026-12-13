import React, { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { academicYearService } from "../services/academicYearService";
import { semesterService } from "../services/semester.service";
import { classService } from "../services/classService";
import { studentService } from "../services/studentService";
import { eRaporService } from "../services/eRapor.service";
import { AcademicYear, Semester, Class, Student } from "../types";
import { isStudentActive } from "../utils/studentHelper";
import { normalizeSemesterLabel } from "../utils/gradeLevelHelper";
import {
  ERaporSubjectCompleteness,
  ERaporClassVerification,
  ERaporGradeChangeRequest,
  ERaporHomeroomNote
} from "../types/eRapor.types";
import { homeroomNotesService } from "../services/homeroomNotes.service";
import {
  ERaporPrintPreviewModal,
  ERaporPreviewReportEntry
} from "../components/ERaporPrintPreviewModal";
import {
  RaporPrintScope,
  RaporType,
  resolveScopedStudents
} from "../utils/raporPrintScopeHelper";
import { resolveTeacherIdentityProfile } from "../services/homeroom.service";
import { isPrivilegedRaporRole, resolveAuthorizedRaporClasses } from "../utils/raporAccess";
import { formatFirestoreErrorMessage } from "../utils/firestoreError";
import {
  ShieldCheck,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Unlock,
  Printer,
  RefreshCw,
  Search,
  Check,
  X,
  FileText,
  User,
  Users,
  Eye,
  BookOpen,
  MessageSquare,
  Save,
  Building2
} from "lucide-react";

export default function ERaporHomeroomView() {
  const { user, activeRole } = useAuth();
  const { toast } = useToast();

  // Filters State
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [allMasterClasses, setAllMasterClasses] = useState<Class[]>([]);
  const [canonicalTeacherId, setCanonicalTeacherId] = useState<string | null>(null);
  const [extraCandidateIds, setExtraCandidateIds] = useState<string[]>([]);
  const [isMasterLoaded, setIsMasterLoaded] = useState<boolean>(false);

  const [selectedAcademicYearId, setSelectedAcademicYearId] = useState<string>("");
  const [selectedSemesterId, setSelectedSemesterId] = useState<string>("");
  const [selectedClassId, setSelectedClassId] = useState<string>("");

  // Homeroom Data
  const [subjectCompleteness, setSubjectCompleteness] = useState<ERaporSubjectCompleteness[]>([]);
  const [verification, setVerification] = useState<ERaporClassVerification | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [pendingRequests, setPendingRequests] = useState<ERaporGradeChangeRequest[]>([]);

  // UI States
  const [activeTab, setActiveTab] = useState<"subjects" | "notes" | "validation" | "print" | "requests">("subjects");
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isVerifying, setIsVerifying] = useState<boolean>(false);
  const [uncompletedBreakdown, setUncompletedBreakdown] = useState<string[]>([]);
  const [searchStudent, setSearchStudent] = useState<string>("");
  const [masterError, setMasterError] = useState<string | null>(null);
  const [classLoadError, setClassLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  // Catatan Wali Kelas State
  const [homeroomNotesMap, setHomeroomNotesMap] = useState<Record<string, ERaporHomeroomNote>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savingNoteStudentId, setSavingNoteStudentId] = useState<string | null>(null);
  const [isSavingAllNotes, setIsSavingAllNotes] = useState<boolean>(false);
  const [notesError, setNotesError] = useState<string | null>(null);

  // Unified Preview, Print & PDF Workflow State
  const [printReportType, setPrintReportType] = useState<RaporType>("UMUM");
  const [printScope, setPrintScope] = useState<RaporPrintScope>("ALL");
  const [selectedPrintStudentId, setSelectedPrintStudentId] = useState<string>("");
  const [isPreviewModalOpen, setIsPreviewModalOpen] = useState<boolean>(false);
  const [previewReportTypeSnapshot, setPreviewReportTypeSnapshot] = useState<RaporType>("UMUM");
  const [previewScopeSnapshot, setPreviewScopeSnapshot] = useState<RaporPrintScope>("ALL");
  const [previewReports, setPreviewReports] = useState<ERaporPreviewReportEntry[]>([]);
  const [previewLoadFailures, setPreviewLoadFailures] = useState<
    Array<{ studentId: string; studentName: string; reason: string }>
  >([]);
  const [previewLoadProgress, setPreviewLoadProgress] = useState<{
    loaded: number;
    total: number;
  } | null>(null);
  const [isPrintLoading, setIsPrintLoading] = useState<boolean>(false);

  const isPrivilegedUser = useMemo(
    () => isPrivilegedRaporRole(user, activeRole),
    [user, activeRole]
  );

  // 1. Load Initial Filters
  useEffect(() => {
    async function loadFilters() {
      setMasterError(null);
      try {
        const [years, sems, allClasses, identityProfile] = await Promise.all([
          academicYearService.getAcademicYears(),
          semesterService.getSemesters(),
          classService.getClasses(),
          resolveTeacherIdentityProfile(user)
        ]);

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
      } catch (e) {
        console.error("Error loading homeroom filters:", e);
        const msg = formatFirestoreErrorMessage(
          e,
          "memuat data kelas dan status wali kelas"
        );
        setMasterError(msg);
        setIsMasterLoaded(true);
      }
    }
    loadFilters();
  }, [user, reloadNonce]);

  const classes = useMemo(() => {
    if (!isMasterLoaded) return [];
    const targetYr = academicYears.find((y) => y.id === selectedAcademicYearId) || null;
    return resolveAuthorizedRaporClasses({
      user,
      activeRole,
      allClasses: allMasterClasses,
      targetAcademicYear: targetYr,
      canonicalTeacherId,
      extraCandidateIds
    }).allowedClasses;
  }, [
    isMasterLoaded,
    academicYears,
    selectedAcademicYearId,
    user,
    activeRole,
    allMasterClasses,
    canonicalTeacherId,
    extraCandidateIds
  ]);

  useEffect(() => {
    if (!isMasterLoaded) return;
    if (classes.length > 0) {
      if (!classes.some((c) => c.id === selectedClassId)) {
        setSelectedClassId(classes[0].id!);
      }
    } else {
      setSelectedClassId("");
      setSubjectCompleteness([]);
      setStudents([]);
      setVerification(null);
    }
  }, [isMasterLoaded, classes, selectedClassId]);

  // 2. Fetch Class Completeness Data
  useEffect(() => {
    async function loadClassData() {
      if (!isMasterLoaded || !selectedAcademicYearId || !selectedSemesterId || !selectedClassId) return;
      if (!isPrivilegedUser && !classes.some((c) => c.id === selectedClassId)) return;

      setIsLoading(true);
      setNotesError(null);
      setClassLoadError(null);
      try {
        const allStudents = await studentService.getStudents();
        const classStudents = allStudents.filter((s) => s.classId === selectedClassId && isStudentActive(s));

        const [monitoring, requests, ver, notesList] = await Promise.all([
          eRaporService.getHomeroomMonitoringData(
            selectedAcademicYearId,
            selectedSemesterId,
            selectedClassId
          ),
          eRaporService.getPendingGradeRequests(selectedClassId),
          eRaporService.getClassVerification(
            selectedAcademicYearId,
            selectedSemesterId,
            selectedClassId
          ),
          homeroomNotesService
            .getNotesForClass(selectedAcademicYearId, selectedSemesterId, selectedClassId)
            .catch((err: any) => {
              setNotesError(formatFirestoreErrorMessage(err, "memuat Catatan Wali Kelas"));
              return [] as ERaporHomeroomNote[];
            })
        ]);

        setSubjectCompleteness([
          ...(monitoring.generalCompleteness || []),
          ...(monitoring.pondokCompleteness || [])
        ]);
        setStudents(classStudents);
        setPendingRequests(requests);
        setVerification(ver);

        const nextNotesMap: Record<string, ERaporHomeroomNote> = {};
        notesList.forEach((n) => {
          if (n.studentId) nextNotesMap[n.studentId] = n;
        });
        setHomeroomNotesMap(nextNotesMap);

        const nextDrafts: Record<string, string> = {};
        classStudents.forEach((st) => {
          if (st.id) {
            nextDrafts[st.id] = nextNotesMap[st.id]?.note || "";
          }
        });
        setNoteDrafts(nextDrafts);
      } catch (e: any) {
        console.error("Error loading homeroom data:", e);
        const msg = formatFirestoreErrorMessage(
          e,
          "memuat data kelas Wali Kelas",
          "Pastikan akun Anda aktif dan terdaftar sebagai Wali Kelas aktif untuk kelas ini."
        );
        setClassLoadError(msg);
        toast(msg, "error");
      } finally {
        setIsLoading(false);
      }
    }
    loadClassData();
  }, [isMasterLoaded, selectedAcademicYearId, selectedSemesterId, selectedClassId, isPrivilegedUser, classes, reloadNonce]);

  // Run Completeness Validation Check
  const handleCheckCompleteness = async () => {
    if (!selectedClassId) return;
    if (!isPrivilegedUser && !classes.some((c) => c.id === selectedClassId)) {
      toast("Akses Ditolak: Anda hanya berwenang memeriksa kelengkapan kelas binaan Anda.", "error");
      return;
    }
    setIsVerifying(true);
    setUncompletedBreakdown([]);
    try {
      const selectedClassObj = classes.find((c) => c.id === selectedClassId);
      const res = await eRaporService.verifyAndLockClass(
        selectedAcademicYearId,
        selectedSemesterId,
        selectedClassId,
        selectedClassObj?.name || "Kelas",
        canonicalTeacherId || user?.uid || "",
        user?.name || "Wali Kelas",
        "TERVERIFIKASI",
        "",
        true // check only
      );

      if (res.success) {
        toast(res.message, "success");
      } else {
        toast(res.message, "error");
        if (res.uncompletedBreakdown) {
          setUncompletedBreakdown(res.uncompletedBreakdown);
        }
      }
    } catch (e) {
      console.error("Error checking class completeness:", e);
      toast("Terjadi kesalahan saat memeriksa kelengkapan nilai.", "error");
    } finally {
      setIsVerifying(false);
    }
  };

  // Perform Lock or Verification
  const handleLockClass = async (targetStatus: "TERVERIFIKASI" | "LOCKED") => {
    if (!selectedClassId) return;
    if (!isPrivilegedUser && !classes.some((c) => c.id === selectedClassId)) {
      toast("Akses Ditolak: Anda hanya berwenang memverifikasi kelas binaan Anda.", "error");
      return;
    }
    setIsVerifying(true);
    try {
      const selectedClassObj = classes.find((c) => c.id === selectedClassId);
      const res = await eRaporService.verifyAndLockClass(
        selectedAcademicYearId,
        selectedSemesterId,
        selectedClassId,
        selectedClassObj?.name || "Kelas",
        canonicalTeacherId || user?.uid || "",
        user?.name || "Wali Kelas",
        targetStatus,
        `Disahkan oleh ${user?.name || "Wali Kelas"} pada ${new Date().toLocaleDateString("id-ID")}`
      );

      if (res.success) {
        toast(res.message, "success");
        // Reload verification status
        const ver = await eRaporService.getClassVerification(
          selectedAcademicYearId,
          selectedSemesterId,
          selectedClassId
        );
        setVerification(ver);
      } else {
        toast(res.message, "error");
        if (res.uncompletedBreakdown) {
          setUncompletedBreakdown(res.uncompletedBreakdown);
        }
      }
    } catch (e) {
      console.error("Error verifying class:", e);
      toast("Gagal mengubah status verifikasi kelas.", "error");
    } finally {
      setIsVerifying(false);
    }
  };

  // Unlock / Reopen class back to DRAFT
  const handleUnlockClass = async () => {
    if (!selectedClassId) return;
    if (!isPrivilegedUser && !classes.some((c) => c.id === selectedClassId)) {
      toast("Akses Ditolak: Anda hanya berwenang membuka verifikasi kelas binaan Anda.", "error");
      return;
    }
    if (!window.confirm("Apakah Anda yakin ingin membuka status verifikasi kelas ini kembali menjadi DRAFT? Guru mata pelajaran akan dapat mengubah nilai kembali.")) {
      return;
    }
    setIsVerifying(true);
    try {
      const res = await eRaporService.unlockClassVerification(
        selectedAcademicYearId,
        selectedSemesterId,
        selectedClassId,
        canonicalTeacherId || user?.uid || "",
        user?.name || "Wali Kelas",
        `Dibuka kembali oleh ${user?.name || "Wali Kelas"} pada ${new Date().toLocaleDateString("id-ID")}`
      );
      if (res.success) {
        toast(res.message, "success");
        const ver = await eRaporService.getClassVerification(
          selectedAcademicYearId,
          selectedSemesterId,
          selectedClassId
        );
        setVerification(ver);
      } else {
        toast(res.message, "error");
      }
    } catch (e) {
      console.error("Error unlocking class:", e);
      toast("Gagal membuka status verifikasi kelas.", "error");
    } finally {
      setIsVerifying(false);
    }
  };

  const isClassLockedForNotes = useMemo(() => {
    if (isPrivilegedUser) return false;
    return verification?.status === "LOCKED" || verification?.status === "TERVERIFIKASI";
  }, [isPrivilegedUser, verification]);

  const handleSaveSingleNote = async (st: Student) => {
    if (!st.id || !selectedAcademicYearId || !selectedSemesterId || !selectedClassId) return;
    if (isClassLockedForNotes) {
      toast("Kelas sudah diverifikasi/dikunci. Buka kunci terlebih dahulu untuk mengubah Catatan Wali Kelas.", "error");
      return;
    }
    setSavingNoteStudentId(st.id);
    try {
      const saved = await homeroomNotesService.saveNoteForStudent(
        {
          academicYearId: selectedAcademicYearId,
          semesterId: selectedSemesterId,
          classId: selectedClassId,
          className: selectedClassObj?.name || "",
          studentId: st.id,
          studentName: st.name || "Santri",
          studentNis: st.nis || "",
          note: noteDrafts[st.id] || ""
        },
        user?.uid || "",
        user?.name || "Wali Kelas"
      );
      setHomeroomNotesMap((prev) => ({ ...prev, [st.id!]: saved }));
      setNoteDrafts((prev) => ({ ...prev, [st.id!]: saved.note }));
      toast(`Catatan Wali Kelas untuk ${st.name} berhasil disimpan.`, "success");
    } catch (e: any) {
      console.error("Error saving homeroom note:", e);
      toast(e?.message || "Gagal menyimpan Catatan Wali Kelas.", "error");
    } finally {
      setSavingNoteStudentId(null);
    }
  };

  const handleSaveAllModifiedNotes = async () => {
    if (!selectedAcademicYearId || !selectedSemesterId || !selectedClassId) return;
    if (isClassLockedForNotes) {
      toast("Kelas sudah diverifikasi/dikunci.", "error");
      return;
    }
    const dirtyStudents = students.filter((st) => {
      if (!st.id) return false;
      const savedVal = (homeroomNotesMap[st.id]?.note || "").trim();
      const draftVal = (noteDrafts[st.id] || "").trim();
      return savedVal !== draftVal;
    });
    if (dirtyStudents.length === 0) {
      toast("Tidak ada perubahan Catatan Wali Kelas untuk disimpan.", "info");
      return;
    }
    setIsSavingAllNotes(true);
    try {
      const updatedMap = { ...homeroomNotesMap };
      for (const st of dirtyStudents) {
        const saved = await homeroomNotesService.saveNoteForStudent(
          {
            academicYearId: selectedAcademicYearId,
            semesterId: selectedSemesterId,
            classId: selectedClassId,
            className: selectedClassObj?.name || "",
            studentId: st.id!,
            studentName: st.name || "Santri",
            studentNis: st.nis || "",
            note: noteDrafts[st.id!] || ""
          },
          user?.uid || "",
          user?.name || "Wali Kelas"
        );
        updatedMap[st.id!] = saved;
      }
      setHomeroomNotesMap(updatedMap);
      toast(`${dirtyStudents.length} Catatan Wali Kelas berhasil disimpan.`, "success");
    } catch (e: any) {
      console.error("Error saving batch homeroom notes:", e);
      toast(e?.message || "Gagal menyimpan Catatan Wali Kelas.", "error");
    } finally {
      setIsSavingAllNotes(false);
    }
  };

  // Reset selected student whenever active class changes so students never leak across classes
  useEffect(() => {
    setSelectedPrintStudentId("");
    setIsPreviewModalOpen(false);
    setPreviewReports([]);
    setPreviewLoadFailures([]);
  }, [selectedClassId]);

  // Unified Report Preview Loader (Single Source of Truth for Preview, Direct Print, and PDF)
  const handleOpenUnifiedPreview = async (overrides?: {
    reportType?: RaporType;
    scope?: RaporPrintScope;
    studentId?: string;
  }) => {
    if (!isPrivilegedUser && !classes.some((c) => c.id === selectedClassId)) {
      toast("Anda tidak memiliki akses untuk mencetak rapor kelas ini.", "error");
      return;
    }

    const effectiveType: RaporType = overrides?.reportType || printReportType;
    const effectiveScope: RaporPrintScope = overrides?.scope || printScope;
    const effectiveStudentId =
      overrides?.studentId !== undefined ? overrides.studentId : selectedPrintStudentId;

    const scoped = resolveScopedStudents(
      students,
      selectedClassId,
      effectiveScope,
      effectiveStudentId
    );
    if (scoped.error || scoped.students.length === 0) {
      toast(scoped.error || "Tidak ada siswa yang dapat ditampilkan pada pratinjau.", "error");
      return;
    }

    setPreviewReportTypeSnapshot(effectiveType);
    setPreviewScopeSnapshot(effectiveScope);
    setPreviewReports([]);
    setPreviewLoadFailures([]);
    setPreviewLoadProgress({ loaded: 0, total: scoped.students.length });
    setIsPreviewModalOpen(true);
    setIsPrintLoading(true);

    try {
      const currentYearObj = academicYears.find((y) => y.id === selectedAcademicYearId);
      const currentSemObj = semesters.find((s) => s.id === selectedSemesterId);
      const currentClassObj = classes.find((c) => c.id === selectedClassId);
      const academicYearLabel = currentYearObj?.year || currentYearObj?.name || "2025/2026";
      const semesterLabel = normalizeSemesterLabel(currentSemObj);

      const compiled = await eRaporService.getReportCardDataForClass(
        selectedAcademicYearId,
        selectedSemesterId,
        selectedClassId,
        scoped.students,
        {
          reportType: effectiveType,
          onProgress: (loaded, total) => {
            setPreviewLoadProgress({ loaded, total });
          }
        }
      );

      const enrichedReports: ERaporPreviewReportEntry[] = compiled.reports.map((entry) => ({
        ...entry,
        classId: entry.classId || selectedClassId,
        gradeLevel: entry.gradeLevel || currentClassObj?.gradeLevel || "",
        academicYear: academicYearLabel,
        semester: semesterLabel,
        printConfig: compiled.printConfig
      }));

      setPreviewReports(enrichedReports);
      setPreviewLoadFailures(compiled.failures);

      if (compiled.failures.length > 0) {
        toast(
          `${compiled.failures.length} data rapor santri gagal dimuat. Periksa rincian pada pratinjau.`,
          "info"
        );
      }
    } catch (e: any) {
      console.error("Error generating unified report card preview:", e);
      toast(e?.message || "Gagal menyiapkan pratinjau rapor.", "error");
    } finally {
      setIsPrintLoading(false);
      setPreviewLoadProgress(null);
    }
  };

  // Individual Student Card Shortcut -> opens the exact same unified preview in SINGLE scope
  const handleOpenPrintPreview = async (st: Student, initialType: RaporType = "UMUM") => {
    setPrintReportType(initialType);
    setPrintScope("SINGLE");
    setSelectedPrintStudentId(st.id || "");
    await handleOpenUnifiedPreview({
      reportType: initialType,
      scope: "SINGLE",
      studentId: st.id || ""
    });
  };

  // Process Grade Change Request Approval
  const handleProcessRequest = async (reqId: string, status: "APPROVED" | "REJECTED") => {
    try {
      await eRaporService.processGradeChangeRequest(reqId, status, user?.name || "Wali Kelas");
      toast(`Permintaan berhasil di-${status === "APPROVED" ? "setujui" : "tolak"}.`, "success");
      setPendingRequests((prev) => prev.filter((r) => r.id !== reqId));
    } catch (e) {
      console.error("Error processing request:", e);
      toast("Gagal memproses permintaan.", "error");
    }
  };

  const selectedClassObj = classes.find((c) => c.id === selectedClassId);
  const filteredStudents = students.filter((st) =>
    st.name?.toLowerCase().includes(searchStudent.toLowerCase()) ||
    st.nis?.includes(searchStudent)
  );

  if (isMasterLoaded && masterError) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-4">
        <div className="bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-900 rounded-2xl max-w-lg w-full p-8 text-center shadow-lg space-y-4">
          <div className="w-16 h-16 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-2xl flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-900">
            <AlertTriangle className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-slate-800 dark:text-zinc-100">
            Gagal Memuat Data Wali Kelas
          </h2>
          <p className="text-sm text-rose-700 dark:text-rose-300 leading-relaxed">
            {masterError}
          </p>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="inline-flex items-center gap-2 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
            Coba Lagi
          </button>
        </div>
      </div>
    );
  }

  if (isMasterLoaded && !isPrivilegedUser && classes.length === 0 && !isLoading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-4">
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl max-w-lg w-full p-8 text-center shadow-lg space-y-4">
          <div className="w-16 h-16 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-2xl flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-900">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-slate-800 dark:text-zinc-100">
            Akses Terbatas
          </h2>
          <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
            Halaman <strong>Wali Kelas & Verifikasi</strong> hanya dapat diakses oleh Guru yang aktif ditugaskan sebagai Wali Kelas pada tahun pelajaran yang berlaku.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto pb-24">
      {/* Header */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-slate-200 dark:border-zinc-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <div className="p-3 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-xl">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-800 dark:text-zinc-100">
                e-Rapor – Workspace Wali Kelas
              </h1>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                Monitor kelengkapan nilai, verifikasi & kunci rapor kelas, serta cetak rapor resmi santri.
              </p>
            </div>
          </div>
        </div>

        {/* Verification Status & Shortcut */}
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/e-rapor/monitoring-nilai"
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 transition-colors flex items-center gap-1.5"
          >
            <BookOpen className="w-3.5 h-3.5" /> Monitoring Kelengkapan Nilai
          </Link>
          {verification?.status === "LOCKED" ? (
            <span className="px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-100 text-blue-800 dark:bg-blue-950/80 dark:text-blue-300 flex items-center gap-2 border border-blue-200 dark:border-blue-800">
              <Lock className="w-4 h-4 text-blue-600" /> RAPOR DITERBITKAN & DIKUNCI
            </span>
          ) : verification?.status === "TERVERIFIKASI" ? (
            <span className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 flex items-center gap-2 border border-emerald-200 dark:border-emerald-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" /> TERVERIFIKASI
            </span>
          ) : (
            <span className="px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300 flex items-center gap-2 border border-amber-200 dark:border-amber-800">
              <AlertTriangle className="w-4 h-4 text-amber-600" /> DRAFT (BELUM DIKUNCI)
            </span>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-zinc-900 rounded-xl p-4 border border-slate-200 dark:border-zinc-800 shadow-sm grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 block mb-1">
            Tahun Ajaran
          </label>
          <select
            value={selectedAcademicYearId}
            onChange={(e) => setSelectedAcademicYearId(e.target.value)}
            className="w-full text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg p-2.5 font-medium focus:ring-2 focus:ring-emerald-500"
          >
            {academicYears.map((y) => (
              <option key={y.id} value={y.id}>
                {y.year} {y.isActive ? "(Aktif)" : ""}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 block mb-1">
            Semester
          </label>
          <select
            value={selectedSemesterId}
            onChange={(e) => setSelectedSemesterId(e.target.value)}
            className="w-full text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg p-2.5 font-medium focus:ring-2 focus:ring-emerald-500"
          >
            {semesters
              .filter((s) => !selectedAcademicYearId || s.academicYearId === selectedAcademicYearId)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name || `Semester ${s.code}`} {s.isActive ? "(Aktif)" : ""}
                </option>
              ))}
          </select>
        </div>

        <div>
          <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 block mb-1">
            Kelas / Rombel Pengampuan {!isPrivilegedUser && "(Terkunci)"}
          </label>
          <select
            value={selectedClassId}
            onChange={(e) => {
              const nextId = e.target.value;
              if (!isPrivilegedUser && !classes.some((c) => c.id === nextId)) return;
              setSelectedClassId(nextId);
            }}
            disabled={!isPrivilegedUser && classes.length <= 1}
            className="w-full text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg p-2.5 font-medium focus:ring-2 focus:ring-emerald-500 disabled:opacity-80 disabled:cursor-not-allowed"
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                Kelas {c.name} (Wali Kelas: {c.homeroomTeacherName || "-"})
              </option>
            ))}
          </select>
        </div>
      </div>

      {classLoadError && (
        <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 rounded-2xl p-4 flex items-start justify-between gap-4 text-rose-700 dark:text-rose-300">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
            <div className="text-xs space-y-1">
              <p className="font-bold text-sm">Gagal Memuat Data Kelas Wali Kelas</p>
              <p>{classLoadError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Muat Ulang
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap border-b border-slate-200 dark:border-zinc-800 gap-2">
        <button
          onClick={() => setActiveTab("subjects")}
          className={`pb-3 px-4 text-xs font-bold border-b-2 transition-all flex items-center gap-2 ${
            activeTab === "subjects"
              ? "border-emerald-500 text-emerald-600 dark:text-emerald-400"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          <BookOpen className="w-4 h-4" /> Progress Nilai Mapel ({subjectCompleteness.length})
        </button>

        <button
          onClick={() => setActiveTab("notes")}
          className={`pb-3 px-4 text-xs font-bold border-b-2 transition-all flex items-center gap-2 ${
            activeTab === "notes"
              ? "border-emerald-500 text-emerald-600 dark:text-emerald-400"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          <MessageSquare className="w-4 h-4" /> Catatan Wali Kelas (
          {(Object.values(homeroomNotesMap) as ERaporHomeroomNote[]).filter((n) => n?.note?.trim()).length}/
          {students.length})
        </button>

        <button
          onClick={() => setActiveTab("validation")}
          className={`pb-3 px-4 text-xs font-bold border-b-2 transition-all flex items-center gap-2 ${
            activeTab === "validation"
              ? "border-emerald-500 text-emerald-600 dark:text-emerald-400"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          <ShieldCheck className="w-4 h-4" /> Verifikasi & Kunci Kelas
        </button>

        <button
          onClick={() => setActiveTab("print")}
          className={`pb-3 px-4 text-xs font-bold border-b-2 transition-all flex items-center gap-2 ${
            activeTab === "print"
              ? "border-emerald-500 text-emerald-600 dark:text-emerald-400"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          <Printer className="w-4 h-4" /> Cetak Rapor Santri ({students.length})
        </button>

        {pendingRequests.length > 0 && (
          <button
            onClick={() => setActiveTab("requests")}
            className={`pb-3 px-4 text-xs font-bold border-b-2 transition-all flex items-center gap-2 ${
              activeTab === "requests"
                ? "border-amber-500 text-amber-600 dark:text-amber-400"
                : "border-transparent text-slate-500 hover:text-slate-700"
            }`}
          >
            <AlertTriangle className="w-4 h-4 text-amber-500 animate-bounce" /> Request Edit ({pendingRequests.length})
          </button>
        )}
      </div>

      {/* Tab 1: Subject Progress */}
      {activeTab === "subjects" && (
        <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 shadow-sm overflow-hidden">
          {isLoading ? (
            <div className="p-12 text-center text-slate-500 flex flex-col items-center gap-2">
              <RefreshCw className="w-6 h-6 animate-spin text-emerald-500" />
              <p className="text-xs">Memuat status pengisian nilai per mata pelajaran...</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-zinc-800/80 border-b border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300">
                    <th className="p-3 w-10 text-center font-bold">No</th>
                    <th className="p-3 font-bold">Mata Pelajaran</th>
                    <th className="p-3 font-bold">Guru Pengampu</th>
                    <th className="p-3 text-center font-bold">Progress TP</th>
                    <th className="p-3 text-center font-bold">Progress UTS</th>
                    <th className="p-3 text-center font-bold">Progress SAS</th>
                    <th className="p-3 text-center font-bold">Kelengkapan</th>
                    <th className="p-3 text-center font-bold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                  {subjectCompleteness.map((subj, idx) => (
                    <tr key={subj.subjectId} className="hover:bg-slate-50/50 dark:hover:bg-zinc-800/40">
                      <td className="p-3 text-center text-slate-400">{idx + 1}</td>
                      <td className="p-3 font-bold text-slate-800 dark:text-zinc-100">{subj.subjectName}</td>
                      <td className="p-3 text-slate-600 dark:text-zinc-300">{subj.teacherName}</td>
                      <td className="p-3 text-center font-medium">
                        {subj.tpFilledCount} / {subj.tpTotalCount}
                      </td>
                      <td className="p-3 text-center font-medium">
                        {subj.utsFilledCount} / {subj.totalStudents}
                      </td>
                      <td className="p-3 text-center font-medium">
                        {subj.sasFilledCount} / {subj.totalStudents}
                      </td>
                      <td className="p-3 text-center">
                        <span className="font-bold text-slate-700 dark:text-zinc-300">
                          {subj.completedStudents} / {subj.totalStudents} Siswa
                        </span>
                      </td>
                      <td className="p-3 text-center">
                        {subj.isComplete ? (
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" /> Lengkap
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 inline-flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" /> Belum
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Catatan Wali Kelas */}
      {activeTab === "notes" && (
        <div className="space-y-4">
          {notesError && (
            <div className="p-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{notesError}</span>
            </div>
          )}

          {isClassLockedForNotes && (
            <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" />
              <span>
                Status kelas saat ini sudah <strong>{verification?.status}</strong>. Buka kunci di tab Verifikasi & Kunci Kelas terlebih dahulu jika ingin mengubah Catatan Wali Kelas.
              </span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-zinc-900 p-4 rounded-xl border border-slate-200 dark:border-zinc-800">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                type="text"
                value={searchStudent}
                onChange={(e) => setSearchStudent(e.target.value)}
                placeholder="Cari nama santri atau NIS..."
                className="w-full text-xs pl-9 pr-4 py-2 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
              />
            </div>

            <button
              onClick={handleSaveAllModifiedNotes}
              disabled={isSavingAllNotes || isClassLockedForNotes}
              className="px-4 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl transition-all flex items-center gap-2"
            >
              {isSavingAllNotes ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Simpan Semua Perubahan
            </button>
          </div>

          <div className="space-y-3">
            {filteredStudents.map((st, idx) => {
              const savedNote = st.id ? homeroomNotesMap[st.id] : undefined;
              const draftVal = st.id ? (noteDrafts[st.id] ?? "") : "";
              const isDirty = (savedNote?.note || "").trim() !== draftVal.trim();
              const isFilled = draftVal.trim().length > 0;

              return (
                <div
                  key={st.id}
                  className="bg-white dark:bg-zinc-900 p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 shadow-sm space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 text-[11px] font-bold flex items-center justify-center">
                        {idx + 1}
                      </span>
                      <div>
                        <h4 className="text-xs font-bold text-slate-800 dark:text-zinc-100">{st.name}</h4>
                        <p className="text-[10px] text-slate-400">NIS: {st.nis || "-"}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {isDirty ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                          Belum Disimpan
                        </span>
                      ) : savedNote?.note?.trim() ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                          Tersimpan
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400">
                          Kosong
                        </span>
                      )}

                      <button
                        onClick={() => handleSaveSingleNote(st)}
                        disabled={savingNoteStudentId === st.id || isClassLockedForNotes || (!isDirty && !isFilled)}
                        className="px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg transition-all flex items-center gap-1.5"
                      >
                        {savingNoteStudentId === st.id ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )}
                        Simpan
                      </button>
                    </div>
                  </div>

                  <textarea
                    rows={3}
                    value={draftVal}
                    disabled={isClassLockedForNotes}
                    onChange={(e) => {
                      if (!st.id) return;
                      const val = e.target.value;
                      setNoteDrafts((prev) => ({ ...prev, [st.id!]: val }));
                    }}
                    placeholder="Tuliskan catatan resmi Wali Kelas untuk dicetak pada Rapor Sekolah (kosongkan jika belum ada)..."
                    className="w-full text-xs p-3 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl focus:ring-2 focus:ring-emerald-500 disabled:opacity-70"
                  />

                  {savedNote?.updatedAt && (
                    <p className="text-[10px] text-slate-400">
                      Terakhir diperbarui oleh <strong className="text-slate-600 dark:text-zinc-300">{savedNote.updatedBy || "Wali Kelas"}</strong> pada{" "}
                      {new Date(savedNote.updatedAt).toLocaleString("id-ID")}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tab 2: Validation & Lock */}
      {activeTab === "validation" && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-slate-200 dark:border-zinc-800 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-500" /> Verifikasi & Penguncian Nilai Kelas
            </h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Sebelum mencetak rapor, Wali Kelas wajib memverifikasi bahwa seluruh mata pelajaran dan seluruh santri telah memiliki nilai TP, UTS, dan SAS secara 100% lengkap.
            </p>

            {uncompletedBreakdown.length > 0 && (
              <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-2">
                <h4 className="text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" /> Rincian Nilai Belum Lengkap:
                </h4>
                <ul className="list-disc list-inside text-xs text-amber-700 dark:text-amber-200 space-y-1">
                  {uncompletedBreakdown.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                onClick={handleCheckCompleteness}
                disabled={isVerifying || Boolean(classLoadError)}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 disabled:opacity-50 transition-all flex items-center gap-2"
              >
                <RefreshCw className={`w-4 h-4 ${isVerifying ? "animate-spin" : ""}`} /> Periksa Kelengkapan
              </button>

              <button
                onClick={() => handleLockClass("TERVERIFIKASI")}
                disabled={isVerifying || Boolean(classLoadError)}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white transition-all flex items-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" /> Sahkan & Verifikasi Kelas
              </button>

              <button
                onClick={() => handleLockClass("LOCKED")}
                disabled={isVerifying || Boolean(classLoadError)}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-all flex items-center gap-2"
              >
                <Lock className="w-4 h-4" /> Terbitkan & Kunci Rapor
              </button>

              {(verification?.status === "TERVERIFIKASI" || verification?.status === "LOCKED") && (
                <button
                  onClick={handleUnlockClass}
                  disabled={isVerifying}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-amber-600 hover:bg-amber-700 text-white transition-all flex items-center gap-2"
                >
                  <Unlock className="w-4 h-4" /> Buka Kunci (Kembali ke Draft)
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Print & PDF Report Cards */}
      {activeTab === "print" && (
        <div className="space-y-5">
          {/* Unified Preview-First Control Panel: Report Type -> Class -> Scope -> Preview -> Print / PDF */}
          <div className="bg-white dark:bg-zinc-900 p-5 rounded-2xl border border-slate-200 dark:border-zinc-800 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-zinc-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-2">
                  <Printer className="w-4 h-4 text-emerald-600" />
                  Pratinjau, Cetak Langsung & Unduh PDF Rapor
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                  Pilih jenis rapor, kelas, dan cakupan siswa, lalu buka <strong>Pratinjau Rapor</strong> sebelum mencetak langsung atau mengunduh PDF.
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-zinc-800 text-[11px] font-semibold text-slate-600 dark:text-zinc-300 self-start sm:self-center">
                {students.length} Santri Aktif di {selectedClassObj?.name || "Kelas"}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* 1. Jenis Rapor */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-zinc-400 block">
                  1. Jenis Rapor
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPrintReportType("UMUM")}
                    className={`px-3 py-2 text-xs font-bold rounded-xl border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      printReportType === "UMUM"
                        ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                        : "bg-slate-50 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100"
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                    Rapor Umum
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintReportType("PONDOK")}
                    className={`px-3 py-2 text-xs font-bold rounded-xl border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      printReportType === "PONDOK"
                        ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                        : "bg-slate-50 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100"
                    }`}
                  >
                    <Building2 className="w-3.5 h-3.5 shrink-0" />
                    Rapor Pondok
                  </button>
                </div>
              </div>

              {/* 2. Cakupan Siswa */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-zinc-400 block">
                  2. Cakupan Siswa
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPrintScope("ALL");
                      setSelectedPrintStudentId("");
                    }}
                    className={`px-3 py-2 text-xs font-bold rounded-xl border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      printScope === "ALL"
                        ? "bg-slate-900 text-white border-slate-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-xs"
                        : "bg-slate-50 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100"
                    }`}
                  >
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    Semua Siswa
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintScope("SINGLE")}
                    className={`px-3 py-2 text-xs font-bold rounded-xl border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      printScope === "SINGLE"
                        ? "bg-slate-900 text-white border-slate-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100 shadow-xs"
                        : "bg-slate-50 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100"
                    }`}
                  >
                    <User className="w-3.5 h-3.5 shrink-0" />
                    Satu Siswa
                  </button>
                </div>
              </div>

              {/* 3. Target Siswa / Info Jumlah */}
              <div className="space-y-1.5">
                <label
                  htmlFor="erapor-single-student-select"
                  className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-zinc-400 block"
                >
                  {printScope === "SINGLE" ? "3. Pilih Siswa" : "3. Ringkasan Cakupan"}
                </label>
                {printScope === "SINGLE" ? (
                  <select
                    id="erapor-single-student-select"
                    value={selectedPrintStudentId}
                    onChange={(e) => setSelectedPrintStudentId(e.target.value)}
                    disabled={students.length === 0}
                    className="w-full text-xs px-3 py-2 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-semibold text-slate-800 dark:text-zinc-100"
                  >
                    <option value="">-- Pilih satu santri --</option>
                    {students.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name} {st.nisn ? `(NISN: ${st.nisn})` : st.nis ? `(NIS: ${st.nis})` : ""}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                    <Users className="w-4 h-4 shrink-0" />
                    <span>
                      Semua Siswa ({students.length} santri kelas {selectedClassObj?.name || "-"})
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-zinc-800">
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                {printScope === "ALL"
                  ? `Menampilkan pratinjau seluruh ${students.length} santri kelas ${selectedClassObj?.name || "-"} sebelum Cetak Langsung atau Unduh PDF gabungan.`
                  : selectedPrintStudentId
                  ? "Siap menampilkan pratinjau satu santri sebelum Cetak Langsung atau Unduh PDF."
                  : "Pilih satu santri terlebih dahulu untuk mengaktifkan Pratinjau Rapor."}
              </p>

              <button
                type="button"
                onClick={() => handleOpenUnifiedPreview()}
                disabled={
                  isLoading ||
                  isPrintLoading ||
                  Boolean(classLoadError) ||
                  students.length === 0 ||
                  (printScope === "SINGLE" && !selectedPrintStudentId)
                }
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer shrink-0"
              >
                <Eye className="w-4 h-4" />
                Pratinjau Rapor
              </button>
            </div>
          </div>

          {/* Quick Individual Student Cards */}
          <div className="flex items-center justify-between gap-4 bg-white dark:bg-zinc-900 p-4 rounded-xl border border-slate-200 dark:border-zinc-800">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                type="text"
                value={searchStudent}
                onChange={(e) => setSearchStudent(e.target.value)}
                placeholder="Cari nama santri atau NIS..."
                className="w-full text-xs pl-9 pr-4 py-2 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
              />
            </div>
            <span className="text-xs text-slate-500 font-medium">
              Menampilkan {filteredStudents.length} dari {students.length} Santri
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredStudents.map((st) => {
              const hasNote = Boolean(st.id && homeroomNotesMap[st.id]?.note?.trim());
              return (
                <div
                  key={st.id}
                  className="bg-white dark:bg-zinc-900 p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 shadow-sm flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-sm shrink-0">
                        {st.name?.charAt(0) || "S"}
                      </div>
                      <div>
                        <h4 className="text-xs font-bold text-slate-800 dark:text-zinc-100">{st.name}</h4>
                        <p className="text-[10px] text-slate-400">NIS: {st.nis || "-"}</p>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                        hasNote
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                          : "bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400"
                      }`}
                    >
                      {hasNote ? "Catatan Ada" : "Catatan Kosong"}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleOpenPrintPreview(st, "UMUM")}
                      className="px-2.5 py-2 text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" /> Rapor Umum
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenPrintPreview(st, "PONDOK")}
                      className="px-2.5 py-2 text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Building2 className="w-3.5 h-3.5" /> Rapor Pondok
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tab 4: Pending Grade Requests */}
      {activeTab === "requests" && (
        <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 shadow-sm p-6 space-y-4">
          <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-500" /> Permintaan Perubahan Nilai dari Guru Mapel
          </h3>

          <div className="divide-y divide-slate-200 dark:divide-zinc-800">
            {pendingRequests.map((req) => (
              <div key={req.id} className="py-4 flex items-center justify-between gap-4 text-xs">
                <div>
                  <div className="font-bold text-slate-800 dark:text-zinc-100">
                    {req.teacherName} – <span className="text-emerald-600">{req.subjectName}</span>
                  </div>
                  <p className="text-slate-500 mt-1">Alasan: "{req.reason}"</p>
                  <p className="text-[10px] text-slate-400 mt-0.5">Dikirim: {req.requestedAt}</p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleProcessRequest(req.id!, "APPROVED")}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" /> Setujui
                  </button>
                  <button
                    onClick={() => handleProcessRequest(req.id!, "REJECTED")}
                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-lg flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" /> Tolak
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Unified Printable & PDF Report Preview Modal rendered in isolated print portal */}
      <ERaporPrintPreviewModal
        isOpen={isPreviewModalOpen}
        onClose={() => setIsPreviewModalOpen(false)}
        reportType={previewReportTypeSnapshot}
        scope={previewScopeSnapshot}
        className={selectedClassObj?.name || "Kelas"}
        academicYear={
          academicYears.find((y) => y.id === selectedAcademicYearId)?.year ||
          academicYears.find((y) => y.id === selectedAcademicYearId)?.name ||
          "2025/2026"
        }
        semester={normalizeSemesterLabel(
          semesters.find((s) => s.id === selectedSemesterId)
        )}
        reports={previewReports}
        loadFailures={previewLoadFailures}
        isLoading={isPrintLoading}
        loadProgress={previewLoadProgress}
        onNotify={(msg, type) => toast(msg, type)}
      />
    </div>
  );
}
