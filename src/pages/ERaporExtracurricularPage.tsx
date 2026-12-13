import React, { useState, useEffect, useMemo } from "react";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { academicYearService } from "../services/academicYearService";
import { semesterService } from "../services/semester.service";
import { classService } from "../services/classService";
import { studentService } from "../services/studentService";
import { userService } from "../services/user.service";
import { eRaporService } from "../services/eRapor.service";
import { auth } from "../firebase/config";
import {
  extracurricularService,
  formatExtracurricularUiError,
  isUserAssignedToExtracurricular
} from "../services/extracurricular.service";
import { resolveTeacherIdentityProfile } from "../services/homeroom.service";
import {
  canEditExtracurricularParticipantRow,
  isUserHomeroomScopedForExtracurricular,
  isWakasisManagerRole,
  resolveExtracurricularPageAccess
} from "../utils/raporAccess";
import { isStudentActive } from "../utils/studentHelper";
import {
  isLegacyExtracurricularAssessment,
  isValidExtracurricularLetterGrade,
  validateExtracurricularLetterGrade
} from "../utils/extracurricularHelper";
import {
  AcademicYear,
  Semester,
  Class,
  Student,
  UserSystem
} from "../types";
import {
  ERaporExtracurricular,
  ERaporExtracurricularAssessment,
  ERaporExtracurricularValidationStatus,
  ERaporSettingsConfig
} from "../types/eRapor.types";
import {
  Award,
  Plus,
  Edit2,
  Trash2,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Search,
  Save,
  Send,
  ShieldCheck,
  ShieldAlert,
  UserPlus,
  RefreshCw,
  X,
  Check,
  RotateCcw,
  Users,
  Info
} from "lucide-react";

const VALIDATION_BADGES: Record<
  ERaporExtracurricularValidationStatus,
  { label: string; className: string }
> = {
  DRAFT: {
    label: "Draft",
    className:
      "bg-slate-100 text-slate-700 border-slate-300 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700"
  },
  MENUNGGU_VALIDASI: {
    label: "Menunggu Validasi Wakasis",
    className:
      "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
  },
  TERVALIDASI: {
    label: "Tervalidasi (Siap Rapor)",
    className:
      "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
  },
  PERLU_REVISI: {
    label: "Perlu Revisi",
    className:
      "bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800"
  }
};

export default function ERaporExtracurricularPage() {
  const { user, activeRole } = useAuth();
  const { toast } = useToast();

  const isWakasisOrAdmin = useMemo(
    () => isWakasisManagerRole(user, activeRole),
    [user, activeRole]
  );

  const [resolvedCanonicalTid, setResolvedCanonicalTid] = useState<string | null>(null);
  const [extraCandidateTeacherIds, setExtraCandidateTeacherIds] = useState<string[]>([]);
  const [isResolvingTeacherIdentity, setIsResolvingTeacherIdentity] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    if (!user || isWakasisOrAdmin) {
      setResolvedCanonicalTid(null);
      setExtraCandidateTeacherIds([]);
      setIsResolvingTeacherIdentity(false);
      return;
    }
    setIsResolvingTeacherIdentity(true);
    resolveTeacherIdentityProfile(user)
      .then((profile) => {
        if (active) {
          setResolvedCanonicalTid(profile.canonicalTeacherId);
          setExtraCandidateTeacherIds(profile.extraCandidateIds);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) {
          setIsResolvingTeacherIdentity(false);
        }
      });
    return () => {
      active = false;
    };
  }, [user, isWakasisOrAdmin]);

  // Master data
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [classes, setClasses] = useState<Class[]>([]);
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [allUsers, setAllUsers] = useState<UserSystem[]>([]);
  const [extracurriculars, setExtracurriculars] = useState<ERaporExtracurricular[]>([]);
  const [settings, setSettings] = useState<ERaporSettingsConfig | null>(null);

  // Selected period & activity
  const [selectedAcademicYearId, setSelectedAcademicYearId] = useState<string>("");
  const [selectedSemesterId, setSelectedSemesterId] = useState<string>("");
  const [selectedEkskulId, setSelectedEkskulId] = useState<string>("");
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>("");

  // Active tab
  const [activeTab, setActiveTab] = useState<"INPUT" | "VALIDASI" | "MASTER">("INPUT");

  // Data for INPUT tab
  const [participants, setParticipants] = useState<ERaporExtracurricularAssessment[]>([]);
  const [periodAssessments, setPeriodAssessments] = useState<ERaporExtracurricularAssessment[]>([]);
  const [isLoadingMaster, setIsLoadingMaster] = useState<boolean>(true);
  const [isLoadingData, setIsLoadingData] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Add student modal state
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [studentSearchQuery, setStudentSearchQuery] = useState<string>("");
  const [addClassFilter, setAddClassFilter] = useState<string>("");

  // Master Ekskul modal state (Wakasis/Admin)
  const [showMasterModal, setShowMasterModal] = useState<boolean>(false);
  const [editingMaster, setEditingMaster] = useState<Partial<ERaporExtracurricular>>({
    name: "",
    category: "Umum",
    description: "",
    penanggungJawabUid: "",
    penanggungJawabId: "",
    penanggungJawabName: "",
    active: true
  });

  // Validation modal state (for revision note)
  const [revisionTarget, setRevisionTarget] = useState<ERaporExtracurricularAssessment | null>(null);
  const [revisionNote, setRevisionNote] = useState<string>("");
  const [validationFilterStatus, setValidationFilterStatus] = useState<string>("ALL");
  const [validationFilterEkskul, setValidationFilterEkskul] = useState<string>("ALL");

  // Load initial masters
  const loadMasters = async () => {
    if (!user || !auth?.currentUser) return;
    setIsLoadingMaster(true);
    setLoadError(null);
    try {
      const [years, sems, classList, studentList, ekskulList, cfg] = await Promise.all([
        academicYearService.getAcademicYears(),
        semesterService.getSemesters(),
        classService.getClasses(),
        studentService.getStudents(),
        extracurricularService.getExtracurriculars(),
        eRaporService.getSettings()
      ]);

      setAcademicYears(years);
      setSemesters(sems);
      const activeClasses = classList.filter((c) => !c.isDeleted && (c.status === "Aktif" || !c.status));
      setClasses(activeClasses);
      setAllStudents(studentList.filter((s) => isStudentActive(s)));
      setExtracurriculars(ekskulList);
      setSettings(cfg);

      if (isWakasisOrAdmin) {
        const usersList = await userService.getUsers().catch(() => []);
        setAllUsers(usersList.filter((u) => !u.isDeleted && u.status === "Aktif"));
      }

      const activeYr = years.find((y) => y.isActive) || years[0];
      const activeSem = sems.find((s) => s.isActive) || sems[0];
      if (activeYr?.id && !selectedAcademicYearId) setSelectedAcademicYearId(activeYr.id);
      if (activeSem?.id && !selectedSemesterId) setSelectedSemesterId(activeSem.id);
    } catch (error: any) {
      console.error("Failed loading extracurricular masters:", error);
      setLoadError(
        formatExtracurricularUiError(error, "Gagal memuat data master ekstrakurikuler.")
      );
    } finally {
      setIsLoadingMaster(false);
    }
  };

  useEffect(() => {
    loadMasters();
  }, [user?.uid, isWakasisOrAdmin]);

  const selectedAcademicYearObj = useMemo(
    () => academicYears.find((y) => y.id === selectedAcademicYearId) || null,
    [academicYears, selectedAcademicYearId]
  );

  const ekskulAccess = useMemo(
    () =>
      resolveExtracurricularPageAccess({
        user,
        activeRole,
        allClasses: classes,
        targetAcademicYear: selectedAcademicYearObj,
        canonicalTeacherId: resolvedCanonicalTid,
        extraCandidateIds: extraCandidateTeacherIds,
        extracurriculars
      }),
    [
      user,
      activeRole,
      classes,
      selectedAcademicYearObj,
      resolvedCanonicalTid,
      extraCandidateTeacherIds,
      extracurriculars
    ]
  );

  const {
    isHomeroomTeacher,
    homeroomClasses,
    homeroomClassIds,
    manageableExtracurriculars
  } = ekskulAccess;

  useEffect(() => {
    if (manageableExtracurriculars.length > 0) {
      if (!manageableExtracurriculars.some((e) => e.id === selectedEkskulId)) {
        setSelectedEkskulId(manageableExtracurriculars[0].id || "");
      }
    } else {
      setSelectedEkskulId("");
    }
  }, [manageableExtracurriculars, selectedEkskulId]);

  const selectedEkskul = useMemo(
    () => extracurriculars.find((e) => e.id === selectedEkskulId) || null,
    [extracurriculars, selectedEkskulId]
  );

  const isPjOfSelectedActivity = useMemo(
    () => Boolean(selectedEkskul && isUserAssignedToExtracurricular(selectedEkskul, user)),
    [selectedEkskul, user]
  );

  const isHomeroomOnlyForSelectedActivity = useMemo(
    () =>
      isUserHomeroomScopedForExtracurricular({
        isWakasisOrAdmin,
        ekskul: selectedEkskul,
        user,
        homeroomClassIds
      }),
    [isWakasisOrAdmin, selectedEkskul, user, homeroomClassIds]
  );

  const visibleClassesForFilter = useMemo(
    () => (isHomeroomOnlyForSelectedActivity ? homeroomClasses : classes),
    [isHomeroomOnlyForSelectedActivity, homeroomClasses, classes]
  );

  useEffect(() => {
    if (!isHomeroomOnlyForSelectedActivity) return;
    if (homeroomClasses.length === 1) {
      const onlyClsId = homeroomClasses[0].id || homeroomClasses[0].classId || "";
      if (onlyClsId && selectedClassFilter !== onlyClsId) {
        setSelectedClassFilter(onlyClsId);
      }
    } else if (selectedClassFilter && !homeroomClassIds.has(selectedClassFilter)) {
      setSelectedClassFilter("");
    }
  }, [isHomeroomOnlyForSelectedActivity, homeroomClasses, homeroomClassIds, selectedClassFilter]);

  // Load participants & period monitoring whenever filters change
  const loadPeriodData = async () => {
    if (!user || !auth?.currentUser) return;
    if (!selectedAcademicYearId || !selectedSemesterId) return;
    if (!isWakasisOrAdmin && isResolvingTeacherIdentity) return;
    // Wait for selectedEkskulId auto-selection to settle before fetching
    if (manageableExtracurriculars.length > 0 && !selectedEkskulId) return;

    const authorizedSelectedEkskul = manageableExtracurriculars.find(
      (e) => e.id === selectedEkskulId
    );

    setIsLoadingData(true);
    setLoadError(null);
    try {
      if (selectedEkskulId && authorizedSelectedEkskul) {
        let list: ERaporExtracurricularAssessment[];
        if (isHomeroomOnlyForSelectedActivity) {
          const targetClassIds =
            selectedClassFilter && homeroomClassIds.has(selectedClassFilter)
              ? [selectedClassFilter]
              : Array.from(homeroomClassIds);
          list = await extracurricularService.getAssessmentsByActivityAndClasses(
            selectedAcademicYearId,
            selectedSemesterId,
            selectedEkskulId,
            targetClassIds
          );
        } else {
          list = await extracurricularService.getAssessmentsByActivity(
            selectedAcademicYearId,
            selectedSemesterId,
            selectedEkskulId,
            selectedClassFilter || undefined
          );
        }
        setParticipants(list);
      } else {
        setParticipants([]);
      }

      if (isWakasisOrAdmin) {
        const allPeriod = await extracurricularService.getAssessmentsByPeriod(
          selectedAcademicYearId,
          selectedSemesterId
        );
        setPeriodAssessments(allPeriod);
      }
    } catch (error: any) {
      console.error("Error loading extracurricular assessments:", error);
      const msg = formatExtracurricularUiError(
        error,
        "Gagal memuat data peserta ekstrakurikuler."
      );
      setLoadError(msg);
      toast(msg, "error");
    } finally {
      setIsLoadingData(false);
    }
  };

  useEffect(() => {
    loadPeriodData();
  }, [
    user?.uid,
    selectedAcademicYearId,
    selectedSemesterId,
    selectedEkskulId,
    selectedClassFilter,
    isWakasisOrAdmin,
    isResolvingTeacherIdentity,
    isHomeroomOnlyForSelectedActivity,
    homeroomClasses.length,
    manageableExtracurriculars.length
  ]);

  const isPeriodOpen = settings?.isOpen !== false;
  const canEditSelectedActivity = useMemo(() => {
    if (!selectedEkskul) return false;
    if (isWakasisOrAdmin) return true;
    return isPeriodOpen && (isPjOfSelectedActivity || isHomeroomTeacher);
  }, [selectedEkskul, isWakasisOrAdmin, isPeriodOpen, isPjOfSelectedActivity, isHomeroomTeacher]);

  // Candidate students for adding into current extracurricular (not already in participants list)
  const availableStudentsToAdd = useMemo(() => {
    const existingIds = new Set(participants.map((p) => p.studentId));
    return allStudents.filter((s) => {
      if (!s.id || existingIds.has(s.id)) return false;
      if (isHomeroomOnlyForSelectedActivity && !homeroomClassIds.has(s.classId || "")) {
        return false;
      }
      if (addClassFilter && s.classId !== addClassFilter) return false;
      if (studentSearchQuery.trim()) {
        const q = studentSearchQuery.toLowerCase();
        return (
          (s.name || "").toLowerCase().includes(q) ||
          (s.nis || "").toLowerCase().includes(q) ||
          (s.className || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allStudents, participants, isHomeroomOnlyForSelectedActivity, homeroomClassIds, addClassFilter, studentSearchQuery]);

  const handleAddParticipant = async (student: Student) => {
    if (!selectedEkskul || !selectedAcademicYearId || !selectedSemesterId || !student.id) return;
    if (!canEditSelectedActivity) {
      toast("Periode pengisian ditutup atau Anda tidak ditugaskan pada ekskul ini.", "error");
      return;
    }
    if (isHomeroomOnlyForSelectedActivity && !homeroomClassIds.has(student.classId || "")) {
      toast("Wali Kelas hanya dapat menambahkan santri dari kelas tanggung jawabnya.", "error");
      return;
    }
    const cls = classes.find((c) => c.id === student.classId);
    try {
      const saved = await extracurricularService.saveParticipatingAssessment(
        {
          academicYearId: selectedAcademicYearId,
          semesterId: selectedSemesterId,
          classId: student.classId || "",
          className: cls?.name || student.className || "",
          extracurricularId: selectedEkskul.id!,
          extracurricularName: selectedEkskul.name,
          pembinaId:
            selectedEkskul.penanggungJawabId ||
            selectedEkskul.pembinaId ||
            (isHomeroomOnlyForSelectedActivity ? "" : user?.uid || ""),
          pembinaName:
            selectedEkskul.penanggungJawabName ||
            selectedEkskul.pembinaName ||
            (isHomeroomOnlyForSelectedActivity ? "" : user?.name || ""),
          penanggungJawabUid:
            selectedEkskul.penanggungJawabUid ||
            (isHomeroomOnlyForSelectedActivity ? "" : user?.uid || ""),
          preserveOwnerFields: isHomeroomOnlyForSelectedActivity,
          studentId: student.id,
          studentName: student.name,
          studentNis: student.nis || "",
          grade: "",
          allowEmptyGrade: true,
          participationStatus: "Aktif",
          progress: "",
          notes: "",
          validationStatus: "DRAFT"
        },
        user?.uid || "",
        user?.name || (isHomeroomOnlyForSelectedActivity ? "Wali Kelas" : "Penanggung Jawab")
      );
      setParticipants((prev) =>
        [...prev, saved].sort((a, b) => (a.studentName || "").localeCompare(b.studentName || ""))
      );
      toast(`${student.name} ditambahkan ke ${selectedEkskul.name}. Silakan input nilai huruf.`, "success");
    } catch (error: any) {
      toast(formatExtracurricularUiError(error, "Gagal menambahkan peserta."), "error");
    }
  };

  const handleUpdateParticipantField = (
    studentId: string,
    field: "grade" | "participationStatus" | "progress" | "notes",
    value: string
  ) => {
    setParticipants((prev) =>
      prev.map((p) => (p.studentId === studentId ? { ...p, [field]: value } : p))
    );
  };

  const handleSaveParticipantRow = async (
    row: ERaporExtracurricularAssessment,
    targetValidationStatus: ERaporExtracurricularValidationStatus
  ) => {
    if (!selectedEkskul) return;
    if (
      !canEditExtracurricularParticipantRow({
        isWakasisOrAdmin,
        isPeriodOpen,
        isPjOfActivity: isPjOfSelectedActivity,
        homeroomClassIds,
        row
      })
    ) {
      toast("Anda tidak memiliki hak untuk mengubah data peserta kelas ini atau data sudah divalidasi Wakasis.", "error");
      return;
    }

    const gradeCheck = validateExtracurricularLetterGrade(row.grade, { allowEmpty: false });
    if (!gradeCheck.valid) {
      toast(gradeCheck.error || "Nilai huruf wajib diisi dengan format yang valid.", "error");
      return;
    }

    setIsSaving(true);
    try {
      const saved = await extracurricularService.saveParticipatingAssessment(
        {
          academicYearId: row.academicYearId,
          semesterId: row.semesterId,
          classId: row.classId,
          className: row.className,
          extracurricularId: row.extracurricularId,
          extracurricularName: row.extracurricularName,
          pembinaId:
            row.pembinaId ||
            selectedEkskul.penanggungJawabId ||
            selectedEkskul.pembinaId ||
            (isHomeroomOnlyForSelectedActivity ? "" : user?.uid || ""),
          pembinaName:
            row.pembinaName ||
            selectedEkskul.penanggungJawabName ||
            selectedEkskul.pembinaName ||
            (isHomeroomOnlyForSelectedActivity ? "" : user?.name || ""),
          penanggungJawabUid:
            selectedEkskul.penanggungJawabUid ||
            row.penanggungJawabUid ||
            (isHomeroomOnlyForSelectedActivity ? "" : user?.uid || ""),
          preserveOwnerFields: isHomeroomOnlyForSelectedActivity,
          studentId: row.studentId,
          studentName: row.studentName,
          studentNis: row.studentNis,
          grade: gradeCheck.normalized,
          participationStatus: row.participationStatus,
          progress: row.progress,
          notes: row.notes,
          validationStatus: targetValidationStatus
        },
        user?.uid || "",
        user?.name || (isHomeroomOnlyForSelectedActivity ? "Wali Kelas" : "Penanggung Jawab")
      );
      setParticipants((prev) => prev.map((p) => (p.studentId === row.studentId ? saved : p)));
      toast(
        targetValidationStatus === "MENUNGGU_VALIDASI"
          ? `Nilai huruf (${gradeCheck.normalized}) ${row.studentName} dikirim ke Wakasis untuk validasi.`
          : `Draft nilai huruf (${gradeCheck.normalized}) ${row.studentName} berhasil disimpan.`,
        "success"
      );
      if (isWakasisOrAdmin) {
        const allPeriod = await extracurricularService.getAssessmentsByPeriod(
          selectedAcademicYearId,
          selectedSemesterId
        );
        setPeriodAssessments(allPeriod);
      }
    } catch (error: any) {
      toast(formatExtracurricularUiError(error, "Gagal menyimpan penilaian ekstrakurikuler."), "error");
    } finally {
      setIsSaving(false);
    }
  };

  const handleBatchSubmitForValidation = async () => {
    if (!selectedEkskul) return;

    const editableRows = participants.filter((p) =>
      canEditExtracurricularParticipantRow({
        isWakasisOrAdmin,
        isPeriodOpen,
        isPjOfActivity: isPjOfSelectedActivity,
        homeroomClassIds,
        row: p
      })
    );

    const invalidNonEmpty = editableRows.find((p) => {
      const trimmed = typeof p.grade === "string" ? p.grade.trim() : "";
      return trimmed.length > 0 && !isValidExtracurricularLetterGrade(trimmed);
    });
    if (invalidNonEmpty) {
      const check = validateExtracurricularLetterGrade(invalidNonEmpty.grade);
      toast(`${invalidNonEmpty.studentName}: ${check.error}`, "error");
      return;
    }

    const submittable = editableRows.filter((p) => isValidExtracurricularLetterGrade(p.grade));
    if (submittable.length === 0) {
      toast("Tidak ada peserta berstatus Draft/Revisi dengan nilai huruf terisi untuk diajukan.", "warning");
      return;
    }
    setIsSaving(true);
    try {
      await extracurricularService.saveBatchParticipatingAssessments(
        submittable.map((p) => ({
          academicYearId: p.academicYearId,
          semesterId: p.semesterId,
          classId: p.classId,
          className: p.className,
          extracurricularId: p.extracurricularId,
          extracurricularName: p.extracurricularName,
          pembinaId:
            p.pembinaId ||
            selectedEkskul.penanggungJawabId ||
            selectedEkskul.pembinaId ||
            (isHomeroomOnlyForSelectedActivity ? "" : user?.uid || ""),
          pembinaName:
            p.pembinaName ||
            selectedEkskul.penanggungJawabName ||
            selectedEkskul.pembinaName ||
            (isHomeroomOnlyForSelectedActivity ? "" : user?.name || ""),
          penanggungJawabUid:
            selectedEkskul.penanggungJawabUid ||
            p.penanggungJawabUid ||
            (isHomeroomOnlyForSelectedActivity ? "" : user?.uid || ""),
          preserveOwnerFields: isHomeroomOnlyForSelectedActivity,
          studentId: p.studentId,
          studentName: p.studentName,
          studentNis: p.studentNis,
          grade: p.grade!.trim(),
          participationStatus: p.participationStatus,
          progress: p.progress,
          notes: p.notes,
          validationStatus: "MENUNGGU_VALIDASI"
        })),
        user?.uid || "",
        user?.name || (isHomeroomOnlyForSelectedActivity ? "Wali Kelas" : "Penanggung Jawab")
      );
      toast(`${submittable.length} data peserta berhasil diajukan ke Wakasis untuk validasi.`, "success");
      await loadPeriodData();
    } catch (error: any) {
      toast(formatExtracurricularUiError(error, "Gagal mengajukan validasi massal."), "error");
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemoveParticipant = async (row: ERaporExtracurricularAssessment) => {
    if (!row.id) return;
    if (
      !canEditExtracurricularParticipantRow({
        isWakasisOrAdmin,
        isPeriodOpen,
        isPjOfActivity: isPjOfSelectedActivity,
        homeroomClassIds,
        row
      })
    ) {
      toast("Data yang sudah divalidasi atau di luar kelas tanggung jawab Anda tidak dapat dihapus.", "error");
      return;
    }
    try {
      await extracurricularService.removeParticipatingAssessment(row.id);
      setParticipants((prev) => prev.filter((p) => p.id !== row.id));
      toast(`${row.studentName} dihapus dari peserta ekskul.`, "info");
    } catch (error: any) {
      toast(formatExtracurricularUiError(error, "Gagal menghapus peserta."), "error");
    }
  };

  // Master Ekskul Save (Wakasis/Admin)
  const handleSaveMaster = async () => {
    if (!isWakasisOrAdmin) return;
    setIsSaving(true);
    try {
      await extracurricularService.saveExtracurricular(
        editingMaster,
        user?.name || "Wakasis",
        user?.uid || ""
      );
      toast("Data kegiatan ekstrakurikuler berhasil disimpan.", "success");
      setShowMasterModal(false);
      await loadMasters();
    } catch (error: any) {
      toast(formatExtracurricularUiError(error, "Gagal menyimpan master ekstrakurikuler."), "error");
    } finally {
      setIsSaving(false);
    }
  };

  // Wakasis validation actions
  const handleValidateSingle = async (
    item: ERaporExtracurricularAssessment,
    targetStatus: "TERVALIDASI" | "PERLU_REVISI",
    notes: string = ""
  ) => {
    if (!item.id || !isWakasisOrAdmin) return;
    setIsSaving(true);
    try {
      await extracurricularService.validateExtracurricularAssessment(
        item.id,
        targetStatus,
        user?.uid || "",
        user?.name || "Wakasis",
        notes
      );
      toast(
        targetStatus === "TERVALIDASI"
          ? `${item.studentName} (${item.extracurricularName}) divalidasi siap Rapor Sekolah.`
          : `${item.studentName} dikembalikan untuk revisi.`,
        "success"
      );
      setRevisionTarget(null);
      setRevisionNote("");
      await loadPeriodData();
    } catch (error: any) {
      toast(formatExtracurricularUiError(error, "Gagal memproses validasi."), "error");
    } finally {
      setIsSaving(false);
    }
  };

  const handleApproveAllWaiting = async () => {
    if (!isWakasisOrAdmin) return;
    const waiting = filteredValidationRows.filter(
      (r) =>
        (r.validationStatus === "MENUNGGU_VALIDASI" || r.validationStatus === "DRAFT") &&
        isValidExtracurricularLetterGrade(r.grade) &&
        r.id
    );
    if (waiting.length === 0) {
      toast("Tidak ada data menunggu validasi dengan nilai huruf valid yang siap disetujui.", "warning");
      return;
    }
    setIsSaving(true);
    try {
      await extracurricularService.batchValidateExtracurricularAssessments(
        waiting.map((w) => w.id!),
        "TERVALIDASI",
        user?.uid || "",
        user?.name || "Wakasis",
        "Divalidasi oleh Wakasis"
      );
      toast(`${waiting.length} penilaian ekstrakurikuler berhasil divalidasi.`, "success");
      await loadPeriodData();
    } catch (error: any) {
      toast(formatExtracurricularUiError(error, "Gagal memvalidasi massal."), "error");
    } finally {
      setIsSaving(false);
    }
  };

  const filteredValidationRows = useMemo(() => {
    return periodAssessments
      .filter((r) => {
        if (validationFilterEkskul !== "ALL" && r.extracurricularId !== validationFilterEkskul) return false;
        const st = r.validationStatus || "DRAFT";
        if (validationFilterStatus !== "ALL" && st !== validationFilterStatus) return false;
        return true;
      })
      .sort((a, b) => (a.extracurricularName || "").localeCompare(b.extracurricularName || ""));
  }, [periodAssessments, validationFilterEkskul, validationFilterStatus]);

  const validationStats = useMemo(() => {
    const counts = {
      total: periodAssessments.length,
      waiting: 0,
      validated: 0,
      revisi: 0,
      draft: 0
    };
    periodAssessments.forEach((p) => {
      const st = p.validationStatus || "DRAFT";
      if (st === "TERVALIDASI") counts.validated++;
      else if (st === "MENUNGGU_VALIDASI") counts.waiting++;
      else if (st === "PERLU_REVISI") counts.revisi++;
      else counts.draft++;
    });
    return counts;
  }, [periodAssessments]);

  if (!isLoadingMaster && (isWakasisOrAdmin || !isResolvingTeacherIdentity) && !isWakasisOrAdmin && !isHomeroomTeacher && manageableExtracurriculars.length === 0 && !loadError) {
    return (
      <div className="min-h-[65vh] flex items-center justify-center p-4">
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl max-w-lg w-full p-8 text-center shadow-lg space-y-4">
          <div className="w-16 h-16 bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 rounded-2xl flex items-center justify-center mx-auto border border-amber-200 dark:border-amber-900">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-slate-800 dark:text-zinc-100">
            Belum Ada Penugasan Ekstrakurikuler
          </h2>
          <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
            Anda belum ditugaskan sebagai Penanggung Jawab Ekstrakurikuler oleh Wakasis maupun tercatat sebagai Wali Kelas aktif. Hanya Penanggung Jawab yang ditugaskan, Wali Kelas untuk kelas tanggung jawabnya, atau Wakasis/Admin yang dapat mengelola kegiatan ekstrakurikuler.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto pb-24">
      {/* Header */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-slate-200 dark:border-zinc-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 rounded-xl">
            <Award className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-800 dark:text-zinc-100">
              Ekstrakurikuler & Validasi Wakasis
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Input peserta ekstrakurikuler (hanya santri yang mengikuti) dan validasi resmi untuk Rapor Sekolah.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
              isPeriodOpen
                ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800"
                : "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-800"
            }`}
          >
            {isPeriodOpen ? "Periode Input Aktif" : "Periode Input Ditutup"}
          </span>
          <button
            onClick={loadPeriodData}
            className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingData ? "animate-spin" : ""}`} /> Muat Ulang
          </button>
        </div>
      </div>

      {/* Explicit Error Banner */}
      {loadError && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Terjadi Kesalahan Akses / Pengambilan Data</p>
            <p className="mt-0.5">{loadError}</p>
          </div>
        </div>
      )}

      {/* Period Filters */}
      <div className="bg-white dark:bg-zinc-900 rounded-xl p-4 border border-slate-200 dark:border-zinc-800 shadow-sm grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
        <div>
          <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
            Tahun Ajaran
          </label>
          <select
            value={selectedAcademicYearId}
            onChange={(e) => setSelectedAcademicYearId(e.target.value)}
            className="w-full text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg p-2.5 font-medium"
          >
            {academicYears.map((y) => (
              <option key={y.id} value={y.id}>
                {y.year} {y.isActive ? "(Aktif)" : ""}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
            Semester
          </label>
          <select
            value={selectedSemesterId}
            onChange={(e) => setSelectedSemesterId(e.target.value)}
            className="w-full text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg p-2.5 font-medium"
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

        {activeTab === "INPUT" && (
          <>
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                Kegiatan Ekstrakurikuler
              </label>
              <select
                value={selectedEkskulId}
                onChange={(e) => setSelectedEkskulId(e.target.value)}
                className="w-full text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg p-2.5 font-medium"
              >
                {manageableExtracurriculars.length === 0 ? (
                  <option value="">Belum ada ekskul aktif</option>
                ) : (
                  manageableExtracurriculars.map((ek) => (
                    <option key={ek.id} value={ek.id}>
                      {ek.name} ({ek.penanggungJawabName || ek.pembinaName || "Belum ada PJ"})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                Filter Kelas Peserta
              </label>
              <select
                value={selectedClassFilter}
                onChange={(e) => setSelectedClassFilter(e.target.value)}
                className="w-full text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg p-2.5 font-medium"
              >
                {(!isHomeroomOnlyForSelectedActivity || homeroomClasses.length > 1) && (
                  <option value="">
                    {isHomeroomOnlyForSelectedActivity
                      ? "Semua Kelas Tanggung Jawab"
                      : "Semua Kelas (VII - IX)"}
                  </option>
                )}
                {visibleClassesForFilter.map((c) => (
                  <option key={c.id} value={c.id}>
                    Kelas {c.name}{isHomeroomOnlyForSelectedActivity ? " (Wali Kelas)" : ""}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
      </div>

      {/* Tabs */}
      <div className="flex border-b border-slate-200 dark:border-zinc-800 gap-2 overflow-x-auto">
        <button
          onClick={() => setActiveTab("INPUT")}
          className={`pb-3 px-4 text-xs font-bold border-b-2 transition-all flex items-center gap-2 shrink-0 ${
            activeTab === "INPUT"
              ? "border-indigo-500 text-indigo-600 dark:text-indigo-400"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          <Users className="w-4 h-4" /> Input Peserta & Nilai ({participants.length})
        </button>

        {isWakasisOrAdmin && (
          <>
            <button
              onClick={() => setActiveTab("VALIDASI")}
              className={`pb-3 px-4 text-xs font-bold border-b-2 transition-all flex items-center gap-2 shrink-0 ${
                activeTab === "VALIDASI"
                  ? "border-emerald-500 text-emerald-600 dark:text-emerald-400"
                  : "border-transparent text-slate-500 hover:text-slate-700"
              }`}
            >
              <ShieldCheck className="w-4 h-4" /> Validasi & Monitoring Wakasis
              {validationStats.waiting > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-amber-100 text-amber-800 font-bold">
                  {validationStats.waiting}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveTab("MASTER")}
              className={`pb-3 px-4 text-xs font-bold border-b-2 transition-all flex items-center gap-2 shrink-0 ${
                activeTab === "MASTER"
                  ? "border-blue-500 text-blue-600 dark:text-blue-400"
                  : "border-transparent text-slate-500 hover:text-slate-700"
              }`}
            >
              <Award className="w-4 h-4" /> Master Ekskul & Penanggung Jawab ({extracurriculars.length})
            </button>
          </>
        )}
      </div>

      {/* TAB 1: INPUT PESERTA & NILAI HURUF */}
      {activeTab === "INPUT" && (
        <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 shadow-sm p-5 space-y-4">
          {isHomeroomOnlyForSelectedActivity && (
            <div className="p-3.5 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 text-indigo-900 dark:text-indigo-200 text-xs flex items-start gap-2.5">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-indigo-600 dark:text-indigo-400" />
              <div>
                <span className="font-bold">
                  Mode Input Wali Kelas ({homeroomClasses.map((c) => `Kelas ${c.name}`).join(", ")})
                </span>
                <p className="mt-0.5 text-indigo-700 dark:text-indigo-300">
                  Anda dapat menambah peserta dan menginput atau memperbaiki nilai huruf ekstrakurikuler khusus untuk santri di kelas tanggung jawab Anda. Data santri kelas lain tetap terisolasi.
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-800 dark:text-zinc-100">
                Daftar Santri Peserta: {selectedEkskul?.name || "-"}
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Hanya tambahkan santri yang benar-benar mengikuti kegiatan ini. Satu santri dapat mengikuti lebih dari satu ekstrakurikuler. Pengampu menginput nilai berupa huruf (misal: A, B, C). Data baru tampil pada Rapor Sekolah setelah berstatus <strong>Tervalidasi</strong> oleh Wakasis.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!canEditSelectedActivity || !selectedEkskul}
                onClick={() => {
                  setStudentSearchQuery("");
                  setAddClassFilter(
                    isHomeroomOnlyForSelectedActivity && homeroomClasses.length === 1
                      ? homeroomClasses[0].id || ""
                      : selectedClassFilter
                  );
                  setShowAddModal(true);
                }}
                className="px-3.5 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white flex items-center gap-1.5"
              >
                <UserPlus className="w-4 h-4" /> Tambah Santri Peserta
              </button>

              {participants.length > 0 && (
                <button
                  type="button"
                  disabled={!canEditSelectedActivity || isSaving}
                  onClick={handleBatchSubmitForValidation}
                  className="px-3.5 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white flex items-center gap-1.5"
                >
                  <Send className="w-4 h-4" /> Ajukan Semua untuk Validasi
                </button>
              )}
            </div>
          </div>

          {isLoadingData ? (
            <div className="p-10 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
              <RefreshCw className="w-5 h-5 animate-spin text-indigo-500" />
              Memuat daftar peserta...
            </div>
          ) : participants.length === 0 ? (
            <div className="p-10 text-center border border-dashed border-slate-300 dark:border-zinc-700 rounded-xl space-y-2">
              <p className="text-xs font-semibold text-slate-600 dark:text-zinc-300">
                Belum ada santri yang didaftarkan pada ekstrakurikuler ini.
              </p>
              <p className="text-[11px] text-slate-400">
                Klik tombol <strong>Tambah Santri Peserta</strong> untuk memilih santri yang aktif mengikuti kegiatan.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-zinc-800/80 border-b border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300">
                    <th className="p-3 w-10 text-center font-bold">No</th>
                    <th className="p-3 font-bold min-w-[180px]">Nama Santri</th>
                    <th className="p-3 font-bold min-w-[200px]">Nilai Huruf</th>
                    <th className="p-3 font-bold w-44">Status Validasi</th>
                    <th className="p-3 font-bold text-right w-48">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                  {participants.map((row, idx) => {
                    const vStatus = row.validationStatus || "DRAFT";
                    const badge = VALIDATION_BADGES[vStatus] || VALIDATION_BADGES.DRAFT;
                    const rowLocked = !canEditExtracurricularParticipantRow({
                      isWakasisOrAdmin,
                      isPeriodOpen,
                      isPjOfActivity: isPjOfSelectedActivity,
                      homeroomClassIds,
                      row
                    });
                    const trimmedGrade = typeof row.grade === "string" ? row.grade.trim() : "";
                    const gradeCheck = validateExtracurricularLetterGrade(trimmedGrade, {
                      allowEmpty: true
                    });
                    const isLegacyRow = isLegacyExtracurricularAssessment(row);
                    return (
                      <tr key={row.id || row.studentId} className="hover:bg-slate-50/50 dark:hover:bg-zinc-800/40 align-top">
                        <td className="p-3 text-center text-slate-400">{idx + 1}</td>
                        <td className="p-3">
                          <div className="font-bold text-slate-800 dark:text-zinc-100">
                            {row.studentName}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            Kelas {row.className || "-"} • NIS: {row.studentNis || "-"}
                          </div>
                        </td>
                        <td className="p-2.5 space-y-1.5">
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              maxLength={5}
                              disabled={rowLocked}
                              value={row.grade || ""}
                              onChange={(e) =>
                                handleUpdateParticipantField(row.studentId, "grade", e.target.value)
                              }
                              placeholder="Misal: A, B, C"
                              aria-label={`Nilai huruf ${row.studentName}`}
                              className={`w-28 text-xs font-bold text-center p-2 rounded-lg border bg-white dark:bg-zinc-900 disabled:opacity-60 ${
                                trimmedGrade.length > 0 && !gradeCheck.valid
                                  ? "border-rose-400 text-rose-700 dark:border-rose-600 dark:text-rose-300"
                                  : "border-slate-200 dark:border-zinc-700 text-slate-800 dark:text-zinc-100"
                              }`}
                            />
                            <span className="text-[10px] text-slate-400">
                              Input huruf langsung dari pengampu
                            </span>
                          </div>
                          {trimmedGrade.length > 0 && !gradeCheck.valid && (
                            <p className="text-[10px] text-rose-600 dark:text-rose-400 font-medium">
                              {gradeCheck.error}
                            </p>
                          )}
                          {isLegacyRow && (
                            <p className="text-[10px] text-amber-700 dark:text-amber-400 font-medium">
                              Data lama tersimpan dalam bentuk deskripsi. Silakan isi nilai huruf (data lama tetap aman tersimpan).
                            </p>
                          )}
                          {vStatus === "PERLU_REVISI" && row.validationNotes && (
                            <p className="text-[10px] text-rose-600 dark:text-rose-400 font-medium">
                              Catatan Wakasis: "{row.validationNotes}"
                            </p>
                          )}
                        </td>
                        <td className="p-3">
                          <span className={`inline-flex px-2.5 py-1 rounded-md text-[10px] font-bold border ${badge.className}`}>
                            {badge.label}
                          </span>
                          {row.validatedBy && vStatus === "TERVALIDASI" && (
                            <div className="text-[10px] text-slate-400 mt-1">
                              Oleh {row.validatedBy}
                            </div>
                          )}
                        </td>
                        <td className="p-2.5 text-right">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {!rowLocked && (
                              <>
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => handleSaveParticipantRow(row, "DRAFT")}
                                  className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 flex items-center gap-1"
                                  title="Simpan sebagai Draft"
                                >
                                  <Save className="w-3.5 h-3.5" /> Draft
                                </button>
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => handleSaveParticipantRow(row, "MENUNGGU_VALIDASI")}
                                  className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1"
                                  title="Ajukan untuk validasi Wakasis"
                                >
                                  <Send className="w-3.5 h-3.5" /> Ajukan
                                </button>
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => handleRemoveParticipant(row)}
                                  className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg"
                                  title="Keluarkan dari peserta"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: VALIDASI & MONITORING WAKASIS */}
      {activeTab === "VALIDASI" && isWakasisOrAdmin && (
        <div className="space-y-4">
          {/* Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="bg-white dark:bg-zinc-900 p-4 rounded-xl border border-slate-200 dark:border-zinc-800">
              <div className="text-[11px] text-slate-500">Total Tercatat</div>
              <div className="text-xl font-bold text-slate-800 dark:text-zinc-100">{validationStats.total}</div>
            </div>
            <div className="bg-amber-50/70 dark:bg-amber-950/20 p-4 rounded-xl border border-amber-200 dark:border-amber-900">
              <div className="text-[11px] text-amber-700 dark:text-amber-300">Menunggu Validasi</div>
              <div className="text-xl font-bold text-amber-800 dark:text-amber-200">{validationStats.waiting}</div>
            </div>
            <div className="bg-emerald-50/70 dark:bg-emerald-950/20 p-4 rounded-xl border border-emerald-200 dark:border-emerald-900">
              <div className="text-[11px] text-emerald-700 dark:text-emerald-300">Tervalidasi (Final)</div>
              <div className="text-xl font-bold text-emerald-800 dark:text-emerald-200">{validationStats.validated}</div>
            </div>
            <div className="bg-rose-50/70 dark:bg-rose-950/20 p-4 rounded-xl border border-rose-200 dark:border-rose-900">
              <div className="text-[11px] text-rose-700 dark:text-rose-300">Perlu Revisi</div>
              <div className="text-xl font-bold text-rose-800 dark:text-rose-200">{validationStats.revisi}</div>
            </div>
            <div className="bg-slate-50 dark:bg-zinc-800/50 p-4 rounded-xl border border-slate-200 dark:border-zinc-800">
              <div className="text-[11px] text-slate-500">Draft</div>
              <div className="text-xl font-bold text-slate-700 dark:text-zinc-200">{validationStats.draft}</div>
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={validationFilterEkskul}
                  onChange={(e) => setValidationFilterEkskul(e.target.value)}
                  className="text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg p-2 font-medium"
                >
                  <option value="ALL">Semua Ekstrakurikuler</option>
                  {extracurriculars.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </select>

                <select
                  value={validationFilterStatus}
                  onChange={(e) => setValidationFilterStatus(e.target.value)}
                  className="text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg p-2 font-medium"
                >
                  <option value="ALL">Semua Status</option>
                  <option value="MENUNGGU_VALIDASI">Menunggu Validasi</option>
                  <option value="PERLU_REVISI">Perlu Revisi</option>
                  <option value="TERVALIDASI">Tervalidasi</option>
                  <option value="DRAFT">Draft</option>
                </select>
              </div>

              <button
                type="button"
                disabled={isSaving}
                onClick={handleApproveAllWaiting}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" /> Validasi Semua Yang Siap
              </button>
            </div>

            {filteredValidationRows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Belum ada data pengajuan ekstrakurikuler pada filter yang dipilih.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-zinc-800/80 border-b border-slate-200 dark:border-zinc-800">
                      <th className="p-3 font-bold">Ekstrakurikuler</th>
                      <th className="p-3 font-bold">Santri / Kelas</th>
                      <th className="p-3 font-bold">Nilai Huruf</th>
                      <th className="p-3 font-bold">Status</th>
                      <th className="p-3 font-bold text-right">Keputusan Wakasis</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                    {filteredValidationRows.map((item) => {
                      const vStatus = item.validationStatus || "DRAFT";
                      const badge = VALIDATION_BADGES[vStatus] || VALIDATION_BADGES.DRAFT;
                      const hasValidGrade = isValidExtracurricularLetterGrade(item.grade);
                      const isLegacyItem = isLegacyExtracurricularAssessment(item);
                      return (
                        <tr key={item.id} className="hover:bg-slate-50/50 dark:hover:bg-zinc-800/40 align-top">
                          <td className="p-3 font-bold text-slate-800 dark:text-zinc-100">
                            {item.extracurricularName}
                            <div className="text-[10px] font-normal text-slate-400">
                              PJ: {item.pembinaName || "-"}
                            </div>
                          </td>
                          <td className="p-3">
                            <div className="font-semibold text-slate-800 dark:text-zinc-100">
                              {item.studentName}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              Kelas {item.className || "-"}
                            </div>
                          </td>
                          <td className="p-3 max-w-md">
                            {hasValidGrade ? (
                              <span className="inline-flex items-center justify-center min-w-[2.25rem] px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800 font-bold text-xs">
                                {item.grade!.trim()}
                              </span>
                            ) : isLegacyItem ? (
                              <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                                Belum ada nilai huruf (data lama deskripsi)
                              </span>
                            ) : (
                              <em className="text-slate-400">Belum diisi</em>
                            )}
                            {item.validationNotes && (
                              <div className="text-[10px] text-slate-500 mt-1">
                                Catatan: {item.validationNotes}
                              </div>
                            )}
                          </td>
                          <td className="p-3">
                            <span className={`inline-flex px-2.5 py-1 rounded-md text-[10px] font-bold border ${badge.className}`}>
                              {badge.label}
                            </span>
                          </td>
                          <td className="p-3 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {vStatus !== "TERVALIDASI" && (
                                <button
                                  type="button"
                                  disabled={isSaving || !hasValidGrade}
                                  onClick={() => handleValidateSingle(item, "TERVALIDASI")}
                                  className="px-2.5 py-1.5 text-[11px] font-bold rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white flex items-center gap-1"
                                >
                                  <Check className="w-3.5 h-3.5" /> Validasi
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => {
                                  setRevisionTarget(item);
                                  setRevisionNote(item.validationNotes || "");
                                }}
                                className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1"
                              >
                                <RotateCcw className="w-3.5 h-3.5" /> Revisi
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: MASTER EKSKUL & PENANGGUNG JAWAB (WAKASIS/ADMIN) */}
      {activeTab === "MASTER" && isWakasisOrAdmin && (
        <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-bold text-slate-800 dark:text-zinc-100">
                Master Kegiatan Ekstrakurikuler & Penanggung Jawab
              </h2>
              <p className="text-[11px] text-slate-500">
                Kelola daftar kegiatan dan tetapkan Penanggung Jawab resmi yang berhak menginput peserta.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingMaster({
                  name: "",
                  category: "Umum",
                  description: "",
                  penanggungJawabUid: "",
                  penanggungJawabId: "",
                  penanggungJawabName: "",
                  active: true
                });
                setShowMasterModal(true);
              }}
              className="px-3.5 py-2 text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Tambah Ekstrakurikuler
            </button>
          </div>

          {extracurriculars.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-300 dark:border-zinc-700 rounded-xl">
              Belum ada kegiatan ekstrakurikuler terdaftar. Silakan tambah kegiatan baru.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-zinc-800/80 border-b border-slate-200 dark:border-zinc-800">
                    <th className="p-3 font-bold">Nama Ekstrakurikuler</th>
                    <th className="p-3 font-bold">Kategori</th>
                    <th className="p-3 font-bold">Penanggung Jawab</th>
                    <th className="p-3 font-bold">Status</th>
                    <th className="p-3 font-bold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                  {extracurriculars.map((ek) => (
                    <tr key={ek.id} className="hover:bg-slate-50/50 dark:hover:bg-zinc-800/40">
                      <td className="p-3 font-bold text-slate-800 dark:text-zinc-100">
                        {ek.name}
                        {ek.description && (
                          <div className="text-[10px] font-normal text-slate-400">{ek.description}</div>
                        )}
                      </td>
                      <td className="p-3">{ek.category || "Umum"}</td>
                      <td className="p-3">
                        <span className="font-semibold text-slate-700 dark:text-zinc-200">
                          {ek.penanggungJawabName || ek.pembinaName || "-"}
                        </span>
                      </td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                            ek.active !== false
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-slate-100 text-slate-500 border-slate-300"
                          }`}
                        >
                          {ek.active !== false ? "Aktif" : "Nonaktif"}
                        </span>
                      </td>
                      <td className="p-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMaster({ ...ek });
                            setShowMasterModal(true);
                          }}
                          className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1"
                        >
                          <Edit2 className="w-3.5 h-3.5" /> Edit / Atur PJ
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal: Tambah Santri Peserta */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-2xl max-w-2xl w-full p-6 border border-slate-200 dark:border-zinc-800 shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-100">
                  Tambah Santri Peserta – {selectedEkskul?.name}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Pilih hanya santri yang mengikuti kegiatan ini.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  value={studentSearchQuery}
                  onChange={(e) => setStudentSearchQuery(e.target.value)}
                  placeholder="Cari nama atau NIS santri..."
                  className="w-full text-xs pl-9 pr-3 py-2 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
                />
              </div>

              <select
                value={addClassFilter}
                onChange={(e) => setAddClassFilter(e.target.value)}
                className="text-xs p-2 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
              >
                {(!isHomeroomOnlyForSelectedActivity || homeroomClasses.length > 1) && (
                  <option value="">
                    {isHomeroomOnlyForSelectedActivity ? "Semua Kelas Tanggung Jawab" : "Semua Kelas"}
                  </option>
                )}
                {visibleClassesForFilter.map((c) => (
                  <option key={c.id} value={c.id}>
                    Kelas {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-zinc-800 border border-slate-200 dark:border-zinc-800 rounded-xl">
              {availableStudentsToAdd.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Tidak ada santri lain yang cocok dengan pencarian.
                </div>
              ) : (
                availableStudentsToAdd.slice(0, 60).map((st) => (
                  <div
                    key={st.id}
                    className="p-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-zinc-800/50"
                  >
                    <div>
                      <div className="text-xs font-bold text-slate-800 dark:text-zinc-100">
                        {st.name}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Kelas {st.className || "-"} • NIS: {st.nis || "-"}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddParticipant(st)}
                      className="px-3 py-1.5 text-[11px] font-bold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" /> Tambah
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Master Ekskul & Penanggung Jawab */}
      {showMasterModal && isWakasisOrAdmin && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-2xl max-w-md w-full p-6 border border-slate-200 dark:border-zinc-800 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 pb-3">
              <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-100">
                {editingMaster.id ? "Edit Ekstrakurikuler" : "Tambah Ekstrakurikuler Baru"}
              </h3>
              <button
                type="button"
                onClick={() => setShowMasterModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 dark:text-zinc-300 block mb-1">
                  Nama Ekstrakurikuler
                </label>
                <input
                  type="text"
                  value={editingMaster.name || ""}
                  onChange={(e) => setEditingMaster({ ...editingMaster, name: e.target.value })}
                  placeholder="Misal: Pramuka, Panahan, Kaligrafi, Futsal"
                  className="w-full p-2.5 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-zinc-300 block mb-1">
                  Kategori
                </label>
                <input
                  type="text"
                  value={editingMaster.category || ""}
                  onChange={(e) => setEditingMaster({ ...editingMaster, category: e.target.value })}
                  placeholder="Misal: Wajib / Olahraga / Seni / Keagamaan"
                  className="w-full p-2.5 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-zinc-300 block mb-1">
                  Penanggung Jawab Ekstrakurikuler
                </label>
                <select
                  value={editingMaster.penanggungJawabUid || ""}
                  onChange={(e) => {
                    const selectedUser = allUsers.find((u) => u.userId === e.target.value);
                    setEditingMaster({
                      ...editingMaster,
                      penanggungJawabUid: selectedUser?.userId || "",
                      penanggungJawabId: selectedUser?.teacherId || selectedUser?.userId || "",
                      penanggungJawabName: selectedUser?.name || "",
                      pembinaId: selectedUser?.teacherId || selectedUser?.userId || "",
                      pembinaName: selectedUser?.name || ""
                    });
                  }}
                  className="w-full p-2.5 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
                >
                  <option value="">-- Pilih Akun Penanggung Jawab --</option>
                  {allUsers.map((u) => (
                    <option key={u.userId} value={u.userId}>
                      {u.name} ({u.role})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-zinc-300 block mb-1">
                  Deskripsi Singkat (Opsional)
                </label>
                <input
                  type="text"
                  value={editingMaster.description || ""}
                  onChange={(e) => setEditingMaster({ ...editingMaster, description: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
                />
              </div>

              <label className="flex items-center gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingMaster.active !== false}
                  onChange={(e) => setEditingMaster({ ...editingMaster, active: e.target.checked })}
                  className="rounded border-slate-300"
                />
                <span className="font-semibold text-slate-700 dark:text-zinc-300">
                  Kegiatan Aktif
                </span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowMasterModal(false)}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleSaveMaster}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-700 text-white"
              >
                Simpan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Kembalikan untuk Revisi */}
      {revisionTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-2xl max-w-md w-full p-6 border border-slate-200 dark:border-zinc-800 shadow-2xl space-y-4">
            <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-amber-600" /> Kembalikan untuk Revisi
            </h3>
            <p className="text-xs text-slate-500">
              Data <strong>{revisionTarget.studentName}</strong> pada{" "}
              <strong>{revisionTarget.extracurricularName}</strong> akan dikembalikan ke Penanggung Jawab untuk diperbaiki.
            </p>
            <textarea
              rows={3}
              value={revisionNote}
              onChange={(e) => setRevisionNote(e.target.value)}
              placeholder="Tuliskan catatan perbaikan untuk Penanggung Jawab..."
              className="w-full text-xs p-3 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setRevisionTarget(null);
                  setRevisionNote("");
                }}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-zinc-800"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => handleValidateSingle(revisionTarget, "PERLU_REVISI", revisionNote)}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-amber-600 hover:bg-amber-700 text-white"
              >
                Kembalikan untuk Revisi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
