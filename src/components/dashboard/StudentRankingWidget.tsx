import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Award,
  BookOpen,
  CheckCircle2,
  Megaphone,
  RefreshCw,
  Trophy,
  Users
} from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { studentRankingService } from "../../services/studentRanking.service";
import {
  resolveRankingViewerScope,
  StudentRankingEntry
} from "../../utils/studentRankingHelper";
import type { SmpGradeToken } from "../../utils/legerSemesterHelper";

export interface StudentRankingWidgetProps {
  viewingRole?: string | null;
  homeroomClassIds?: string[];
  academicYearId?: string;
  semesterId?: string;
  variant?: "default" | "announcement";
}

type RankingTabKey =
  | "UMUM_PER_CLASS"
  | "PONDOK_PER_CLASS"
  | "JUARA_UMUM"
  | "JUARA_PONDOK";

const GRADES: SmpGradeToken[] = ["VII", "VIII", "IX"];

function formatAverage(score: number): string {
  return score.toFixed(2);
}

function formatPublishedTimestamp(iso?: string): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function getRankAccentClass(rank: number): string {
  if (rank === 1) {
    return "text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60";
  }
  if (rank === 2) {
    return "text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700";
  }
  if (rank === 3) {
    return "text-orange-800 dark:text-orange-300 bg-orange-50 dark:bg-orange-950/40 border border-orange-200/80 dark:border-orange-800/60";
  }
  return "text-slate-600 dark:text-zinc-300 bg-slate-50 dark:bg-zinc-800/60 border border-slate-200/70 dark:border-zinc-700/70";
}

export const StudentRankingWidget: React.FC<StudentRankingWidgetProps> = ({
  viewingRole,
  homeroomClassIds = [],
  academicYearId,
  semesterId,
  variant = "default" as "default" | "announcement"
}) => {
  const { user, activeRole } = useAuth();
  const queryClient = useQueryClient();

  const scope = useMemo(
    () =>
      resolveRankingViewerScope({
        user,
        activeRole,
        viewingRole,
        homeroomClassIds,
        variant
      }),
    [user, activeRole, viewingRole, homeroomClassIds, variant]
  );

  const [activeTab, setActiveTab] = useState<RankingTabKey>("UMUM_PER_CLASS");
  const [selectedGrade, setSelectedGrade] = useState<SmpGradeToken>("VII");
  const [selectedClassId, setSelectedClassId] = useState<string>("ALL_IN_GRADE");
  const [isPublishing, setIsPublishing] = useState(false);

  const homeroomKey = [
    ...(scope.allowedClassIds || []),
    ...(scope.fallbackHomeroomClassIds || [])
  ]
    .slice()
    .sort()
    .join(",");

  const {
    data: rankingData,
    isLoading,
    isFetching,
    error,
    refetch
  } = useQuery({
    queryKey: [
      "dashboardStudentRankings",
      user?.uid || "",
      scope.mode,
      variant,
      homeroomKey,
      academicYearId || "active",
      semesterId || "active"
    ],
    queryFn: () =>
      studentRankingService.getDashboardStudentRankings({
        user,
        activeRole,
        viewingRole,
        homeroomClassIds,
        academicYearId,
        semesterId,
        variant
      }),
    enabled: scope.canViewRanking && Boolean(user?.uid),
    staleTime: 2 * 60 * 1000
  });

  const handlePublishAnnouncement = async () => {
    if (!scope.canPublishAnnouncement || isPublishing) return;
    setIsPublishing(true);
    try {
      await studentRankingService.publishRankingAnnouncement({
        user,
        activeRole,
        viewingRole,
        homeroomClassIds,
        academicYearId,
        semesterId,
        variant
      });
      await queryClient.invalidateQueries({ queryKey: ["dashboardStudentRankings"] });
    } finally {
      setIsPublishing(false);
    }
  };

  // Use effective scope from returned data so Wali Kelas fallback (HOMEROOM_ONLY) is respected accurately
  const effectiveScope = rankingData?.scope || scope;
  const isAnnouncementView =
    variant === "announcement" || scope.mode === "ANNOUNCEMENT_READONLY";
  const isUnpublishedAnnouncement =
    rankingData?.dataSource === "ANNOUNCEMENT_UNPUBLISHED";

  // Ensure activeTab stays valid if effectiveScope is HOMEROOM_ONLY
  const effectiveTab: RankingTabKey =
    !effectiveScope.canViewJuaraUmum &&
    (activeTab === "JUARA_UMUM" || activeTab === "JUARA_PONDOK")
      ? "UMUM_PER_CLASS"
      : activeTab;

  // Available grades for current scope
  const availableGrades = useMemo<SmpGradeToken[]>(() => {
    if (!rankingData) return GRADES;
    if (
      effectiveScope.mode === "ALL_GRADES" ||
      effectiveScope.mode === "ANNOUNCEMENT_READONLY"
    ) {
      return GRADES;
    }
    const present = GRADES.filter(
      (g) =>
        rankingData.umumByGrade[g].classIds.length > 0 ||
        rankingData.pondokByGrade[g].classIds.length > 0
    );
    return present.length > 0 ? present : GRADES;
  }, [rankingData, effectiveScope.mode]);

  const effectiveGrade: SmpGradeToken = availableGrades.includes(selectedGrade)
    ? selectedGrade
    : availableGrades[0] || "VII";

  // Classes inside the selected grade (for optional rombel filter when >1 rombel)
  const classesInSelectedGrade = useMemo(() => {
    if (!rankingData) return [];
    const byClassMap =
      effectiveTab === "PONDOK_PER_CLASS"
        ? rankingData.pondokByClass
        : rankingData.umumByClass;
    return Object.values(byClassMap)
      .filter((c) => c.gradeLevel === effectiveGrade)
      .sort((a, b) => a.className.localeCompare(b.className));
  }, [rankingData, effectiveTab, effectiveGrade]);

  const effectiveClassFilter =
    selectedClassId !== "ALL_IN_GRADE" &&
    classesInSelectedGrade.some((c) => c.classId === selectedClassId)
      ? selectedClassId
      : classesInSelectedGrade.length === 1
      ? classesInSelectedGrade[0].classId
      : "ALL_IN_GRADE";

  // Active rows & summary metadata
  const viewState = useMemo(() => {
    if (!rankingData) {
      return {
        entries: [] as StudentRankingEntry[],
        subtitle: "",
        metaNote: "",
        emptyMessage: "Belum ada data nilai untuk dihitung."
      };
    }

    if (rankingData.dataSource === "ANNOUNCEMENT_UNPUBLISHED") {
      return {
        entries: [] as StudentRankingEntry[],
        subtitle: "Pengumuman Peringkat Semester Aktif",
        metaNote: "",
        emptyMessage:
          "Pengumuman peringkat santri semester aktif belum dipublikasikan oleh Admin/Pimpinan."
      };
    }

    if (effectiveTab === "JUARA_UMUM") {
      const totalEligible = GRADES.reduce(
        (acc, g) => acc + rankingData.umumByGrade[g].eligibleStudentCount,
        0
      );
      const totalIncomplete = GRADES.reduce(
        (acc, g) => acc + rankingData.umumByGrade[g].incompleteStudentCount,
        0
      );
      return {
        entries: rankingData.juaraUmumUmum,
        subtitle:
          "3 Besar lintas kelas VII, VIII, dan IX berdasarkan rata-rata ternormalisasi Mapel Umum",
        metaNote: `Santri memenuhi kelengkapan nilai: ${totalEligible} · Belum lengkap: ${totalIncomplete}`,
        emptyMessage:
          "Belum terdapat santri dengan kelengkapan nilai Mapel Umum yang memadai pada semester aktif."
      };
    }

    if (effectiveTab === "JUARA_PONDOK") {
      const totalEligible = GRADES.reduce(
        (acc, g) => acc + rankingData.pondokByGrade[g].eligibleStudentCount,
        0
      );
      const totalIncomplete = GRADES.reduce(
        (acc, g) => acc + rankingData.pondokByGrade[g].incompleteStudentCount,
        0
      );
      return {
        entries: rankingData.juaraUmumPondok,
        subtitle:
          "3 Besar lintas kelas VII, VIII, dan IX berdasarkan rata-rata ternormalisasi Mapel Pondok",
        metaNote: `Santri memenuhi kelengkapan nilai: ${totalEligible} · Belum lengkap: ${totalIncomplete}`,
        emptyMessage:
          "Belum terdapat santri dengan kelengkapan nilai Mapel Pondok yang memadai pada semester aktif."
      };
    }

    const isPondok = effectiveTab === "PONDOK_PER_CLASS";
    const categoryLabel = isPondok ? "Mapel Pondok" : "Mapel Umum";

    if (effectiveClassFilter !== "ALL_IN_GRADE") {
      const clsSummary = (isPondok
        ? rankingData.pondokByClass
        : rankingData.umumByClass)[effectiveClassFilter];
      if (!clsSummary) {
        return {
          entries: [],
          subtitle: `10 Besar ${categoryLabel} — Kelas ${effectiveGrade}`,
          metaNote: "",
          emptyMessage: `Belum ada data nilai ${categoryLabel} untuk kelas ini pada semester aktif.`
        };
      }
      return {
        entries: clsSummary.topEntries,
        subtitle: `10 Besar ${categoryLabel} — Kelas ${clsSummary.className}`,
        metaNote: `Mapel dinilai: ${clsSummary.assessedSubjectCount}/${clsSummary.offeredSubjectCount} · Santri memenuhi syarat: ${clsSummary.eligibleStudentCount}/${clsSummary.totalActiveStudents}${
          clsSummary.incompleteStudentCount > 0
            ? ` (${clsSummary.incompleteStudentCount} belum lengkap)`
            : ""
        }`,
        emptyMessage: clsSummary.hasAdequateCoverage
          ? `Belum ada santri dengan nilai ${categoryLabel} lengkap di Kelas ${clsSummary.className}.`
          : `Data nilai ${categoryLabel} di Kelas ${clsSummary.className} belum mencukupi (${clsSummary.assessedSubjectCount}/${clsSummary.offeredSubjectCount} mapel terisi).`
      };
    }

    const gradeSummary = (isPondok
      ? rankingData.pondokByGrade
      : rankingData.umumByGrade)[effectiveGrade];

    const mapelRange =
      gradeSummary.assessedSubjectCountMin === gradeSummary.assessedSubjectCountMax
        ? `${gradeSummary.assessedSubjectCountMax}/${gradeSummary.offeredSubjectCountMax}`
        : `${gradeSummary.assessedSubjectCountMin}–${gradeSummary.assessedSubjectCountMax}/${gradeSummary.offeredSubjectCountMax}`;

    return {
      entries: gradeSummary.topEntries,
      subtitle: `10 Besar ${categoryLabel} — Tingkat Kelas ${effectiveGrade}`,
      metaNote: `Mapel dinilai: ${mapelRange} · Santri memenuhi syarat: ${gradeSummary.eligibleStudentCount}/${gradeSummary.totalActiveStudents}${
        gradeSummary.incompleteStudentCount > 0
          ? ` (${gradeSummary.incompleteStudentCount} belum lengkap)`
          : ""
      }`,
      emptyMessage: gradeSummary.hasAdequateCoverage
        ? `Belum ada santri dengan nilai ${categoryLabel} lengkap di Kelas ${effectiveGrade}.`
        : `Data nilai ${categoryLabel} Kelas ${effectiveGrade} belum mencukupi untuk pemeringkatan semester aktif.`
    };
  }, [rankingData, effectiveTab, effectiveGrade, effectiveClassFilter]);

  if (!scope.canViewRanking) {
    return null;
  }

  const tabs: Array<{ key: RankingTabKey; label: string; icon: React.ReactNode }> = [
    {
      key: "UMUM_PER_CLASS",
      label: "10 Besar Mapel Umum",
      icon: <BookOpen className="w-3.5 h-3.5" />
    },
    {
      key: "PONDOK_PER_CLASS",
      label: "10 Besar Mapel Pondok",
      icon: <Award className="w-3.5 h-3.5" />
    },
    ...(effectiveScope.canViewJuaraUmum
      ? [
          {
            key: "JUARA_UMUM" as RankingTabKey,
            label: "Juara Umum (Umum)",
            icon: <Trophy className="w-3.5 h-3.5" />
          },
          {
            key: "JUARA_PONDOK" as RankingTabKey,
            label: "Juara Umum (Pondok)",
            icon: <Trophy className="w-3.5 h-3.5" />
          }
        ]
      : [])
  ];

  const isPerClassTab =
    effectiveTab === "UMUM_PER_CLASS" || effectiveTab === "PONDOK_PER_CLASS";
  const publishedText = formatPublishedTimestamp(rankingData?.publishedAt);

  return (
    <section
      aria-label={
        isAnnouncementView
          ? "Pengumuman Peringkat Akademik dan Kepesantrenan Santri"
          : "Peringkat Akademik dan Kepesantrenan Santri"
      }
      className="bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 p-5 sm:p-6 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            {isAnnouncementView ? (
              <Megaphone className="w-4.5 h-4.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <Trophy className="w-4.5 h-4.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            )}
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white tracking-tight">
              {isAnnouncementView
                ? "Pengumuman Peringkat Akademik & Kepesantrenan Santri"
                : "Peringkat Akademik & Kepesantrenan Santri"}
            </h3>
            {isAnnouncementView && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60">
                Pengumuman
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {rankingData?.academicYearName || "Tahun Ajaran Aktif"}
            {rankingData?.semesterName ? ` · ${rankingData.semesterName}` : ""}
            {effectiveScope.mode === "HOMEROOM_ONLY"
              ? " · Lingkup Kelas Binaan Wali Kelas"
              : isAnnouncementView
              ? publishedText
                ? ` · Pengumuman Resmi · Diperbarui ${publishedText}`
                : " · Pengumuman Resmi Peringkat Santri"
              : " · Sumber Nilai Resmi e-Rapor"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          {scope.canPublishAnnouncement && (
            <button
              type="button"
              onClick={handlePublishAnnouncement}
              disabled={isPublishing || isFetching}
              title="Publikasikan atau perbarui pengumuman peringkat ini agar tampil di Dashboard Guru"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/30 dark:hover:bg-emerald-950/50 text-xs font-semibold text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer disabled:opacity-60"
            >
              {rankingData?.announcementSynced && !isPublishing ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Megaphone className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {isPublishing
                  ? "Menyinkronkan..."
                  : rankingData?.announcementSynced
                  ? "Tampil di Dashboard Guru"
                  : "Publikasikan ke Guru"}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 hover:bg-slate-100 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-xs font-semibold text-slate-700 dark:text-zinc-200 transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? "animate-spin" : ""}`} />
            <span>Muat Ulang</span>
          </button>
        </div>
      </div>

      {/* Category Tabs */}
      {!isUnpublishedAnnouncement && (
        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-slate-100/80 dark:bg-zinc-950 border border-slate-200/70 dark:border-zinc-800">
          {tabs.map((tab) => {
            const isActive = effectiveTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  isActive
                    ? "bg-white dark:bg-zinc-800 text-slate-900 dark:text-white shadow-2xs border border-slate-200/80 dark:border-zinc-700"
                    : "text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Grade & Class Selector Row (Per-Class Tabs Only) */}
      {!isUnpublishedAnnouncement && isPerClassTab && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            {availableGrades.map((grade) => {
              const isSelected = effectiveGrade === grade;
              return (
                <button
                  key={grade}
                  type="button"
                  onClick={() => {
                    setSelectedGrade(grade);
                    setSelectedClassId("ALL_IN_GRADE");
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer border ${
                    isSelected
                      ? "bg-emerald-600 text-white border-emerald-600 dark:bg-emerald-500 dark:border-emerald-500"
                      : "bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800"
                  }`}
                >
                  Kelas {grade}
                </button>
              );
            })}
          </div>

          {classesInSelectedGrade.length > 1 && (
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                Rombel:
              </span>
              <select
                value={effectiveClassFilter}
                onChange={(e) => setSelectedClassId(e.target.value)}
                className="text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-slate-800 dark:text-zinc-100"
              >
                <option value="ALL_IN_GRADE">Semua Kelas {effectiveGrade}</option>
                {classesInSelectedGrade.map((cls) => (
                  <option key={cls.classId} value={cls.classId}>
                    Kelas {cls.className}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {/* Active View Context Subtitle */}
      {!isUnpublishedAnnouncement && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
          <p className="font-semibold text-slate-700 dark:text-zinc-200">
            {viewState.subtitle}
          </p>
          {viewState.metaNote && (
            <p className="text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums">
              {viewState.metaNote}
            </p>
          )}
        </div>
      )}

      {/* Body */}
      {isLoading ? (
        <div className="space-y-2 py-2">
          {[1, 2, 3, 4, 5].map((row) => (
            <div
              key={row}
              className="h-10 rounded-lg bg-slate-100 dark:bg-zinc-800/70 animate-pulse"
            />
          ))}
        </div>
      ) : error ? (
        <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/50 dark:bg-rose-950/20 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Gagal memuat data peringkat santri.</p>
            <p className="text-[11px] opacity-90 mt-0.5">
              {(error as Error)?.message || "Terjadi kendala saat membaca data peringkat."}
            </p>
          </div>
        </div>
      ) : viewState.entries.length === 0 ? (
        <div className="py-10 px-4 text-center rounded-xl border border-dashed border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40 space-y-1.5">
          {isUnpublishedAnnouncement ? (
            <Megaphone className="w-6 h-6 text-slate-400 dark:text-zinc-500 mx-auto" />
          ) : (
            <Users className="w-6 h-6 text-slate-400 dark:text-zinc-500 mx-auto" />
          )}
          <p className="text-xs font-semibold text-slate-600 dark:text-zinc-300">
            {viewState.emptyMessage}
          </p>
          <p className="text-[11px] text-slate-400 dark:text-zinc-500 max-w-md mx-auto">
            {isUnpublishedAnnouncement
              ? "Pengumuman peringkat lintas kelas VII–IX akan tampil otomatis di sini setelah data peringkat disinkronkan dari Dashboard Admin atau Pimpinan."
              : "Santri yang belum memiliki kelengkapan nilai pada seluruh mata pelajaran aktif tidak dimasukkan agar peringkat tetap objektif."}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto border border-slate-200 dark:border-zinc-800 rounded-xl">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-zinc-800/80 border-b border-slate-200 dark:border-zinc-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                <th className="py-2.5 px-3 w-24">Peringkat</th>
                <th className="py-2.5 px-3">Nama Santri</th>
                <th className="py-2.5 px-3 w-36">Kelas</th>
                <th className="py-2.5 px-3 text-right w-36">Nilai Rata-Rata</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
              {viewState.entries.map((entry) => (
                <tr
                  key={`${entry.category}_${entry.studentId}`}
                  className="hover:bg-slate-50/80 dark:hover:bg-zinc-800/40 transition-colors"
                >
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`inline-flex items-center justify-center min-w-[28px] h-6 px-1.5 rounded-md text-xs font-bold font-mono tabular-nums ${getRankAccentClass(
                          entry.rank
                        )}`}
                      >
                        #{entry.rank}
                      </span>
                      {entry.isTied && (
                        <span className="text-[10px] font-semibold text-slate-500 dark:text-zinc-400">
                          Seri
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-semibold text-slate-900 dark:text-zinc-100">
                      {entry.studentName}
                    </div>
                    {entry.studentNis && (
                      <div className="text-[10px] text-slate-400 dark:text-zinc-500 font-mono">
                        NIS: {entry.studentNis}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap text-slate-700 dark:text-zinc-300 font-medium">
                    Kelas {entry.className}
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    <div className="font-mono tabular-nums font-bold text-sm text-slate-900 dark:text-white">
                      {formatAverage(entry.averageScore)}
                    </div>
                    <div className="text-[10px] text-slate-400 dark:text-zinc-500 tabular-nums">
                      {entry.evaluatedSubjectCount} mapel
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Concise Policy Footer */}
      <p className="text-[11px] text-slate-400 dark:text-zinc-500 leading-relaxed">
        {isAnnouncementView
          ? "Pengumuman ini menampilkan ringkasan peringkat resmi dari akumulasi nilai akhir e-Rapor semester aktif tanpa menampilkan rincian nilai per mata pelajaran. Informasi peringkat hanya ditampilkan pada Dashboard SIMAK dan tidak dicetak pada rapor santri."
          : "Peringkat dihitung dari rata-rata akumulasi nilai akhir e-Rapor semester aktif tanpa memasukkan nilai ekstrakurikuler atau nilai kosong. Nilai rata-rata yang sama ditampilkan sebagai peringkat seri. Informasi ini hanya ditampilkan pada Dashboard SIMAK dan tidak dicetak pada rapor santri."}
      </p>
    </section>
  );
};
