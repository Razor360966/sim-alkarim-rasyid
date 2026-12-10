import React, { useState, useEffect, useMemo } from "react";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { academicYearService } from "../services/academicYearService";
import { semesterService } from "../services/semester.service";
import { classService } from "../services/classService";
import { studentService } from "../services/studentService";
import {
  musrifDevelopmentService,
  computeMusrifDevelopmentCompleteness
} from "../services/musrifDevelopment.service";
import {
  isMusrifDevelopmentViewerRole,
  isMusrifDevelopmentWriterRole
} from "../utils/raporAccess";
import { isStudentActive } from "../utils/studentHelper";
import { AcademicYear, Semester, Class, Student } from "../types";
import {
  MusrifStudentDevelopment,
  MusrifDevelopmentCompleteness
} from "../types/eRapor.types";
import {
  BookOpenCheck,
  Search,
  Save,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  BookOpen,
  Heart,
  Sparkles,
  UserCheck
} from "lucide-react";

const COMPLETENESS_BADGE: Record<
  MusrifDevelopmentCompleteness,
  { label: string; className: string }
> = {
  BELUM_DIISI: {
    label: "Belum Diisi",
    className:
      "bg-slate-100 text-slate-600 border-slate-300 dark:bg-zinc-800 dark:text-zinc-400 dark:border-zinc-700"
  },
  SEBAGIAN: {
    label: "Sebagian",
    className:
      "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
  },
  LENGKAP: {
    label: "Lengkap (3/3)",
    className:
      "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
  }
};

export default function MusrifStudentDevelopmentPage() {
  const { user, activeRole } = useAuth();
  const { toast } = useToast();

  const canWrite = useMemo(
    () => isMusrifDevelopmentWriterRole(user, activeRole),
    [user, activeRole]
  );
  const canView = useMemo(
    () => isMusrifDevelopmentViewerRole(user, activeRole),
    [user, activeRole]
  );

  // Master Data
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [classes, setClasses] = useState<Class[]>([]);
  const [students, setStudents] = useState<Student[]>([]);

  // Filters
  const [selectedAcademicYearId, setSelectedAcademicYearId] = useState<string>("");
  const [selectedSemesterId, setSelectedSemesterId] = useState<string>("");
  const [selectedClassId, setSelectedClassId] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Loaded Developments Map (by studentId)
  const [classDevelopmentsMap, setClassDevelopmentsMap] = useState<
    Map<string, MusrifStudentDevelopment>
  >(new Map());
  const [selectedStudentId, setSelectedStudentId] = useState<string>("");
  const [existingDoc, setExistingDoc] = useState<MusrifStudentDevelopment | null>(null);

  // Structured Form State (empty by default, zero auto-generated sample text)
  const [tahfidzAchievement, setTahfidzAchievement] = useState<string>("");
  const [tilawahLevel, setTilawahLevel] = useState<string>("");
  const [quranDescription, setQuranDescription] = useState<string>("");
  const [dailyWorshipDesc, setDailyWorshipDesc] = useState<string>("");
  const [characterDesc, setCharacterDesc] = useState<string>("");

  // UI States
  const [isLoadingMaster, setIsLoadingMaster] = useState<boolean>(true);
  const [isLoadingClass, setIsLoadingClass] = useState<boolean>(false);
  const [isLoadingStudent, setIsLoadingStudent] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Load All Active Classes (VII, VIII, IX freely — not restricted to Musrif profile's asrama)
  useEffect(() => {
    async function loadMasters() {
      setIsLoadingMaster(true);
      setLoadError(null);
      try {
        const [years, sems, classList] = await Promise.all([
          academicYearService.getAcademicYears(),
          semesterService.getSemesters(),
          classService.getClasses()
        ]);

        setAcademicYears(years);
        setSemesters(sems);

        const activeClasses = classList
          .filter((c) => !c.isDeleted && (c.status === "Aktif" || !c.status))
          .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
        setClasses(activeClasses);

        const activeYr = years.find((y) => y.isActive) || years[0];
        const activeSem = sems.find((s) => s.isActive) || sems[0];

        if (activeYr?.id) setSelectedAcademicYearId(activeYr.id);
        if (activeSem?.id) setSelectedSemesterId(activeSem.id);
        if (activeClasses.length > 0 && activeClasses[0].id) {
          setSelectedClassId(activeClasses[0].id);
        }
      } catch (err: any) {
        console.error("Failed loading Musrif Development masters:", err);
        setLoadError(err?.message || "Gagal memuat data kelas dan tahun ajaran.");
      } finally {
        setIsLoadingMaster(false);
      }
    }
    loadMasters();
  }, []);

  // Load Active Students in Selected Class & Class Development Statuses
  const loadClassStudentsAndDevelopments = async () => {
    if (!selectedAcademicYearId || !selectedSemesterId || !selectedClassId) return;
    setIsLoadingClass(true);
    setLoadError(null);
    try {
      const [allStudents, classDevs] = await Promise.all([
        studentService.getStudents(),
        musrifDevelopmentService.getDevelopmentsForClass(
          selectedAcademicYearId,
          selectedSemesterId,
          selectedClassId
        )
      ]);

      const activeClassStudents = allStudents
        .filter((s) => s.classId === selectedClassId && isStudentActive(s))
        .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
      setStudents(activeClassStudents);

      const devMap = new Map<string, MusrifStudentDevelopment>();
      classDevs.forEach((d) => devMap.set(d.studentId, d));
      setClassDevelopmentsMap(devMap);

      if (activeClassStudents.length > 0) {
        if (!activeClassStudents.some((s) => s.id === selectedStudentId)) {
          setSelectedStudentId(activeClassStudents[0].id!);
        }
      } else {
        setSelectedStudentId("");
      }
    } catch (err: any) {
      console.error("Failed loading class students & developments:", err);
      setLoadError(err?.message || "Gagal memuat data santri pada kelas ini.");
      toast(err?.message || "Gagal memuat data santri.", "error");
    } finally {
      setIsLoadingClass(false);
    }
  };

  useEffect(() => {
    if (canView) {
      loadClassStudentsAndDevelopments();
    }
  }, [canView, selectedAcademicYearId, selectedSemesterId, selectedClassId]);

  // Load Single Student Document by deterministic (ay, sem, studentId) whenever selected student changes
  useEffect(() => {
    async function loadSelectedStudentDoc() {
      if (!selectedAcademicYearId || !selectedSemesterId || !selectedStudentId) {
        setExistingDoc(null);
        setTahfidzAchievement("");
        setTilawahLevel("");
        setQuranDescription("");
        setDailyWorshipDesc("");
        setCharacterDesc("");
        return;
      }

      setIsLoadingStudent(true);
      setLoadError(null);
      try {
        const docData = await musrifDevelopmentService.getDevelopmentForStudent(
          selectedAcademicYearId,
          selectedSemesterId,
          selectedStudentId
        );
        setExistingDoc(docData);
        setTahfidzAchievement(docData?.quranProgress?.tahfidzAchievement || "");
        setTilawahLevel(docData?.quranProgress?.tilawahLevel || "");
        setQuranDescription(docData?.quranProgress?.description || "");
        setDailyWorshipDesc(docData?.dailyWorship?.description || "");
        setCharacterDesc(docData?.characterAndAttitude?.description || "");
      } catch (err: any) {
        console.error("Error loading student Musrif development doc:", err);
        setLoadError(err?.message || "Gagal memuat dokumen perkembangan santri.");
      } finally {
        setIsLoadingStudent(false);
      }
    }
    loadSelectedStudentDoc();
  }, [selectedAcademicYearId, selectedSemesterId, selectedStudentId]);

  const selectedClassObj = useMemo(
    () => classes.find((c) => c.id === selectedClassId) || null,
    [classes, selectedClassId]
  );
  const selectedStudentObj = useMemo(
    () => students.find((s) => s.id === selectedStudentId) || null,
    [students, selectedStudentId]
  );

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        (s.name || "").toLowerCase().includes(q) ||
        (s.nis || "").toLowerCase().includes(q) ||
        (s.nisn || "").toLowerCase().includes(q)
    );
  }, [students, searchQuery]);

  const liveCompleteness = useMemo(() => {
    return computeMusrifDevelopmentCompleteness({
      quranProgress: {
        tahfidzAchievement,
        tilawahLevel,
        description: quranDescription
      },
      dailyWorship: { description: dailyWorshipDesc },
      characterAndAttitude: { description: characterDesc }
    });
  }, [tahfidzAchievement, tilawahLevel, quranDescription, dailyWorshipDesc, characterDesc]);

  const classStats = useMemo(() => {
    let lengkap = 0;
    let sebagian = 0;
    students.forEach((st) => {
      const dev = classDevelopmentsMap.get(st.id || "");
      if (dev?.completenessStatus === "LENGKAP") lengkap++;
      else if (dev?.completenessStatus === "SEBAGIAN") sebagian++;
    });
    return {
      total: students.length,
      lengkap,
      sebagian,
      belum: Math.max(0, students.length - lengkap - sebagian)
    };
  }, [students, classDevelopmentsMap]);

  const handleSave = async () => {
    if (!canWrite) {
      toast("Anda hanya memiliki akses baca-saja untuk monitoring.", "error");
      return;
    }
    if (!selectedAcademicYearId || !selectedSemesterId || !selectedClassId || !selectedStudentObj?.id) {
      toast("Pilih Tahun Ajaran, Semester, Kelas, dan Santri terlebih dahulu.", "error");
      return;
    }

    setIsSaving(true);
    setLoadError(null);
    try {
      const saved = await musrifDevelopmentService.saveDevelopment(
        {
          academicYearId: selectedAcademicYearId,
          semesterId: selectedSemesterId,
          classId: selectedClassId,
          className: selectedClassObj?.name || "",
          gradeLevel: selectedClassObj?.gradeLevel || selectedClassObj?.grade || "",
          studentId: selectedStudentObj.id,
          studentName: selectedStudentObj.name,
          studentNis: selectedStudentObj.nis || "",
          studentNisn: selectedStudentObj.nisn || "",
          quranProgress: {
            tahfidzAchievement,
            tilawahLevel,
            description: quranDescription
          },
          dailyWorship: {
            description: dailyWorshipDesc
          },
          characterAndAttitude: {
            description: characterDesc
          }
        },
        user?.uid || "",
        user?.name || "Musrif"
      );

      setExistingDoc(saved);
      setClassDevelopmentsMap((prev) => {
        const next = new Map(prev);
        next.set(selectedStudentObj.id!, saved);
        return next;
      });
      toast(`Perkembangan santri ${selectedStudentObj.name} berhasil disimpan (${saved.filledAspectCount}/3 aspek).`, "success");
    } catch (err: any) {
      console.error("Failed saving Musrif development:", err);
      setLoadError(err?.message || "Gagal menyimpan Perkembangan Santri.");
      toast(err?.message || "Gagal menyimpan Perkembangan Santri.", "error");
    } finally {
      setIsSaving(false);
    }
  };

  if (!canView) {
    return (
      <div className="min-h-[65vh] flex items-center justify-center p-4">
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl max-w-lg w-full p-8 text-center shadow-lg space-y-4">
          <div className="w-16 h-16 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-2xl flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-900">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-slate-800 dark:text-zinc-100">
            Akses Terbatas
          </h2>
          <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
            Halaman <strong>Perkembangan Santri (Rapor Pondok)</strong> hanya dapat diakses oleh akun Musrif serta pengelola pesantren/admin untuk monitoring.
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
          <div className="p-3 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-xl">
            <BookOpenCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-800 dark:text-zinc-100">
              Perkembangan Santri – Rapor Pondok
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Input capaian & deskripsi Kemajuan Al-Qur'an, Ibadah Harian, serta Adab dan Sikap oleh Musrif untuk seluruh kelas VII, VIII, dan IX.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {!canWrite && (
            <span className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700">
              Mode Monitoring (Baca-Saja)
            </span>
          )}
          <button
            type="button"
            onClick={loadClassStudentsAndDevelopments}
            className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingClass ? "animate-spin" : ""}`} /> Muat Ulang
          </button>
        </div>
      </div>

      {/* Explicit Error Alert */}
      {loadError && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Terjadi Kesalahan Sistem / Izin Firestore</p>
            <p className="mt-0.5">{loadError}</p>
          </div>
        </div>
      )}

      {/* Filters & Class Summary */}
      <div className="bg-white dark:bg-zinc-900 rounded-xl p-4 border border-slate-200 dark:border-zinc-800 shadow-sm grid grid-cols-1 sm:grid-cols-3 gap-4">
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

        <div>
          <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
            Pilih Kelas (VII / VIII / IX)
          </label>
          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            disabled={isLoadingMaster}
            className="w-full text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg p-2.5 font-medium"
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                Kelas {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Student Selector + Completeness Summary */}
        <div className="lg:col-span-4 bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-zinc-800 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800 dark:text-zinc-100">
                Daftar Santri Kelas {selectedClassObj?.name || "-"}
              </span>
              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                {classStats.lengkap}/{classStats.total} Lengkap
              </span>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari santri atau NIS..."
                className="w-full text-xs pl-9 pr-3 py-2 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
              />
            </div>
          </div>

          <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-200 dark:divide-zinc-800">
            {isLoadingClass ? (
              <div className="p-8 text-center text-xs text-slate-500">Memuat santri...</div>
            ) : filteredStudents.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Tidak ada santri aktif ditemukan pada kelas ini.
              </div>
            ) : (
              filteredStudents.map((st) => {
                const dev = classDevelopmentsMap.get(st.id || "");
                const status = dev?.completenessStatus || "BELUM_DIISI";
                const badge = COMPLETENESS_BADGE[status];
                const isSelected = st.id === selectedStudentId;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSelectedStudentId(st.id!)}
                    className={`w-full text-left p-3.5 transition-colors flex items-center justify-between gap-2 ${
                      isSelected
                        ? "bg-amber-50/80 dark:bg-amber-950/30 border-l-4 border-amber-500"
                        : "hover:bg-slate-50 dark:hover:bg-zinc-800/50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-800 dark:text-zinc-100 truncate">
                        {st.name}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        NIS: {st.nis || "-"}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-bold border ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Structured 3-Aspect Form */}
        <div className="lg:col-span-8 bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 shadow-sm p-6 space-y-5">
          {!selectedStudentObj ? (
            <div className="p-12 text-center text-xs text-slate-500">
              Pilih santri di sebelah kiri untuk mengisi atau melihat catatan perkembangan pesantren.
            </div>
          ) : isLoadingStudent ? (
            <div className="p-12 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
              <RefreshCw className="w-5 h-5 animate-spin text-amber-500" />
              Memuat dokumen perkembangan santri...
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-zinc-800 pb-4">
                <div>
                  <h2 className="text-base font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-2">
                    <UserCheck className="w-5 h-5 text-amber-600" />
                    {selectedStudentObj.name}
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Kelas {selectedClassObj?.name || "-"} • NIS: {selectedStudentObj.nis || "-"} • NISN: {selectedStudentObj.nisn || "-"}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`px-3 py-1 rounded-lg text-xs font-bold border ${
                      COMPLETENESS_BADGE[liveCompleteness.completenessStatus].className
                    }`}
                  >
                    Status: {liveCompleteness.filledAspectCount}/3 Aspek ({COMPLETENESS_BADGE[liveCompleteness.completenessStatus].label})
                  </span>
                </div>
              </div>

              {/* Audit Trail Info if Existing Document */}
              {existingDoc && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-800/70 border border-slate-200 dark:border-zinc-700 text-[11px] text-slate-600 dark:text-zinc-300 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Dokumen aktif tersimpan (1 dokumen per santri per semester).
                  </span>
                  <span>
                    Terakhir diperbarui oleh <strong>{existingDoc.updatedByName || existingDoc.updatedBy || "-"}</strong> pada{" "}
                    {existingDoc.updatedAt ? new Date(existingDoc.updatedAt).toLocaleString("id-ID") : "-"}
                  </span>
                </div>
              )}

              {/* Aspek 1: Kemajuan Al-Qur'an */}
              <div className="p-4 rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/30 dark:bg-emerald-950/10 space-y-3">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-emerald-600" />
                  <h3 className="text-xs font-bold text-slate-800 dark:text-zinc-100 uppercase tracking-wide">
                    1. Kemajuan Al-Qur'an
                  </h3>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
                      Capaian Tahfidz / Hafalan (Opsional)
                    </label>
                    <input
                      type="text"
                      disabled={!canWrite}
                      value={tahfidzAchievement}
                      onChange={(e) => setTahfidzAchievement(e.target.value)}
                      placeholder="Misal: Juz 30 (An-Naba - Adh-Dhuha)"
                      className="w-full text-xs p-2.5 rounded-lg border bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
                      Jenjang / Kualitas Bacaan & Tilawah (Opsional)
                    </label>
                    <input
                      type="text"
                      disabled={!canWrite}
                      value={tilawahLevel}
                      onChange={(e) => setTilawahLevel(e.target.value)}
                      placeholder="Misal: Tilawah Al-Qur'an / Tajwid Baik"
                      className="w-full text-xs p-2.5 rounded-lg border bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 disabled:opacity-60"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
                    Capaian dan Deskripsi Kemajuan Al-Qur'an
                  </label>
                  <textarea
                    rows={3}
                    disabled={!canWrite}
                    value={quranDescription}
                    onChange={(e) => setQuranDescription(e.target.value)}
                    placeholder="Tuliskan perkembangan hafalan, muroja'ah, kelancaran membaca, serta tahsin santri selama semester ini..."
                    className="w-full text-xs p-3 rounded-xl border bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 disabled:opacity-60"
                  />
                </div>
              </div>

              {/* Aspek 2: Ibadah Harian */}
              <div className="p-4 rounded-xl border border-sky-200/80 dark:border-sky-900/60 bg-sky-50/30 dark:bg-sky-950/10 space-y-2">
                <div className="flex items-center gap-2">
                  <Heart className="w-4 h-4 text-sky-600" />
                  <h3 className="text-xs font-bold text-slate-800 dark:text-zinc-100 uppercase tracking-wide">
                    2. Ibadah Harian
                  </h3>
                </div>
                <p className="text-[11px] text-slate-500">
                  Mencakup kedisiplinan shalat wajib 5 waktu, shalat berjamaah, dzikir/doa harian, serta amalan sunnah seperti puasa sunnah jika diprogramkan.
                </p>
                <textarea
                  rows={3}
                  disabled={!canWrite}
                  value={dailyWorshipDesc}
                  onChange={(e) => setDailyWorshipDesc(e.target.value)}
                  placeholder="Tuliskan capaian dan kebiasaan ibadah harian santri selama di pesantren..."
                  className="w-full text-xs p-3 rounded-xl border bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 disabled:opacity-60"
                />
              </div>

              {/* Aspek 3: Adab dan Sikap */}
              <div className="p-4 rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/30 dark:bg-amber-950/10 space-y-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-600" />
                  <h3 className="text-xs font-bold text-slate-800 dark:text-zinc-100 uppercase tracking-wide">
                    3. Adab dan Sikap
                  </h3>
                </div>
                <p className="text-[11px] text-slate-500">
                  Mencakup ta'dzim/hormat kepada ustaz & musyrif, adab kepada teman, kedisiplinan, kemandirian, tanggung jawab, kepedulian, serta kebersihan & kerapihan asrama.
                </p>
                <textarea
                  rows={3}
                  disabled={!canWrite}
                  value={characterDesc}
                  onChange={(e) => setCharacterDesc(e.target.value)}
                  placeholder="Tuliskan perkembangan akhlak, adab, dan sikap santri dalam keseharian..."
                  className="w-full text-xs p-3 rounded-xl border bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 disabled:opacity-60"
                />
              </div>

              {/* Save Button */}
              {canWrite && (
                <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-zinc-800">
                  <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    Membuka kembali santri ini akan memperbarui dokumen yang sama (tanpa duplikasi).
                  </div>

                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleSave}
                    className="px-5 py-2.5 text-xs font-bold rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white shadow-md flex items-center gap-2"
                  >
                    <Save className="w-4 h-4" />
                    {isSaving ? "Menyimpan..." : "Simpan Perkembangan Santri"}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
