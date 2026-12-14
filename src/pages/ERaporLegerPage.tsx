import React, { useState, useEffect, useMemo } from "react";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { eRaporService } from "../services/eRapor.service";
import { classService } from "../services/classService";
import { subjectService } from "../services/subjectService";
import { scheduleService } from "../services/schedule.service";
import { academicYearService } from "../services/academicYearService";
import { semesterService } from "../services/semester.service";
import { getTodayDateString, teacherAssignmentService } from "../services/teacherAssignment.service";
import { useHomeroomAssignment } from "../hooks/useHomeroomAssignment";
import {
  getEffectiveRaporRole,
  isPrivilegedRaporRole,
  resolveAuthorizedRaporClasses
} from "../utils/raporAccess";
import { formatFirestoreErrorMessage } from "../utils/firestoreError";
import { isClassStatusActive } from "../utils/homeroomCanonicalBindings";
import {
  resolveDefaultLegerSequence,
  resolveLegerGradeToken,
  resolveSemesterParity
} from "../utils/legerSemesterHelper";
import {
  ERaporLegerEntry,
  ERaporLegerSemesterColumn,
  ERaporLegerSemesterScore,
  ERaporHistoricalAssessment
} from "../types/eRapor.types";
import { AcademicYear, Class, Semester, Subject, Student } from "../types";
import { getSubjectGroupType, isSubjectReportVisible, getSubjectShortName } from "../utils/subjectHelper";
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Filter,
  Search,
  Printer,
  Download,
  PlusCircle,
  FileSpreadsheet,
  UserCheck,
  History,
  Info,
  ChevronRight,
  Eye,
  Edit3,
  RefreshCw,
  ShieldAlert,
  Award,
  Layers
} from "lucide-react";

export default function ERaporLegerPage() {
  const { user, activeRole } = useAuth();
  const { toast } = useToast();

  // Master & Selector state
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [selectedAcademicYearId, setSelectedAcademicYearId] = useState<string>("");
  const [activeSemesterObj, setActiveSemesterObj] = useState<Semester | null>(null);
  const [classes, setClasses] = useState<Class[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>("");
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("ALL");
  const [subjectTypeFilter, setSubjectTypeFilter] = useState<"ALL" | "UMUM" | "PONDOK">("ALL");
  const [selectedSeqFilter, setSelectedSeqFilter] = useState<number | "ALL">("ALL");
  const [userChoseAllSemesters, setUserChoseAllSemesters] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Role permissions & canonical homeroom status
  const {
    isHomeroomTeacher,
    assignedClass,
    canonicalTeacherId,
    extraCandidateIds,
    isLoading: isHomeroomLoading
  } = useHomeroomAssignment();
  const [teacherAllowedSubjectIds, setTeacherAllowedSubjectIds] = useState<string[] | null>(null);
  const [teacherClassSubjectsMap, setTeacherClassSubjectsMap] = useState<Record<string, string[]>>({});
  const isAdminOrPimpinan = isPrivilegedRaporRole(user, activeRole);
  const isWaliKelas = !isAdminOrPimpinan && isHomeroomTeacher;
  const effectiveRole = getEffectiveRaporRole(user, activeRole);
  const isPureGuru = !isAdminOrPimpinan && !isWaliKelas && effectiveRole.includes("guru");
  const canAccessLeger = isAdminOrPimpinan || isWaliKelas || isPureGuru;

  // Data state
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [legerEntries, setLegerEntries] = useState<ERaporLegerEntry[]>([]);
  const [legerColumns, setLegerColumns] = useState<ERaporLegerSemesterColumn[]>([]);
  const [legerStats, setLegerStats] = useState<{
    totalStudents: number;
    totalSubjects: number;
    totalEntries: number;
    completePercentage: number;
    semesterCompleteness: { [seq: number]: number };
  }>({
    totalStudents: 0,
    totalSubjects: 0,
    totalEntries: 0,
    completePercentage: 0,
    semesterCompleteness: {}
  });

  // Modal states
  const [isHistoricalModalOpen, setIsHistoricalModalOpen] = useState<boolean>(false);
  const [historicalFormData, setHistoricalFormData] = useState<{
    studentId: string;
    subjectId: string;
    semesterSequence: number;
    score: string;
    reason: string;
  }>({
    studentId: "",
    subjectId: "",
    semesterSequence: 1,
    score: "",
    reason: ""
  });
  const [isSavingHistorical, setIsSavingHistorical] = useState<boolean>(false);

  // Student Detail Modal
  const [selectedStudentForDetail, setSelectedStudentForDetail] = useState<string | null>(null);

  // Print Preview Modal
  const [isPrintModalOpen, setIsPrintModalOpen] = useState<boolean>(false);

  // Load Initial Master Data
  useEffect(() => {
    if (isHomeroomLoading) return;
    if (!canAccessLeger) {
      setClasses([]);
      setSelectedClassId("");
      setIsLoading(false);
      return;
    }

    async function initMasterData() {
      try {
        setIsLoading(true);
        const [classList, subjectList, ayList, semList] = await Promise.all([
          classService.getClasses(),
          subjectService.getSubjects(),
          academicYearService.getAcademicYears(),
          semesterService.getSemesters()
        ]);

        const activeClasses = classList.filter(c => isClassStatusActive(c));
        setSubjects(subjectList);
        setAcademicYears(ayList);
        setSemesters(semList);

        const activeAy = ayList.find((y) => y.isActive) || ayList[0] || null;
        const activeSem =
          semList.find((s) => s.isActive && (!activeAy || s.academicYearId === activeAy.id)) ||
          semList.find((s) => s.isActive) ||
          semList[0] ||
          null;
        if (activeAy?.id) {
          setSelectedAcademicYearId((prev) => prev || activeAy.id!);
        }
        setActiveSemesterObj(activeSem);

        if (isWaliKelas) {
          // Strict homeroom class scoping: Wali Kelas ONLY sees assigned class(es), never all classes
          const scoped = resolveAuthorizedRaporClasses({
            user,
            activeRole,
            allClasses: activeClasses,
            targetAcademicYear: null,
            canonicalTeacherId,
            extraCandidateIds
          });
          setClasses(scoped.allowedClasses);
          if (scoped.allowedClasses.length > 0) {
            const preferred = assignedClass
              ? scoped.allowedClasses.find(c => c.id === assignedClass.id || c.classId === assignedClass.id)
              : scoped.allowedClasses[0];
            const target = preferred || scoped.allowedClasses[0];
            setSelectedClassId(target.id || target.classId);
          } else {
            setSelectedClassId("");
          }
          setTeacherAllowedSubjectIds(null);
        } else {
          // Determine Teacher Allowed Subjects & Classes if Pure Guru Mapel
          if (isPureGuru) {
            const teacherKeys = new Set<string>(
              [canonicalTeacherId, user?.teacherId, user?.uid, user?.userId, ...extraCandidateIds]
                .filter((v): v is string => Boolean(v && v.trim() !== ""))
            );
            const [schedules, assignments, pointers] = await Promise.all([
              scheduleService.getSchedules(),
              teacherAssignmentService.getTeacherAssignments(),
              teacherAssignmentService.getActiveTeacherAssignmentPointers()
            ]);

            const todayStr = getTodayDateString();
            const isWindowActive = (from?: string | null, until?: string | null) =>
              (!from || todayStr >= from) && (!until || todayStr <= until);

            const classToSubjects: Record<string, Set<string>> = {};
            const explicitPairs = new Set<string>();
            const addPair = (clsId: string, subId: string) => {
              if (!clsId || !subId) return;
              if (!classToSubjects[clsId]) classToSubjects[clsId] = new Set<string>();
              classToSubjects[clsId].add(subId);
            };

            pointers.forEach((p) => {
              if (!p.classId || !p.subjectId) return;
              explicitPairs.add(`${p.classId}_${p.subjectId}`);
              if (p.isActive === false) return;
              const tid = p.teacherId && p.teacherId.trim() !== "Belum Ditentukan" ? p.teacherId.trim() : "";
              const ptid = p.pendingTeacherId && p.pendingTeacherId.trim() !== "Belum Ditentukan" ? p.pendingTeacherId.trim() : "";
              const matchesPrimary = tid !== "" && teacherKeys.has(tid) && isWindowActive(p.effectiveFrom, p.effectiveUntil);
              const matchesPending = ptid !== "" && teacherKeys.has(ptid) && isWindowActive(p.pendingEffectiveFrom, p.pendingEffectiveUntil);
              if (matchesPrimary || matchesPending) {
                addPair(p.classId, p.subjectId);
              }
            });

            assignments.forEach((a) => {
              if (!a.classId || !a.subjectId) return;
              const pairKey = `${a.classId}_${a.subjectId}`;
              if (explicitPairs.has(pairKey)) return;
              explicitPairs.add(pairKey);
              const tid = a.teacherId && a.teacherId.trim() !== "Belum Ditentukan" ? a.teacherId.trim() : "";
              if (a.isActive !== false && tid !== "" && teacherKeys.has(tid) && isWindowActive(a.effectiveFrom, a.effectiveUntil)) {
                addPair(a.classId, a.subjectId);
              }
            });

            schedules.forEach((s) => {
              const tid = s.teacherId && s.teacherId.trim() !== "Belum Ditentukan" ? s.teacherId.trim() : "";
              if (!s.classId || !s.subjectId || tid === "" || !teacherKeys.has(tid)) return;
              const pairKey = `${s.classId}_${s.subjectId}`;
              if (!explicitPairs.has(pairKey)) {
                addPair(s.classId, s.subjectId);
              }
            });

            const normalizedMap: Record<string, string[]> = {};
            const allAllowedSet = new Set<string>();
            Object.entries(classToSubjects).forEach(([clsId, subSet]) => {
              const list = Array.from(subSet);
              if (list.length > 0) {
                normalizedMap[clsId] = list;
                list.forEach((id) => allAllowedSet.add(id));
              }
            });

            const taughtClassIds = new Set(Object.keys(normalizedMap));
            const scopedTeacherClasses = activeClasses.filter(
              c => taughtClassIds.has(c.id) || (c.classId && taughtClassIds.has(c.classId))
            );
            setTeacherClassSubjectsMap(normalizedMap);
            setClasses(scopedTeacherClasses);
            const firstClassId = scopedTeacherClasses[0]?.id || scopedTeacherClasses[0]?.classId || "";
            setSelectedClassId(firstClassId);

            const combined = Array.from(allAllowedSet);
            setTeacherAllowedSubjectIds(combined);

            const initialClassSubs = normalizedMap[firstClassId] || combined;
            if (initialClassSubs.length > 0) {
              setSelectedSubjectId(initialClassSubs[0]);
            }
          } else {
            setTeacherClassSubjectsMap({});
            setClasses(activeClasses);
            const initialClassId = activeClasses[0]?.id || activeClasses[0]?.classId || "";
            setSelectedClassId(initialClassId);
            setTeacherAllowedSubjectIds(null);
          }
        }
      } catch (err) {
        console.error("Failed to load Leger master data:", err);
        toast(formatFirestoreErrorMessage(err, "memuat data kelas dan mata pelajaran Leger"), "error");
      } finally {
        setIsLoading(false);
      }
    }
    initMasterData();
  }, [user, activeRole, isHomeroomLoading, isWaliKelas, isPureGuru, canAccessLeger, canonicalTeacherId, assignedClass]);

  const classScopedTeacherSubjectIds = useMemo(() => {
    if (!isPureGuru) return null;
    if (selectedClassId && teacherClassSubjectsMap[selectedClassId]) {
      return teacherClassSubjectsMap[selectedClassId];
    }
    return teacherAllowedSubjectIds || [];
  }, [isPureGuru, selectedClassId, teacherClassSubjectsMap, teacherAllowedSubjectIds]);

  // Keep selectedSubjectId valid for Pure Guru when class changes
  useEffect(() => {
    if (!isPureGuru || !classScopedTeacherSubjectIds) return;
    if (classScopedTeacherSubjectIds.length === 0) return;
    if (selectedSubjectId !== "ALL" && !classScopedTeacherSubjectIds.includes(selectedSubjectId)) {
      setSelectedSubjectId(classScopedTeacherSubjectIds[0]);
    }
  }, [isPureGuru, classScopedTeacherSubjectIds, selectedSubjectId]);

  // Load Leger Data whenever class, allowed subjects, or filter changes
  const loadLegerData = async () => {
    if (!selectedClassId || !canAccessLeger) return;

    // Strict defense-in-depth: Wali Kelas cannot query unassigned classes
    if (isWaliKelas && !classes.some(c => c.classId === selectedClassId || c.id === selectedClassId)) {
      toast("Akses Ditolak: Anda hanya dapat melihat Leger kelas yang menjadi tanggung jawab Anda.", "error");
      return;
    }

    if (isPureGuru && (!classScopedTeacherSubjectIds || classScopedTeacherSubjectIds.length === 0)) {
      setLegerEntries([]);
      setLegerColumns([]);
      setIsLoading(false);
      return;
    }

    try {
      setIsLoading(true);

      // Construct subject filter list
      let allowedIds: string[] | undefined = undefined;
      if (isPureGuru && classScopedTeacherSubjectIds) {
        allowedIds = selectedSubjectId !== "ALL" && classScopedTeacherSubjectIds.includes(selectedSubjectId)
          ? [selectedSubjectId]
          : classScopedTeacherSubjectIds;
      } else if (selectedSubjectId !== "ALL") {
        allowedIds = [selectedSubjectId];
      }

      const targetClassObj = classes.find(
        (c) => c.id === selectedClassId || c.classId === selectedClassId || c.name === selectedClassId
      );
      const classGradeToken = resolveLegerGradeToken(
        targetClassObj?.gradeLevel,
        targetClassObj?.grade,
        targetClassObj?.name,
        selectedClassId
      );

      const res = await eRaporService.getLegerData({
        classId: selectedClassId,
        gradeLevel: classGradeToken,
        anchorAcademicYearId: selectedAcademicYearId || undefined,
        allowedSubjectIds: allowedIds,
        subjectTypeFilter
      });

      setLegerEntries(res.entries);
      setLegerColumns(res.columns);
      setLegerStats(res.stats);

      // Auto-align default semester view to the grade's active semester sequence
      // (VII Ganjil -> Sem 1, VIII Ganjil -> Sem 3, IX Ganjil -> Sem 5; Genap -> 2/4/6)
      // unless the user explicitly selected "ALL" (Matriks Leger).
      if (!userChoseAllSemesters) {
        const anchorAyId =
          selectedAcademicYearId ||
          academicYears.find((y) => y.isActive)?.id ||
          academicYears[0]?.id;
        const activeParity = resolveSemesterParity(activeSemesterObj) || "GANJIL";
        const matchingSemInSelectedAy =
          semesters.find(
            (s) => s.academicYearId === anchorAyId && resolveSemesterParity(s) === activeParity
          ) || activeSemesterObj;

        const defaultSeq = resolveDefaultLegerSequence({
          columns: res.columns,
          gradeLevel: res.gradeLevel || classGradeToken,
          academicYearId: anchorAyId,
          semester: matchingSemInSelectedAy
        });
        setSelectedSeqFilter(defaultSeq);
      }
    } catch (err: any) {
      console.error("Failed to fetch Leger data:", err);
      toast(formatFirestoreErrorMessage(err, "memuat histori Leger nilai"), "error");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadLegerData();
  }, [
    selectedClassId,
    selectedAcademicYearId,
    selectedSubjectId,
    subjectTypeFilter,
    classScopedTeacherSubjectIds,
    classes
  ]);

  // Current selected class object
  const currentClassObject = classes.find(
    c => c.id === selectedClassId || c.classId === selectedClassId || c.name === selectedClassId
  );
  const currentGradeToken = resolveLegerGradeToken(
    currentClassObject?.gradeLevel,
    currentClassObject?.grade,
    currentClassObject?.name,
    selectedClassId
  );
  const selectedAcademicYearObj = academicYears.find(
    (y) => y.id === selectedAcademicYearId || y.academicYearId === selectedAcademicYearId
  );

  // Pure Guru subjects list
  const pureGuruSubjects = useMemo(() => {
    if (!isPureGuru || !classScopedTeacherSubjectIds) return [];
    return subjects.filter(s => classScopedTeacherSubjectIds.includes(s.id));
  }, [isPureGuru, classScopedTeacherSubjectIds, subjects]);

  // Active subjects to show in table header groups
  const activeSubjects = useMemo(() => {
    let filtered = subjects.filter(s => isSubjectReportVisible(s));

    if (isPureGuru && classScopedTeacherSubjectIds) {
      filtered = filtered.filter(s => classScopedTeacherSubjectIds.includes(s.id));
    }

    if (subjectTypeFilter === "UMUM") {
      filtered = filtered.filter(s => getSubjectGroupType(s) === "UMUM");
    } else if (subjectTypeFilter === "PONDOK") {
      filtered = filtered.filter(s => getSubjectGroupType(s) === "KEPESANTRENAN");
    }

    if (selectedSubjectId !== "ALL") {
      filtered = filtered.filter(s => s.id === selectedSubjectId);
    }

    // Retain only subjects present in legerEntries to avoid phantom empty columns
    const subjectsInEntries = new Set(legerEntries.map(e => e.subjectId));
    const finalSubs = filtered.filter(s => subjectsInEntries.has(s.id) || selectedSubjectId === s.id);

    // Fallback if subjects in entries are not yet in subjects master state
    legerEntries.forEach(entry => {
      if (!finalSubs.some(s => s.id === entry.subjectId)) {
        if (selectedSubjectId === "ALL" || selectedSubjectId === entry.subjectId) {
          finalSubs.push({
            id: entry.subjectId,
            code: entry.subjectId,
            name: entry.subjectName,
            group: (entry.subjectGroup as any) || "A",
            kkm: 75,
            grades: ["7", "8", "9"],
            createdAt: ""
          });
        }
      }
    });

    return finalSubs;
  }, [subjects, isPureGuru, classScopedTeacherSubjectIds, teacherAllowedSubjectIds, subjectTypeFilter, selectedSubjectId, legerEntries]);

  // Active semester columns
  const activeColumns = useMemo(() => {
    if (selectedSeqFilter === "ALL") return legerColumns;
    return legerColumns.filter(c => c.sequence === selectedSeqFilter);
  }, [legerColumns, selectedSeqFilter]);

  // Grouped Horizontal Student Matrix (1 Row = 1 Student)
  const horizontalStudents = useMemo(() => {
    const studentMap = new Map<string, {
      studentId: string;
      studentName: string;
      studentNis?: string;
      studentNisn?: string;
      subjectScores: Map<string, {
        scores: { [seq: number]: ERaporLegerSemesterScore };
        avg: number | null;
        count: number;
      }>;
    }>();

    legerEntries.forEach(entry => {
      if (!studentMap.has(entry.studentId)) {
        studentMap.set(entry.studentId, {
          studentId: entry.studentId,
          studentName: entry.studentName,
          studentNis: entry.studentNis,
          studentNisn: entry.studentNisn,
          subjectScores: new Map()
        });
      }

      const st = studentMap.get(entry.studentId)!;

      // Calculate subject average from activeColumns
      let sum = 0;
      let count = 0;
      activeColumns.forEach(col => {
        const item = entry.semesterScores[col.sequence];
        if (item && item.score !== null && item.score !== undefined) {
          sum += item.score;
          count++;
        }
      });

      const avg = count > 0 ? Number((sum / count).toFixed(1)) : null;

      st.subjectScores.set(entry.subjectId, {
        scores: entry.semesterScores,
        avg,
        count
      });
    });

    // Filter by search query
    let list = Array.from(studentMap.values());
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(st =>
        st.studentName.toLowerCase().includes(q) ||
        (st.studentNis && st.studentNis.includes(q)) ||
        (st.studentNisn && st.studentNisn.includes(q))
      );
    }

    // Alphabetical sort by student name
    list.sort((a, b) => a.studentName.localeCompare(b.studentName));
    return list;
  }, [legerEntries, activeColumns, searchQuery]);

  // Filtered Leger entries based on search query (for backwards compatibility with detail modal)
  const filteredEntries = useMemo(() => {
    return legerEntries.filter(entry => {
      const matchSearch =
        entry.studentName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (entry.studentNis && entry.studentNis.includes(searchQuery)) ||
        entry.subjectName.toLowerCase().includes(searchQuery.toLowerCase());
      return matchSearch;
    });
  }, [legerEntries, searchQuery]);

  // Grouped entries by Student for Student View / Print
  const studentGroupedEntries = useMemo(() => {
    const map = new Map<string, { studentName: string; studentNis?: string; entries: ERaporLegerEntry[] }>();
    filteredEntries.forEach(entry => {
      if (!map.has(entry.studentId)) {
        map.set(entry.studentId, {
          studentName: entry.studentName,
          studentNis: entry.studentNis,
          entries: []
        });
      }
      map.get(entry.studentId)!.entries.push(entry);
    });
    return Array.from(map.values());
  }, [filteredEntries]);

  // Single student detail data for modal
  const activeStudentDetail = useMemo(() => {
    if (!selectedStudentForDetail) return null;
    const studentEntries = legerEntries.filter(e => e.studentId === selectedStudentForDetail);
    if (studentEntries.length === 0) return null;
    return {
      studentId: selectedStudentForDetail,
      studentName: studentEntries[0].studentName,
      studentNis: studentEntries[0].studentNis,
      studentNisn: studentEntries[0].studentNisn,
      entries: studentEntries
    };
  }, [selectedStudentForDetail, legerEntries]);

  // Submit Historical Grade Entry
  const handleSaveHistorical = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isWaliKelas && !isAdminOrPimpinan) {
      toast("Akses Ditolak: Hanya Wali Kelas atau Admin yang dapat menginput nilai historis.", "error");
      return;
    }
    if (isWaliKelas && !classes.some(c => c.classId === selectedClassId || c.id === selectedClassId)) {
      toast("Akses Ditolak: Kelas di luar tanggung jawab Wali Kelas.", "error");
      return;
    }
    if (!historicalFormData.studentId) {
      toast("Pilih siswa terlebih dahulu!", "error");
      return;
    }
    if (!historicalFormData.subjectId) {
      toast("Pilih mata pelajaran terlebih dahulu!", "error");
      return;
    }
    const scoreNum = parseFloat(historicalFormData.score);
    if (isNaN(scoreNum) || scoreNum < 0 || scoreNum > 100) {
      toast("Masukkan nilai antara 0 dan 100!", "error");
      return;
    }

    setIsSavingHistorical(true);
    try {
      const st = legerEntries.find(e => e.studentId === historicalFormData.studentId);
      const sb = subjects.find(s => s.id === historicalFormData.subjectId);
      const col = legerColumns.find(c => c.sequence === historicalFormData.semesterSequence);

      await eRaporService.saveHistoricalAssessment(
        {
          academicYearId: col?.academicYearId,
          semesterId: col?.semesterId,
          semesterSequence: historicalFormData.semesterSequence,
          classId: selectedClassId,
          className: currentClassObject?.name || selectedClassId,
          subjectId: historicalFormData.subjectId,
          subjectName: sb?.name || "",
          studentId: historicalFormData.studentId,
          studentName: st?.studentName || "",
          score: scoreNum
        },
        user?.uid || "system",
        user?.displayName || user?.name || "User",
        historicalFormData.reason
      );

      toast("Nilai historis berhasil disimpan!", "success");
      setIsHistoricalModalOpen(false);
      setHistoricalFormData({
        studentId: "",
        subjectId: "",
        semesterSequence: 1,
        score: "",
        reason: ""
      });
      await loadLegerData();
    } catch (err: any) {
      console.error("Error saving historical assessment:", err);
      toast(err.message || "Gagal menyimpan nilai historis.", "error");
    } finally {
      setIsSavingHistorical(false);
    }
  };

  // Open Historical Entry Modal with prefilled row
  const openHistoricalForEntry = (studentId: string, subjectId: string, seq: number, currentScore?: number | null) => {
    if (!isWaliKelas && !isAdminOrPimpinan) return;
    setHistoricalFormData({
      studentId,
      subjectId,
      semesterSequence: seq,
      score: currentScore !== null && currentScore !== undefined ? String(currentScore) : "",
      reason: "Pengisian Nilai Historis e-Rapor"
    });
    setIsHistoricalModalOpen(true);
  };

  // Export Leger to Excel/CSV (Horizontal Matrix format)
  const handleExportExcel = () => {
    if (horizontalStudents.length === 0) {
      toast("Tidak ada data Leger untuk diexport.", "error");
      return;
    }

    const headers = ["No", "NIS", "NISN", "Nama Siswa"];
    activeSubjects.forEach(sub => {
      const short = getSubjectShortName(sub);
      activeColumns.forEach(col => {
        headers.push(`${short}_${col.label}`);
      });
      headers.push(`${short}_RATA`);
    });

    const rows: string[][] = [];
    horizontalStudents.forEach((student, idx) => {
      const row: string[] = [
        String(idx + 1),
        student.studentNis || "-",
        student.studentNisn || "-",
        `"${student.studentName.replace(/"/g, '""')}"`
      ];

      activeSubjects.forEach(sub => {
        const subData = student.subjectScores.get(sub.id);
        activeColumns.forEach(col => {
          const sc = subData?.scores[col.sequence]?.score;
          if (sc !== null && sc !== undefined) {
            row.push(String(sc));
          } else {
            row.push("-");
          }
        });
        row.push(subData?.avg !== null && subData?.avg !== undefined ? String(subData.avg) : "-");
      });

      rows.push(row);
    });

    const csvContent = "data:text/csv;charset=utf-8,\uFEFF" + [headers.join(","), ...rows.map(e => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    const classNameClean = (currentClassObject?.name || "Kelas").replace(/\s+/g, "_");
    const semesterSuffix =
      selectedSeqFilter === "ALL"
        ? "Semua_Semester"
        : `Sem_${selectedSeqFilter}`;
    link.setAttribute("download", `Leger_Nilai_${classNameClean}_${semesterSuffix}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    toast("File Leger berhasil didownload!", "success");
  };

  if (!isLoading && !isHomeroomLoading && !canAccessLeger) {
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
            Halaman <strong>Leger Nilai e-Rapor</strong> hanya dapat diakses oleh Administrator, Pimpinan, Wali Kelas, atau Guru Mata Pelajaran.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto pb-24">
      {/* Top Banner / Title */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-slate-200 dark:border-zinc-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3.5 bg-gradient-to-br from-emerald-500 to-teal-600 text-white rounded-2xl shadow-md">
            <Layers className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-2">
              Leger Nilai e-Rapor
              <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                Multi-Semester
              </span>
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Rekapitulasi histori perkembangan nilai siswa sepanjang jenjang SMP Alkarim Rasyid.
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {(isWaliKelas || isAdminOrPimpinan) && (
            <button
              onClick={() => setIsHistoricalModalOpen(true)}
              className="px-3.5 py-2 text-xs font-bold bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 rounded-xl transition-all flex items-center gap-2 cursor-pointer shadow-2xs"
            >
              <History className="w-4 h-4" />
              Input Nilai Historis
            </button>
          )}

          <button
            onClick={handleExportExcel}
            className="px-3.5 py-2 text-xs font-bold bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 text-slate-700 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700 rounded-xl transition-all flex items-center gap-2 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            Export Excel
          </button>

          <button
            onClick={() => setIsPrintModalOpen(true)}
            className="px-3.5 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-sm transition-all flex items-center gap-2 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Cetak Leger
          </button>
        </div>
      </div>

      {/* Role Banner Info */}
      {isPureGuru && (
        <div className="p-4 bg-indigo-500/10 border border-indigo-500/30 rounded-2xl flex items-start gap-3 text-xs text-indigo-900 dark:text-indigo-200">
          <Info className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Akses Leger Guru Mata Pelajaran:</span> Menampilkan khusus mata pelajaran yang Anda ampu berdasarkan penugasan mengajar. Anda tidak dapat melihat nilai mata pelajaran lain demi privasi dan keamanan data e-Rapor.
          </div>
        </div>
      )}

      {isWaliKelas && (
        <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl flex items-start gap-3 text-xs text-emerald-900 dark:text-emerald-200">
          <UserCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Akses Wali Kelas ({currentClassObject?.name}):</span> Anda memiliki wewenang untuk memantau seluruh mata pelajaran yang diikuti oleh siswa dalam kelas Anda. Anda juga dapat menginput nilai historis semester terdahulu, namun nilai resmi e-Rapor semester aktif milik Guru Mapel terlindungi dari perubahan langsung.
          </div>
        </div>
      )}

      {/* Filters Bar */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-slate-200 dark:border-zinc-800 shadow-sm space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* 1. Tahun Ajaran */}
          <div>
            <label className="text-[11px] font-bold text-slate-600 dark:text-zinc-400 block mb-1">
              Tahun Ajaran
            </label>
            <select
              value={selectedAcademicYearId}
              onChange={(e) => setSelectedAcademicYearId(e.target.value)}
              className="w-full text-xs p-2.5 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-bold text-slate-800 dark:text-zinc-100"
            >
              {academicYears.map((ay) => (
                <option key={ay.id} value={ay.id}>
                  {ay.name || ay.year} {ay.isActive ? "(Aktif)" : ""}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Pilih Kelas */}
          <div>
            <label className="text-[11px] font-bold text-slate-600 dark:text-zinc-400 block mb-1">
              Pilih Kelas {isWaliKelas && "(Terkunci — Wali Kelas)"}
            </label>
            <select
              value={selectedClassId}
              onChange={(e) => {
                const nextId = e.target.value;
                if (isWaliKelas && !classes.some(c => c.classId === nextId || c.id === nextId)) {
                  return;
                }
                setSelectedClassId(nextId);
              }}
              disabled={isWaliKelas && classes.length <= 1}
              className="w-full text-xs p-2.5 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-bold text-slate-800 dark:text-zinc-100 disabled:opacity-80 disabled:cursor-not-allowed"
            >
              {classes.map((cls) => (
                <option key={cls.id} value={cls.classId || cls.id}>
                  Kelas {cls.name}
                </option>
              ))}
            </select>
          </div>

          {/* 3. Pilih Mapel (if not restricted pure guru or if pure guru has > 1 mapel) */}
          <div>
            <label className="text-[11px] font-bold text-slate-600 dark:text-zinc-400 block mb-1">
              Mata Pelajaran
            </label>
            {isPureGuru && pureGuruSubjects.length === 1 ? (
              <div className="w-full text-xs p-2.5 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 rounded-xl font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="truncate">{pureGuruSubjects[0].name} ({getSubjectGroupType(pureGuruSubjects[0])})</span>
              </div>
            ) : (
              <select
                value={selectedSubjectId}
                onChange={(e) => setSelectedSubjectId(e.target.value)}
                className="w-full text-xs p-2.5 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-bold text-slate-800 dark:text-zinc-100"
              >
                {!isPureGuru && <option value="ALL">Semua Mata Pelajaran</option>}
                {subjects
                  .filter(sub => {
                    if (isPureGuru && teacherAllowedSubjectIds) {
                      if (!teacherAllowedSubjectIds.includes(sub.id)) return false;
                    }
                    if (!isSubjectReportVisible(sub)) return false;
                    const grp = getSubjectGroupType(sub);
                    if (subjectTypeFilter === "UMUM" && grp !== "UMUM") return false;
                    if (subjectTypeFilter === "PONDOK" && grp !== "KEPESANTRENAN") return false;
                    return true;
                  })
                  .map((sub) => {
                    const grpType = getSubjectGroupType(sub);
                    return (
                      <option key={sub.id} value={sub.id}>
                        {sub.name} ({grpType})
                      </option>
                    );
                  })}
              </select>
            )}
          </div>

          {/* 4. Jenis Mapel Tabs */}
          <div>
            <label className="text-[11px] font-bold text-slate-600 dark:text-zinc-400 block mb-1">
              Klasifikasi Kurikulum
            </label>
            <select
              value={subjectTypeFilter}
              onChange={(e) => setSubjectTypeFilter(e.target.value as any)}
              className="w-full text-xs p-2.5 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-bold text-slate-800 dark:text-zinc-100"
            >
              <option value="ALL">Semua (Umum & Kepesantrenan)</option>
              <option value="UMUM">Mata Pelajaran UMUM saja</option>
              <option value="PONDOK">Mata Pelajaran KEPESANTRENAN saja</option>
            </select>
          </div>

          {/* 5. Filter Semester View */}
          <div>
            <label className="text-[11px] font-bold text-slate-600 dark:text-zinc-400 block mb-1">
              Filter Semester
            </label>
            <select
              value={selectedSeqFilter}
              onChange={(e) => {
                const raw = e.target.value;
                if (raw === "ALL") {
                  setUserChoseAllSemesters(true);
                  setSelectedSeqFilter("ALL");
                } else {
                  setUserChoseAllSemesters(false);
                  setSelectedSeqFilter(Number(raw));
                }
              }}
              className="w-full text-xs p-2.5 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-bold text-slate-800 dark:text-zinc-100"
            >
              <option value="ALL">Semua Semester (Matriks Leger)</option>
              {legerColumns.map((col) => (
                <option key={col.sequence} value={col.sequence}>
                  {col.label} — {col.subLabel || ""}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Grade-to-Semester Mapping Context Strip */}
        {currentGradeToken && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-zinc-800/60 border border-slate-200/80 dark:border-zinc-700/70 text-[11px] text-slate-600 dark:text-zinc-300">
            <div className="flex items-center gap-2">
              <Calendar className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                Pemetaan <strong className="text-slate-800 dark:text-zinc-100">Kelas {currentGradeToken}</strong>
                {selectedAcademicYearObj?.name ? ` · TA ${selectedAcademicYearObj.name}` : ""}:{" "}
                Ganjil = <strong>Sem {currentGradeToken === "IX" ? 5 : currentGradeToken === "VIII" ? 3 : 1}</strong>,{" "}
                Genap = <strong>Sem {currentGradeToken === "IX" ? 6 : currentGradeToken === "VIII" ? 4 : 2}</strong>
              </span>
            </div>
            <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
              {selectedSeqFilter === "ALL"
                ? `Menampilkan ${activeColumns.length} Semester`
                : activeColumns[0]
                ? `Aktif: ${activeColumns[0].label} (${activeColumns[0].subLabel || ""})`
                : ""}
            </span>
          </div>
        )}

        {/* Search Input */}
        <div className="relative pt-1">
          <Search className="w-4 h-4 absolute left-3 top-4 text-slate-400" />
          <input
            type="text"
            placeholder="Cari berdasarkan nama siswa, NIS, atau nama mata pelajaran..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl text-slate-800 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-slate-200 dark:border-zinc-800 shadow-sm flex items-center gap-3">
          <div className="p-3 bg-blue-500/10 text-blue-600 dark:text-blue-400 rounded-xl">
            <UserCheck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400 font-semibold">Total Siswa Kelas</p>
            <p className="text-lg font-extrabold text-slate-800 dark:text-zinc-100 tabular-nums">{legerStats.totalStudents} Siswa</p>
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-slate-200 dark:border-zinc-800 shadow-sm flex items-center gap-3">
          <div className="p-3 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 rounded-xl">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400 font-semibold">Mapel Terdata</p>
            <p className="text-lg font-extrabold text-slate-800 dark:text-zinc-100 tabular-nums">{legerStats.totalSubjects} Mapel</p>
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-slate-200 dark:border-zinc-800 shadow-sm flex items-center gap-3">
          <div className="p-3 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-xl">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400 font-semibold">
              {selectedSeqFilter === "ALL" ? "Kelengkapan Leger" : `Kelengkapan Sem ${selectedSeqFilter}`}
            </p>
            <p className="text-lg font-extrabold text-slate-800 dark:text-zinc-100 tabular-nums">
              {selectedSeqFilter === "ALL"
                ? legerStats.completePercentage
                : legerStats.semesterCompleteness[selectedSeqFilter] ?? 0}%
            </p>
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-slate-200 dark:border-zinc-800 shadow-sm flex items-center gap-3">
          <div className="p-3 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-xl">
            <Calendar className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400 font-semibold">Jumlah Semester</p>
            <p className="text-lg font-extrabold text-slate-800 dark:text-zinc-100">{legerColumns.length} Semester</p>
          </div>
        </div>
      </div>

      {/* Semester Completeness Breakdown */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-slate-200 dark:border-zinc-800 shadow-sm space-y-2">
        <h4 className="text-xs font-bold text-slate-800 dark:text-zinc-200 flex items-center gap-2">
          <Calendar className="w-4 h-4 text-emerald-600" />
          Status Kelengkapan Nilai per Semester
        </h4>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 pt-1">
          {legerColumns.map((col) => {
            const pct = legerStats.semesterCompleteness[col.sequence] || 0;
            const isFull = pct === 100;
            const isPartial = pct > 0 && pct < 100;
            return (
              <div
                key={col.sequence}
                className={`p-2.5 rounded-xl border flex flex-col justify-between ${
                  isFull
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300"
                    : isPartial
                    ? "bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300"
                    : "bg-slate-100 dark:bg-zinc-800 border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-400"
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span>{col.label}</span>
                  {isFull ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  ) : isPartial ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-slate-400" />
                  )}
                </div>
                <div className="mt-1 flex items-baseline justify-between text-xs font-extrabold">
                  <span>{pct}%</span>
                  <span className="text-[10px] font-normal opacity-80">{col.subLabel}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Leger Table View */}
      {isLoading ? (
        <div className="bg-white dark:bg-zinc-900 rounded-2xl p-12 border border-slate-200 dark:border-zinc-800 text-center text-slate-500 dark:text-zinc-400">
          <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-emerald-600" />
          Memuat matriks Leger Nilai...
        </div>
      ) : horizontalStudents.length === 0 ? (
        <div className="bg-white dark:bg-zinc-900 rounded-2xl p-12 border border-slate-200 dark:border-zinc-800 text-center space-y-3">
          <Info className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-bold text-slate-700 dark:text-zinc-300">Tidak ada data Leger ditemukan.</p>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            Pastikan siswa dan mata pelajaran sudah terdaftar pada kelas yang dipilih, atau coba sesuaikan filter pencarian.
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 shadow-sm overflow-hidden flex flex-col">
          <div className="p-4 border-b border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-xs font-bold text-slate-800 dark:text-zinc-200 flex items-center gap-2">
              Matriks Leger Kelas {currentClassObject?.name || selectedClassId}
              <span className="text-[11px] text-slate-500 dark:text-zinc-400 font-normal">
                ({horizontalStudents.length} Siswa, {activeSubjects.length} Mata Pelajaran)
              </span>
            </h3>

            {/* Legend */}
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold">
              <span className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span> e-Rapor Resmi
              </span>
              <span className="flex items-center gap-1.5 text-blue-700 dark:text-blue-400">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-500"></span> Nilai Historis
              </span>
              <span className="flex items-center gap-1.5 text-slate-500 dark:text-zinc-400">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-300 dark:bg-zinc-700"></span> Belum Diisi
              </span>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[70vh] relative">
            <table className="w-full text-left text-xs border-separate border-spacing-0">
              <thead>
                {/* Header Row 1: Fixed Corner Columns & Subject Groups */}
                <tr className="bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 font-bold border-b border-slate-200 dark:border-zinc-700">
                  <th
                    rowSpan={2}
                    className="sticky top-0 left-0 z-40 bg-slate-100 dark:bg-zinc-800 p-2.5 text-center w-[50px] min-w-[50px] max-w-[50px] border-r border-b border-slate-200 dark:border-zinc-700"
                  >
                    No
                  </th>
                  <th
                    rowSpan={2}
                    className="sticky top-0 left-[50px] z-40 bg-slate-100 dark:bg-zinc-800 p-2.5 text-center w-[90px] min-w-[90px] max-w-[90px] border-r border-b border-slate-200 dark:border-zinc-700"
                  >
                    NIS
                  </th>
                  <th
                    rowSpan={2}
                    className="sticky top-0 left-[140px] z-40 bg-slate-100 dark:bg-zinc-800 p-2.5 text-left w-[220px] min-w-[220px] max-w-[220px] border-r-2 border-b border-slate-300 dark:border-zinc-700 shadow-[4px_0_10px_-2px_rgba(0,0,0,0.12)]"
                  >
                    Nama Siswa
                  </th>

                  {activeSubjects.map((sub) => {
                    const short = getSubjectShortName(sub);
                    const subType = getSubjectGroupType(sub);
                    const isPondok = subType === "KEPESANTRENAN";
                    const colSpan = activeColumns.length + 1; // S1..Sn + RATA

                    return (
                      <th
                        key={sub.id}
                        colSpan={colSpan}
                        title={`${sub.name} (${isPondok ? "Kepesantrenan" : "Umum"})`}
                        className={`sticky top-0 z-30 p-2 text-center border-l-2 border-b border-slate-300 dark:border-zinc-700 h-[40px] ${
                          isPondok
                            ? "bg-amber-100 dark:bg-amber-950 text-amber-950 dark:text-amber-200"
                            : "bg-slate-100 dark:bg-zinc-800 text-slate-800 dark:text-zinc-200"
                        }`}
                      >
                        <div className="font-extrabold uppercase tracking-wide truncate max-w-[220px] mx-auto text-xs">
                          {short}
                        </div>
                        <div className="text-[10px] font-normal text-slate-500 dark:text-zinc-400 truncate max-w-[200px] mx-auto">
                          {sub.name}
                        </div>
                      </th>
                    );
                  })}

                  <th
                    rowSpan={2}
                    className="sticky top-0 right-0 z-40 bg-slate-100 dark:bg-zinc-800 p-2.5 text-center w-[56px] min-w-[56px] max-w-[56px] border-l border-b border-slate-200 dark:border-zinc-700 shadow-[-2px_0_4px_rgba(0,0,0,0.05)]"
                  >
                    Aksi
                  </th>
                </tr>

                {/* Header Row 2: Subcolumns (Semesters + Rata) */}
                <tr className="bg-slate-50 dark:bg-zinc-850 text-slate-600 dark:text-zinc-300 font-semibold border-b border-slate-200 dark:border-zinc-700 text-[11px]">
                  {activeSubjects.map((sub) => (
                    <React.Fragment key={`sub_sub_${sub.id}`}>
                      {activeColumns.map((col) => (
                        <th
                          key={`${sub.id}_col_${col.sequence}`}
                          className="sticky top-[40px] z-30 bg-slate-50 dark:bg-zinc-850 p-1.5 text-center min-w-[48px] border-l border-b border-slate-200 dark:border-zinc-700"
                        >
                          <span title={col.subLabel}>{col.label}</span>
                        </th>
                      ))}
                      <th
                        key={`${sub.id}_avg`}
                        className="sticky top-[40px] z-30 bg-slate-200 dark:bg-zinc-800 p-1.5 text-center min-w-[54px] font-bold text-slate-800 dark:text-zinc-100 border-l border-r border-b border-slate-300 dark:border-zinc-700"
                      >
                        RATA
                      </th>
                    </React.Fragment>
                  ))}
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/60">
                {horizontalStudents.map((student, idx) => (
                  <tr
                    key={student.studentId}
                    className="group hover:bg-slate-50 dark:hover:bg-zinc-800 transition-colors"
                  >
                    {/* Sticky No */}
                    <td className="sticky left-0 z-20 bg-white dark:bg-zinc-900 group-hover:bg-slate-50 dark:group-hover:bg-zinc-800 p-2.5 text-center text-slate-500 font-medium w-[50px] min-w-[50px] max-w-[50px] border-r border-b border-slate-200 dark:border-zinc-800">
                      {idx + 1}
                    </td>

                    {/* Sticky NIS */}
                    <td className="sticky left-[50px] z-20 bg-white dark:bg-zinc-900 group-hover:bg-slate-50 dark:group-hover:bg-zinc-800 p-2.5 text-center font-mono text-[11px] text-slate-600 dark:text-zinc-400 w-[90px] min-w-[90px] max-w-[90px] border-r border-b border-slate-200 dark:border-zinc-800">
                      {student.studentNis || "—"}
                    </td>

                    {/* Sticky Nama Siswa */}
                    <td className="sticky left-[140px] z-20 bg-white dark:bg-zinc-900 group-hover:bg-slate-50 dark:group-hover:bg-zinc-800 p-2.5 font-semibold text-slate-800 dark:text-zinc-100 w-[220px] min-w-[220px] max-w-[220px] border-r-2 border-b border-slate-300 dark:border-zinc-700 shadow-[4px_0_10px_-2px_rgba(0,0,0,0.12)]">
                      <div className="truncate max-w-[210px]" title={student.studentName}>
                        {student.studentName}
                      </div>
                      {student.studentNisn && (
                        <div className="text-[10px] text-slate-400 font-normal">NISN: {student.studentNisn}</div>
                      )}
                    </td>

                    {/* Subject Columns */}
                    {activeSubjects.map((sub) => {
                      const subData = student.subjectScores.get(sub.id);

                      return (
                        <React.Fragment key={`cell_${student.studentId}_${sub.id}`}>
                          {activeColumns.map((col) => {
                            const scoreItem = subData?.scores[col.sequence];
                            const hasScore = scoreItem && scoreItem.score !== null && scoreItem.score !== undefined;
                            const isERapor = scoreItem?.source === "ERAPOR";

                            return (
                              <td
                                key={`${student.studentId}_${sub.id}_${col.sequence}`}
                                onClick={() => {
                                  if (!isPureGuru) {
                                    openHistoricalForEntry(
                                      student.studentId,
                                      sub.id,
                                      col.sequence,
                                      scoreItem?.score
                                    );
                                  }
                                }}
                                className={`p-1.5 text-center border-l border-b border-slate-200 dark:border-zinc-800 transition-all group/cell ${
                                  isPureGuru
                                    ? "cursor-default"
                                    : "cursor-pointer hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                                }`}
                                title={
                                  isPureGuru
                                    ? `${student.studentName} - ${sub.name} (${col.label})`
                                    : `Klik untuk input/edit: ${student.studentName} - ${sub.name} (${col.label})`
                                }
                              >
                                {hasScore ? (
                                  <span
                                    className={`inline-block text-[11px] font-bold px-1.5 py-0.5 rounded ${
                                      isERapor
                                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                                        : "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300"
                                    }`}
                                  >
                                    {scoreItem.score}
                                  </span>
                                ) : (
                                  <span className="text-slate-300 dark:text-zinc-600 font-bold group-hover/cell:text-emerald-600">
                                    —
                                  </span>
                                )}
                              </td>
                            );
                          })}

                          {/* Subject Average */}
                          <td className="p-1.5 text-center font-bold text-slate-800 dark:text-zinc-100 bg-slate-50 dark:bg-zinc-850/60 border-l border-r border-b border-slate-300 dark:border-zinc-700 text-[11px]">
                            {subData?.avg !== null && subData?.avg !== undefined ? subData.avg : "—"}
                          </td>
                        </React.Fragment>
                      );
                    })}

                    {/* Action Button */}
                    <td className="sticky right-0 z-20 bg-white dark:bg-zinc-900 group-hover:bg-slate-50 dark:group-hover:bg-zinc-800 p-2 text-center w-[56px] min-w-[56px] max-w-[56px] border-l border-b border-slate-200 dark:border-zinc-800 shadow-[-2px_0_4px_rgba(0,0,0,0.05)]">
                      <button
                        onClick={() => setSelectedStudentForDetail(student.studentId)}
                        className="p-1.5 text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-zinc-800 rounded-lg transition-all"
                        title="Lihat Riwayat Nilai Lengkap Siswa"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL 1: Input Nilai Historis */}
      {isHistoricalModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-2xl max-w-lg w-full border border-slate-200 dark:border-zinc-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 pb-3">
              <h3 className="text-base font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-2">
                <History className="w-5 h-5 text-amber-600" />
                Input Nilai Historis Leger
              </h3>
              <button
                onClick={() => setIsHistoricalModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveHistorical} className="space-y-4 text-xs">
              {/* Siswa */}
              <div>
                <label className="font-bold text-slate-700 dark:text-zinc-300 block mb-1">
                  Pilih Siswa <span className="text-rose-500">*</span>
                </label>
                <select
                  value={historicalFormData.studentId}
                  onChange={(e) => setHistoricalFormData({ ...historicalFormData, studentId: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-bold"
                  required
                >
                  <option value="">-- Pilih Siswa --</option>
                  {studentGroupedEntries.map(s => (
                    <option key={s.entries[0].studentId} value={s.entries[0].studentId}>
                      {s.studentName} (NIS: {s.studentNis || "—"})
                    </option>
                  ))}
                </select>
              </div>

              {/* Mapel */}
              <div>
                <label className="font-bold text-slate-700 dark:text-zinc-300 block mb-1">
                  Mata Pelajaran <span className="text-rose-500">*</span>
                </label>
                <select
                  value={historicalFormData.subjectId}
                  onChange={(e) => setHistoricalFormData({ ...historicalFormData, subjectId: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-bold"
                  required
                >
                  <option value="">-- Pilih Mata Pelajaran --</option>
                  {subjects
                    .filter(sub => {
                      if (isPureGuru && teacherAllowedSubjectIds) {
                        return teacherAllowedSubjectIds.includes(sub.id);
                      }
                      return true;
                    })
                    .map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.group || "Umum"})
                      </option>
                    ))}
                </select>
              </div>

              {/* Semester Sequence */}
              <div>
                <label className="font-bold text-slate-700 dark:text-zinc-300 block mb-1">
                  Semester Target <span className="text-rose-500">*</span>
                </label>
                <select
                  value={historicalFormData.semesterSequence}
                  onChange={(e) => setHistoricalFormData({ ...historicalFormData, semesterSequence: Number(e.target.value) })}
                  className="w-full p-2.5 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-bold"
                  required
                >
                  {legerColumns.map(col => (
                    <option key={col.sequence} value={col.sequence}>
                      {col.label} ({col.subLabel || ''})
                    </option>
                  ))}
                </select>
              </div>

              {/* Score */}
              <div>
                <label className="font-bold text-slate-700 dark:text-zinc-300 block mb-1">
                  Nilai Rapor Historis (0 - 100) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  value={historicalFormData.score}
                  onChange={(e) => setHistoricalFormData({ ...historicalFormData, score: e.target.value })}
                  placeholder="Contoh: 85.5"
                  className="w-full p-2.5 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-bold"
                  required
                />
              </div>

              {/* Catatan / Alasan */}
              <div>
                <label className="font-bold text-slate-700 dark:text-zinc-300 block mb-1">
                  Alasan / Catatan
                </label>
                <input
                  type="text"
                  value={historicalFormData.reason}
                  onChange={(e) => setHistoricalFormData({ ...historicalFormData, reason: e.target.value })}
                  placeholder="Contoh: Pengisian nilai sebelum sistem e-Rapor aktif"
                  className="w-full p-2.5 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
                />
              </div>

              <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Nilai historis akan diberi penanda <strong className="font-extrabold">HISTORICAL</strong> dan disimpan terpisah dari engine e-Rapor aktif tanpa mengubah perhitungan e-Rapor resmi semester aktif.
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsHistoricalModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold rounded-xl bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400 hover:bg-slate-200"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingHistorical}
                  className="px-4 py-2 text-xs font-bold rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 shadow-md"
                >
                  {isSavingHistorical ? "Menyimpan..." : "Simpan Nilai Historis"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Detail Riwayat Nilai Siswa */}
      {activeStudentDetail && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-2xl max-w-3xl w-full border border-slate-200 dark:border-zinc-800 shadow-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-2">
                  <Award className="w-5 h-5 text-emerald-600" />
                  Riwayat Perkembangan Akademik Siswa
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  {activeStudentDetail.studentName} (NIS: {activeStudentDetail.studentNis || "—"}) — Kelas {currentClassObject?.name || selectedClassId}
                </p>
              </div>
              <button
                onClick={() => setSelectedStudentForDetail(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-zinc-800 border-b border-slate-200 dark:border-zinc-800 font-bold text-slate-700 dark:text-zinc-300">
                    <th className="p-3">Mata Pelajaran</th>
                    <th className="p-3 w-24">Jenis</th>
                    {legerColumns.map(col => (
                      <th key={col.sequence} className="p-3 text-center w-20 border-l border-slate-200 dark:border-zinc-800">
                        {col.label}
                      </th>
                    ))}
                    <th className="p-3 text-center w-20 border-l border-slate-200 dark:border-zinc-800">Rata2</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {activeStudentDetail.entries.map(entry => {
                    let total = 0;
                    let count = 0;

                    legerColumns.forEach(col => {
                      const item = entry.semesterScores[col.sequence];
                      if (item && item.score !== null) {
                        total += item.score;
                        count++;
                      }
                    });

                    const avg = count > 0 ? (total / count).toFixed(1) : "—";

                    return (
                      <tr key={entry.subjectId} className="hover:bg-slate-50 dark:hover:bg-zinc-800/40">
                        <td className="p-3 font-semibold text-slate-800 dark:text-zinc-200">
                          {entry.subjectName}
                        </td>
                        <td className="p-3 text-slate-500">
                          {entry.subjectType === "PONDOK" ? "Pesantren" : "Umum"}
                        </td>

                        {legerColumns.map(col => {
                          const item = entry.semesterScores[col.sequence];
                          const hasScore = item && item.score !== null;
                          const isERapor = item?.source === "ERAPOR";

                          return (
                            <td key={col.sequence} className="p-3 text-center border-l border-slate-200 dark:border-zinc-800">
                              {hasScore ? (
                                <span
                                  className={`px-2 py-0.5 rounded font-bold ${
                                    isERapor
                                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                                      : "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300"
                                  }`}
                                >
                                  {item.score}
                                </span>
                              ) : (
                                <span className="text-slate-300 dark:text-zinc-600">—</span>
                              )}
                            </td>
                          );
                        })}

                        <td className="p-3 text-center font-extrabold text-slate-800 dark:text-zinc-100 border-l border-slate-200 dark:border-zinc-800">
                          {avg}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-200 dark:border-zinc-800">
              <button
                onClick={() => setSelectedStudentForDetail(null)}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-200"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: Cetak Leger Preview Modal */}
      {isPrintModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-2xl max-w-4xl w-full border border-slate-200 dark:border-zinc-800 shadow-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-2">
                  <Printer className="w-5 h-5 text-emerald-600" />
                  Cetak Leger Nilai Rapor Kelas {currentClassObject?.name || selectedClassId}
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  Format Siap Cetak (Landscape) — SIMAK SMP Alkarim Rasyid Solok
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="px-3.5 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-sm transition-all flex items-center gap-1.5"
                >
                  <Printer className="w-4 h-4" /> Cetak Sekarang
                </button>
                <button
                  onClick={() => setIsPrintModalOpen(false)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Printable Area */}
            <div className="p-6 bg-white text-slate-900 rounded-xl border border-slate-200 space-y-4 font-sans print:p-0 print:border-none">
              {/* Header Kop */}
              <div className="text-center border-b-2 border-slate-800 pb-3 space-y-1">
                <h2 className="text-base font-extrabold uppercase tracking-wide">LEGER NILAI E-RAPOR KURIKULUM MERDEKA</h2>
                <h3 className="text-sm font-bold uppercase">SMP ALKARIM RASYID SOLOK</h3>
                <p className="text-xs text-slate-600">
                  Kelas: {currentClassObject?.name || selectedClassId}
                  {currentGradeToken ? ` (Tingkat ${currentGradeToken})` : ""}
                  {selectedAcademicYearObj?.name ? ` | Tahun Ajaran: ${selectedAcademicYearObj.name}` : ""}
                  {" | "}
                  {selectedSeqFilter === "ALL"
                    ? "Semua Semester (Multi-Semester)"
                    : activeColumns[0]
                    ? `${activeColumns[0].label} — ${activeColumns[0].subLabel || ""}`
                    : `Sem ${selectedSeqFilter}`}
                </p>
              </div>

              {/* Table */}
              <table className="w-full text-left text-[11px] border-collapse border border-slate-800">
                <thead>
                  <tr className="bg-slate-100 font-bold border-b border-slate-800">
                    <th className="p-2 border-r border-slate-800 text-center w-8">No</th>
                    <th className="p-2 border-r border-slate-800">NIS</th>
                    <th className="p-2 border-r border-slate-800">Nama Siswa</th>
                    <th className="p-2 border-r border-slate-800">Mata Pelajaran</th>
                    {activeColumns.map(col => (
                      <th key={col.sequence} className="p-2 border-r border-slate-800 text-center">
                        <div>{col.label}</div>
                        {col.subLabel && (
                          <div className="text-[9px] font-normal text-slate-600">{col.subLabel}</div>
                        )}
                      </th>
                    ))}
                    <th className="p-2 text-center w-16">Rata-rata</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {filteredEntries.map((entry, idx) => {
                    let sum = 0;
                    let count = 0;

                    activeColumns.forEach(col => {
                      const item = entry.semesterScores[col.sequence];
                      if (item && item.score !== null) {
                        sum += item.score;
                        count++;
                      }
                    });

                    const avg = count > 0 ? (sum / count).toFixed(1) : "—";

                    return (
                      <tr key={`${entry.studentId}_${entry.subjectId}_print`}>
                        <td className="p-1.5 text-center border-r border-slate-800">{idx + 1}</td>
                        <td className="p-1.5 border-r border-slate-800">{entry.studentNis || "—"}</td>
                        <td className="p-1.5 border-r border-slate-800 font-semibold">{entry.studentName}</td>
                        <td className="p-1.5 border-r border-slate-800">{entry.subjectName}</td>
                        {activeColumns.map(col => {
                          const item = entry.semesterScores[col.sequence];
                          return (
                            <td key={col.sequence} className="p-1.5 text-center border-r border-slate-800">
                              {item?.score !== null && item?.score !== undefined ? item.score : "—"}
                            </td>
                          );
                        })}
                        <td className="p-1.5 text-center font-bold">{avg}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {/* Signatures */}
              <div className="pt-8 flex justify-between text-xs font-semibold">
                <div className="text-center">
                  <p>Mengetahui,</p>
                  <p>Kepala SMP Alkarim Rasyid</p>
                  <div className="h-16"></div>
                  <p className="font-bold underline">H. Abdullah, M.Pd.</p>
                </div>
                <div className="text-center">
                  <p>Solok, {new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}</p>
                  <p>Wali Kelas {currentClassObject?.name || selectedClassId}</p>
                  <div className="h-16"></div>
                  <p className="font-bold underline">{user?.name || "Wali Kelas"}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
