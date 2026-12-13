import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { Subject } from "../types";
import { subjectService } from "../services/subjectService";
import { eRaporService } from "../services/eRapor.service";
import { isStrictRaporAdminRole } from "../utils/raporAccess";
import { isSubjectReportVisible } from "../utils/subjectHelper";
import {
  filterActiveSubjects,
  mergeActiveSubjectsForOrdering,
  moveSubjectInList,
  resolveSubjectBucket,
  sanitizeSubjectOrderIds
} from "../utils/subjectOrderHelper";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Building2,
  CheckCircle2,
  ListOrdered,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert
} from "lucide-react";

function arraysEqual(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((val, idx) => val === b[idx]);
}

export const ERaporSubjectOrderPanel: React.FC = () => {
  const { user, activeRole } = useAuth();
  const { toast } = useToast();
  const isAdminUser = useMemo(
    () => isStrictRaporAdminRole(user, activeRole),
    [user, activeRole]
  );

  const [umumList, setUmumList] = useState<Subject[]>([]);
  const [pondokList, setPondokList] = useState<Subject[]>([]);
  const [savedUmumIds, setSavedUmumIds] = useState<string[]>([]);
  const [savedPondokIds, setSavedPondokIds] = useState<string[]>([]);
  const [umumResetPending, setUmumResetPending] = useState<boolean>(false);
  const [pondokResetPending, setPondokResetPending] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [savingBucket, setSavingBucket] = useState<"UMUM" | "PONDOK" | null>(null);

  const loadData = async () => {
    setIsLoading(true);
    try {
      const [allSubjects, settings] = await Promise.all([
        subjectService.getSubjects(),
        eRaporService.getSettings()
      ]);

      const activeReportSubjects = filterActiveSubjects(allSubjects).filter((s) =>
        isSubjectReportVisible(s)
      );
      const rawUmum = activeReportSubjects.filter((s) => resolveSubjectBucket(s) === "UMUM");
      const rawPondok = activeReportSubjects.filter((s) => resolveSubjectBucket(s) === "PONDOK");

      const initialSavedUmum = sanitizeSubjectOrderIds(settings.subjectOrderUmum);
      const initialSavedPondok = sanitizeSubjectOrderIds(settings.subjectOrderPondok);

      setUmumList(mergeActiveSubjectsForOrdering(rawUmum, initialSavedUmum));
      setPondokList(mergeActiveSubjectsForOrdering(rawPondok, initialSavedPondok));
      setSavedUmumIds(initialSavedUmum);
      setSavedPondokIds(initialSavedPondok);
      setUmumResetPending(false);
      setPondokResetPending(false);
    } catch (e: any) {
      console.error("Gagal memuat pengaturan urutan mata pelajaran:", e);
      toast(e?.message || "Gagal memuat daftar mata pelajaran.", "error");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isAdminUser) {
      setIsLoading(false);
      return;
    }
    loadData();
  }, [isAdminUser]);

  const currentUmumIds = useMemo(
    () => sanitizeSubjectOrderIds(umumList.map((s) => s.id)),
    [umumList]
  );
  const currentPondokIds = useMemo(
    () => sanitizeSubjectOrderIds(pondokList.map((s) => s.id)),
    [pondokList]
  );

  const hasUmumUnsavedChanges = useMemo(() => {
    if (umumResetPending) return savedUmumIds.length > 0;
    return !arraysEqual(savedUmumIds, currentUmumIds);
  }, [umumResetPending, savedUmumIds, currentUmumIds]);

  const hasPondokUnsavedChanges = useMemo(() => {
    if (pondokResetPending) return savedPondokIds.length > 0;
    return !arraysEqual(savedPondokIds, currentPondokIds);
  }, [pondokResetPending, savedPondokIds, currentPondokIds]);

  const handleMove = (
    bucket: "UMUM" | "PONDOK",
    index: number,
    direction: "UP" | "DOWN"
  ) => {
    if (!isAdminUser) return;
    if (bucket === "UMUM") {
      setUmumResetPending(false);
      setUmumList((prev) => moveSubjectInList(prev, index, direction));
    } else {
      setPondokResetPending(false);
      setPondokList((prev) => moveSubjectInList(prev, index, direction));
    }
  };

  const handleResetDefaultBucket = (bucket: "UMUM" | "PONDOK") => {
    if (!isAdminUser) return;
    if (bucket === "UMUM") {
      setUmumList((prev) => mergeActiveSubjectsForOrdering(prev, []));
      setUmumResetPending(true);
    } else {
      setPondokList((prev) => mergeActiveSubjectsForOrdering(prev, []));
      setPondokResetPending(true);
    }
  };

  const handleSaveBucket = async (bucket: "UMUM" | "PONDOK") => {
    if (!isAdminUser) {
      toast("Hanya Admin yang dapat mengubah dan menyimpan urutan mata pelajaran.", "error");
      return;
    }

    setSavingBucket(bucket);
    try {
      if (bucket === "UMUM") {
        const nextUmumOrder = umumResetPending ? [] : currentUmumIds;
        await eRaporService.saveSettings(
          { subjectOrderUmum: nextUmumOrder },
          user?.name || "Admin"
        );
        setSavedUmumIds(nextUmumOrder);
        setUmumResetPending(false);
        toast(
          umumResetPending
            ? "Urutan mata pelajaran Rapor Umum dikembalikan ke urutan awal dan disimpan."
            : "Urutan mata pelajaran Rapor Umum berhasil disimpan.",
          "success"
        );
      } else {
        const nextPondokOrder = pondokResetPending ? [] : currentPondokIds;
        await eRaporService.saveSettings(
          { subjectOrderPondok: nextPondokOrder },
          user?.name || "Admin"
        );
        setSavedPondokIds(nextPondokOrder);
        setPondokResetPending(false);
        toast(
          pondokResetPending
            ? "Urutan mata pelajaran Rapor Pondok dikembalikan ke urutan awal dan disimpan."
            : "Urutan mata pelajaran Rapor Pondok berhasil disimpan.",
          "success"
        );
      }
    } catch (e: any) {
      console.error(`Gagal menyimpan urutan mata pelajaran ${bucket}:`, e);
      toast(e?.message || "Gagal menyimpan urutan mata pelajaran.", "error");
    } finally {
      setSavingBucket(null);
    }
  };

  if (!isAdminUser) {
    return (
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-8 border border-slate-200 dark:border-zinc-800 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-900">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h3 className="text-base font-bold text-slate-800 dark:text-zinc-100">
          Akses Khusus Admin
        </h3>
        <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-md mx-auto">
          Pengaturan urutan mata pelajaran pada cetak e-Rapor hanya dapat diakses dan diubah oleh pengguna dengan peran Admin.
        </p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-12 border border-slate-200 dark:border-zinc-800 text-center text-slate-500 flex flex-col items-center gap-2">
        <RefreshCw className="w-5 h-5 animate-spin text-emerald-500" />
        <p className="text-xs">Memuat daftar mata pelajaran aktif...</p>
      </div>
    );
  }

  const renderBucketList = (params: {
    title: string;
    subtitle: string;
    bucket: "UMUM" | "PONDOK";
    items: Subject[];
    savedIds: string[];
    hasUnsavedChanges: boolean;
    icon: React.ReactNode;
    accentClass: string;
  }) => {
    const {
      title,
      subtitle,
      bucket,
      items,
      savedIds,
      hasUnsavedChanges,
      icon,
      accentClass
    } = params;
    const isBucketSaving = savingBucket === bucket;
    const isAnySaving = savingBucket !== null;

    return (
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-5 border border-slate-200 dark:border-zinc-800 shadow-sm space-y-4">
        <div className="flex flex-col gap-3 border-b border-slate-200 dark:border-zinc-800 pb-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className={`p-2 rounded-xl ${accentClass}`}>{icon}</div>
              <div>
                <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-100">
                  {title}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  {subtitle}
                </p>
              </div>
            </div>
            <span className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 shrink-0">
              {items.length} Mapel
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleResetDefaultBucket(bucket)}
              disabled={isAnySaving || items.length === 0}
              className="px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-700 transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Kembalikan ke Urutan Awal
            </button>

            <button
              type="button"
              onClick={() => handleSaveBucket(bucket)}
              disabled={isAnySaving || items.length === 0}
              className="px-3.5 py-1.5 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {isBucketSaving ? "Menyimpan..." : "Simpan Urutan"}
            </button>
          </div>
        </div>

        {hasUnsavedChanges ? (
          <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-[11px] font-semibold">
            Perubahan urutan belum disimpan. Klik &quot;Simpan Urutan&quot; untuk menerapkan pada cetak rapor.
          </div>
        ) : savedIds.length > 0 ? (
          <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            Urutan tersimpan permanen dan diterapkan otomatis saat cetak/PDF.
          </div>
        ) : (
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-zinc-800/50 border border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400 text-[11px]">
            Menggunakan urutan bawaan master mata pelajaran.
          </div>
        )}

        {items.length === 0 ? (
          <div className="p-6 text-center text-xs italic text-slate-500 bg-slate-50 dark:bg-zinc-800/40 rounded-xl border border-dashed border-slate-200 dark:border-zinc-700">
            Belum ada mata pelajaran aktif pada kelompok ini.
          </div>
        ) : (
          <ol className="space-y-2" aria-label={title}>
            {items.map((subj, idx) => (
              <li
                key={subj.id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-zinc-800/70 border border-slate-200 dark:border-zinc-700/80"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-7 h-7 shrink-0 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 flex items-center justify-center text-xs font-bold text-slate-700 dark:text-zinc-200">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-800 dark:text-zinc-100 truncate">
                      {subj.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-zinc-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>Kode: {subj.code || "-"}</span>
                      <span>• Kelompok {subj.group || "A"}</span>
                      <span>• KKM {subj.kkm ?? 75}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleMove(bucket, idx, "UP")}
                    disabled={idx === 0 || isAnySaving}
                    aria-label={`Naikkan urutan ${subj.name}`}
                    className="p-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMove(bucket, idx, "DOWN")}
                    disabled={idx === items.length - 1 || isAnySaving}
                    aria-label={`Turunkan urutan ${subj.name}`}
                    className="p-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-5 border border-slate-200 dark:border-zinc-800 shadow-sm flex items-start gap-3">
        <div className="p-2.5 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 rounded-xl shrink-0">
          <ListOrdered className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-sm font-bold text-slate-800 dark:text-zinc-100">
            Pengaturan Urutan Mata Pelajaran Rapor
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
            Atur dan simpan urutan mata pelajaran pada hasil cetak Rapor Umum dan Rapor Pondok secara terpisah berdasarkan ID mata pelajaran. Pengaturan ini tidak mengubah nilai, KKM, master mapel, maupun pengaturan cetak rapor lainnya.
          </p>
        </div>
      </div>

      {/* Separate Buckets: Umum & Pondok */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {renderBucketList({
          title: "Urutan Mapel Rapor Umum",
          subtitle: "Mata pelajaran kategori UMUM yang tampil di cetak Rapor Umum",
          bucket: "UMUM",
          items: umumList,
          savedIds: savedUmumIds,
          hasUnsavedChanges: hasUmumUnsavedChanges,
          icon: <BookOpen className="w-4 h-4" />,
          accentClass: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
        })}

        {renderBucketList({
          title: "Urutan Mapel Rapor Pondok",
          subtitle: "Mata pelajaran kategori KEPESANTRENAN/PONDOK yang tampil di cetak Rapor Pondok",
          bucket: "PONDOK",
          items: pondokList,
          savedIds: savedPondokIds,
          hasUnsavedChanges: hasPondokUnsavedChanges,
          icon: <Building2 className="w-4 h-4" />,
          accentClass: "bg-amber-500/10 text-amber-600 dark:text-amber-400"
        })}
      </div>
    </div>
  );
};
