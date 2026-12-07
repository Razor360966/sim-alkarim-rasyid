import React, { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { curriculumMatrixService } from "../services/curriculumMatrixService";
import { subjectService } from "../services/subjectService";
import { teacherService } from "../services/teacherService";
import { classService } from "../services/classService";
import { academicYearService } from "../services/academicYear.service";
import { semesterService } from "../services/semester.service";
import { teacherAssignmentService } from "../services/teacherAssignment.service";
import { CurriculumMatrix, Subject, Teacher, Class, AcademicYear, Semester, TeacherAssignment } from "../types";
import { normalizeGradeLevel } from "../utils/gradeLevelHelper";
import { Loading } from "../components/Loading";
import { Dialog } from "../components/Dialog";
import { exportToExcel, exportToPDF } from "../utils/exportUtils";
import { 
  BookOpen, 
  Plus, 
  Trash2, 
  Search, 
  ChevronDown, 
  Check, 
  X, 
  AlertCircle, 
  School, 
  FileDown, 
  TableProperties, 
  Save, 
  HelpCircle,
  AlertTriangle,
  RefreshCw,
  Calendar,
  History,
  UserCheck,
  Clock
} from "lucide-react";
import { getTodayDateString, getPreviousDayString } from "../services/teacherAssignment.service";

// ==========================================
// Custom Searchable Teacher Dropdown Component
// ==========================================
interface TeacherDropdownProps {
  currentTeacherId: string;
  currentTeacherName: string;
  teachers: Teacher[];
  onSelect: (id: string, name: string) => void;
  disabled?: boolean;
}

const TeacherDropdown: React.FC<TeacherDropdownProps> = ({
  currentTeacherId,
  currentTeacherName,
  teachers,
  onSelect,
  disabled = false
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const filteredTeachers = useMemo(() => {
    if (!searchQuery.trim()) return teachers;
    const query = searchQuery.toLowerCase().trim();
    return teachers.filter(t => {
      const fullName = `${t.frontTitle ? t.frontTitle + " " : ""}${t.name || ""}${t.backTitle ? ", " + t.backTitle : ""}`.toLowerCase();
      const nick = (t.nickName || "").toLowerCase();
      const niy = (t.niy || "").toLowerCase();
      return fullName.includes(query) || nick.includes(query) || niy.includes(query);
    });
  }, [teachers, searchQuery]);

  const displayName = useMemo(() => {
    if (!currentTeacherId) return "";
    const found = teachers.find(t => t.id === currentTeacherId);
    if (found) {
      return `${found.frontTitle ? found.frontTitle + " " : ""}${found.name}${found.backTitle ? ", " + found.backTitle : ""}`;
    }
    return currentTeacherName || "Guru tidak ditemukan";
  }, [currentTeacherId, currentTeacherName, teachers]);

  const handleSelect = (t: Teacher) => {
    const nameWithTitles = `${t.frontTitle ? t.frontTitle + " " : ""}${t.name}${t.backTitle ? ", " + t.backTitle : ""}`;
    onSelect(t.id, nameWithTitles);
    setIsOpen(false);
    setSearchQuery("");
  };

  return (
    <div className="relative w-full" ref={dropdownRef}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen(!isOpen)}
        className={`w-full flex items-center justify-between px-3 py-2 text-left bg-white dark:bg-zinc-900 border rounded-xl text-xs font-semibold shadow-xs transition-colors cursor-pointer ${
          !currentTeacherId 
            ? "border-amber-300 dark:border-amber-900/60 text-amber-700 dark:text-amber-400 bg-amber-50/20 dark:bg-amber-950/5 hover:border-amber-400" 
            : "border-gray-200 dark:border-zinc-850 text-gray-700 dark:text-zinc-300 hover:border-gray-300 dark:hover:border-zinc-750"
        } disabled:opacity-50 disabled:cursor-not-allowed`}
      >
        <span className="truncate flex items-center gap-1.5">
          {!currentTeacherId && <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" />}
          {displayName || <span className="italic text-gray-400 dark:text-zinc-500 font-normal">Pilih Guru Pengampu...</span>}
        </span>
        <ChevronDown className={`h-4 w-4 text-gray-400 dark:text-zinc-500 shrink-0 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} />
      </button>

      {isOpen && (
        <div className="absolute right-0 left-0 mt-1.5 bg-white dark:bg-zinc-900 border border-gray-150 dark:border-zinc-800 rounded-xl shadow-xl z-50 overflow-hidden flex flex-col max-h-60">
          <div className="p-2 border-b border-gray-100 dark:border-zinc-850 shrink-0 flex items-center gap-1.5 bg-gray-50/50 dark:bg-zinc-900/50">
            <Search className="h-3.5 w-3.5 text-gray-400 dark:text-zinc-500 shrink-0" />
            <input
              type="text"
              placeholder="Cari guru pengampu..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-transparent border-0 outline-none p-0.5 text-xs text-gray-800 dark:text-zinc-100 placeholder-gray-400 dark:placeholder-zinc-500 font-medium focus:ring-0"
              autoFocus
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery("")} className="p-0.5 text-gray-400 hover:text-gray-600 dark:hover:text-zinc-200">
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <div className="flex-1 overflow-y-auto py-1">
            {filteredTeachers.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-gray-400 dark:text-zinc-500 italic">
                Guru tidak ditemukan
              </div>
            ) : (
              filteredTeachers.map((t) => {
                const fullName = `${t.frontTitle ? t.frontTitle + " " : ""}${t.name}${t.backTitle ? ", " + t.backTitle : ""}`;
                const isSelected = t.id === currentTeacherId;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleSelect(t)}
                    className={`w-full flex items-center justify-between px-3 py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-blue-50 dark:bg-blue-950/25 text-blue-600 dark:text-blue-400"
                        : "hover:bg-gray-50 dark:hover:bg-zinc-850/50 text-gray-700 dark:text-zinc-300"
                    }`}
                  >
                    <div className="truncate">
                      <div>{fullName}</div>
                      <div className="text-[10px] text-gray-400 dark:text-zinc-500 font-medium mt-0.5">NIY: {t.niy} {t.nickName ? `• "${t.nickName}"` : ""}</div>
                    </div>
                    {isSelected && <Check className="h-4 w-4 text-blue-500 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ==========================================
// Class Teacher Assignment & History Modal
// ==========================================
interface ClassTeacherAssignmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  target: {
    item: CurriculumMatrix;
    cls: Class;
    gradeLevel: "VII" | "VIII" | "IX";
    preselectedNewTeacherId?: string;
  } | null;
  academicYearId: string;
  semesterId: string;
  academicYearName?: string;
  semesterName?: string;
  teachers: Teacher[];
  teacherAssignments: TeacherAssignment[];
  onSaveSimpleAssignment: (params: {
    item: CurriculumMatrix;
    cls: Class;
    teacherId: string;
    teacherName: string;
    effectiveFrom?: string;
    notes?: string;
  }) => Promise<void>;
  onTransitionAssignment: (params: {
    item: CurriculumMatrix;
    cls: Class;
    gradeLevel?: "VII" | "VIII" | "IX";
    newTeacherId: string;
    newTeacherName: string;
    effectiveFrom: string;
    notes?: string;
  }) => Promise<void>;
  isSubmitting?: boolean;
}

const ClassTeacherAssignmentModal: React.FC<ClassTeacherAssignmentModalProps> = ({
  isOpen,
  onClose,
  target,
  academicYearId,
  semesterId,
  academicYearName,
  semesterName,
  teachers,
  teacherAssignments,
  onSaveSimpleAssignment,
  onTransitionAssignment,
  isSubmitting = false
}) => {
  const [newTeacherId, setNewTeacherId] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState(getTodayDateString());
  const [notes, setNotes] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const targetClassId = target ? (target.cls.id || target.cls.classId) : "";

  useEffect(() => {
    if (target) {
      setNewTeacherId(target.preselectedNewTeacherId || "");
      setEffectiveFrom(getTodayDateString());
      setNotes("");
      setErrorMessage("");
    }
  }, [target]);

  const resolved = useMemo(() => {
    if (!target || !academicYearId || !semesterId) return null;
    return teacherAssignmentService.resolveTeacherAssignmentSync({
      academicYearId,
      semesterId,
      subjectId: target.item.subjectId,
      classId: targetClassId,
      gradeLevel: target.gradeLevel,
      curriculumMatrixItem: target.item,
      preloadedAssignments: teacherAssignments
    });
  }, [target, academicYearId, semesterId, targetClassId, teacherAssignments]);

  const history = useMemo(() => {
    if (!target) return [];
    return teacherAssignments
      .filter(a => a.subjectId === target.item.subjectId && a.classId === targetClassId)
      .sort((a, b) => (a.effectiveFrom || "").localeCompare(b.effectiveFrom || ""));
  }, [target, targetClassId, teacherAssignments]);

  if (!target) return null;

  const hasActiveTeacher = Boolean(
    resolved?.teacherId && 
    resolved?.teacherName && 
    resolved.teacherName !== "Belum Ditentukan"
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");

    if (!newTeacherId) {
      setErrorMessage("Silakan pilih guru pengampu terlebih dahulu.");
      return;
    }

    if (!effectiveFrom) {
      setErrorMessage("Tanggal mulai berlaku wajib diisi.");
      return;
    }

    const selectedTeacherObj = teachers.find(t => t.id === newTeacherId);
    if (!selectedTeacherObj) {
      setErrorMessage("Guru yang dipilih tidak valid.");
      return;
    }

    try {
      if (hasActiveTeacher) {
        if (newTeacherId === resolved?.teacherId) {
          setErrorMessage("Guru pengganti tidak boleh sama dengan guru yang sedang aktif saat ini.");
          return;
        }

        await onTransitionAssignment({
          item: target.item,
          cls: target.cls,
          gradeLevel: target.gradeLevel,
          newTeacherId,
          newTeacherName: selectedTeacherObj.name,
          effectiveFrom,
          notes
        });
      } else {
        await onSaveSimpleAssignment({
          item: target.item,
          cls: target.cls,
          teacherId: newTeacherId,
          teacherName: selectedTeacherObj.name,
          effectiveFrom,
          notes
        });
      }
      onClose();
    } catch (err: any) {
      setErrorMessage(err.message || "Gagal menyimpan penugasan guru.");
    }
  };

  const todayStr = getTodayDateString();

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={`Penugasan Guru — ${target.item.subjectName} (${target.cls.name})`}
      size="lg"
    >
      <div className="space-y-5 font-sans">
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400 border-b border-gray-100 dark:border-zinc-800 pb-2">
          <span>{academicYearName || "Tahun Ajaran Aktif"} • {semesterName || "Semester Aktif"}</span>
          <span className="font-semibold text-blue-600 dark:text-blue-400">Jenjang Kelas {target.gradeLevel}</span>
        </div>

        {errorMessage && (
          <div className="flex items-center gap-2 p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 rounded-xl text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {hasActiveTeacher ? (
          <div className="p-3.5 bg-blue-50/70 dark:bg-blue-950/25 border border-blue-200/70 dark:border-blue-900/40 rounded-xl space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-blue-700 dark:text-blue-300 uppercase tracking-wider">
                Guru Saat Ini:
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300 border border-emerald-300/50">
                Aktif Saat Ini
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-zinc-50">
                {resolved?.teacherName}
              </h4>
              {resolved?.assignment?.effectiveFrom && (
                <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                  (Mulai {resolved.assignment.effectiveFrom})
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="p-3 bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-900/40 rounded-xl text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Belum ada guru pengampu yang ditugaskan untuk rombel kelas ini.</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5 bg-slate-50/60 dark:bg-zinc-850/40 border border-slate-200/80 dark:border-zinc-800 rounded-xl p-4">
          <h4 className="text-xs font-bold text-slate-800 dark:text-zinc-200 flex items-center gap-1.5">
            <UserCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <span>{hasActiveTeacher ? "Formulir Pergantian Guru" : "Formulir Penugasan Guru"}</span>
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-bold text-slate-700 dark:text-zinc-300 block mb-1">
                {hasActiveTeacher ? "Ganti Menjadi:" : "Guru Pengampu:"}
              </label>
              <select
                value={newTeacherId}
                onChange={(e) => setNewTeacherId(e.target.value)}
                className="w-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-750 rounded-xl p-2 text-xs text-slate-800 dark:text-zinc-100 focus:ring-1 focus:ring-blue-500 cursor-pointer"
              >
                <option value="">Pilih Guru...</option>
                {teachers
                  .filter(t => !t.isDeleted && t.status)
                  .map(t => (
                    <option key={t.id} value={t.id} disabled={hasActiveTeacher && t.id === resolved?.teacherId}>
                      {t.name} {t.niy ? `(NIY: ${t.niy})` : ""} {hasActiveTeacher && t.id === resolved?.teacherId ? "— (Sedang Aktif)" : ""}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-700 dark:text-zinc-300 block mb-1">
                Mulai Berlaku:
              </label>
              <input
                type="date"
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                className="w-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-750 rounded-xl p-2 text-xs text-slate-800 dark:text-zinc-100 focus:ring-1 focus:ring-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="text-[11px] font-bold text-slate-700 dark:text-zinc-300 block mb-1">
              Catatan:
            </label>
            <input
              type="text"
              placeholder={hasActiveTeacher ? "Contoh: Guru A digantikan karena cuti / mutasi" : "Contoh: Penugasan awal semester"}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-750 rounded-xl p-2 text-xs text-slate-800 dark:text-zinc-100 focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-xs transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{isSubmitting ? "Menyimpan..." : hasActiveTeacher ? "Simpan Pergantian" : "Simpan Penugasan"}</span>
            </button>
          </div>
        </form>

        {/* Riwayat Penugasan (History Section) */}
        <div className="space-y-2 pt-2 border-t border-gray-100 dark:border-zinc-800">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-800 dark:text-zinc-200 flex items-center gap-1.5">
              <History className="h-4 w-4 text-slate-500 dark:text-zinc-400" />
              <span>Riwayat Guru</span>
            </h4>
            <span className="text-[10px] text-slate-400 font-medium">
              Total {history.length} Penugasan
            </span>
          </div>

          {history.length === 0 ? (
            <p className="text-xs text-slate-400 dark:text-zinc-500 italic p-3 bg-slate-50 dark:bg-zinc-850/20 rounded-xl text-center">
              Belum ada riwayat penugasan tersimpan pada database untuk kombinasi rombel ini.
            </p>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto scrollbar-thin pr-1">
              {history.map((rec, idx) => {
                const isCurrentlyActive = (
                  rec.id === resolved?.assignment?.id ||
                  (rec.teacherId === resolved?.teacherId && (!rec.effectiveUntil || rec.effectiveUntil >= todayStr))
                );

                return (
                  <div
                    key={rec.id || idx}
                    className={`p-2.5 rounded-xl border transition-all ${
                      isCurrentlyActive
                        ? "bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-850/60"
                        : "bg-white dark:bg-zinc-900 border-slate-150 dark:border-zinc-800"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        {isCurrentlyActive ? (
                          <div className="p-1 rounded-full bg-emerald-500 text-white shrink-0 mt-0.5" title="Guru Aktif Saat Ini">
                            <Check className="h-3 w-3" />
                          </div>
                        ) : (
                          <div className="p-1 rounded-full bg-slate-200 dark:bg-zinc-750 text-slate-500 dark:text-zinc-400 shrink-0 mt-0.5" title="Riwayat Sebelumnya">
                            <Clock className="h-3 w-3" />
                          </div>
                        )}
                        <div>
                          <span className={`text-xs font-bold block ${isCurrentlyActive ? "text-emerald-900 dark:text-emerald-200" : "text-slate-700 dark:text-zinc-300"}`}>
                            {rec.teacherName}
                          </span>
                          <span className="text-[10px] text-slate-500 dark:text-zinc-400 font-medium block mt-0.5">
                            {rec.effectiveFrom && rec.effectiveUntil
                              ? `${rec.effectiveFrom} — ${rec.effectiveUntil}`
                              : rec.effectiveFrom
                              ? `Mulai ${rec.effectiveFrom}`
                              : "Awal Semester"}
                          </span>
                          {rec.notes && (
                            <span className="text-[10px] text-slate-400 dark:text-zinc-500 italic block mt-0.5">
                              {rec.notes}
                            </span>
                          )}
                        </div>
                      </div>

                      <span
                        className={`text-[9px] font-bold px-2 py-0.5 rounded-md whitespace-nowrap ${
                          isCurrentlyActive
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300"
                            : "bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400"
                        }`}
                      >
                        {isCurrentlyActive ? "Aktif Saat Ini" : "Riwayat"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex justify-end pt-3 border-t border-gray-100 dark:border-zinc-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-gray-200 dark:border-zinc-800 text-gray-600 dark:text-zinc-300 rounded-xl text-xs font-semibold hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </Dialog>
  );
};

const DEFAULT_EMPTY_ARRAY: any[] = [];

// ==========================================
// Main Page Component: CurriculumMatrix
// ==========================================
export const CurriculumMatrixPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { toast } = useToast();

  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<CurriculumMatrix | null>(null);
  const [newSubjectId, setNewSubjectId] = useState("");
  const [searchKeyword, setSearchKeyword] = useState("");
  const [assignmentModalTarget, setAssignmentModalTarget] = useState<{
    item: CurriculumMatrix;
    cls: Class;
    gradeLevel: "VII" | "VIII" | "IX";
    preselectedNewTeacherId?: string;
  } | null>(null);

  // Queries
  const { data: matrixItems = DEFAULT_EMPTY_ARRAY, isLoading: isLoadingMatrix } = useQuery({
    queryKey: ["curriculum_matrix"],
    queryFn: curriculumMatrixService.getCurriculumMatrix
  });

  const { data: subjects = DEFAULT_EMPTY_ARRAY, isLoading: isLoadingSubjects } = useQuery({
    queryKey: ["subjects"],
    queryFn: subjectService.getSubjects
  });

  const { data: teachers = DEFAULT_EMPTY_ARRAY, isLoading: isLoadingTeachers } = useQuery({
    queryKey: ["teachers"],
    queryFn: teacherService.getTeachers
  });

  const { data: classes = DEFAULT_EMPTY_ARRAY } = useQuery({
    queryKey: ["classes"],
    queryFn: classService.getClasses
  });

  const { data: academicYears = DEFAULT_EMPTY_ARRAY } = useQuery({
    queryKey: ["academic_years"],
    queryFn: academicYearService.getAcademicYears
  });

  const { data: semesters = DEFAULT_EMPTY_ARRAY } = useQuery({
    queryKey: ["semesters"],
    queryFn: semesterService.getSemesters
  });

  const [selectedYearId, setSelectedYearId] = useState<string>("");
  const [selectedSemesterId, setSelectedSemesterId] = useState<string>("");

  useEffect(() => {
    if (academicYears.length > 0 && !selectedYearId) {
      const active = (academicYears as AcademicYear[]).find(y => y.isActive) || academicYears[0];
      if (active) setSelectedYearId(active.id);
    }
  }, [academicYears, selectedYearId]);

  useEffect(() => {
    if (semesters.length > 0 && selectedYearId && !selectedSemesterId) {
      const yearSemesters = (semesters as Semester[]).filter(s => s.academicYearId === selectedYearId);
      const active = yearSemesters.find(s => s.isActive) || yearSemesters[0];
      if (active) setSelectedSemesterId(active.id);
    }
  }, [semesters, selectedYearId, selectedSemesterId]);

  const { data: teacherAssignments = DEFAULT_EMPTY_ARRAY, refetch: refetchTeacherAssignments } = useQuery({
    queryKey: ["teacher_assignments", selectedYearId, selectedSemesterId],
    queryFn: () => teacherAssignmentService.getTeacherAssignmentsByPeriod(selectedYearId, selectedSemesterId),
    enabled: !!selectedYearId && !!selectedSemesterId
  });

  const syncedPointersPeriodRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!selectedYearId || !selectedSemesterId || !user?.uid) return;
    if ((teacherAssignments as TeacherAssignment[]).length === 0) return;
    const key = `${selectedYearId}_${selectedSemesterId}`;
    if (syncedPointersPeriodRef.current.has(key)) return;
    syncedPointersPeriodRef.current.add(key);
    teacherAssignmentService
      .syncActiveTeacherAssignmentPointers(selectedYearId, selectedSemesterId, user.uid)
      .catch((err) => {
        console.warn("Pointer backfill skipped:", err);
        syncedPointersPeriodRef.current.delete(key);
      });
  }, [selectedYearId, selectedSemesterId, teacherAssignments, user?.uid]);

  const [isSyncing, setIsSyncing] = useState(false);
  const handleSyncAssignmentsFromMatrix = async () => {
    if (!selectedYearId || !selectedSemesterId) {
      toast("Pilih Tahun Ajaran dan Semester aktif terlebih dahulu", "error");
      return;
    }
    setIsSyncing(true);
    try {
      const result = await teacherAssignmentService.generateAssignmentsFromCurriculumMatrix(
        selectedYearId,
        selectedSemesterId,
        classes as Class[],
        matrixItems as CurriculumMatrix[],
        user?.uid,
        user?.displayName || user?.email || "Admin"
      );
      await teacherAssignmentService.syncActiveTeacherAssignmentPointers(
        selectedYearId,
        selectedSemesterId,
        user?.uid || "system"
      );
      await refetchTeacherAssignments();
      toast(
        `Sinkronisasi selesai! ${result.createdCount} penugasan baru dibuat ke teacher_assignments. (${result.skippedCount} sudah ada)`,
        "success"
      );
    } catch (err: any) {
      toast(err.message || "Gagal melakukan sinkronisasi penugasan", "error");
    } finally {
      setIsSyncing(false);
    }
  };

  const isLoading = isLoadingMatrix || isLoadingSubjects || isLoadingTeachers;

  // Keep a local copy of matrix data for rapid and optimistic updates / rollback
  const [localMatrix, setLocalMatrix] = useState<CurriculumMatrix[]>([]);
  const [showUnassignedDetails, setShowUnassignedDetails] = useState(false);

  // Calculate unassigned assignments for active period
  const unassignedAssignments = useMemo(() => {
    if (!selectedYearId || !selectedSemesterId || !matrixItems || !classes) return [];
    const list: {
      classId: string;
      className: string;
      gradeLevel: string;
      subjectId: string;
      subjectName: string;
      jp: number;
    }[] = [];

    const selectedYearObj = (academicYears as AcademicYear[]).find(
      y => y.id === selectedYearId || y.academicYearId === selectedYearId
    );
    const selectedYearName = (selectedYearObj?.name || selectedYearObj?.year || "").trim();

    // 1. Filter classes: must be active, not deleted, and match selected academic year
    const activeClasses = (classes as Class[]).filter(c => {
      if (c.status !== "Aktif" || c.isDeleted === true) return false;

      if (selectedYearId) {
        const matchesYear =
          c.academicYearId === selectedYearId ||
          (selectedYearObj && c.academicYearId === selectedYearObj.academicYearId) ||
          (selectedYearName && c.academicYear && c.academicYear.trim().toLowerCase() === selectedYearName.toLowerCase()) ||
          (selectedYearName && c.academicYearId && c.academicYearId.trim().toLowerCase() === selectedYearName.toLowerCase());

        if (!matchesYear) return false;
      }
      return true;
    });

    // 2. Deduplicate by classId
    const uniqueActiveClasses = new Map<string, Class>();
    activeClasses.forEach(cls => {
      const classId = cls.id || cls.classId;
      if (classId && !uniqueActiveClasses.has(classId)) {
        uniqueActiveClasses.set(classId, cls);
      }
    });

    Array.from(uniqueActiveClasses.values()).forEach(cls => {
      const grade = cls.gradeLevel;
      const classId = cls.id || cls.classId;

      (matrixItems as CurriculumMatrix[]).forEach(m => {
        const jp = grade === "VII" ? (m.jp_vii ?? 0) : grade === "VIII" ? (m.jp_viii ?? 0) : (m.jp_ix ?? 0);
        if (jp > 0) {
          const resolved = teacherAssignmentService.resolveTeacherAssignmentSync({
            academicYearId: selectedYearId,
            semesterId: selectedSemesterId,
            subjectId: m.subjectId,
            classId,
            gradeLevel: grade,
            curriculumMatrixItem: m,
            preloadedAssignments: (teacherAssignments as TeacherAssignment[]) || []
          });

          if (!resolved.teacherId || resolved.teacherId.trim() === "" || resolved.teacherName === "Belum Ditentukan") {
            list.push({
              classId,
              className: cls.name,
              gradeLevel: grade,
              subjectId: m.subjectId,
              subjectName: m.subjectName,
              jp
            });
          }
        }
      });
    });

    return list;
  }, [classes, matrixItems, selectedYearId, selectedSemesterId, teacherAssignments, academicYears]);

  // Keep local state in sync when query data loads/updates
  useEffect(() => {
    if (matrixItems) {
      setLocalMatrix(matrixItems);
    }
  }, [matrixItems]);

  // Mutations
  const addSubjectMutation = useMutation({
    mutationFn: ({ subId, subName }: { subId: string; subName: string }) => {
      if (!user) throw new Error("Pengguna tidak terautentikasi!");
      return curriculumMatrixService.addSubjectToCurriculum(
        subId,
        subName,
        "",
        "",
        user.uid,
        user.displayName || user.email || "Admin"
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["curriculum_matrix"] });
      toast("Mata pelajaran ditambahkan ke struktur kurikulum!", "success");
      setNewSubjectId("");
    },
    onError: (err: any) => {
      console.error(err);
      toast(err.message || "Gagal menambahkan mata pelajaran", "error");
    }
  });

  const updateJPMutation = useMutation({
    mutationFn: ({ 
      id, 
      grades, 
      subjectName 
    }: { 
      id: string; 
      grades: { jp_vii?: number; jp_viii?: number; jp_ix?: number }; 
      subjectName: string;
    }) => {
      if (!user) throw new Error("Pengguna tidak terautentikasi!");
      return curriculumMatrixService.updateJP(
        id,
        grades,
        user.uid,
        user.displayName || user.email || "Admin",
        subjectName
      );
    },
    onSuccess: (_data, variables) => {
      queryClient.setQueryData<CurriculumMatrix[]>(["curriculum_matrix"], (old) => {
        if (!old) return old;
        return old.map((item) =>
          item.id === variables.id
            ? {
                ...item,
                ...variables.grades,
                updatedAt: new Date().toISOString(),
                updatedBy: user?.uid || item.updatedBy
              }
            : item
        );
      });
      setLocalMatrix((prev) =>
        prev.map((item) =>
          item.id === variables.id
            ? {
                ...item,
                ...variables.grades,
                updatedAt: new Date().toISOString(),
                updatedBy: user?.uid || item.updatedBy
              }
            : item
        )
      );
      queryClient.invalidateQueries({ queryKey: ["teacher_assignments"] });
    },
    onError: (err: any, variables) => {
      console.error(err);
      toast(err.message || "Gagal memperbarui JP", "error");
      // Rollback local state
      if (matrixItems) {
        setLocalMatrix(matrixItems);
      }
    }
  });

  const assignTeacherMutation = useMutation({
    mutationFn: ({ 
      id, 
      teacherId, 
      teacherName, 
      subjectName 
    }: { 
      id: string; 
      teacherId: string; 
      teacherName: string; 
      subjectName: string;
    }) => {
      if (!user) throw new Error("Pengguna tidak terautentikasi!");
      return curriculumMatrixService.assignTeacher(
        id,
        teacherId,
        teacherName,
        user.uid,
        user.displayName || user.email || "Admin",
        subjectName
      );
    },
    onSuccess: (_data, variables) => {
      queryClient.setQueryData<CurriculumMatrix[]>(["curriculum_matrix"], (old) => {
        if (!old) return old;
        return old.map((item) =>
          item.id === variables.id
            ? {
                ...item,
                teacherId: variables.teacherId,
                teacherName: variables.teacherName,
                updatedAt: new Date().toISOString(),
                updatedBy: user?.uid || item.updatedBy
              }
            : item
        );
      });
      setLocalMatrix((prev) =>
        prev.map((item) =>
          item.id === variables.id
            ? {
                ...item,
                teacherId: variables.teacherId,
                teacherName: variables.teacherName,
                updatedAt: new Date().toISOString(),
                updatedBy: user?.uid || item.updatedBy
              }
            : item
        )
      );
      toast("Guru pengampu berhasil ditugaskan!", "success");
    },
    onError: (err: any) => {
      console.error(err);
      toast(err.message || "Gagal menugaskan guru pengampu", "error");
      // Rollback local state
      if (matrixItems) {
        setLocalMatrix(matrixItems);
      }
    }
  });

  const assignTeacherForGradeMutation = useMutation({
    mutationFn: ({ 
      id, 
      grade, 
      teacherId, 
      teacherName, 
      subjectName 
    }: { 
      id: string; 
      grade: "vii" | "viii" | "ix"; 
      teacherId: string; 
      teacherName: string; 
      subjectName: string;
    }) => {
      if (!user) throw new Error("Pengguna tidak terautentikasi!");
      return curriculumMatrixService.assignTeacherForGrade(
        id,
        grade,
        teacherId,
        teacherName,
        user.uid,
        user.displayName || user.email || "Admin",
        subjectName
      );
    },
    onSuccess: (_data, variables) => {
      const fieldId = `teacherId_${variables.grade}` as const;
      const fieldName = `teacherName_${variables.grade}` as const;
      queryClient.setQueryData<CurriculumMatrix[]>(["curriculum_matrix"], (old) => {
        if (!old) return old;
        return old.map((item) =>
          item.id === variables.id
            ? {
                ...item,
                [fieldId]: variables.teacherId,
                [fieldName]: variables.teacherName,
                updatedAt: new Date().toISOString(),
                updatedBy: user?.uid || item.updatedBy
              }
            : item
        );
      });
      setLocalMatrix((prev) =>
        prev.map((item) =>
          item.id === variables.id
            ? {
                ...item,
                [fieldId]: variables.teacherId,
                [fieldName]: variables.teacherName,
                updatedAt: new Date().toISOString(),
                updatedBy: user?.uid || item.updatedBy
              }
            : item
        )
      );
      toast(`Guru Kelas ${variables.grade.toUpperCase()} berhasil ditugaskan!`, "success");
    },
    onError: (err: any) => {
      console.error(err);
      toast(err.message || "Gagal menugaskan guru pengampu jenjang", "error");
      if (matrixItems) {
        setLocalMatrix(matrixItems);
      }
    }
  });

  const saveClassAssignmentMutation = useMutation({
    mutationFn: async ({
      item,
      cls,
      teacherId,
      teacherName,
      effectiveFrom,
      notes
    }: {
      item: CurriculumMatrix;
      cls: Class;
      teacherId: string;
      teacherName: string;
      effectiveFrom?: string;
      notes?: string;
    }) => {
      if (!user) throw new Error("Pengguna tidak terautentikasi!");
      if (!selectedYearId || !selectedSemesterId) {
        throw new Error("Tahun Ajaran dan Semester aktif tidak ditemukan!");
      }

      // 1. Direct persistence to teacher_assignments (Class + Subject + Period)
      await teacherAssignmentService.setTeacherAssignment(
        {
          academicYearId: selectedYearId,
          semesterId: selectedSemesterId,
          subjectId: item.subjectId,
          subjectName: item.subjectName,
          classId: cls.id || cls.classId,
          className: cls.name,
          gradeLevel: cls.gradeLevel,
          teacherId,
          teacherName,
          isActive: true,
          effectiveFrom: effectiveFrom || getTodayDateString(),
          notes: notes || `Penugasan kelas ${cls.name} via Matriks Kurikulum`
        },
        user.uid,
        user.displayName || user.email || "Admin"
      );

      // 2. Update curriculum_matrix grade-level snapshot for backward compatibility
      const normGrade = normalizeGradeLevel(cls.gradeLevel) !== "INVALID_GRADE_LEVEL"
        ? normalizeGradeLevel(cls.gradeLevel)
        : normalizeGradeLevel(cls.name);
      const gradeKey = normGrade === "VII" ? "vii" : normGrade === "VIII" ? "viii" : normGrade === "IX" ? "ix" : null;

      if (gradeKey) {
        await curriculumMatrixService.assignTeacherForGrade(
          item.id,
          gradeKey,
          teacherId,
          teacherName,
          user.uid,
          user.displayName || user.email || "Admin",
          item.subjectName
        );
      }
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["teacher_assignments"] });
      queryClient.invalidateQueries({ queryKey: ["curriculum_matrix"] });
      toast(`Guru pengampu kelas ${variables.cls.name} berhasil ditugaskan!`, "success");
    },
    onError: (err: any) => {
      console.error(err);
      toast(err.message || "Gagal menyimpan penugasan guru kelas", "error");
    }
  });

  const transitionTeacherAssignmentMutation = useMutation({
    mutationFn: async ({
      item,
      cls,
      gradeLevel,
      newTeacherId,
      newTeacherName,
      effectiveFrom,
      notes
    }: {
      item: CurriculumMatrix;
      cls: Class;
      gradeLevel?: "VII" | "VIII" | "IX";
      newTeacherId: string;
      newTeacherName: string;
      effectiveFrom: string;
      notes?: string;
    }) => {
      if (!user) throw new Error("Pengguna tidak terautentikasi!");
      if (!selectedYearId || !selectedSemesterId) {
        throw new Error("Tahun Ajaran dan Semester aktif tidak ditemukan!");
      }

      await teacherAssignmentService.transitionTeacherAssignment({
        academicYearId: selectedYearId,
        semesterId: selectedSemesterId,
        subjectId: item.subjectId,
        subjectName: item.subjectName,
        classId: cls.id || cls.classId,
        className: cls.name,
        gradeLevel: gradeLevel || (cls.gradeLevel as any),
        newTeacherId,
        newTeacherName,
        effectiveFrom,
        notes: notes || `Pergantian guru pengampu kelas ${cls.name} berlaku ${effectiveFrom}`,
        userId: user.uid,
        userName: user.displayName || user.email || "Admin"
      });

      // Update curriculum_matrix grade-level snapshot for backward compatibility
      const normGrade = normalizeGradeLevel(cls.gradeLevel) !== "INVALID_GRADE_LEVEL"
        ? normalizeGradeLevel(cls.gradeLevel)
        : normalizeGradeLevel(cls.name);
      const gradeKey = normGrade === "VII" ? "vii" : normGrade === "VIII" ? "viii" : normGrade === "IX" ? "ix" : null;

      if (gradeKey) {
        await curriculumMatrixService.assignTeacherForGrade(
          item.id,
          gradeKey,
          newTeacherId,
          newTeacherName,
          user.uid,
          user.displayName || user.email || "Admin",
          item.subjectName
        );
      }
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["teacher_assignments"] });
      queryClient.invalidateQueries({ queryKey: ["curriculum_matrix"] });
      toast(`Pergantian guru kelas ${variables.cls.name} ke ${variables.newTeacherName} berhasil disimpan!`, "success");
    },
    onError: (err: any) => {
      console.error(err);
      toast(err.message || "Gagal melakukan pergantian guru kelas", "error");
    }
  });

  const toggleDifferentTeachersMutation = useMutation({
    mutationFn: ({ 
      id, 
      useDifferentTeachers, 
      subjectName 
    }: { 
      id: string; 
      useDifferentTeachers: boolean; 
      subjectName: string;
    }) => {
      if (!user) throw new Error("Pengguna tidak terautentikasi!");
      return curriculumMatrixService.toggleDifferentTeachers(
        id,
        useDifferentTeachers,
        user.uid,
        user.displayName || user.email || "Admin",
        subjectName
      );
    },
    onSuccess: (_data, variables) => {
      queryClient.setQueryData<CurriculumMatrix[]>(["curriculum_matrix"], (old) => {
        if (!old) return old;
        return old.map((item) =>
          item.id === variables.id
            ? {
                ...item,
                useDifferentTeachers: variables.useDifferentTeachers,
                updatedAt: new Date().toISOString(),
                updatedBy: user?.uid || item.updatedBy
              }
            : item
        );
      });
      setLocalMatrix((prev) =>
        prev.map((item) =>
          item.id === variables.id
            ? {
                ...item,
                useDifferentTeachers: variables.useDifferentTeachers,
                updatedAt: new Date().toISOString(),
                updatedBy: user?.uid || item.updatedBy
              }
            : item
        )
      );
      toast(variables.useDifferentTeachers ? "Opsi guru berbeda tiap jenjang diaktifkan!" : "Opsi guru berbeda tiap jenjang dinonaktifkan!", "success");
    },
    onError: (err: any) => {
      console.error(err);
      toast(err.message || "Gagal mengubah metode guru", "error");
      if (matrixItems) {
        setLocalMatrix(matrixItems);
      }
    }
  });

  const removeSubjectMutation = useMutation({
    mutationFn: ({ id, subjectName }: { id: string; subjectName: string }) => {
      if (!user) throw new Error("Pengguna tidak terautentikasi!");
      return curriculumMatrixService.removeSubjectFromCurriculum(
        id,
        subjectName,
        user.uid,
        user.displayName || user.email || "Admin"
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["curriculum_matrix"] });
      toast("Mapel berhasil dihapus dari kurikulum!", "success");
      setIsDeleteOpen(false);
      setSelectedItem(null);
    },
    onError: (err: any) => {
      console.error(err);
      toast(err.message || "Gagal menghapus data", "error");
    }
  });

  const updateTeacherJPOverrideMutation = useMutation({
    mutationFn: ({ teacherId, customJpOverride }: { teacherId: string; customJpOverride: number | null }) => {
      if (!user) throw new Error("Pengguna tidak terautentikasi!");
      return teacherService.updateTeacher(
        teacherId,
        { customJpOverride: customJpOverride === null ? "" as any : customJpOverride },
        user.uid,
        user.displayName || user.email || "Admin"
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["teachers"] });
      toast("Beban JP Guru berhasil diperbarui!", "success");
    },
    onError: (err: any) => {
      console.error(err);
      toast(err.message || "Gagal memperbarui JP Guru", "error");
    }
  });

  // Calculate remaining subjects that haven't been added to curriculum_matrix
  const availableSubjects = useMemo(() => {
    const addedSubjectIds = new Set(matrixItems.map(m => m.subjectId));
    return subjects.filter(s => !addedSubjectIds.has(s.id));
  }, [subjects, matrixItems]);

  // Handle Add Form Submission
  const handleAddSubject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubjectId) {
      toast("Silakan pilih mata pelajaran terlebih dahulu!", "warning");
      return;
    }

    const selectedSub = subjects.find(s => s.id === newSubjectId);
    if (selectedSub) {
      addSubjectMutation.mutate({ subId: selectedSub.id, subName: selectedSub.name });
    }
  };

  // Inline JP editing with instant auto-save on blur or enter key
  const handleJPChange = (id: string, gradeKey: "jp_vii" | "jp_viii" | "jp_ix", valStr: string, subjectName: string) => {
    // If empty or invalid, fallback to 0
    let numericValue = parseInt(valStr, 10);
    if (isNaN(numericValue) || numericValue < 0) {
      numericValue = 0;
    }

    // Compare against the original query result, not optimistic local state.
    const originalItem = matrixItems.find(m => m.id === id);
    if (originalItem && originalItem[gradeKey] === numericValue) {
      return; // No change compared to persisted data, skip database call
    }

    // Optimistically update local state for zero-latency feel
    setLocalMatrix(prev =>
      prev.map(m => (m.id === id ? { ...m, [gradeKey]: numericValue } : m))
    );

    // Call mutation to update Firestore
    updateJPMutation.mutate({
      id,
      grades: { [gradeKey]: numericValue },
      subjectName
    });
  };

  const updateOrderMutation = useMutation({
    mutationFn: ({ 
      id, 
      order, 
      subjectName 
    }: { 
      id: string; 
      order: number; 
      subjectName: string;
    }) => {
      if (!user) throw new Error("Pengguna tidak terautentikasi!");
      return curriculumMatrixService.updateOrder(
        id,
        order,
        user.uid,
        user.displayName || user.email || "Admin",
        subjectName
      );
    },
    onSuccess: (_data, variables) => {
      queryClient.setQueryData<CurriculumMatrix[]>(["curriculum_matrix"], (old) => {
        if (!old) return old;
        return old.map((item) =>
          item.id === variables.id
            ? {
                ...item,
                order: variables.order,
                updatedAt: new Date().toISOString(),
                updatedBy: user?.uid || item.updatedBy
              }
            : item
        );
      });
      setLocalMatrix((prev) =>
        prev.map((item) =>
          item.id === variables.id
            ? {
                ...item,
                order: variables.order,
                updatedAt: new Date().toISOString(),
                updatedBy: user?.uid || item.updatedBy
              }
            : item
        )
      );
    },
    onError: (err: any) => {
      console.error(err);
      toast(err.message || "Gagal memperbarui urutan", "error");
      if (matrixItems) {
        setLocalMatrix(matrixItems);
      }
    }
  });

  const handleOrderChange = (id: string, valStr: string, subjectName: string) => {
    let numericValue = parseInt(valStr, 10);
    if (isNaN(numericValue) || numericValue < 0) {
      numericValue = 0;
    }

    const originalItem = matrixItems.find(m => m.id === id);
    if (originalItem && originalItem.order === numericValue) {
      return; 
    }

    setLocalMatrix(prev =>
      prev.map(m => (m.id === id ? { ...m, order: numericValue } : m))
    );

    updateOrderMutation.mutate({
      id,
      order: numericValue,
      subjectName
    });
  };

  // Handle Teacher Select Dropdown
  const handleTeacherSelect = (id: string, teacherId: string, teacherName: string, subjectName: string) => {
    // Optimistically update
    setLocalMatrix(prev =>
      prev.map(m => (m.id === id ? { ...m, teacherId, teacherName } : m))
    );

    // Call mutation
    assignTeacherMutation.mutate({
      id,
      teacherId,
      teacherName,
      subjectName
    });
  };

  const handleTeacherForGradeSelect = (
    id: string, 
    grade: "vii" | "viii" | "ix", 
    teacherId: string, 
    teacherName: string, 
    subjectName: string
  ) => {
    const fieldId = `teacherId_${grade}`;
    const fieldName = `teacherName_${grade}`;
    setLocalMatrix(prev =>
      prev.map(m => (m.id === id ? { ...m, [fieldId]: teacherId, [fieldName]: teacherName } : m))
    );
    assignTeacherForGradeMutation.mutate({ id, grade, teacherId, teacherName, subjectName });
  };

  const handleDifferentTeachersToggle = (id: string, useDifferentTeachers: boolean, subjectName: string) => {
    setLocalMatrix(prev =>
      prev.map(m => (m.id === id ? { ...m, useDifferentTeachers } : m))
    );
    toggleDifferentTeachersMutation.mutate({ id, useDifferentTeachers, subjectName });
  };

  const getClassesForGrade = (grade: "VII" | "VIII" | "IX"): Class[] => {
    if (!classes || !Array.isArray(classes)) return [];

    const selectedYearObj = (academicYears as AcademicYear[]).find(
      y => y.id === selectedYearId || y.academicYearId === selectedYearId
    );
    const selectedYearName = (selectedYearObj?.name || selectedYearObj?.year || "").trim();
    const targetArabic = grade === "VII" ? "7" : grade === "VIII" ? "8" : "9";

    // 1. Filter: Status Aktif, isDeleted !== true, Year filter, and Grade filter
    const filtered = (classes as Class[]).filter(c => {
      // Status filter: only active and non-deleted
      if (c.status !== "Aktif" || c.isDeleted === true) {
        return false;
      }

      // Academic Year filter: only classes belonging to selected academic year
      if (selectedYearId) {
        const matchesYear =
          c.academicYearId === selectedYearId ||
          (selectedYearObj && c.academicYearId === selectedYearObj.academicYearId) ||
          (selectedYearName && c.academicYear && c.academicYear.trim().toLowerCase() === selectedYearName.toLowerCase()) ||
          (selectedYearName && c.academicYearId && c.academicYearId.trim().toLowerCase() === selectedYearName.toLowerCase());

        if (!matchesYear) {
          return false;
        }
      }

      // Grade level filter (SSOT: normalizeGradeLevel)
      const cNormGrade = normalizeGradeLevel(c.gradeLevel) !== "INVALID_GRADE_LEVEL"
        ? normalizeGradeLevel(c.gradeLevel)
        : normalizeGradeLevel(c.name);
      return cNormGrade === grade;
    });

    // 2. Client-side deduplication by document ID (classId / id)
    const uniqueClasses = new Map<string, Class>();
    filtered.forEach(cls => {
      const classId = cls.id || cls.classId;
      if (classId && !uniqueClasses.has(classId)) {
        uniqueClasses.set(classId, cls);
      }
    });

    return Array.from(uniqueClasses.values());
  };

  const renderTeacherAssignmentCell = (item: CurriculumMatrix) => {
    const classesVii = getClassesForGrade("VII");
    const classesViii = getClassesForGrade("VIII");
    const classesIx = getClassesForGrade("IX");

    return (
      <div className="w-full space-y-2">
        <div className="flex items-center gap-1.5 mb-1">
          <input
            type="checkbox"
            id={`diff-teachers-${item.id}`}
            checked={!!item.useDifferentTeachers}
            onChange={(e) => handleDifferentTeachersToggle(item.id, e.target.checked, item.subjectName)}
            className="h-3.5 w-3.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
          />
          <label
            htmlFor={`diff-teachers-${item.id}`}
            className="text-[10px] font-bold text-gray-500 dark:text-zinc-400 cursor-pointer select-none"
          >
            Guru Berbeda Tiap Rombel / Jenjang
          </label>
        </div>

        {!item.useDifferentTeachers ? (
          <TeacherDropdown
            currentTeacherId={item.teacherId}
            currentTeacherName={item.teacherName}
            teachers={teachers}
            onSelect={(tId, tName) => handleTeacherSelect(item.id, tId, tName, item.subjectName)}
          />
        ) : (
          <div className="space-y-2 border border-dashed border-gray-200 dark:border-zinc-850 p-2 rounded-xl bg-gray-50/50 dark:bg-zinc-950/10">
            {/* Grade VII Classes */}
            {(item.jp_vii ?? 0) > 0 && (
              <div className="space-y-1">
                {classesVii.length > 0 ? (
                  classesVii.map(cls => {
                    const targetClassId = cls.id || cls.classId;
                    const resolved = teacherAssignmentService.resolveTeacherAssignmentSync({
                      academicYearId: selectedYearId,
                      semesterId: selectedSemesterId,
                      subjectId: item.subjectId,
                      classId: targetClassId,
                      gradeLevel: "VII",
                      curriculumMatrixItem: item,
                      preloadedAssignments: teacherAssignments as TeacherAssignment[]
                    });
                    const isDirect = resolved.source === "assignment";
                    const isUnassigned = !resolved.teacherId || resolved.teacherName === "Belum Ditentukan";
                    const classHistories = (teacherAssignments as TeacherAssignment[]).filter(
                      a => a.subjectId === item.subjectId && a.classId === targetClassId
                    );
                    const hasMultiple = classHistories.length > 1;

                    return (
                      <div key={targetClassId} className="space-y-0.5">
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[9px] font-black uppercase text-blue-600 dark:text-blue-400">
                              {cls.name}
                            </span>
                            {isUnassigned ? (
                              <span className="text-[8px] bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 px-1.5 py-0.2 rounded font-bold border border-amber-200/60 dark:border-amber-800/40">
                                Belum Ditentukan
                              </span>
                            ) : isDirect ? (
                              <span className="text-[8px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 px-1.5 py-0.2 rounded font-bold border border-emerald-200/60 dark:border-emerald-800/40">
                                Rombel
                              </span>
                            ) : (
                              <span className="text-[8px] text-gray-400 dark:text-zinc-500 font-medium">
                                Inherit Matriks
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => setAssignmentModalTarget({ item, cls, gradeLevel: "VII" })}
                            className={`text-[8px] font-bold px-1.5 py-0.5 rounded transition-colors flex items-center gap-0.5 cursor-pointer ${
                              hasMultiple
                                ? "bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800 hover:bg-blue-200"
                                : "text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
                            }`}
                            title="Lihat riwayat dan kelola pergantian guru"
                          >
                            <History className="h-2.5 w-2.5" />
                            <span>{hasMultiple ? `${classHistories.length} Riwayat` : "Riwayat"}</span>
                          </button>
                        </div>
                        <TeacherDropdown
                          currentTeacherId={resolved.teacherId}
                          currentTeacherName={resolved.teacherName}
                          teachers={teachers}
                          onSelect={(tId, tName) => {
                            if (isUnassigned) {
                              saveClassAssignmentMutation.mutate({ item, cls, teacherId: tId, teacherName: tName });
                            } else if (resolved.teacherId !== tId) {
                              setAssignmentModalTarget({
                                item,
                                cls,
                                gradeLevel: "VII",
                                preselectedNewTeacherId: tId
                              });
                            }
                          }}
                        />
                      </div>
                    );
                  })
                ) : (
                  <div className="space-y-0.5">
                    <span className="text-[9px] font-black uppercase text-blue-600 dark:text-blue-400">Kelas VII</span>
                    <TeacherDropdown
                      currentTeacherId={item.teacherId_vii || ""}
                      currentTeacherName={item.teacherName_vii || ""}
                      teachers={teachers}
                      onSelect={(tId, tName) => handleTeacherForGradeSelect(item.id, "vii", tId, tName, item.subjectName)}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Grade VIII Classes */}
            {(item.jp_viii ?? 0) > 0 && (
              <div className="space-y-1">
                {classesViii.length > 0 ? (
                  classesViii.map(cls => {
                    const targetClassId = cls.id || cls.classId;
                    const resolved = teacherAssignmentService.resolveTeacherAssignmentSync({
                      academicYearId: selectedYearId,
                      semesterId: selectedSemesterId,
                      subjectId: item.subjectId,
                      classId: targetClassId,
                      gradeLevel: "VIII",
                      curriculumMatrixItem: item,
                      preloadedAssignments: teacherAssignments as TeacherAssignment[]
                    });
                    const isDirect = resolved.source === "assignment";
                    const isUnassigned = !resolved.teacherId || resolved.teacherName === "Belum Ditentukan";
                    const classHistories = (teacherAssignments as TeacherAssignment[]).filter(
                      a => a.subjectId === item.subjectId && a.classId === targetClassId
                    );
                    const hasMultiple = classHistories.length > 1;

                    return (
                      <div key={targetClassId} className="space-y-0.5">
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[9px] font-black uppercase text-amber-600 dark:text-amber-400">
                              {cls.name}
                            </span>
                            {isUnassigned ? (
                              <span className="text-[8px] bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 px-1.5 py-0.2 rounded font-bold border border-amber-200/60 dark:border-amber-800/40">
                                Belum Ditentukan
                              </span>
                            ) : isDirect ? (
                              <span className="text-[8px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 px-1.5 py-0.2 rounded font-bold border border-emerald-200/60 dark:border-emerald-800/40">
                                Rombel
                              </span>
                            ) : (
                              <span className="text-[8px] text-gray-400 dark:text-zinc-500 font-medium">
                                Inherit Matriks
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => setAssignmentModalTarget({ item, cls, gradeLevel: "VIII" })}
                            className={`text-[8px] font-bold px-1.5 py-0.5 rounded transition-colors flex items-center gap-0.5 cursor-pointer ${
                              hasMultiple
                                ? "bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800 hover:bg-blue-200"
                                : "text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
                            }`}
                            title="Lihat riwayat dan kelola pergantian guru"
                          >
                            <History className="h-2.5 w-2.5" />
                            <span>{hasMultiple ? `${classHistories.length} Riwayat` : "Riwayat"}</span>
                          </button>
                        </div>
                        <TeacherDropdown
                          currentTeacherId={resolved.teacherId}
                          currentTeacherName={resolved.teacherName}
                          teachers={teachers}
                          onSelect={(tId, tName) => {
                            if (isUnassigned) {
                              saveClassAssignmentMutation.mutate({ item, cls, teacherId: tId, teacherName: tName });
                            } else if (resolved.teacherId !== tId) {
                              setAssignmentModalTarget({
                                item,
                                cls,
                                gradeLevel: "VIII",
                                preselectedNewTeacherId: tId
                              });
                            }
                          }}
                        />
                      </div>
                    );
                  })
                ) : (
                  <div className="space-y-0.5">
                    <span className="text-[9px] font-black uppercase text-amber-600 dark:text-amber-400">Kelas VIII</span>
                    <TeacherDropdown
                      currentTeacherId={item.teacherId_viii || ""}
                      currentTeacherName={item.teacherName_viii || ""}
                      teachers={teachers}
                      onSelect={(tId, tName) => handleTeacherForGradeSelect(item.id, "viii", tId, tName, item.subjectName)}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Grade IX Classes */}
            {(item.jp_ix ?? 0) > 0 && (
              <div className="space-y-1">
                {classesIx.length > 0 ? (
                  classesIx.map(cls => {
                    const targetClassId = cls.id || cls.classId;
                    const resolved = teacherAssignmentService.resolveTeacherAssignmentSync({
                      academicYearId: selectedYearId,
                      semesterId: selectedSemesterId,
                      subjectId: item.subjectId,
                      classId: targetClassId,
                      gradeLevel: "IX",
                      curriculumMatrixItem: item,
                      preloadedAssignments: teacherAssignments as TeacherAssignment[]
                    });
                    const isDirect = resolved.source === "assignment";
                    const isUnassigned = !resolved.teacherId || resolved.teacherName === "Belum Ditentukan";
                    const classHistories = (teacherAssignments as TeacherAssignment[]).filter(
                      a => a.subjectId === item.subjectId && a.classId === targetClassId
                    );
                    const hasMultiple = classHistories.length > 1;

                    return (
                      <div key={targetClassId} className="space-y-0.5">
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[9px] font-black uppercase text-purple-600 dark:text-purple-400">
                              {cls.name}
                            </span>
                            {isUnassigned ? (
                              <span className="text-[8px] bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 px-1.5 py-0.2 rounded font-bold border border-amber-200/60 dark:border-amber-800/40">
                                Belum Ditentukan
                              </span>
                            ) : isDirect ? (
                              <span className="text-[8px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 px-1.5 py-0.2 rounded font-bold border border-emerald-200/60 dark:border-emerald-800/40">
                                Rombel
                              </span>
                            ) : (
                              <span className="text-[8px] text-gray-400 dark:text-zinc-500 font-medium">
                                Inherit Matriks
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => setAssignmentModalTarget({ item, cls, gradeLevel: "IX" })}
                            className={`text-[8px] font-bold px-1.5 py-0.5 rounded transition-colors flex items-center gap-0.5 cursor-pointer ${
                              hasMultiple
                                ? "bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800 hover:bg-blue-200"
                                : "text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
                            }`}
                            title="Lihat riwayat dan kelola pergantian guru"
                          >
                            <History className="h-2.5 w-2.5" />
                            <span>{hasMultiple ? `${classHistories.length} Riwayat` : "Riwayat"}</span>
                          </button>
                        </div>
                        <TeacherDropdown
                          currentTeacherId={resolved.teacherId}
                          currentTeacherName={resolved.teacherName}
                          teachers={teachers}
                          onSelect={(tId, tName) => {
                            if (isUnassigned) {
                              saveClassAssignmentMutation.mutate({ item, cls, teacherId: tId, teacherName: tName });
                            } else if (resolved.teacherId !== tId) {
                              setAssignmentModalTarget({
                                item,
                                cls,
                                gradeLevel: "IX",
                                preselectedNewTeacherId: tId
                              });
                            }
                          }}
                        />
                      </div>
                    );
                  })
                ) : (
                  <div className="space-y-0.5">
                    <span className="text-[9px] font-black uppercase text-purple-600 dark:text-purple-400">Kelas IX</span>
                    <TeacherDropdown
                      currentTeacherId={item.teacherId_ix || ""}
                      currentTeacherName={item.teacherName_ix || ""}
                      teachers={teachers}
                      onSelect={(tId, tName) => handleTeacherForGradeSelect(item.id, "ix", tId, tName, item.subjectName)}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  // Delete Confirm Action
  const handleDeleteOpen = (item: CurriculumMatrix) => {
    setSelectedItem(item);
    setIsDeleteOpen(true);
  };

  const handleDeleteConfirm = () => {
    if (selectedItem) {
      removeSubjectMutation.mutate({ id: selectedItem.id, subjectName: selectedItem.subjectName });
    }
  };

  const teachersLoadData = useMemo(() => {
    return teachers
      .filter((t) => t.status && !t.isDeleted)
      .map((t) => {
        // Calculate JP from curriculum matrix
        let calculatedJp = 0;
        const details: string[] = [];
        localMatrix.forEach((m) => {
          if (m.useDifferentTeachers) {
            if (m.teacherId_vii === t.id && m.jp_vii > 0) {
              calculatedJp += m.jp_vii;
              details.push(`${m.subjectName} (VII: ${m.jp_vii} JP)`);
            }
            if (m.teacherId_viii === t.id && m.jp_viii > 0) {
              calculatedJp += m.jp_viii;
              details.push(`${m.subjectName} (VIII: ${m.jp_viii} JP)`);
            }
            if (m.teacherId_ix === t.id && m.jp_ix > 0) {
              calculatedJp += m.jp_ix;
              details.push(`${m.subjectName} (IX: ${m.jp_ix} JP)`);
            }
          } else {
            if (m.teacherId === t.id) {
              const sum = (m.jp_vii || 0) + (m.jp_viii || 0) + (m.jp_ix || 0);
              if (sum > 0) {
                calculatedJp += sum;
                const gradesText = [
                  m.jp_vii > 0 ? "VII" : "",
                  m.jp_viii > 0 ? "VIII" : "",
                  m.jp_ix > 0 ? "IX" : ""
                ].filter(Boolean).join("/");
                details.push(`${m.subjectName} (${gradesText}: ${sum} JP)`);
              }
            }
          }
        });

        const displayJp = t.customJpOverride !== undefined && t.customJpOverride !== null && (t.customJpOverride as any) !== ""
          ? parseInt(t.customJpOverride as any, 10)
          : calculatedJp;

        const isOverridden = t.customJpOverride !== undefined && t.customJpOverride !== null && (t.customJpOverride as any) !== "";

        return {
          teacher: t,
          calculatedJp,
          displayJp,
          isOverridden,
          details: details.join(", ") || "Tidak ada jam mengajar di matriks"
        };
      });
  }, [teachers, localMatrix]);

  // Helper to determine the category of a matrix item
  const getCategory = (item: CurriculumMatrix, subjectsList: Subject[]) => {
    const subjectDetail = subjectsList.find(s => s.id === item.subjectId);
    return subjectDetail?.group === "B" ? "Kepesantrenan" : "Umum";
  };

  // Helper to get resolved Subject display name from Master subjects (Single Source of Truth) with fallback to snapshot
  const getSubjectDisplayName = (item: CurriculumMatrix, subjectsList: Subject[] = subjects) => {
    const detail = subjectsList.find(s => s.id === item.subjectId);
    return detail?.name || item.subjectName || "Mata Pelajaran";
  };

  // Filter local matrix by search input
  const filteredLocalMatrix = useMemo(() => {
    if (!searchKeyword.trim()) return localMatrix;
    const query = searchKeyword.toLowerCase().trim();
    return localMatrix.filter(item => {
      const subjectDetail = subjects.find(s => s.id === item.subjectId);
      const code = subjectDetail ? (subjectDetail.code || "").toLowerCase() : "";
      const displayName = getSubjectDisplayName(item, subjects);

      return (
        displayName.toLowerCase().includes(query) ||
        item.subjectName.toLowerCase().includes(query) ||
        code.includes(query) ||
        (item.teacherName || "").toLowerCase().includes(query)
      );
    });
  }, [localMatrix, searchKeyword, subjects]);

  // General subjects (Group A and Group C, meaning group !== "B")
  const umumMatrix = useMemo(() => {
    return filteredLocalMatrix
      .filter((item) => {
        const subjectDetail = subjects.find(s => s.id === item.subjectId);
        return !subjectDetail || subjectDetail.group !== "B";
      })
      .sort((a, b) => {
        const orderA = typeof a.order === "number" ? a.order : 0;
        const orderB = typeof b.order === "number" ? b.order : 0;
        if (orderA !== orderB) return orderA - orderB;
        return getSubjectDisplayName(a, subjects).localeCompare(getSubjectDisplayName(b, subjects));
      });
  }, [filteredLocalMatrix, subjects]);

  // Kepesantrenan subjects (Group B, meaning group === "B")
  const kepesantrenanMatrix = useMemo(() => {
    return filteredLocalMatrix
      .filter((item) => {
        const subjectDetail = subjects.find(s => s.id === item.subjectId);
        return subjectDetail && subjectDetail.group === "B";
      })
      .sort((a, b) => {
        const orderA = typeof a.order === "number" ? a.order : 0;
        const orderB = typeof b.order === "number" ? b.order : 0;
        if (orderA !== orderB) return orderA - orderB;
        return getSubjectDisplayName(a, subjects).localeCompare(getSubjectDisplayName(b, subjects));
      });
  }, [filteredLocalMatrix, subjects]);

  // Totals calculations for Umum
  const totalJP_umum = useMemo(() => {
    return umumMatrix.reduce(
      (acc, curr) => {
        acc.vii += curr.jp_vii || 0;
        acc.viii += curr.jp_viii || 0;
        acc.ix += curr.jp_ix || 0;
        return acc;
      },
      { vii: 0, viii: 0, ix: 0 }
    );
  }, [umumMatrix]);

  // Totals calculations for Kepesantrenan
  const totalJP_kepesantrenan = useMemo(() => {
    return kepesantrenanMatrix.reduce(
      (acc, curr) => {
        acc.vii += curr.jp_vii || 0;
        acc.viii += curr.jp_viii || 0;
        acc.ix += curr.jp_ix || 0;
        return acc;
      },
      { vii: 0, viii: 0, ix: 0 }
    );
  }, [kepesantrenanMatrix]);

  // Combined totals
  const totalJP = useMemo(() => {
    return filteredLocalMatrix.reduce(
      (acc, curr) => {
        acc.vii += curr.jp_vii || 0;
        acc.viii += curr.jp_viii || 0;
        acc.ix += curr.jp_ix || 0;
        return acc;
      },
      { vii: 0, viii: 0, ix: 0 }
    );
  }, [filteredLocalMatrix]);

  // Export to Excel Handler
  const handleExportExcel = () => {
    const sortedAllItems = [...filteredLocalMatrix].sort((a, b) => {
      const catA = getCategory(a, subjects);
      const catB = getCategory(b, subjects);
      if (catA !== catB) {
        return catA === "Umum" ? -1 : 1;
      }
      const orderA = typeof a.order === "number" ? a.order : 0;
      const orderB = typeof b.order === "number" ? b.order : 0;
      if (orderA !== orderB) return orderA - orderB;
      return getSubjectDisplayName(a, subjects).localeCompare(getSubjectDisplayName(b, subjects));
    });

    const formatted = sortedAllItems.map((item, index) => {
      const subjectDetail = subjects.find(s => s.id === item.subjectId);
      const category = getCategory(item, subjects);
      const resolvedSubjectName = subjectDetail?.name || item.subjectName;
      return {
        "No": index + 1,
        "Kategori": category,
        "Urutan": typeof item.order === "number" ? item.order : 0,
        "Kode Mata Pelajaran": subjectDetail ? subjectDetail.code : "-",
        "Nama Mata Pelajaran": resolvedSubjectName,
        "JP Kelas VII": item.jp_vii,
        "JP Kelas VIII": item.jp_viii,
        "JP Kelas IX": item.jp_ix,
        "Total JP Mapel": item.jp_vii + item.jp_viii + item.jp_ix,
        "Guru Pengampu": item.teacherName || "Belum Ditentukan"
      };
    });

    // Add totals row at the end
    formatted.push({
      "No": "TOTAL",
      "Kategori": "",
      "Urutan": "",
      "Kode Mata Pelajaran": "",
      "Nama Mata Pelajaran": "Total JP / Minggu",
      "JP Kelas VII": totalJP.vii,
      "JP Kelas VIII": totalJP.viii,
      "JP Kelas IX": totalJP.ix,
      "Total JP Mapel": totalJP.vii + totalJP.viii + totalJP.ix,
      "Guru Pengampu": ""
    } as any);

    exportToExcel(formatted, "Struktur_Kurikulum_SMP_Alkarim", "Matriks Kurikulum");
    toast("Excel berhasil diunduh!", "success");
  };

  // Export to PDF Handler
  const handleExportPDF = () => {
    const sortedAllItems = [...filteredLocalMatrix].sort((a, b) => {
      const catA = getCategory(a, subjects);
      const catB = getCategory(b, subjects);
      if (catA !== catB) {
        return catA === "Umum" ? -1 : 1;
      }
      const orderA = typeof a.order === "number" ? a.order : 0;
      const orderB = typeof b.order === "number" ? b.order : 0;
      if (orderA !== orderB) return orderA - orderB;
      return getSubjectDisplayName(a, subjects).localeCompare(getSubjectDisplayName(b, subjects));
    });

    const headers = ["No", "Kategori", "Urut", "Mata Pelajaran", "VII JP", "VIII JP", "IX JP", "Guru Pengampu"];
    const rows = sortedAllItems.map((item, index) => {
      const subjectDetail = subjects.find(s => s.id === item.subjectId);
      const resolvedSubjectName = subjectDetail?.name || item.subjectName;
      const label = subjectDetail ? `[${subjectDetail.code}] ${resolvedSubjectName}` : resolvedSubjectName;
      const category = getCategory(item, subjects);
      return [
        String(index + 1),
        category,
        String(typeof item.order === "number" ? item.order : 0),
        label,
        `${item.jp_vii} JP`,
        `${item.jp_viii} JP`,
        `${item.jp_ix} JP`,
        item.teacherName || "-"
      ];
    });

    // Add totals row
    rows.push([
      "T",
      "Total",
      "",
      "Total JP / Minggu",
      `${totalJP.vii} JP`,
      `${totalJP.viii} JP`,
      `${totalJP.ix} JP`,
      "-"
    ]);

    exportToPDF("STRUKTUR MATRIKS KURIKULUM (JP)", headers, rows, "Struktur_Kurikulum_SMP_Alkarim");
    toast("PDF berhasil diunduh!", "success");
  };

  if (isLoading) {
    return <Loading variant="full" text="Memuat struktur kurikulum SMP..." />;
  }

  return (
    <div className="space-y-6 animate-fade-in font-sans w-full">
      
      {/* Top Header Banner */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-gray-100 dark:border-zinc-850 pb-5">
        <div>
          <h1 className="text-xl font-extrabold text-gray-900 dark:text-white flex items-center gap-2.5">
            <School className="h-6 w-6 text-blue-600 dark:text-blue-500" />
            Struktur Kurikulum (Matrix View)
          </h1>
          <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
            Lihat, edit JP, dan pasang guru pengampu untuk seluruh mata pelajaran secara langsung dalam satu tabel matriks terintegrasi.
          </p>
        </div>
        
        {/* Action Controls & Export */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Period Indicator */}
          <div className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/50 rounded-xl text-xs font-bold text-blue-700 dark:text-blue-300 shadow-xs">
            <Calendar className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            <span>
              {academicYears.find(y => y.id === selectedYearId)?.name || "Tahun Ajaran"} • {semesters.find(s => s.id === selectedSemesterId)?.name || "Semester"}
            </span>
          </div>

          {/* Sync to Rombel Assignments Button */}
          <button
            type="button"
            disabled={isSyncing || !selectedYearId || !selectedSemesterId}
            onClick={handleSyncAssignmentsFromMatrix}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50"
            title="Sinkronkan penugasan rombel (teacher_assignments) dari data matriks ini"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin text-blue-600" : ""}`} />
            <span>{isSyncing ? "Menyinkronkan..." : "Sinkronkan ke Rombel"}</span>
          </button>

          {/* Export Buttons */}
          <div className="flex items-center gap-2 border border-gray-200 dark:border-zinc-800 rounded-xl px-2 py-1.5 bg-white dark:bg-zinc-900 shadow-xs">
            <button
              onClick={handleExportExcel}
              className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-gray-600 dark:text-zinc-300 hover:text-emerald-600 dark:hover:text-emerald-400 rounded-lg transition-colors cursor-pointer"
              title="Ekspor ke Excel"
            >
              <TableProperties className="h-4 w-4" />
              <span>Excel</span>
            </button>
            <div className="w-[1px] h-4 bg-gray-200 dark:bg-zinc-800" />
            <button
              onClick={handleExportPDF}
              className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-gray-600 dark:text-zinc-300 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg transition-colors cursor-pointer"
              title="Ekspor ke PDF"
            >
              <FileDown className="h-4 w-4" />
              <span>PDF</span>
            </button>
          </div>
        </div>
      </div>

      {/* NOTIFIKASI ASSIGNMENT BELUM DITENTUKAN */}
      {unassignedAssignments.length > 0 && (
        <div className="bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-850/50 rounded-2xl p-4 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 rounded-xl shrink-0 mt-0.5">
                <AlertTriangle className="h-4 w-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-amber-950 dark:text-amber-200">
                  Ada {unassignedAssignments.length} Penugasan Guru Belum Ditentukan
                </h4>
                <p className="text-[11px] text-amber-800/90 dark:text-amber-300/80 mt-0.5 font-medium">
                  Rombel dan mata pelajaran berikut memerlukan penugasan guru pengampu pada tabel di bawah agar jadwal dan jurnal dapat dibuat secara optimal.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
              <button
                type="button"
                onClick={() => setShowUnassignedDetails(!showUnassignedDetails)}
                className="px-3 py-1.5 text-xs font-bold text-amber-900 dark:text-amber-200 bg-amber-100/80 dark:bg-amber-900/40 hover:bg-amber-200 dark:hover:bg-amber-850 rounded-xl transition-colors cursor-pointer"
              >
                {showUnassignedDetails ? "Sembunyikan Rincian" : `Lihat Rincian (${unassignedAssignments.length})`}
              </button>
              <button
                type="button"
                disabled={isSyncing}
                onClick={handleSyncAssignmentsFromMatrix}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-xl shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                title="Pastikan dokumen penugasan rombel tersedia di database"
              >
                <RefreshCw className={`h-3 w-3 ${isSyncing ? "animate-spin" : ""}`} />
                <span>Sinkronkan Rombel</span>
              </button>
            </div>
          </div>

          {showUnassignedDetails && (
            <div className="mt-3 pt-3 border-t border-amber-200/60 dark:border-amber-850/40 overflow-x-auto max-h-56 scrollbar-thin">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-[10px] uppercase font-bold text-amber-900/70 dark:text-amber-300/70 border-b border-amber-200/40">
                    <th className="pb-1.5 px-2">Kelas</th>
                    <th className="pb-1.5 px-2">Mata Pelajaran</th>
                    <th className="pb-1.5 px-2 text-center">JP</th>
                    <th className="pb-1.5 px-2">Status Guru</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-amber-200/30 font-medium">
                  {unassignedAssignments.map((item, idx) => (
                    <tr key={`${item.classId}_${item.subjectId}_${idx}`} className="hover:bg-amber-100/40 dark:hover:bg-amber-900/20">
                      <td className="py-1.5 px-2 font-bold text-amber-950 dark:text-amber-100">
                        {item.className}
                      </td>
                      <td className="py-1.5 px-2 text-amber-900 dark:text-amber-200">
                        {item.subjectName}
                      </td>
                      <td className="py-1.5 px-2 text-center font-bold text-amber-900 dark:text-amber-200">
                        {item.jp} JP
                      </td>
                      <td className="py-1.5 px-2">
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300 border border-amber-300/50">
                          Belum Ditentukan
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* UNIFIED MATRIX TABLE */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-gray-100 dark:border-zinc-800 shadow-sm overflow-hidden">
        <div className="overflow-x-auto w-full max-h-[650px] scrollbar-thin">
          <table className="w-full text-left border-collapse table-fixed min-w-[850px]">
            <colgroup><col className="w-[8%]" /><col className="w-[32%]" /><col className="w-[12%]" /><col className="w-[12%]" /><col className="w-[12%]" /><col className="w-[18%]" /><col className="w-[6%]" /></colgroup>
            <thead className="sticky top-0 z-20 shadow-xs">
              <tr className="bg-slate-900 dark:bg-zinc-950 text-white text-[11px] font-bold uppercase tracking-wider border-b border-slate-800">
                <th className="px-3 py-3.5 text-center">Urutan</th>
                <th className="px-5 py-3.5 text-left">Nama Mata Pelajaran (Master)</th>
                <th className="px-3 py-3.5 text-center">VII ({totalJP.vii} JP)</th>
                <th className="px-3 py-3.5 text-center">VIII ({totalJP.viii} JP)</th>
                <th className="px-3 py-3.5 text-center">IX ({totalJP.ix} JP)</th>
                <th className="px-5 py-3.5 text-left">Guru Pengampu</th>
                <th className="px-4 py-3.5 text-center">Aksi</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-gray-100 dark:divide-zinc-850/70 text-xs font-semibold text-gray-700 dark:text-zinc-300">
              {filteredLocalMatrix.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center">
                    <div className="max-w-md mx-auto flex flex-col items-center justify-center space-y-3">
                      <div className="h-12 w-12 rounded-full bg-slate-50 dark:bg-zinc-900 flex items-center justify-center text-slate-400 dark:text-zinc-600">
                        <BookOpen className="h-6 w-6" />
                      </div>
                      <div className="text-sm font-bold text-gray-800 dark:text-zinc-200">
                        Belum Ada Struktur Kurikulum
                      </div>
                      <p className="text-xs text-gray-400 dark:text-zinc-500 leading-relaxed font-medium">
                        {searchKeyword 
                          ? "Silakan periksa kembali kata kunci pencarian Anda." 
                          : "Gunakan panel di bawah untuk menambahkan mata pelajaran ke struktur."
                        }
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                <>
                  {/* CATEGORY SUB-HEADER: KEPESANTRENAN */}
                  <tr className="bg-amber-50/60 dark:bg-amber-950/20 border-y border-amber-100/50 dark:border-amber-900/30">
                    <td colSpan={7} className="px-5 py-3 text-xs font-black text-amber-800 dark:text-amber-400 uppercase tracking-wider">
                      <div className="flex items-center justify-between w-full">
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full bg-amber-500 shrink-0 animate-pulse"></span>
                          <span>Mata Pelajaran Kepesantrenan ({kepesantrenanMatrix.length} Mapel)</span>
                        </div>
                        <div className="flex items-center gap-3 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                          <span>VII: {totalJP_kepesantrenan.vii} JP</span>
                          <span>•</span>
                          <span>VIII: {totalJP_kepesantrenan.viii} JP</span>
                          <span>•</span>
                          <span>IX: {totalJP_kepesantrenan.ix} JP</span>
                        </div>
                      </div>
                    </td>
                  </tr>

                  {kepesantrenanMatrix.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-6 text-center text-gray-400 dark:text-zinc-500 italic font-medium">
                        Tidak ada mata pelajaran kepesantrenan
                      </td>
                    </tr>
                  ) : (
                    kepesantrenanMatrix.map((item) => {
                      const subjectDetail = subjects.find(s => s.id === item.subjectId);
                      const groupColors = { 
                        A: "text-blue-700 bg-blue-50 dark:bg-blue-950/20 dark:text-blue-400", 
                        B: "text-amber-700 bg-amber-50 dark:bg-amber-950/20 dark:text-amber-400", 
                        C: "text-purple-700 bg-purple-50 dark:bg-purple-950/20 dark:text-purple-400" 
                      };
                      const groupLabels = { A: "A (Umum)", B: "B (Kepesantrenan)", C: "C (Mulok)" };

                      return (
                        <tr key={item.id} className="hover:bg-slate-50/50 dark:hover:bg-zinc-900/30 transition-colors">
                          <td className="px-3 py-4 text-center">
                            <div className="flex items-center justify-center">
                              <input
                                type="number"
                                min="0"
                                placeholder="0"
                                value={item.order === 0 ? "" : item.order}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setLocalMatrix(prev =>
                                    prev.map(m => (m.id === item.id ? { ...m, order: val === "" ? 0 : parseInt(val, 10) } : m))
                                  );
                                }}
                                onBlur={(e) => handleOrderChange(item.id, e.target.value, item.subjectName)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.currentTarget.blur();
                                  }
                                }}
                                className="w-16 bg-slate-50 dark:bg-zinc-950 border border-gray-200 dark:border-zinc-850 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-lg text-center px-2 py-1.5 text-xs font-bold text-gray-800 dark:text-zinc-100 focus:outline-none"
                              />
                            </div>
                          </td>

                          <td className="px-5 py-4">
                            <div className="flex flex-col gap-1 pr-4">
                              <span className="font-extrabold text-gray-800 dark:text-zinc-100 truncate">
                                {subjectDetail?.name || item.subjectName}
                              </span>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-mono text-gray-400 dark:text-zinc-500 font-bold uppercase tracking-tight">
                                  {subjectDetail ? subjectDetail.code : "N/A"}
                                </span>
                                <span className="text-[10px] text-gray-400">•</span>
                                <span className={`inline-flex items-center px-1.5 py-0.5 text-[9px] font-bold rounded-md ${subjectDetail ? groupColors[subjectDetail.group] : "bg-gray-100 text-gray-500"}`}>
                                  Grup {subjectDetail ? groupLabels[subjectDetail.group] : "N/A"}
                                </span>
                                {subjectDetail && (
                                  <>
                                    <span className="text-[10px] text-gray-400">•</span>
                                    <span className="text-[10px] text-slate-500 dark:text-zinc-400 font-bold bg-slate-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded-md">
                                      KKM {subjectDetail.kkm}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </td>

                          <td className="px-3 py-4 text-center">
                            <div className="flex items-center justify-center">
                              <input
                                type="number"
                                min="0"
                                placeholder="0"
                                value={item.jp_vii === 0 ? "" : item.jp_vii}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setLocalMatrix(prev =>
                                    prev.map(m => (m.id === item.id ? { ...m, jp_vii: val === "" ? 0 : parseInt(val, 10) } : m))
                                  );
                                }}
                                onBlur={(e) => handleJPChange(item.id, "jp_vii", e.target.value, item.subjectName)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.currentTarget.blur();
                                  }
                                }}
                                className="w-16 bg-slate-50 dark:bg-zinc-950 border border-gray-200 dark:border-zinc-850 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-lg text-center px-2 py-1.5 text-xs font-bold text-gray-800 dark:text-zinc-100 focus:outline-none"
                              />
                            </div>
                          </td>

                          <td className="px-3 py-4 text-center">
                            <div className="flex items-center justify-center">
                              <input
                                type="number"
                                min="0"
                                placeholder="0"
                                value={item.jp_viii === 0 ? "" : item.jp_viii}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setLocalMatrix(prev =>
                                    prev.map(m => (m.id === item.id ? { ...m, jp_viii: val === "" ? 0 : parseInt(val, 10) } : m))
                                  );
                                }}
                                onBlur={(e) => handleJPChange(item.id, "jp_viii", e.target.value, item.subjectName)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.currentTarget.blur();
                                  }
                                }}
                                className="w-16 bg-slate-50 dark:bg-zinc-950 border border-gray-200 dark:border-zinc-850 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-lg text-center px-2 py-1.5 text-xs font-bold text-gray-800 dark:text-zinc-100 focus:outline-none"
                              />
                            </div>
                          </td>

                          <td className="px-3 py-4 text-center">
                            <div className="flex items-center justify-center">
                              <input
                                type="number"
                                min="0"
                                placeholder="0"
                                value={item.jp_ix === 0 ? "" : item.jp_ix}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setLocalMatrix(prev =>
                                    prev.map(m => (m.id === item.id ? { ...m, jp_ix: val === "" ? 0 : parseInt(val, 10) } : m))
                                  );
                                }}
                                onBlur={(e) => handleJPChange(item.id, "jp_ix", e.target.value, item.subjectName)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.currentTarget.blur();
                                  }
                                }}
                                className="w-16 bg-slate-50 dark:bg-zinc-950 border border-gray-200 dark:border-zinc-850 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-lg text-center px-2 py-1.5 text-xs font-bold text-gray-800 dark:text-zinc-100 focus:outline-none"
                              />
                            </div>
                          </td>

                          <td className="px-5 py-4">
                            {renderTeacherAssignmentCell(item)}
                          </td>

                          <td className="px-4 py-4 text-center">
                            <button
                              type="button"
                              onClick={() => handleDeleteOpen(item)}
                              className="p-2 text-gray-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-zinc-850 rounded-xl transition-all cursor-pointer"
                              title="Hapus dari struktur kurikulum"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}

                  {/* CATEGORY SUB-HEADER: UMUM */}
                  <tr className="bg-blue-50/60 dark:bg-blue-950/20 border-y border-blue-100/50 dark:border-blue-900/30">
                    <td colSpan={7} className="px-5 py-3 text-xs font-black text-blue-800 dark:text-blue-400 uppercase tracking-wider">
                      <div className="flex items-center justify-between w-full">
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full bg-blue-500 shrink-0 animate-pulse"></span>
                          <span>Mata Pelajaran Umum ({umumMatrix.length} Mapel)</span>
                        </div>
                        <div className="flex items-center gap-3 text-[10px] font-bold text-blue-700 dark:text-blue-300">
                          <span>VII: {totalJP_umum.vii} JP</span>
                          <span>•</span>
                          <span>VIII: {totalJP_umum.viii} JP</span>
                          <span>•</span>
                          <span>IX: {totalJP_umum.ix} JP</span>
                        </div>
                      </div>
                    </td>
                  </tr>

                  {umumMatrix.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-6 text-center text-gray-400 dark:text-zinc-500 italic font-medium">
                        Tidak ada mata pelajaran umum
                      </td>
                    </tr>
                  ) : (
                    umumMatrix.map((item) => {
                      const subjectDetail = subjects.find(s => s.id === item.subjectId);
                      const groupColors = { 
                        A: "text-blue-700 bg-blue-50 dark:bg-blue-950/20 dark:text-blue-400", 
                        B: "text-amber-700 bg-amber-50 dark:bg-amber-950/20 dark:text-amber-400", 
                        C: "text-purple-700 bg-purple-50 dark:bg-purple-950/20 dark:text-purple-400" 
                      };
                      const groupLabels = { A: "A (Umum)", B: "B (Kepesantrenan)", C: "C (Mulok)" };

                      return (
                        <tr key={item.id} className="hover:bg-slate-50/50 dark:hover:bg-zinc-900/30 transition-colors">
                          <td className="px-3 py-4 text-center">
                            <div className="flex items-center justify-center">
                              <input
                                type="number"
                                min="0"
                                placeholder="0"
                                value={item.order === 0 ? "" : item.order}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setLocalMatrix(prev =>
                                    prev.map(m => (m.id === item.id ? { ...m, order: val === "" ? 0 : parseInt(val, 10) } : m))
                                  );
                                }}
                                onBlur={(e) => handleOrderChange(item.id, e.target.value, item.subjectName)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.currentTarget.blur();
                                  }
                                }}
                                className="w-16 bg-slate-50 dark:bg-zinc-950 border border-gray-200 dark:border-zinc-850 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-lg text-center px-2 py-1.5 text-xs font-bold text-gray-800 dark:text-zinc-100 focus:outline-none"
                              />
                            </div>
                          </td>

                          <td className="px-5 py-4">
                            <div className="flex flex-col gap-1 pr-4">
                              <span className="font-extrabold text-gray-800 dark:text-zinc-100 truncate">
                                {subjectDetail?.name || item.subjectName}
                              </span>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-mono text-gray-400 dark:text-zinc-500 font-bold uppercase tracking-tight">
                                  {subjectDetail ? subjectDetail.code : "N/A"}
                                </span>
                                <span className="text-[10px] text-gray-400">•</span>
                                <span className={`inline-flex items-center px-1.5 py-0.5 text-[9px] font-bold rounded-md ${subjectDetail ? groupColors[subjectDetail.group] : "bg-gray-100 text-gray-500"}`}>
                                  Grup {subjectDetail ? groupLabels[subjectDetail.group] : "N/A"}
                                </span>
                                {subjectDetail && (
                                  <>
                                    <span className="text-[10px] text-gray-400">•</span>
                                    <span className="text-[10px] text-slate-500 dark:text-zinc-400 font-bold bg-slate-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded-md">
                                      KKM {subjectDetail.kkm}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </td>

                          <td className="px-3 py-4 text-center">
                            <div className="flex items-center justify-center">
                              <input
                                type="number"
                                min="0"
                                placeholder="0"
                                value={item.jp_vii === 0 ? "" : item.jp_vii}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setLocalMatrix(prev =>
                                    prev.map(m => (m.id === item.id ? { ...m, jp_vii: val === "" ? 0 : parseInt(val, 10) } : m))
                                  );
                                }}
                                onBlur={(e) => handleJPChange(item.id, "jp_vii", e.target.value, item.subjectName)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.currentTarget.blur();
                                  }
                                }}
                                className="w-16 bg-slate-50 dark:bg-zinc-950 border border-gray-200 dark:border-zinc-850 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-lg text-center px-2 py-1.5 text-xs font-bold text-gray-800 dark:text-zinc-100 focus:outline-none"
                              />
                            </div>
                          </td>

                          <td className="px-3 py-4 text-center">
                            <div className="flex items-center justify-center">
                              <input
                                type="number"
                                min="0"
                                placeholder="0"
                                value={item.jp_viii === 0 ? "" : item.jp_viii}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setLocalMatrix(prev =>
                                    prev.map(m => (m.id === item.id ? { ...m, jp_viii: val === "" ? 0 : parseInt(val, 10) } : m))
                                  );
                                }}
                                onBlur={(e) => handleJPChange(item.id, "jp_viii", e.target.value, item.subjectName)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.currentTarget.blur();
                                  }
                                }}
                                className="w-16 bg-slate-50 dark:bg-zinc-950 border border-gray-200 dark:border-zinc-850 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-lg text-center px-2 py-1.5 text-xs font-bold text-gray-800 dark:text-zinc-100 focus:outline-none"
                              />
                            </div>
                          </td>

                          <td className="px-3 py-4 text-center">
                            <div className="flex items-center justify-center">
                              <input
                                type="number"
                                min="0"
                                placeholder="0"
                                value={item.jp_ix === 0 ? "" : item.jp_ix}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setLocalMatrix(prev =>
                                    prev.map(m => (m.id === item.id ? { ...m, jp_ix: val === "" ? 0 : parseInt(val, 10) } : m))
                                  );
                                }}
                                onBlur={(e) => handleJPChange(item.id, "jp_ix", e.target.value, item.subjectName)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.currentTarget.blur();
                                  }
                                }}
                                className="w-16 bg-slate-50 dark:bg-zinc-950 border border-gray-200 dark:border-zinc-850 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-lg text-center px-2 py-1.5 text-xs font-bold text-gray-800 dark:text-zinc-100 focus:outline-none"
                              />
                            </div>
                          </td>

                          <td className="px-5 py-4">
                            {renderTeacherAssignmentCell(item)}
                          </td>

                          <td className="px-4 py-4 text-center">
                            <button
                              type="button"
                              onClick={() => handleDeleteOpen(item)}
                              className="p-2 text-gray-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-zinc-850 rounded-xl transition-all cursor-pointer"
                              title="Hapus dari struktur kurikulum"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Control Actions Grid: Add Subject Form and Quick Search */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Form: Add Subject to Matrix */}
        <div className="lg:col-span-2 bg-white dark:bg-zinc-900 p-5 rounded-2xl border border-gray-100 dark:border-zinc-800/80 shadow-xs">
          <h3 className="text-xs font-extrabold text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-3.5 flex items-center gap-2">
            <Plus className="h-4 w-4 text-blue-500" />
            Tambahkan Mata Pelajaran ke Struktur
          </h3>
          <form onSubmit={handleAddSubject} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="flex-1">
              <select
                value={newSubjectId}
                onChange={(e) => setNewSubjectId(e.target.value)}
                className="w-full bg-slate-50 dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-gray-700 dark:text-zinc-300 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
              >
                <option value="">-- Pilih Mata Pelajaran Master --</option>
                {availableSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    [{s.code}] {s.name} (Kelompok {s.group} • KKM {s.kkm})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={addSubjectMutation.isPending || !newSubjectId}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-100 dark:disabled:bg-zinc-800 disabled:text-gray-400 dark:disabled:text-zinc-600 text-white rounded-xl text-xs font-bold shadow-xs transition-colors shrink-0 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Tambahkan</span>
            </button>
          </form>
          {availableSubjects.length === 0 && subjects.length > 0 && (
            <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold mt-2.5">
              ✓ Semua mata pelajaran master sudah terpasang di matriks kurikulum.
            </p>
          )}
          {subjects.length === 0 && (
            <p className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold mt-2.5">
              ⚠️ Belum ada mata pelajaran di Master Data. Silakan buat di menu Mata Pelajaran terlebih dahulu.
            </p>
          )}
        </div>

        {/* Quick Search Filtering */}
        <div className="bg-white dark:bg-zinc-900 p-5 rounded-2xl border border-gray-100 dark:border-zinc-800/80 shadow-xs flex flex-col justify-center">
          <h3 className="text-xs font-extrabold text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
            <Search className="h-4 w-4 text-gray-400" />
            Saring Matriks Kurikulum
          </h3>
          <div className="relative">
            <input
              type="text"
              placeholder="Cari berdasarkan nama mapel, kode, atau guru..."
              value={searchKeyword}
              onChange={(e) => setSearchKeyword(e.target.value)}
              className="w-full bg-slate-50 dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800 rounded-xl pl-9 pr-8 py-2.5 text-xs font-semibold text-gray-700 dark:text-zinc-300 placeholder-gray-450 dark:placeholder-zinc-550 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            <Search className="absolute left-3 top-3.5 h-4 w-4 text-gray-400 dark:text-zinc-500" />
            {searchKeyword && (
              <button
                onClick={() => setSearchKeyword("")}
                className="absolute right-3 top-3 text-gray-400 hover:text-gray-600 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* SECTION: TEACHERS JP MONITORING & OVERRIDES */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-gray-100 dark:border-zinc-800 shadow-xs p-6 space-y-4">
        <div>
          <h2 className="text-sm font-black text-gray-900 dark:text-white flex items-center gap-2 uppercase tracking-wider">
            <TableProperties className="h-4.5 w-4.5 text-blue-600 dark:text-blue-500" />
            Monitoring & Pengaturan Beban Mengajar Guru (Master JP)
          </h2>
          <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1 font-medium">
            Berikut ringkasan akumulasi beban mengajar asatidzah yang dihitung secara otomatis dari penugasan di matriks kurikulum di atas. Anda dapat memasukkan <strong>Override JP (Beban Kustom)</strong> jika jam aktif asatidzah tidak sesuai atau membutuhkan penyesuaian khusus. Nilai ini menjadi master data untuk dashboard Wakakurikulum dan Kepala Sekolah.
          </p>
        </div>

        <div className="overflow-x-auto w-full border border-gray-100 dark:border-zinc-850 rounded-2xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-zinc-950/20 text-gray-500 dark:text-zinc-400 font-bold border-b border-gray-150 dark:border-zinc-850">
                <th className="p-3 w-[25%]">Nama Guru</th>
                <th className="p-3 w-[45%]">Rincian Mengajar (Matriks)</th>
                <th className="p-3 w-[12%] text-center">Hitung Otomatis</th>
                <th className="p-3 w-[18%] text-center">Beban Master Aktif</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-zinc-850/60 font-semibold text-gray-700 dark:text-zinc-300">
              {teachersLoadData.map(({ teacher, calculatedJp, displayJp, isOverridden, details }) => {
                return (
                  <tr key={teacher.id} className="hover:bg-slate-50/50 dark:hover:bg-zinc-850/10 transition-colors">
                    <td className="p-3">
                      <div className="font-bold text-gray-950 dark:text-white">
                        {teacher.frontTitle ? `${teacher.frontTitle} ` : ""}{teacher.name}{teacher.backTitle ? `, ${teacher.backTitle}` : ""}
                      </div>
                      <div className="text-[10px] text-gray-400 dark:text-zinc-500 mt-0.5">NIY: {teacher.niy || "-"}</div>
                    </td>
                    <td className="p-3 text-gray-500 dark:text-zinc-400 text-[11px] leading-relaxed break-words font-medium">
                      {details}
                    </td>
                    <td className="p-3 text-center font-bold text-slate-500 dark:text-zinc-400">
                      {calculatedJp} JP
                    </td>
                    <td className="p-3">
                      <div className="flex items-center justify-center gap-2">
                        <input
                          type="number"
                          placeholder={String(calculatedJp)}
                          value={teacher.customJpOverride !== undefined && teacher.customJpOverride !== null ? teacher.customJpOverride : ""}
                          onChange={(e) => {
                            const val = e.target.value;
                            queryClient.setQueryData<Teacher[]>(["teachers"], (old) => {
                              if (!old) return old;
                              return old.map((t) =>
                                t.id === teacher.id
                                  ? { ...t, customJpOverride: val === "" ? undefined : parseInt(val, 10) }
                                  : t
                              );
                            });
                          }}
                          onBlur={(e) => {
                            const val = e.target.value;
                            if (val === "") {
                              updateTeacherJPOverrideMutation.mutate({ teacherId: teacher.id, customJpOverride: null });
                            } else {
                              updateTeacherJPOverrideMutation.mutate({ teacherId: teacher.id, customJpOverride: parseInt(val, 10) });
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.currentTarget.blur();
                            }
                          }}
                          className="w-16 bg-slate-50 dark:bg-zinc-950 border border-gray-200 dark:border-zinc-850 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-lg text-center px-2 py-1.5 text-xs font-bold text-gray-800 dark:text-zinc-100 focus:outline-none"
                        />
                        <span className={`px-2 py-1 rounded-md font-bold text-[10px] shrink-0 ${
                          isOverridden
                            ? "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-200 dark:border-amber-900/30"
                            : "bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-400 border border-blue-100 dark:border-blue-900/20"
                        }`}>
                          {displayJp} JP {isOverridden ? "(Kustom)" : "(Matriks)"}
                        </span>
                        {isOverridden && (
                          <button
                            onClick={() => {
                              updateTeacherJPOverrideMutation.mutate({ teacherId: teacher.id, customJpOverride: null });
                            }}
                            className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-zinc-800 rounded-md transition-colors cursor-pointer shrink-0"
                            title="Hapus Override & Kembali ke Hitung Otomatis"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* FOOTER INSTRUCTIONS */}
      <div className="bg-slate-50 dark:bg-zinc-900/60 p-4 border border-gray-100 dark:border-zinc-800 rounded-2xl flex items-start gap-2 text-[10px] text-gray-400 dark:text-zinc-500">
        <HelpCircle className="h-4 w-4 text-gray-400 shrink-0 mt-0.5" />
        <div className="space-y-1 font-medium leading-relaxed">
          <p className="font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">Petunjuk Penggunaan Cepat:</p>
          <p>1. Untuk merubah Urutan: Klik langsung kolom angka di kolom <strong>Urutan</strong>, masukkan angka urutan baru, lalu tekan <kbd className="px-1 py-0.5 bg-gray-200 dark:bg-zinc-800 rounded font-mono text-[9px]">Enter</kbd> atau klik di luar sel untuk menyimpan secara otomatis.</p>
          <p>2. Untuk merubah JP: Klik langsung kolom angka (VII, VIII, IX), ubah angkanya, lalu tekan <kbd className="px-1 py-0.5 bg-gray-200 dark:bg-zinc-800 rounded font-mono text-[9px]">Enter</kbd> atau klik di luar sel untuk menyimpan secara otomatis.</p>
          <p>3. Untuk menugaskan Guru Pengampu: Klik dropdown guru pengampu pada baris bersangkutan, gunakan kotak pencarian untuk mencari nama atau NIY guru, dan pilih untuk mengaitkan.</p>
          <p>4. Mata pelajaran yang belum terisi guru pengampu akan menampilkan indikasi peringatan warna kuning (⚠️).</p>
        </div>
      </div>

      {/* Class Teacher Assignment & History Modal */}
      <ClassTeacherAssignmentModal
        isOpen={Boolean(assignmentModalTarget)}
        onClose={() => setAssignmentModalTarget(null)}
        target={assignmentModalTarget}
        academicYearId={selectedYearId}
        semesterId={selectedSemesterId}
        academicYearName={academicYears.find(y => y.id === selectedYearId)?.name}
        semesterName={semesters.find(s => s.id === selectedSemesterId)?.name}
        teachers={teachers}
        teacherAssignments={teacherAssignments as TeacherAssignment[]}
        onSaveSimpleAssignment={async ({ item, cls, teacherId, teacherName, effectiveFrom, notes }) => {
          await saveClassAssignmentMutation.mutateAsync({ item, cls, teacherId, teacherName, effectiveFrom, notes });
        }}
        onTransitionAssignment={async ({ item, cls, gradeLevel, newTeacherId, newTeacherName, effectiveFrom, notes }) => {
          await transitionTeacherAssignmentMutation.mutateAsync({ item, cls, gradeLevel, newTeacherId, newTeacherName, effectiveFrom, notes });
        }}
        isSubmitting={saveClassAssignmentMutation.isPending || transitionTeacherAssignmentMutation.isPending}
      />

      {/* Delete/Remove Confirmation Dialog */}
      <Dialog
        isOpen={isDeleteOpen}
        onClose={() => {
          setIsDeleteOpen(false);
          setSelectedItem(null);
        }}
        title="Hapus dari Matriks Kurikulum"
        size="sm"
      >
        <div className="space-y-4 font-sans">
          <div className="flex items-center gap-3 p-3.5 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 rounded-xl text-amber-800 dark:text-amber-400">
            <AlertCircle className="h-6 w-6 shrink-0 text-amber-600 dark:text-amber-500" />
            <p className="text-xs font-semibold leading-relaxed">
              Tindakan ini hanya menghapus mata pelajaran dari struktur kurikulum nyata (JP & Guru pengampu). 
              Master mata pelajaran akan tetap tersimpan aman di database.
            </p>
          </div>
          <p className="text-xs text-gray-500 dark:text-zinc-400 leading-relaxed font-semibold">
            Apakah Anda yakin ingin melepas Mata Pelajaran <strong className="text-gray-900 dark:text-white">"{selectedItem ? (subjects.find(s => s.id === selectedItem.subjectId)?.name || selectedItem.subjectName) : ""}"</strong> dari matriks kurikulum?
          </p>
          <div className="flex justify-end gap-3 pt-4 border-t border-gray-100 dark:border-zinc-800 mt-4">
            <button
              type="button"
              onClick={() => {
                setIsDeleteOpen(false);
                setSelectedItem(null);
              }}
              className="px-4 py-2 border border-gray-200 dark:border-zinc-800 text-gray-600 dark:text-zinc-350 rounded-xl text-xs font-semibold hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors"
            >
              Batal
            </button>
            <button
              onClick={handleDeleteConfirm}
              disabled={removeSubjectMutation.isPending}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
            >
              {removeSubjectMutation.isPending ? "Melepas..." : "Ya, Lepas Mapel"}
            </button>
          </div>
        </div>
      </Dialog>

    </div>
  );
};

export default CurriculumMatrixPage;
