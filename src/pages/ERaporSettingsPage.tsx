import React, { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { eRaporService, DEFAULT_RAPOR_SETTINGS } from "../services/eRapor.service";
import { ERaporSettingsConfig } from "../types/eRapor.types";
import { isPrivilegedRaporRole, isStrictRaporAdminRole } from "../utils/raporAccess";
import { Settings, Save, AlertCircle, CheckCircle2, Lock, Unlock, Printer, Sliders, ShieldAlert, LayoutDashboard, ListOrdered } from "lucide-react";
import { ERaporPrintSettingsPanel } from "../components/ERaporPrintSettingsPanel";
import { ERaporSubjectOrderPanel } from "../components/ERaporSubjectOrderPanel";

export default function ERaporSettingsPage() {
  const { user, activeRole } = useAuth();
  const { toast } = useToast();
  const isPrivileged = useMemo(() => isPrivilegedRaporRole(user, activeRole), [user, activeRole]);
  const isAdminUser = useMemo(() => isStrictRaporAdminRole(user, activeRole), [user, activeRole]);

  const [activeTab, setActiveTab] = useState<"BOBOT" | "CETAK" | "URUTAN">("BOBOT");
  const [config, setConfig] = useState<ERaporSettingsConfig>(DEFAULT_RAPOR_SETTINGS);
  const [savedWeights, setSavedWeights] = useState<{ tpWeight: number; utsWeight: number; sasWeight: number }>({
    tpWeight: DEFAULT_RAPOR_SETTINGS.tpWeight,
    utsWeight: DEFAULT_RAPOR_SETTINGS.utsWeight,
    sasWeight: DEFAULT_RAPOR_SETTINGS.sasWeight
  });
  const [weightInputs, setWeightInputs] = useState<{ tp: string; uts: string; sas: string }>({
    tp: String(DEFAULT_RAPOR_SETTINGS.tpWeight),
    uts: String(DEFAULT_RAPOR_SETTINGS.utsWeight),
    sas: String(DEFAULT_RAPOR_SETTINGS.sasWeight)
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [recalcSummary, setRecalcSummary] = useState<string | null>(null);

  useEffect(() => {
    if (!isPrivileged) {
      setIsLoading(false);
      return;
    }
    async function loadConfig() {
      try {
        const cfg = await eRaporService.getSettings();
        setConfig(cfg);
        setSavedWeights({
          tpWeight: cfg.tpWeight,
          utsWeight: cfg.utsWeight,
          sasWeight: cfg.sasWeight
        });
        setWeightInputs({
          tp: String(cfg.tpWeight),
          uts: String(cfg.utsWeight),
          sas: String(cfg.sasWeight)
        });
      } catch (e) {
        console.error("Error loading e-Rapor config:", e);
        toast("Gagal memuat pengaturan e-Rapor.", "error");
      } finally {
        setIsLoading(false);
      }
    }
    loadConfig();
  }, [isPrivileged]);

  if (!isPrivileged) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-4">
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl max-w-lg w-full p-8 text-center shadow-lg space-y-5">
          <div className="w-16 h-16 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-2xl flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-900">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-bold text-slate-800 dark:text-zinc-100">
              Akses Khusus Admin & Kurikulum
            </h2>
            <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
              Pengaturan bobot, periode input, dan cetak e-Rapor hanya dapat diakses oleh Admin, Operator, atau Tim Kurikulum.
            </p>
          </div>
          <div className="pt-2 flex justify-center">
            <Link
              to="/"
              className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors"
            >
              <LayoutDashboard className="w-4 h-4" />
              Ke Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const parseRawWeight = (raw: string): number => {
    const trimmed = raw.trim();
    if (trimmed === "") return NaN;
    return Number(trimmed);
  };

  const parsedTp = parseRawWeight(weightInputs.tp);
  const parsedUts = parseRawWeight(weightInputs.uts);
  const parsedSas = parseRawWeight(weightInputs.sas);

  const isEachWeightValid =
    Number.isFinite(parsedTp) && parsedTp >= 0 && parsedTp <= 100 &&
    Number.isFinite(parsedUts) && parsedUts >= 0 && parsedUts <= 100 &&
    Number.isFinite(parsedSas) && parsedSas >= 0 && parsedSas <= 100;

  const totalWeight = isEachWeightValid
    ? Math.round((parsedTp + parsedUts + parsedSas) * 10000) / 10000
    : NaN;
  const isValidWeight = isEachWeightValid && Math.abs(totalWeight - 100) <= 0.0001;

  const weightValidationError = (() => {
    if (!Number.isFinite(parsedTp) || !Number.isFinite(parsedUts) || !Number.isFinite(parsedSas)) {
      return "Semua field bobot (TP, UTS, SAS) wajib diisi angka valid.";
    }
    if (parsedTp < 0 || parsedTp > 100 || parsedUts < 0 || parsedUts > 100 || parsedSas < 0 || parsedSas > 100) {
      return "Setiap bobot harus berada di antara 0% hingga 100%.";
    }
    if (Math.abs(totalWeight - 100) > 0.0001) {
      return `Total persentase bobot penilaian harus tepat 100% (saat ini: ${totalWeight}%).`;
    }
    return null;
  })();

  const handleSave = async () => {
    if (!isPrivileged) return;
    if (weightValidationError || !isValidWeight) {
      toast(weightValidationError || "Total persentase bobot penilaian harus tepat 100%.", "error");
      return;
    }

    const nextConfig: ERaporSettingsConfig = {
      ...config,
      tpWeight: parsedTp,
      utsWeight: parsedUts,
      sasWeight: parsedSas
    };

    const weightsChanged =
      parsedTp !== savedWeights.tpWeight ||
      parsedUts !== savedWeights.utsWeight ||
      parsedSas !== savedWeights.sasWeight;

    setIsSaving(true);
    setRecalcSummary(null);
    try {
      await eRaporService.saveSettings(nextConfig, user?.name || "Admin");
      setConfig(nextConfig);

      if (weightsChanged) {
        try {
          const result = await eRaporService.recalculateUmumAssessmentsForSettings(
            nextConfig,
            user?.name || "Admin",
            user?.uid || "system"
          );
          setSavedWeights({
            tpWeight: parsedTp,
            utsWeight: parsedUts,
            sasWeight: parsedSas
          });
          const msg =
            result.updatedCount > 0
              ? `Bobot baru disimpan & ${result.updatedCount} nilai akhir siswa otomatis dihitung ulang.`
              : "Bobot baru berhasil disimpan. Seluruh nilai akhir telah sesuai dengan bobot terbaru.";
          setRecalcSummary(msg);
          toast(msg, "success");
        } catch (recalcErr: any) {
          console.error("Weight saved, but batch recalculation failed:", recalcErr);
          setSavedWeights({
            tpWeight: parsedTp,
            utsWeight: parsedUts,
            sasWeight: parsedSas
          });
          toast(
            "Bobot berhasil disimpan! Perhitungan nilai akhir di layar akan langsung memakai bobot terbaru saat dimuat.",
            "warning"
          );
        }
      } else {
        toast("Pengaturan e-Rapor & Bobot Nilai berhasil disimpan!", "success");
      }
    } catch (e: any) {
      console.error("Error saving e-Rapor settings:", e);
      toast(e?.message || "Gagal menyimpan pengaturan e-Rapor.", "error");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-5xl mx-auto pb-24">
      {/* Header */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-slate-200 dark:border-zinc-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-xl">
            <Settings className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-800 dark:text-zinc-100">
              Pengaturan e-Rapor
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Atur persentase bobot nilai, akses penginputan, serta cetak & kop rapor resmi.
            </p>
          </div>
        </div>

        {/* Tab Switcher */}
        <div className="flex flex-wrap bg-slate-100 dark:bg-zinc-800 p-1 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-bold">
          <button
            onClick={() => setActiveTab("BOBOT")}
            className={`px-3.5 py-2 rounded-lg transition-all flex items-center gap-2 ${
              activeTab === "BOBOT"
                ? "bg-white dark:bg-zinc-900 text-emerald-600 shadow-sm"
                : "text-slate-600 dark:text-zinc-400 hover:text-slate-800"
            }`}
          >
            <Sliders className="w-4 h-4" />
            Bobot & Periode
          </button>
          <button
            onClick={() => setActiveTab("CETAK")}
            className={`px-3.5 py-2 rounded-lg transition-all flex items-center gap-2 ${
              activeTab === "CETAK"
                ? "bg-white dark:bg-zinc-900 text-indigo-600 shadow-sm"
                : "text-slate-600 dark:text-zinc-400 hover:text-slate-800"
            }`}
          >
            <Printer className="w-4 h-4" />
            Pengaturan Cetak
          </button>
          {isAdminUser && (
            <button
              onClick={() => setActiveTab("URUTAN")}
              className={`px-3.5 py-2 rounded-lg transition-all flex items-center gap-2 ${
                activeTab === "URUTAN"
                  ? "bg-white dark:bg-zinc-900 text-blue-600 shadow-sm"
                  : "text-slate-600 dark:text-zinc-400 hover:text-slate-800"
              }`}
            >
              <ListOrdered className="w-4 h-4" />
              Urutan Mapel
            </button>
          )}
        </div>
      </div>

      {activeTab === "CETAK" ? (
        <ERaporPrintSettingsPanel />
      ) : activeTab === "URUTAN" && isAdminUser ? (
        <ERaporSubjectOrderPanel />
      ) : isLoading ? (
        <div className="p-12 text-center text-slate-500">Memuat pengaturan...</div>
      ) : (
        <div className="space-y-6">
          <div className="flex justify-end">
            <button
              onClick={handleSave}
              disabled={isSaving || !isValidWeight}
              className={`px-4 py-2.5 text-xs font-bold rounded-xl text-white transition-all flex items-center gap-2 ${
                isValidWeight
                  ? "bg-emerald-600 hover:bg-emerald-700 shadow-md"
                  : "bg-slate-300 dark:bg-zinc-800 cursor-not-allowed"
              }`}
            >
              <Save className="w-4 h-4" />
              {isSaving ? "Menyimpan & Menghitung Ulang..." : "Simpan Bobot & Periode"}
            </button>
          </div>

          {recalcSummary && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{recalcSummary}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Form 1: Weight Calculation */}
          <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-slate-200 dark:border-zinc-800 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-100">
              Bobot Formulasi Nilai Akhir (%)
            </h3>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-600 dark:text-zinc-400 block mb-1">
                  Bobot Asesmen TP (Tujuan Pembelajaran)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={weightInputs.tp}
                    onChange={(e) => setWeightInputs((prev) => ({ ...prev, tp: e.target.value }))}
                    className="w-full text-xs p-3 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-bold"
                  />
                  <span className="absolute right-3 top-3 text-xs text-slate-400 font-bold">%</span>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600 dark:text-zinc-400 block mb-1">
                  Bobot Asesmen UTS / STS (Tengah Semester)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={weightInputs.uts}
                    onChange={(e) => setWeightInputs((prev) => ({ ...prev, uts: e.target.value }))}
                    className="w-full text-xs p-3 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-bold"
                  />
                  <span className="absolute right-3 top-3 text-xs text-slate-400 font-bold">%</span>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600 dark:text-zinc-400 block mb-1">
                  Bobot Asesmen SAS (Akhir Semester)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={weightInputs.sas}
                    onChange={(e) => setWeightInputs((prev) => ({ ...prev, sas: e.target.value }))}
                    className="w-full text-xs p-3 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-bold"
                  />
                  <span className="absolute right-3 top-3 text-xs text-slate-400 font-bold">%</span>
                </div>
              </div>

              <div
                className={`p-3.5 rounded-xl border flex items-center justify-between text-xs font-bold ${
                  isValidWeight
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                    : "bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300"
                }`}
              >
                <span>Total Alokasi Bobot:</span>
                <span>{Number.isFinite(totalWeight) ? `${totalWeight}%` : "Tidak Valid"} / 100%</span>
              </div>

              {weightValidationError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-[11px] text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{weightValidationError}</span>
                </div>
              )}
            </div>
          </div>

          {/* Form 2: Grading Window Access Control */}
          <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-slate-200 dark:border-zinc-800 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-100">
              Akses Periode Penginputan Nilai
            </h3>

            <div className="p-4 bg-slate-50 dark:bg-zinc-800 rounded-xl border border-slate-200 dark:border-zinc-700 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-slate-800 dark:text-zinc-100">
                    {config.isOpen ? "Status: Terbuka" : "Status: Ditutup"}
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                    {config.isOpen
                      ? "Guru mata pelajaran dapat menginput dan mengedit nilai."
                      : "Input nilai dikunci secara global oleh Kurikulum/Admin."}
                  </p>
                </div>

                <button
                  onClick={() => setConfig({ ...config, isOpen: !config.isOpen })}
                  className={`p-3 rounded-xl transition-all ${
                    config.isOpen
                      ? "bg-emerald-500 text-white"
                      : "bg-rose-500 text-white"
                  }`}
                >
                  {config.isOpen ? <Unlock className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
                </button>
              </div>
            </div>

            {/* Leger Configuration */}
            <div className="pt-4 border-t border-slate-200 dark:border-zinc-800 space-y-3">
              <h4 className="text-xs font-bold text-slate-800 dark:text-zinc-200">
                Konfigurasi Leger Nilai Multi-Semester
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                Tentukan jumlah semester yang akan ditampilkan pada matriks Leger Nilai jenjang SMP.
              </p>

              <div className="grid grid-cols-3 gap-2">
                {[
                  { label: "5 Semester", preset: "5", count: 5 },
                  { label: "6 Semester", preset: "6", count: 6 },
                  { label: "Custom", preset: "CUSTOM", count: config.legerConfig?.customSemesterCount || 6 }
                ].map((item) => {
                  const isSelected = (config.legerConfig?.presetType || "6") === item.preset;
                  return (
                    <button
                      key={item.preset}
                      type="button"
                      onClick={() => {
                        const currentLeger = config.legerConfig || { maxSemesters: 6, presetType: "6" };
                        if (item.preset === "CUSTOM") {
                          setConfig({
                            ...config,
                            legerConfig: {
                              ...currentLeger,
                              presetType: "CUSTOM",
                              maxSemesters: currentLeger.customSemesterCount || 6,
                              customSemesterCount: currentLeger.customSemesterCount || 6
                            }
                          });
                        } else {
                          setConfig({
                            ...config,
                            legerConfig: {
                              ...currentLeger,
                              presetType: item.preset as "5" | "6" | "CUSTOM",
                              maxSemesters: item.count
                            }
                          });
                        }
                      }}
                      className={`p-3 rounded-xl border text-xs font-bold transition-all text-center ${
                        isSelected
                          ? "bg-emerald-500/10 border-emerald-500 text-emerald-600 dark:text-emerald-400"
                          : "bg-slate-50 dark:bg-zinc-800/60 border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-400 hover:border-slate-300"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {config.legerConfig?.presetType === "CUSTOM" && (
                <div className="mt-2">
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400 block mb-1">
                    Jumlah Semester Kustom:
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="12"
                    value={config.legerConfig.customSemesterCount || config.legerConfig.maxSemesters || 6}
                    onChange={(e) => {
                      const val = parseInt(e.target.value) || 6;
                      setConfig({
                        ...config,
                        legerConfig: {
                          presetType: "CUSTOM",
                          customSemesterCount: val,
                          maxSemesters: val
                        }
                      });
                    }}
                    className="w-full text-xs p-2.5 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl font-bold"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
