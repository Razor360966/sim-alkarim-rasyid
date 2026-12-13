import React, { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { useSchoolIdentity } from "../contexts/SchoolIdentityContext";
import { eRaporService, DEFAULT_RAPOR_SETTINGS } from "../services/eRapor.service";
import { semesterService } from "../services/semester.service";
import { classService } from "../services/classService";
import { teacherService } from "../services/teacherService";
import { academicYearService } from "../services/academicYearService";
import { isClassInActiveAcademicYear } from "../services/homeroom.service";
import { isClassStatusActive } from "../utils/homeroomCanonicalBindings";
import { normalizeGradeLevel, ValidGradeLevel } from "../utils/gradeLevelHelper";
import {
  formatIndonesianReportDate,
  formatRaporNipNiy,
  MAX_RAPOR_SETTINGS_PAYLOAD_BYTES,
  validateSignatureImageFile
} from "../utils/raporPrintConfigHelper";
import {
  ERaporSettingsConfig,
  ERaporHomeroomPrintConfig
} from "../types/eRapor.types";
import { AcademicYear, Class, Semester, Teacher } from "../types";
import { ERaporPrintable } from "./ERaporPrintable";
import {
  Printer,
  Save,
  Eye,
  Upload,
  Trash2,
  CheckCircle2,
  Building,
  School,
  User,
  Users,
  Calendar,
  X,
  FileCode
} from "lucide-react";

const GRADE_LEVEL_ORDER: ValidGradeLevel[] = ["VII", "VIII", "IX"];

function compressSignatureImageToBase64(
  file: File,
  maxWidth: number = 400,
  maxHeight: number = 200,
  quality: number = 0.85
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const rawResult = e.target?.result;
      if (typeof rawResult !== "string" || !rawResult) {
        reject(new Error("Berkas gambar gagal dibaca."));
        return;
      }
      if (typeof Image === "undefined" || typeof document === "undefined") {
        resolve(rawResult);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          let width = img.naturalWidth || img.width;
          let height = img.naturalHeight || img.height;
          if (!width || !height) {
            reject(new Error("Dimensi gambar tidak valid."));
            return;
          }
          if (width > maxWidth || height > maxHeight) {
            const ratio = Math.min(maxWidth / width, maxHeight / height);
            width = Math.max(1, Math.round(width * ratio));
            height = Math.max(1, Math.round(height * ratio));
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(rawResult);
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const mimeType =
            file.type === "image/png" || /\.png$/i.test(file.name)
              ? "image/png"
              : "image/jpeg";
          resolve(canvas.toDataURL(mimeType, quality));
        } catch {
          reject(new Error("Gagal memproses gambar tanda tangan."));
        }
      };
      img.onerror = () => reject(new Error("File gambar rusak atau format tidak didukung."));
      img.src = rawResult;
    };
    reader.onerror = () => reject(new Error("Gagal membaca berkas gambar."));
    reader.readAsDataURL(file);
  });
}

export const ERaporPrintSettingsPanel: React.FC = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const { identity, updateIdentity } = useSchoolIdentity();

  const [config, setConfig] = useState<ERaporSettingsConfig>(DEFAULT_RAPOR_SETTINGS);
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [classes, setClasses] = useState<Class[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [selectedSemesterId, setSelectedSemesterId] = useState<string>("");
  const [previewClassId, setPreviewClassId] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [showPreviewModal, setShowPreviewModal] = useState<boolean>(false);
  const [previewTab, setPreviewTab] = useState<"UMUM" | "PONDOK">("UMUM");

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (showPreviewModal) {
      document.body.classList.add("erapor-print-portal-open");
    } else {
      document.body.classList.remove("erapor-print-portal-open");
    }
    return () => {
      document.body.classList.remove("erapor-print-portal-open");
    };
  }, [showPreviewModal]);

  useEffect(() => {
    async function loadData() {
      setIsLoading(true);
      try {
        const [
          fetchedConfig,
          fetchedSemesters,
          fetchedClasses,
          fetchedTeachers,
          fetchedAcademicYears
        ] = await Promise.all([
          eRaporService.getSettings(),
          semesterService.getSemesters(),
          classService.getClasses().catch(() => [] as Class[]),
          teacherService.getTeachers().catch(() => [] as Teacher[]),
          academicYearService.getAcademicYears().catch(() => [] as AcademicYear[])
        ]);

        setConfig(fetchedConfig);
        setSemesters(fetchedSemesters);
        setClasses(fetchedClasses);
        setTeachers(fetchedTeachers);
        setAcademicYears(fetchedAcademicYears);

        const activeSem = fetchedSemesters.find((s) => s.isActive) || fetchedSemesters[0];
        if (activeSem) {
          setSelectedSemesterId(activeSem.id);
        }
      } catch (err) {
        console.error("Error loading print settings data:", err);
        toast("Gagal memuat pengaturan cetak e-Rapor.", "error");
      } finally {
        setIsLoading(false);
      }
    }

    loadData();
  }, []);

  const activeClassesForRapor = useMemo(() => {
    const activeStatusOnly = classes.filter((c) => isClassStatusActive(c));
    const activeYear = academicYears.find((y) => y.isActive) || null;
    const yearScoped = activeYear
      ? activeStatusOnly.filter((c) => isClassInActiveAcademicYear(c, activeYear))
      : activeStatusOnly;
    return yearScoped.length > 0 ? yearScoped : activeStatusOnly;
  }, [classes, academicYears]);

  const classesByGrade = useMemo(() => {
    const grouped: Record<ValidGradeLevel, Class[]> = {
      VII: [],
      VIII: [],
      IX: []
    };
    activeClassesForRapor.forEach((cls) => {
      const fromGrade = normalizeGradeLevel(cls.gradeLevel);
      const resolved =
        fromGrade !== "INVALID_GRADE_LEVEL" ? fromGrade : normalizeGradeLevel(cls.name);
      if (resolved !== "INVALID_GRADE_LEVEL") {
        grouped[resolved].push(cls);
      }
    });
    return grouped;
  }, [activeClassesForRapor]);

  useEffect(() => {
    if (!previewClassId && activeClassesForRapor.length > 0) {
      setPreviewClassId(activeClassesForRapor[0].id);
    }
  }, [activeClassesForRapor, previewClassId]);

  const resolveTeacherForClass = (cls: Class): Teacher | undefined => {
    const tid = (cls.homeroomTeacherId || cls.waliKelasId || "").trim();
    if (!tid) return undefined;
    return teachers.find(
      (t) => t.id === tid || t.teacherId === tid || t.userId === tid
    );
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const payloadToSave: Partial<ERaporSettingsConfig> = {
        generalReport: config.generalReport,
        pesantrenReport: config.pesantrenReport,
        generalReportDate: config.generalReportDate || "",
        pesantrenReportDate: config.pesantrenReportDate || "",
        generalReportHeader: config.generalReportHeader,
        pesantrenReportHeader: config.pesantrenReportHeader,
        headmasterName: config.headmasterName,
        headmasterNipNiy: config.headmasterNipNiy ?? "",
        headmasterSignatureUrl: config.headmasterSignatureUrl,
        pimpinanPondokName: config.pimpinanPondokName || "",
        pimpinanPondokTitle: config.pimpinanPondokTitle || "Pimpinan Pondok",
        pimpinanPondokNipNiy: config.pimpinanPondokNipNiy || "",
        pimpinanPondokSignatureUrl: config.pimpinanPondokSignatureUrl || "",
        homeroomPrintSettings: config.homeroomPrintSettings || {}
      };

      const payloadBytes = new TextEncoder().encode(JSON.stringify(payloadToSave)).length;
      if (payloadBytes > MAX_RAPOR_SETTINGS_PAYLOAD_BYTES) {
        toast(
          "Ukuran total gambar tanda tangan terlalu besar untuk disimpan. Gunakan gambar PNG/JPG yang lebih ringkas.",
          "error"
        );
        return;
      }

      await eRaporService.saveSettings(payloadToSave, user?.name || "Admin");

      // Also sync school identity SSOT
      await updateIdentity({
        ...(config.headmasterName
          ? {
              principalName: config.headmasterName,
              headmasterName: config.headmasterName,
              principalSignatureUrl: config.headmasterSignatureUrl,
              headmasterSignatureUrl: config.headmasterSignatureUrl
            }
          : {}),
        principalNipNiy: config.headmasterNipNiy ?? "",
        pimpinanPondokName: config.pimpinanPondokName || "",
        pimpinanPondokTitle: config.pimpinanPondokTitle || "Pimpinan Pondok",
        pimpinanPondokNipNiy: config.pimpinanPondokNipNiy || "",
        pimpinanPondokSignatureUrl: config.pimpinanPondokSignatureUrl || ""
      }).catch((e) => console.warn("Failed syncing identity context:", e));

      toast("Pengaturan Cetak e-Rapor berhasil disimpan!", "success");
    } catch (err) {
      console.error("Error saving print settings:", err);
      toast("Gagal menyimpan pengaturan cetak.", "error");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSignatureUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.target;
    const file = inputEl.files?.[0];
    if (!file) return;

    const validation = validateSignatureImageFile(file);
    if (!validation.valid) {
      toast(validation.error || "File tidak valid.", "error");
      inputEl.value = "";
      return;
    }

    try {
      const dataUrl = await compressSignatureImageToBase64(file);
      setConfig((prev) => ({
        ...prev,
        headmasterSignatureUrl: dataUrl
      }));
      toast("Tanda tangan Kepala Sekolah berhasil diunggah!", "success");
    } catch (err: any) {
      toast(err?.message || "Gagal memproses tanda tangan Kepala Sekolah. Gambar lama dipertahankan.", "error");
    } finally {
      inputEl.value = "";
    }
  };

  const handleRemoveSignature = () => {
    setConfig((prev) => ({
      ...prev,
      headmasterSignatureUrl: ""
    }));
    toast("Tanda tangan Kepala Sekolah telah dihapus.", "info");
  };

  const handlePimpinanSignatureUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.target;
    const file = inputEl.files?.[0];
    if (!file) return;

    const validation = validateSignatureImageFile(file);
    if (!validation.valid) {
      toast(validation.error || "File tidak valid.", "error");
      inputEl.value = "";
      return;
    }

    try {
      const dataUrl = await compressSignatureImageToBase64(file);
      setConfig((prev) => ({
        ...prev,
        pimpinanPondokSignatureUrl: dataUrl
      }));
      toast("Tanda tangan Pimpinan Pondok berhasil diunggah!", "success");
    } catch (err: any) {
      toast(err?.message || "Gagal memproses tanda tangan Pimpinan Pondok. Gambar lama dipertahankan.", "error");
    } finally {
      inputEl.value = "";
    }
  };

  const handleRemovePimpinanSignature = () => {
    setConfig((prev) => ({
      ...prev,
      pimpinanPondokSignatureUrl: ""
    }));
    toast("Tanda tangan Pimpinan Pondok telah dihapus.", "info");
  };

  const updateHomeroomClassConfig = (
    cls: Class,
    patch: Partial<ERaporHomeroomPrintConfig>
  ) => {
    const classId = cls.id || cls.classId || "";
    if (!classId) return;
    setConfig((prev) => {
      const currentMap = prev.homeroomPrintSettings || {};
      const existing = currentMap[classId] || {};
      return {
        ...prev,
        homeroomPrintSettings: {
          ...currentMap,
          [classId]: {
            ...existing,
            classId,
            className: cls.name || existing.className || "",
            gradeLevel: cls.gradeLevel || existing.gradeLevel || "",
            homeroomTeacherId:
              cls.homeroomTeacherId || cls.waliKelasId || existing.homeroomTeacherId || "",
            homeroomTeacherName:
              cls.homeroomTeacherName || cls.waliKelasName || existing.homeroomTeacherName || "",
            ...patch,
            updatedAt: new Date().toISOString()
          }
        }
      };
    });
  };

  const handleHomeroomSignatureUpload = async (
    cls: Class,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const inputEl = e.target;
    const file = inputEl.files?.[0];
    if (!file) return;

    const validation = validateSignatureImageFile(file);
    if (!validation.valid) {
      toast(validation.error || "File tanda tangan tidak valid.", "error");
      inputEl.value = "";
      return;
    }

    try {
      const dataUrl = await compressSignatureImageToBase64(file);
      updateHomeroomClassConfig(cls, { signatureUrl: dataUrl });
      toast(`Tanda tangan Wali Kelas ${cls.name} berhasil diunggah!`, "success");
    } catch (err: any) {
      toast(
        err?.message ||
          `Gagal memproses tanda tangan Wali Kelas ${cls.name}. Gambar sebelumnya tetap dipertahankan.`,
        "error"
      );
    } finally {
      inputEl.value = "";
    }
  };

  const handleRemoveHomeroomSignature = (cls: Class) => {
    updateHomeroomClassConfig(cls, { signatureUrl: "" });
    toast(`Tanda tangan Wali Kelas ${cls.name} telah dihapus.`, "info");
  };

  const activeSemesterObj = semesters.find((s) => s.id === selectedSemesterId);
  const previewClassObj =
    activeClassesForRapor.find((c) => c.id === previewClassId) || activeClassesForRapor[0];
  const previewMatchedTeacher = previewClassObj
    ? resolveTeacherForClass(previewClassObj)
    : undefined;

  // Sample Mock Student for Live Print Preview
  const mockStudent = {
    id: "sample-student-1",
    name: "Ahmad Fauzi Al-Farisi",
    nis: "232407001",
    nisn: "0081234567",
    gender: "Laki-laki" as const,
    birthPlace: "Solok",
    birthDate: "2010-05-14",
    address: "Jl. Merdeka No. 12, Solok",
    classId: "VII-A"
  };

  const mockUmumSubjects = [
    { subjectName: "Pendidikan Agama Islam", group: "A", finalScore: 88, tpAverage: 86, utsScore: 90, sasScore: 88, description: "Sangat baik dalam memahami tajwid dan hafalan juz 30." },
    { subjectName: "Pendidikan Pancasila", group: "A", finalScore: 82, tpAverage: 80, utsScore: 85, sasScore: 81, description: "Baik dalam mengimplementasikan nilai-nilai Pancasila dalam keseharian." },
    { subjectName: "Bahasa Indonesia", group: "A", finalScore: 85, tpAverage: 84, utsScore: 86, sasScore: 85, description: "Sangat terampil dalam menyusun teks Laporan Hasil Observasi." },
    { subjectName: "Matematika", group: "A", finalScore: 78, tpAverage: 76, utsScore: 80, sasScore: 78, description: "Cukup baik dalam menyelesaikan soal aljabar dan himpunan." },
    { subjectName: "Bahasa Inggris", group: "B", finalScore: 86, tpAverage: 85, utsScore: 88, sasScore: 85, description: "Sangat percaya diri dalam percakapan sehari-hari." },
    { subjectName: "Seni Budaya", group: "B", finalScore: 90, tpAverage: 90, utsScore: 90, sasScore: 90, description: "Sangat kreatif dalam seni rupa dan kaligrafi Islam." }
  ];

  const mockPondokSubjects = [
    { subjectName: "Nahwu Sharaf", score: 88, ketercapaian: "Telah menguasai kaidah dasar isim, fi'il, dan i'rab bab awal." },
    { subjectName: "Tahfidzul Qur'an", score: 92, ketercapaian: "Telah menyelesaikan setoran Juz 29 dan mutqin Juz 30." },
    { subjectName: "Aqidatul Awam", score: 85, ketercapaian: "Memahami 50 sifat wajib, mustahil, dan jaiz bagi Allah dan Rasul." },
    { subjectName: "Fiqih Ibadah", score: 89, ketercapaian: "Sangat tertib dan paham tata cara thaharah, shalat fardhu dan sunnah." }
  ];

  const mockExtracurriculars = [
    { name: "Pramuka", extracurricularName: "Pramuka", grade: "A", participationStatus: "Aktif" as const, progress: "Aktif dalam perkemahan dan kecakapan keanggotaan." },
    { name: "Panahan", extracurricularName: "Panahan", grade: "B", participationStatus: "Aktif" as const, progress: "Menunjukkan teknik memanah fokus jarak 15m dengan baik." }
  ];

  if (isLoading) {
    return (
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-8 border border-slate-200 dark:border-zinc-800 text-center text-slate-500">
        Memuat Pengaturan Cetak e-Rapor...
      </div>
    );
  }

  const genPaper = config.generalReport || { paperSize: "A4", orientation: "portrait" };
  const pesPaper = {
    ...(config.pesantrenReport || { paperSize: "A4", orientation: "portrait" }),
    paperSize: "A4" as const
  };
  const genHeader = config.generalReportHeader || DEFAULT_RAPOR_SETTINGS.generalReportHeader!;
  const pesHeader = config.pesantrenReportHeader || DEFAULT_RAPOR_SETTINGS.pesantrenReportHeader!;

  return (
    <div className="space-y-6 pb-12">
      {/* Header Banner */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-zinc-800 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          <div className="p-2.5 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 rounded-xl shrink-0">
            <Printer className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-base sm:text-lg font-bold text-slate-800 dark:text-zinc-100 leading-snug">
              Pengaturan Cetak e-Rapor
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
              Konfigurasi kertas (A4/F4), orientasi, kop lembaga, dan tanda tangan Kepala Sekolah secara terpisah.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
          <button
            type="button"
            onClick={() => setShowPreviewModal(true)}
            className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-300 transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Eye className="w-4 h-4 text-indigo-500 shrink-0" />
            Preview Cetak
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="px-4 py-2 text-xs font-semibold rounded-xl text-white bg-indigo-600 hover:bg-indigo-700 shadow-xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Save className="w-4 h-4 shrink-0" />
            {isSaving ? "Menyimpan..." : "Simpan Pengaturan"}
          </button>
        </div>
      </div>

      {/* Summary Box (Requirement 9) */}
      <div className="bg-indigo-950/90 text-indigo-100 dark:bg-zinc-900/90 rounded-2xl p-5 border border-indigo-900 dark:border-zinc-800 shadow-md font-mono text-xs space-y-3">
        <div className="flex items-center justify-between border-b border-indigo-800/80 dark:border-zinc-800 pb-2">
          <span className="font-bold uppercase tracking-wider text-amber-400 flex items-center gap-2">
            <FileCode className="w-4 h-4" /> PENGATURAN RAPOR (PREVIEW STATUS)
          </span>
          {activeSemesterObj && (
            <span className="text-[11px] bg-indigo-900 px-2.5 py-0.5 rounded-full text-indigo-200">
              Semester: {activeSemesterObj.name} {activeSemesterObj.isActive ? "(Aktif)" : ""}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-indigo-900/40 dark:bg-zinc-800/50 p-3 rounded-xl border border-indigo-800/50 dark:border-zinc-700 space-y-1">
            <h4 className="font-bold text-emerald-400 text-xs">RAPOR UMUM</h4>
            <p>Ukuran     : <span className="font-bold text-white">{genPaper.paperSize}</span></p>
            <p>Orientasi  : <span className="font-bold text-white uppercase">{genPaper.orientation}</span></p>
            <p>Tanggal    : <span className="text-white">{formatIndonesianReportDate(config.generalReportDate) || "– Belum diatur"}</span></p>
            <p>Kop        : <span className="text-white">{genHeader.institutionName || "Kop Sekolah"}</span></p>
            <p>TTD Kepsek : <span className="text-emerald-300">{config.headmasterSignatureUrl ? "✓ Ada" : "– Belum diunggah"}</span></p>
            <p>
              TTD Wali   :{" "}
              <span className="text-emerald-300">
                {activeClassesForRapor.filter((c) => Boolean(config.homeroomPrintSettings?.[c.id]?.signatureUrl)).length} / {activeClassesForRapor.length} Kelas
              </span>
            </p>
          </div>

          <div className="bg-indigo-900/40 dark:bg-zinc-800/50 p-3 rounded-xl border border-indigo-800/50 dark:border-zinc-700 space-y-1">
            <h4 className="font-bold text-amber-400 text-xs">RAPOR KEPESANTRENAN</h4>
            <p>Ukuran     : <span className="font-bold text-white">{pesPaper.paperSize}</span></p>
            <p>Orientasi  : <span className="font-bold text-white uppercase">{pesPaper.orientation}</span></p>
            <p>Tanggal    : <span className="text-white">{formatIndonesianReportDate(config.pesantrenReportDate) || "– Belum diatur"}</span></p>
            <p>Kop        : <span className="text-white">{pesHeader.institutionName || "Kop Kepesantrenan"}</span></p>
            <p>TTD Kepsek : <span className="text-emerald-300">{config.headmasterSignatureUrl ? "✓ Ada" : "– Belum diunggah"}</span></p>
            <p>TTD Pimp.  : <span className="text-amber-300">{config.pimpinanPondokSignatureUrl ? "✓ Ada" : "– Belum diunggah"}</span></p>
          </div>
        </div>
      </div>

      {/* Main Forms Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* SECTION 1: RAPOR UMUM */}
        <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-slate-200 dark:border-zinc-800 shadow-sm space-y-5">
          <div className="flex items-center gap-2 border-b border-slate-100 dark:border-zinc-800 pb-3">
            <School className="w-5 h-5 text-emerald-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-100">
                1. Pengaturan Rapor Umum
              </h3>
              <p className="text-[11px] text-slate-500">
                Konfigurasi cetak khusus untuk mata pelajaran kurikulum umum.
              </p>
            </div>
          </div>

          {/* Paper Size & Orientation */}
          <div className="space-y-3">
            <label className="text-xs font-bold text-slate-700 dark:text-zinc-300 block">
              Ukuran Kertas & Orientasi
            </label>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="text-[11px] text-slate-500 block mb-1 font-semibold">Ukuran Kertas</span>
                <div className="flex gap-2">
                  {(["A4", "F4"] as const).map((size) => (
                    <button
                      key={size}
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          generalReport: {
                            ...(prev.generalReport || { paperSize: "A4", orientation: "portrait" }),
                            paperSize: size
                          }
                        }))
                      }
                      className={`flex-1 py-2 text-xs font-bold rounded-xl border transition-all ${
                        genPaper.paperSize === size
                          ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                          : "bg-slate-50 dark:bg-zinc-800 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:bg-slate-100"
                      }`}
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="text-[11px] text-slate-500 block mb-1 font-semibold">Orientasi</span>
                <div className="flex gap-2">
                  {(["portrait", "landscape"] as const).map((ori) => (
                    <button
                      key={ori}
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          generalReport: {
                            ...(prev.generalReport || { paperSize: "A4", orientation: "portrait" }),
                            orientation: ori
                          }
                        }))
                      }
                      className={`flex-1 py-2 text-xs font-bold capitalize rounded-xl border transition-all ${
                        genPaper.orientation === ori
                          ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                          : "bg-slate-50 dark:bg-zinc-800 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:bg-slate-100"
                      }`}
                    >
                      {ori}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Tanggal Rapor Umum */}
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between">
              <label
                htmlFor="general-report-date-input"
                className="text-xs font-bold text-slate-700 dark:text-zinc-300"
              >
                Tanggal Rapor Umum (Opsional)
              </label>
              {config.generalReportDate && (
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, generalReportDate: "" }))}
                  className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                >
                  Kosongkan
                </button>
              )}
            </div>
            <input
              id="general-report-date-input"
              type="date"
              value={config.generalReportDate || ""}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  generalReportDate: e.target.value
                }))
              }
              className="w-full p-2.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-medium text-slate-800 dark:text-zinc-100"
            />
            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
              {config.generalReportDate ? (
                <>
                  Ditampilkan di Rapor Umum:{" "}
                  <strong className="text-emerald-700 dark:text-emerald-400">
                    {formatIndonesianReportDate(config.generalReportDate)}
                  </strong>
                </>
              ) : (
                "Jika dikosongkan, tanggal penerbitan Rapor Umum tidak diisi otomatis oleh tanggal komputer."
              )}
            </p>
          </div>

          {/* Kop Rapor Umum */}
          <div className="space-y-3 pt-2">
            <label className="text-xs font-bold text-slate-700 dark:text-zinc-300 block">
              Konfigurasi Kop Rapor Umum
            </label>

            <div className="space-y-2.5">
              <div>
                <label className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400">
                  Nama Lembaga / Sekolah
                </label>
                <input
                  type="text"
                  value={genHeader.institutionName || ""}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      generalReportHeader: {
                        ...(prev.generalReportHeader || {}),
                        institutionName: e.target.value
                      }
                    }))
                  }
                  className="w-full mt-1 p-2.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-medium"
                  placeholder="e.g. SMP ALKARIM RASYID"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400">
                  Sub-Judul Kop / Informasi Tambahan
                </label>
                <input
                  type="text"
                  value={genHeader.subTitle || ""}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      generalReportHeader: {
                        ...(prev.generalReportHeader || {}),
                        subTitle: e.target.value
                      }
                    }))
                  }
                  className="w-full mt-1 p-2.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-medium"
                  placeholder="e.g. Sekolah Menengah Pertama Alkarim Rasyid"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400">
                  Alamat Lengkap KOP
                </label>
                <input
                  type="text"
                  value={genHeader.address || ""}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      generalReportHeader: {
                        ...(prev.generalReportHeader || {}),
                        address: e.target.value
                      }
                    }))
                  }
                  className="w-full mt-1 p-2.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-medium"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400">
                    Telepon
                  </label>
                  <input
                    type="text"
                    value={genHeader.phone || ""}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        generalReportHeader: {
                          ...(prev.generalReportHeader || {}),
                          phone: e.target.value
                        }
                      }))
                    }
                    className="w-full mt-1 p-2.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-medium"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400">
                    Email / Website
                  </label>
                  <input
                    type="text"
                    value={genHeader.email || ""}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        generalReportHeader: {
                          ...(prev.generalReportHeader || {}),
                          email: e.target.value
                        }
                      }))
                    }
                    className="w-full mt-1 p-2.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-medium"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* SECTION 2: RAPOR MAPEL KEPESANTRENAN */}
        <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-slate-200 dark:border-zinc-800 shadow-sm space-y-5">
          <div className="flex items-center gap-2 border-b border-slate-100 dark:border-zinc-800 pb-3">
            <Building className="w-5 h-5 text-amber-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-100">
                2. Pengaturan Rapor Kepesantrenan
              </h3>
              <p className="text-[11px] text-slate-500">
                Konfigurasi cetak independen untuk mata pelajaran kepesantrenan / diniyah.
              </p>
            </div>
          </div>

          {/* Paper Size & Orientation */}
          <div className="space-y-3">
            <label className="text-xs font-bold text-slate-700 dark:text-zinc-300 block">
              Ukuran Kertas & Orientasi (Independen)
            </label>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="text-[11px] text-slate-500 block mb-1 font-semibold">Ukuran Kertas (Standar)</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        pesantrenReport: {
                          ...(prev.pesantrenReport || { paperSize: "A4", orientation: "portrait" }),
                          paperSize: "A4"
                        }
                      }))
                    }
                    className="flex-1 py-2 text-xs font-bold rounded-xl border transition-all bg-amber-600 text-white border-amber-600 shadow-sm"
                  >
                    A4 (210 × 297 mm)
                  </button>
                </div>
                <p className="text-[10px] text-slate-500 dark:text-zinc-400 mt-1">
                  Diselaraskan standar A4 untuk pratinjau, cetak langsung 100%, dan unduh PDF.
                </p>
              </div>

              <div>
                <span className="text-[11px] text-slate-500 block mb-1 font-semibold">Orientasi</span>
                <div className="flex gap-2">
                  {(["portrait", "landscape"] as const).map((ori) => (
                    <button
                      key={ori}
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          pesantrenReport: {
                            ...(prev.pesantrenReport || { paperSize: "A4", orientation: "portrait" }),
                            paperSize: "A4",
                            orientation: ori
                          }
                        }))
                      }
                      className={`flex-1 py-2 text-xs font-bold capitalize rounded-xl border transition-all ${
                        pesPaper.orientation === ori
                          ? "bg-amber-600 text-white border-amber-600 shadow-sm"
                          : "bg-slate-50 dark:bg-zinc-800 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:bg-slate-100"
                      }`}
                    >
                      {ori}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Tanggal Rapor Pondok */}
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between">
              <label
                htmlFor="pesantren-report-date-input"
                className="text-xs font-bold text-slate-700 dark:text-zinc-300"
              >
                Tanggal Rapor Pondok (Opsional)
              </label>
              {config.pesantrenReportDate && (
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, pesantrenReportDate: "" }))}
                  className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                >
                  Kosongkan
                </button>
              )}
            </div>
            <input
              id="pesantren-report-date-input"
              type="date"
              value={config.pesantrenReportDate || ""}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  pesantrenReportDate: e.target.value
                }))
              }
              className="w-full p-2.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-medium text-slate-800 dark:text-zinc-100"
            />
            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
              {config.pesantrenReportDate ? (
                <>
                  Ditampilkan di Rapor Pondok:{" "}
                  <strong className="text-amber-700 dark:text-amber-400">
                    {formatIndonesianReportDate(config.pesantrenReportDate)}
                  </strong>
                </>
              ) : (
                "Independen dari Rapor Umum. Jika dikosongkan, tidak memakai tanggal komputer otomatis."
              )}
            </p>
          </div>

          {/* Kop Rapor Kepesantrenan */}
          <div className="space-y-3 pt-2">
            <label className="text-xs font-bold text-slate-700 dark:text-zinc-300 block">
              Konfigurasi Kop Kepesantrenan (Terpisah dari Rapor Umum)
            </label>

            <div className="space-y-2.5">
              <div>
                <label className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400">
                  Nama Lembaga / Pondok Pesantren
                </label>
                <input
                  type="text"
                  value={pesHeader.institutionName || ""}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      pesantrenReportHeader: {
                        ...(prev.pesantrenReportHeader || {}),
                        institutionName: e.target.value
                      }
                    }))
                  }
                  className="w-full mt-1 p-2.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-medium"
                  placeholder="e.g. PONDOK PESANTREN ALKARIM RASYID"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400">
                  Sub-Judul Kop Kepesantrenan
                </label>
                <input
                  type="text"
                  value={pesHeader.subTitle || ""}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      pesantrenReportHeader: {
                        ...(prev.pesantrenReportHeader || {}),
                        subTitle: e.target.value
                      }
                    }))
                  }
                  className="w-full mt-1 p-2.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-medium"
                  placeholder="e.g. Madrasah Diniyah & Pengasuhan Kepesantrenan"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400">
                  Alamat Lembaga Kepesantrenan
                </label>
                <input
                  type="text"
                  value={pesHeader.address || ""}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      pesantrenReportHeader: {
                        ...(prev.pesantrenReportHeader || {}),
                        address: e.target.value
                      }
                    }))
                  }
                  className="w-full mt-1 p-2.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-medium"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400">
                    Telepon
                  </label>
                  <input
                    type="text"
                    value={pesHeader.phone || ""}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        pesantrenReportHeader: {
                          ...(prev.pesantrenReportHeader || {}),
                          phone: e.target.value
                        }
                      }))
                    }
                    className="w-full mt-1 p-2.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-medium"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400">
                    Email / Contact
                  </label>
                  <input
                    type="text"
                    value={pesHeader.email || ""}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        pesantrenReportHeader: {
                          ...(prev.pesantrenReportHeader || {}),
                          email: e.target.value
                        }
                      }))
                    }
                    className="w-full mt-1 p-2.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-medium"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 3 & 4: IDENTITAS KEPALA SEKOLAH, TTD & MASTER SEMESTER */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Headmaster Identity & Signature Upload */}
        <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-slate-200 dark:border-zinc-800 shadow-sm space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 dark:border-zinc-800 pb-3">
            <User className="w-5 h-5 text-indigo-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-100">
                3. Identitas & Tanda Tangan Kepala Sekolah (SSOT)
              </h3>
              <p className="text-[11px] text-slate-500">
                Data ini otomatis digunakan pada lembar pengesahan Rapor Umum & Rapor Kepesantrenan.
              </p>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
              Nama Lengkap & Gelar Kepala Sekolah
            </label>
            <input
              type="text"
              value={config.headmasterName || ""}
              onChange={(e) => setConfig({ ...config, headmasterName: e.target.value })}
              className="w-full p-2.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-bold text-slate-800 dark:text-zinc-100"
              placeholder="e.g. H. Abdullah, M.Pd."
            />
          </div>

          <div>
            <label
              htmlFor="headmaster-nip-niy-input"
              className="text-xs font-semibold text-slate-700 dark:text-zinc-300 block mb-1"
            >
              NIY / NIP Kepala Sekolah (Opsional)
            </label>
            <input
              id="headmaster-nip-niy-input"
              type="text"
              value={config.headmasterNipNiy || ""}
              onChange={(e) => setConfig({ ...config, headmasterNipNiy: e.target.value })}
              className="w-full p-2.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-medium text-slate-800 dark:text-zinc-100"
              placeholder="Misal: NIY. 202001001 (kosongkan jika tidak perlu ditampilkan)"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
              File Tanda Tangan Digital Kepala Sekolah
            </label>

            {config.headmasterSignatureUrl ? (
              <div className="p-4 bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-20 h-16 bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 rounded-lg p-1 flex items-center justify-center overflow-hidden shadow-inner">
                    <img
                      src={config.headmasterSignatureUrl}
                      alt="Tanda Tangan Kepala Sekolah"
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 block">
                      ✓ Tanda Tangan Tersedia
                    </span>
                    <span className="text-[10px] text-slate-400">
                      Background transparan (PNG direkomendasikan)
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <label className="px-3 py-1.5 text-xs font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-lg hover:bg-indigo-100 cursor-pointer transition-all">
                    Ganti
                    <input
                      type="file"
                      accept="image/png, image/jpeg, image/jpg"
                      onChange={handleSignatureUpload}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleRemoveSignature}
                    className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-all"
                    title="Hapus Tanda Tangan"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : (
              <label className="border-2 border-dashed border-slate-300 dark:border-zinc-700 hover:border-indigo-500 dark:hover:border-indigo-400 bg-slate-50 dark:bg-zinc-800/50 hover:bg-indigo-50/30 rounded-xl p-6 text-center block cursor-pointer transition-all">
                <Upload className="w-6 h-6 text-indigo-500 mx-auto mb-2" />
                <span className="text-xs font-bold text-slate-700 dark:text-zinc-200 block">
                  Unggah Tanda Tangan Digital (PNG/JPG)
                </span>
                <span className="text-[10px] text-slate-400 block mt-0.5">
                  Gunakan gambar bertipe PNG transparan untuk hasil cetak maksimal.
                </span>
                <input
                  type="file"
                  accept="image/png, image/jpeg, image/jpg"
                  onChange={handleSignatureUpload}
                  className="hidden"
                />
              </label>
            )}
          </div>
        </div>

        {/* Pimpinan Pondok Identity & Signature Upload (Rapor Pondok) */}
        <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-slate-200 dark:border-zinc-800 shadow-sm space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 dark:border-zinc-800 pb-3">
            <User className="w-5 h-5 text-amber-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-100">
                4. Identitas & Tanda Tangan Pimpinan Pondok (Rapor Pondok)
              </h3>
              <p className="text-[11px] text-slate-500">
                Ditampilkan sebagai penandatangan pengesahan pada Rapor Pondok tanpa menghapus tanda tangan Kepala Sekolah.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
                Nama Lengkap & Gelar Pimpinan Pondok
              </label>
              <input
                type="text"
                value={config.pimpinanPondokName || ""}
                onChange={(e) => setConfig({ ...config, pimpinanPondokName: e.target.value })}
                className="w-full p-2.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-bold text-slate-800 dark:text-zinc-100"
                placeholder="Misal: K.H. Ahmad Fauzan, Lc., M.A."
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
                Label Jabatan
              </label>
              <input
                type="text"
                value={config.pimpinanPondokTitle || "Pimpinan Pondok"}
                onChange={(e) => setConfig({ ...config, pimpinanPondokTitle: e.target.value })}
                className="w-full p-2.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-medium text-slate-800 dark:text-zinc-100"
                placeholder="Pimpinan Pondok"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
              NIY / NIP Pimpinan Pondok (Opsional)
            </label>
            <input
              type="text"
              value={config.pimpinanPondokNipNiy || ""}
              onChange={(e) => setConfig({ ...config, pimpinanPondokNipNiy: e.target.value })}
              className="w-full p-2.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-medium text-slate-800 dark:text-zinc-100"
              placeholder="Misal: NIY. 198501012010011001"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
              File Tanda Tangan Digital Pimpinan Pondok
            </label>

            {config.pimpinanPondokSignatureUrl ? (
              <div className="p-4 bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-20 h-16 bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 rounded-lg p-1 flex items-center justify-center overflow-hidden shadow-inner">
                    <img
                      src={config.pimpinanPondokSignatureUrl}
                      alt="Tanda Tangan Pimpinan Pondok"
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 block">
                      Tanda Tangan Tersedia
                    </span>
                    <span className="text-[10px] text-slate-400">
                      Background transparan (PNG direkomendasikan)
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <label className="px-3 py-1.5 text-xs font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 rounded-lg hover:bg-amber-100 cursor-pointer transition-all">
                    Ganti
                    <input
                      type="file"
                      accept="image/png, image/jpeg, image/jpg"
                      onChange={handlePimpinanSignatureUpload}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleRemovePimpinanSignature}
                    className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-all"
                    title="Hapus Tanda Tangan Pimpinan Pondok"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : (
              <label className="border-2 border-dashed border-slate-300 dark:border-zinc-700 hover:border-amber-500 dark:hover:border-amber-400 bg-slate-50 dark:bg-zinc-800/50 hover:bg-amber-50/30 rounded-xl p-5 text-center block cursor-pointer transition-all">
                <Upload className="w-5 h-5 text-amber-600 mx-auto mb-1.5" />
                <span className="text-xs font-bold text-slate-700 dark:text-zinc-200 block">
                  Unggah Tanda Tangan Pimpinan Pondok (PNG/JPG)
                </span>
                <span className="text-[10px] text-slate-400 block mt-0.5">
                  Opsional: tampil otomatis pada lembar pengesahan Rapor Pondok.
                </span>
                <input
                  type="file"
                  accept="image/png, image/jpeg, image/jpg"
                  onChange={handlePimpinanSignatureUpload}
                  className="hidden"
                />
              </label>
            )}
          </div>
        </div>
      </div>

      {/* SECTION 5: TANDA TANGAN & NIY WALI KELAS PER KELAS (VII, VIII, IX) */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-slate-200 dark:border-zinc-800 shadow-sm space-y-5">
        <div className="flex items-center gap-2 border-b border-slate-100 dark:border-zinc-800 pb-3">
          <Users className="w-5 h-5 text-emerald-600" />
          <div>
            <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-100">
              5. Tanda Tangan & NIY Wali Kelas per Kelas (Kelas VII, VIII, IX)
            </h3>
            <p className="text-[11px] text-slate-500">
              Terhubung langsung dengan kelas dan penugasan wali kelas yang aktif. Tanda tangan dan NIY terisolasi per kelas dan tidak mengubah data master guru maupun penugasan wali kelas.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {GRADE_LEVEL_ORDER.map((grade) => {
            const gradeClasses = classesByGrade[grade];
            return (
              <div
                key={grade}
                className="bg-slate-50/70 dark:bg-zinc-800/40 rounded-2xl p-4 border border-slate-200 dark:border-zinc-800 space-y-3"
              >
                <div className="flex items-center justify-between border-b border-slate-200/80 dark:border-zinc-700 pb-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-zinc-100">
                    Kelas {grade}
                  </span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                    {gradeClasses.length} Rombel Aktif
                  </span>
                </div>

                {gradeClasses.length === 0 ? (
                  <p className="text-xs italic text-slate-400 py-4 text-center">
                    Belum ada kelas aktif untuk tingkat Kelas {grade}.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {gradeClasses.map((cls) => {
                      const classId = cls.id || cls.classId || "";
                      const entry = classId ? config.homeroomPrintSettings?.[classId] : undefined;
                      const matchedTeacher = resolveTeacherForClass(cls);
                      const assignedName =
                        cls.homeroomTeacherName ||
                        cls.waliKelasName ||
                        matchedTeacher?.name ||
                        "Belum ditentukan";
                      const effectiveNiyValue =
                        entry && entry.niy !== undefined
                          ? entry.niy
                          : matchedTeacher?.niy || "";
                      const isUsingMasterNiy =
                        entry?.niy === undefined && Boolean(matchedTeacher?.niy);

                      return (
                        <div
                          key={classId}
                          className="bg-white dark:bg-zinc-900 rounded-xl p-3.5 border border-slate-200 dark:border-zinc-700 space-y-3"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-800 dark:text-zinc-100">
                                Kelas {cls.name}
                              </span>
                              <span className="text-[10px] text-slate-500 dark:text-zinc-400">
                                Wali Kelas
                              </span>
                            </div>
                            <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                              {assignedName}
                            </p>
                          </div>

                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label
                                htmlFor={`homeroom-niy-${classId}`}
                                className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300"
                              >
                                NIY Wali Kelas (Opsional)
                              </label>
                              {isUsingMasterNiy && (
                                <span className="text-[10px] text-slate-400">
                                  Dari data guru
                                </span>
                              )}
                            </div>
                            <input
                              id={`homeroom-niy-${classId}`}
                              type="text"
                              value={effectiveNiyValue}
                              onChange={(e) =>
                                updateHomeroomClassConfig(cls, { niy: e.target.value })
                              }
                              className="w-full p-2 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-medium text-slate-800 dark:text-zinc-100"
                              placeholder="Misal: NIY. 19900101... (opsional)"
                            />
                          </div>

                          <div>
                            <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
                              Tanda Tangan Wali Kelas {cls.name}
                            </label>

                            {entry?.signatureUrl ? (
                              <div className="p-2.5 bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="w-16 h-12 bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 rounded-lg p-1 flex items-center justify-center overflow-hidden shrink-0">
                                    <img
                                      src={entry.signatureUrl}
                                      alt={`Tanda Tangan Wali Kelas ${cls.name}`}
                                      className="max-h-full max-w-full object-contain"
                                    />
                                  </div>
                                  <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 truncate">
                                    ✓ Tersedia
                                  </span>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <label className="px-2.5 py-1 text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 rounded-lg hover:bg-emerald-100 cursor-pointer transition-all">
                                    Ganti
                                    <input
                                      type="file"
                                      accept="image/png, image/jpeg, image/jpg"
                                      onChange={(e) => handleHomeroomSignatureUpload(cls, e)}
                                      className="hidden"
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveHomeroomSignature(cls)}
                                    className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-all cursor-pointer"
                                    title={`Hapus Tanda Tangan Wali Kelas ${cls.name}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <label className="border-2 border-dashed border-slate-300 dark:border-zinc-700 hover:border-emerald-500 dark:hover:border-emerald-400 bg-slate-50 dark:bg-zinc-800/50 hover:bg-emerald-50/30 rounded-xl p-3.5 text-center block cursor-pointer transition-all">
                                <Upload className="w-4 h-4 text-emerald-600 mx-auto mb-1" />
                                <span className="text-[11px] font-bold text-slate-700 dark:text-zinc-200 block">
                                  Unggah TTD Wali Kelas {cls.name}
                                </span>
                                <span className="text-[10px] text-slate-400 block mt-0.5">
                                  PNG/JPG/JPEG (maks. 2MB)
                                </span>
                                <input
                                  type="file"
                                  accept="image/png, image/jpeg, image/jpg"
                                  onChange={(e) => handleHomeroomSignatureUpload(cls, e)}
                                  className="hidden"
                                />
                              </label>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* SECTION 6: MASTER SEMESTER E-RAPOR */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-slate-200 dark:border-zinc-800 shadow-sm space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 dark:border-zinc-800 pb-3">
          <Calendar className="w-5 h-5 text-indigo-600" />
          <div>
            <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-100">
              6. Master Semester e-Rapor
            </h3>
            <p className="text-[11px] text-slate-500">
              Semester diambil secara dinamis dari master data <code className="font-mono text-indigo-600">semesters</code>.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          <div>
            <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
              Semester Aktif / Default Cetak
            </label>

            {semesters.length > 0 ? (
              <select
                value={selectedSemesterId}
                onChange={(e) => setSelectedSemesterId(e.target.value)}
                className="w-full p-2.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-bold text-slate-800 dark:text-zinc-100"
              >
                {semesters.map((sem) => (
                  <option key={sem.id} value={sem.id}>
                    {sem.name} {sem.isActive ? "— (Semester Aktif Sistem)" : ""}
                  </option>
                ))}
              </select>
            ) : (
              <div className="p-3 text-xs bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 rounded-xl border border-amber-200 dark:border-amber-800">
                Belum ada data semester di master data <code className="font-mono">semesters</code>.
              </div>
            )}
          </div>

          <div className="p-3.5 bg-slate-50 dark:bg-zinc-800/80 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs text-slate-600 dark:text-zinc-300 space-y-1">
            <p className="font-bold flex items-center gap-1.5 text-slate-800 dark:text-zinc-100">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              Catatan Integrasi Dokumen Rapor:
            </p>
            <p className="text-[11px] leading-relaxed">
              Rapor Sekolah dan Rapor Pondok kini dicetak terpisah. Rapor Sekolah menampilkan mapel umum, ekstrakurikuler tervalidasi, catatan wali kelas, dan catatan orang tua. Rapor Pondok menampilkan mapel kepesantrenan, perkembangan santri dari Musrif, serta tanda tangan Kepala Sekolah dan Pimpinan Pondok.
            </p>
          </div>
        </div>
      </div>

      {/* PREVIEW CETAK MODAL rendered in isolated print portal */}
      {showPreviewModal &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            id="erapor-print-portal-root"
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center p-4 overflow-y-auto"
          >
            <div className="erapor-print-modal-card bg-white dark:bg-zinc-900 rounded-2xl max-w-4xl w-full p-6 border border-slate-200 dark:border-zinc-800 shadow-2xl my-4 max-h-[92vh] flex flex-col">
              <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-zinc-800 mb-4 print:hidden">
                <div>
                  <h3 className="text-base font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-2">
                    <Printer className="w-5 h-5 text-indigo-600" />
                    Preview Konfigurasi Cetak e-Rapor
                  </h3>
                  <p className="text-xs text-slate-500">
                    Uji coba tampilan Kop, Kertas ({previewTab === "UMUM" ? genPaper.paperSize : pesPaper.paperSize}), dan Tanda Tangan.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {activeClassesForRapor.length > 0 && (
                    <select
                      aria-label="Pilih kelas untuk preview"
                      value={previewClassObj?.id || ""}
                      onChange={(e) => setPreviewClassId(e.target.value)}
                      className="text-xs px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 font-semibold text-slate-700 dark:text-zinc-200"
                    >
                      {activeClassesForRapor.map((cls) => (
                        <option key={cls.id} value={cls.id}>
                          Preview Kelas {cls.name}
                        </option>
                      ))}
                    </select>
                  )}

                  <div className="flex bg-slate-100 dark:bg-zinc-800 p-1 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs">
                    <button
                      type="button"
                      onClick={() => setPreviewTab("UMUM")}
                      className={`px-3 py-1.5 font-bold rounded-lg transition-all ${
                        previewTab === "UMUM"
                          ? "bg-emerald-600 text-white shadow"
                          : "text-slate-600 dark:text-zinc-400"
                      }`}
                    >
                      Rapor Umum ({genPaper.paperSize})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTab("PONDOK")}
                      className={`px-3 py-1.5 font-bold rounded-lg transition-all ${
                        previewTab === "PONDOK"
                          ? "bg-amber-600 text-white shadow"
                          : "text-slate-600 dark:text-zinc-400"
                      }`}
                    >
                      Rapor Kepesantrenan ({pesPaper.paperSize})
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowPreviewModal(false)}
                    className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200 rounded-xl"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="erapor-print-scroll-body flex-1 overflow-y-auto p-4 bg-slate-100 dark:bg-zinc-950 rounded-xl border border-slate-200 dark:border-zinc-800 print:border-0 print:p-0 print:bg-white">
                <ERaporPrintable
                  student={{
                    ...mockStudent,
                    classId: previewClassObj?.id || mockStudent.classId
                  }}
                  classId={previewClassObj?.id || ""}
                  className={previewClassObj?.name || "VII-A"}
                  homeroomTeacherId={previewClassObj?.homeroomTeacherId || previewClassObj?.waliKelasId || ""}
                  homeroomTeacherName={
                    previewClassObj?.homeroomTeacherName ||
                    previewClassObj?.waliKelasName ||
                    previewMatchedTeacher?.name ||
                    "Ustadz Ahmad Rasyid, S.Pd."
                  }
                  homeroomTeacherNiy={
                    formatRaporNipNiy(
                      previewClassObj
                        ? config.homeroomPrintSettings?.[previewClassObj.id]?.niy !== undefined
                          ? config.homeroomPrintSettings?.[previewClassObj.id]?.niy
                          : previewMatchedTeacher?.niy
                        : ""
                    )
                  }
                  identity={identity}
                  academicYear="2026/2027"
                  semester={activeSemesterObj?.name || "Semester Ganjil"}
                  umumSubjects={mockUmumSubjects}
                  pondokSubjects={mockPondokSubjects}
                  extracurriculars={mockExtracurriculars as any}
                  homeroomNote={{
                    academicYearId: "ay-1",
                    semesterId: "sem-1",
                    classId: previewClassObj?.id || "VII-A",
                    studentId: "sample-student-1",
                    studentName: mockStudent.name,
                    note: "Contoh tampilan catatan wali kelas yang diisi per santri."
                  }}
                  musrifDevelopment={{
                    academicYearId: "ay-1",
                    semesterId: "sem-1",
                    classId: previewClassObj?.id || "VII-A",
                    studentId: "sample-student-1",
                    studentName: mockStudent.name,
                    quranProgress: {
                      tahfidzAchievement: "Juz 30 (An-Naba - An-Nas)",
                      tilawahLevel: "Tartil & Tajwid Dasar",
                      description: "Contoh deskripsi kemajuan Al-Qur'an yang diisi oleh Musrif."
                    },
                    dailyWorship: {
                      description: "Contoh deskripsi ibadah harian santri selama di asrama."
                    },
                    characterAndAttitude: {
                      description: "Contoh deskripsi adab, kemandirian, dan sikap santri."
                    },
                    completenessStatus: "LENGKAP",
                    filledAspectCount: 3
                  }}
                  verification={{
                    academicYearId: "ay-1",
                    semesterId: "sem-1",
                    classId: previewClassObj?.id || "VII-A",
                    className: previewClassObj?.name || "VII-A",
                    homeroomTeacherId: previewClassObj?.homeroomTeacherId || "hr-1",
                    homeroomTeacherName:
                      previewClassObj?.homeroomTeacherName || "Ustadz Ahmad Rasyid, S.Pd.",
                    status: "TERVERIFIKASI"
                  }}
                  printConfig={config}
                  forcedReportType={previewTab}
                />
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-zinc-800 mt-4 flex items-center justify-between print:hidden">
                <span className="text-xs text-slate-500">
                  Mode Preview: <strong className="text-slate-800 dark:text-zinc-200">{previewTab === "UMUM" ? "Rapor Umum" : "Rapor Kepesantrenan"}</strong> ({previewTab === "UMUM" ? genPaper.paperSize : pesPaper.paperSize} - {previewTab === "UMUM" ? genPaper.orientation : pesPaper.orientation})
                </span>
                <button
                  type="button"
                  onClick={() => setShowPreviewModal(false)}
                  className="px-4 py-2 bg-slate-200 dark:bg-zinc-800 hover:bg-slate-300 text-slate-800 dark:text-zinc-200 text-xs font-bold rounded-xl"
                >
                  Tutup Preview
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
