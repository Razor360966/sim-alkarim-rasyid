import { collection, doc, getDoc, getDocs, query, setDoc, where } from "firebase/firestore";
import { db } from "../firebase/config";
import { academicYearService } from "./academicYear.service";
import { semesterService } from "./semester.service";
import { classService } from "./classService";
import { studentService } from "./studentService";
import { subjectService } from "./subjectService";
import { eRaporService } from "./eRapor.service";
import type { CurriculumMatrix, Schedule, UserProfile } from "../types";
import type {
  ERaporAssessment,
  ERaporPondokAssessment,
  ERaporPondokScheme
} from "../types/eRapor.types";
import {
  buildRankingAnnouncementPayload,
  computeStudentRankings,
  hasAnyRankedAnnouncementEntries,
  parseRankingAnnouncementSnapshot,
  RankingAnnouncementSnapshot,
  RankingViewerScope,
  resolveRankingViewerScope,
  StudentRankingDataset
} from "../utils/studentRankingHelper";

const COLLECTION_ASSESSMENTS = "e_rapor_assessments";
const COLLECTION_PONDOK_ASSESSMENTS = "e_rapor_pondok_assessments";
const COLLECTION_PONDOK_SCHEMES = "e_rapor_pondok_schemes";
const COLLECTION_SETTINGS = "e_rapor_settings";
const DOC_RANKING_ANNOUNCEMENT = "dashboard_ranking_announcement";

let lastSyncedAnnouncementKey = "";

export interface FetchDashboardStudentRankingsParams {
  user: UserProfile | null | undefined;
  activeRole?: string | null;
  viewingRole?: string | null;
  homeroomClassIds?: string[];
  academicYearId?: string;
  semesterId?: string;
  variant?: "default" | "announcement";
  forcePublish?: boolean;
}

async function computeLiveStudentRankings(params: {
  ayId: string;
  ayName: string;
  semId: string;
  semName: string;
  scope: RankingViewerScope;
}): Promise<StudentRankingDataset> {
  const { ayId, ayName, semId, semName, scope } = params;

  const [classes, students, subjects, settings, matrixSnap] = await Promise.all([
    classService.getClasses(),
    studentService.getStudents(),
    subjectService.getSubjects(),
    eRaporService.getSettings(),
    getDocs(collection(db, "curriculum_matrix")).catch(() => null)
  ]);

  const curriculumMatrix: CurriculumMatrix[] = [];
  if (matrixSnap) {
    matrixSnap.forEach((d) => {
      curriculumMatrix.push({ id: d.id, ...(d.data() as Omit<CurriculumMatrix, "id">) });
    });
  }

  const schedules: Schedule[] = [];
  const umumAssessments: ERaporAssessment[] = [];
  const pondokAssessments: ERaporPondokAssessment[] = [];
  const pondokSchemes: ERaporPondokScheme[] = [];

  if (scope.mode === "ALL_GRADES") {
    const [schedSnap, umumSnap, pondokSnap, schemeSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, "schedules"),
          where("academicYearId", "==", ayId),
          where("semesterId", "==", semId)
        )
      ).catch(() => null),
      getDocs(
        query(
          collection(db, COLLECTION_ASSESSMENTS),
          where("academicYearId", "==", ayId),
          where("semesterId", "==", semId)
        )
      ),
      getDocs(
        query(
          collection(db, COLLECTION_PONDOK_ASSESSMENTS),
          where("academicYearId", "==", ayId),
          where("semesterId", "==", semId)
        )
      ),
      getDocs(
        query(
          collection(db, COLLECTION_PONDOK_SCHEMES),
          where("academicYearId", "==", ayId),
          where("semesterId", "==", semId)
        )
      ).catch(() => null)
    ]);

    if (schedSnap) {
      schedSnap.forEach((d) => schedules.push({ id: d.id, ...(d.data() as Omit<Schedule, "id">) }));
    }
    umumSnap.forEach((d) =>
      umumAssessments.push({ id: d.id, ...(d.data() as ERaporAssessment) })
    );
    pondokSnap.forEach((d) =>
      pondokAssessments.push({ id: d.id, ...(d.data() as ERaporPondokAssessment) })
    );
    if (schemeSnap) {
      schemeSnap.forEach((d) =>
        pondokSchemes.push({ id: d.id, ...(d.data() as ERaporPondokScheme) })
      );
    }
  } else if (scope.mode === "HOMEROOM_ONLY" && scope.allowedClassIds && scope.allowedClassIds.length > 0) {
    // Strictly scoped per authorized homeroom classId to satisfy Firestore rules & zero cross-class leakage
    await Promise.all(
      scope.allowedClassIds.map(async (clsId) => {
        const [schedSnap, umumSnap, pondokSnap, schemeSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, "schedules"),
              where("academicYearId", "==", ayId),
              where("semesterId", "==", semId),
              where("classId", "==", clsId)
            )
          ).catch(() => null),
          getDocs(
            query(
              collection(db, COLLECTION_ASSESSMENTS),
              where("academicYearId", "==", ayId),
              where("semesterId", "==", semId),
              where("classId", "==", clsId)
            )
          ),
          getDocs(
            query(
              collection(db, COLLECTION_PONDOK_ASSESSMENTS),
              where("academicYearId", "==", ayId),
              where("semesterId", "==", semId),
              where("classId", "==", clsId)
            )
          ),
          getDocs(
            query(
              collection(db, COLLECTION_PONDOK_SCHEMES),
              where("academicYearId", "==", ayId),
              where("semesterId", "==", semId),
              where("classId", "==", clsId)
            )
          ).catch(() => null)
        ]);

        if (schedSnap) {
          schedSnap.forEach((d) =>
            schedules.push({ id: d.id, ...(d.data() as Omit<Schedule, "id">) })
          );
        }
        umumSnap.forEach((d) =>
          umumAssessments.push({ id: d.id, ...(d.data() as ERaporAssessment) })
        );
        pondokSnap.forEach((d) =>
          pondokAssessments.push({ id: d.id, ...(d.data() as ERaporPondokAssessment) })
        );
        if (schemeSnap) {
          schemeSnap.forEach((d) =>
            pondokSchemes.push({ id: d.id, ...(d.data() as ERaporPondokScheme) })
          );
        }
      })
    );
  }

  return computeStudentRankings({
    academicYearId: ayId,
    academicYearName: ayName,
    semesterId: semId,
    semesterName: semName,
    scope,
    classes,
    students,
    subjects,
    schedules,
    curriculumMatrix,
    umumAssessments,
    pondokAssessments,
    pondokSchemes,
    settings
  });
}

async function readPublishedAnnouncementDoc(): Promise<Partial<RankingAnnouncementSnapshot> | null> {
  try {
    const snap = await getDoc(doc(db, COLLECTION_SETTINGS, DOC_RANKING_ANNOUNCEMENT));
    if (!snap.exists()) return null;
    return snap.data() as Partial<RankingAnnouncementSnapshot>;
  } catch (err) {
    console.warn("Unable to read ranking announcement snapshot:", err);
    return null;
  }
}

async function syncPublishedAnnouncementSnapshot(
  dataset: StudentRankingDataset,
  user: UserProfile | null | undefined,
  forceWrite = false
): Promise<{ synced: boolean; publishedAt?: string; publishedByName?: string; contentHash?: string }> {
  if (!dataset.academicYearId || !dataset.semesterId) {
    return { synced: false };
  }
  if (!forceWrite && !hasAnyRankedAnnouncementEntries(dataset)) {
    return { synced: false };
  }

  const payload = buildRankingAnnouncementPayload(dataset, {
    uid: user?.uid || "",
    name: user?.displayName || user?.name || "Admin / Pimpinan"
  });
  const cacheKey = `${payload.academicYearId}_${payload.semesterId}_${payload.contentHash}`;

  if (!forceWrite && lastSyncedAnnouncementKey === cacheKey) {
    return {
      synced: true,
      publishedAt: payload.publishedAt,
      publishedByName: payload.publishedByName,
      contentHash: payload.contentHash
    };
  }

  try {
    if (!forceWrite) {
      const existing = await readPublishedAnnouncementDoc();
      if (
        existing &&
        existing.academicYearId === payload.academicYearId &&
        existing.semesterId === payload.semesterId &&
        existing.contentHash === payload.contentHash
      ) {
        lastSyncedAnnouncementKey = cacheKey;
        return {
          synced: true,
          publishedAt: typeof existing.publishedAt === "string" ? existing.publishedAt : payload.publishedAt,
          publishedByName: typeof existing.publishedByName === "string" ? existing.publishedByName : payload.publishedByName,
          contentHash: payload.contentHash
        };
      }
    }

    await setDoc(doc(db, COLLECTION_SETTINGS, DOC_RANKING_ANNOUNCEMENT), payload);
    lastSyncedAnnouncementKey = cacheKey;
    return {
      synced: true,
      publishedAt: payload.publishedAt,
      publishedByName: payload.publishedByName,
      contentHash: payload.contentHash
    };
  } catch (err) {
    console.warn("Unable to sync ranking announcement snapshot to Firestore:", err);
    return { synced: false };
  }
}

export const studentRankingService = {
  /**
   * Loads real saved e-Rapor grades from Firestore strictly obeying existing Firestore Rules
   * and user role scope, then computes or reads the Dashboard Student Rankings.
   *
   * - Privileged roles (`ALL_GRADES`): computes live rankings across all active classes AND
   *   automatically syncs a sanitized, privacy-safe announcement snapshot to
   *   `e_rapor_settings/dashboard_ranking_announcement` when content changes.
   * - Guru Dashboard (`ANNOUNCEMENT_READONLY`): reads ONLY the sanitized published announcement
   *   snapshot (zero raw assessment queries for pure Guru!). Falls back to scoped homeroom
   *   computation for Wali Kelas if no school-wide announcement has been synced yet.
   * - Homeroom teachers (`HOMEROOM_ONLY`): queries strictly filtered by `where("classId", "==", homeroomClassId)`.
   * - Unauthorized roles (`NONE`): issues zero assessment queries and returns an empty dataset.
   */
  async getDashboardStudentRankings(
    params: FetchDashboardStudentRankingsParams
  ): Promise<StudentRankingDataset> {
    const scope = resolveRankingViewerScope({
      user: params.user,
      activeRole: params.activeRole,
      viewingRole: params.viewingRole,
      homeroomClassIds: params.homeroomClassIds,
      variant: params.variant
    });

    const [academicYears, semesters] = await Promise.all([
      academicYearService.getAcademicYears(),
      semesterService.getSemesters()
    ]);

    const targetAy =
      (params.academicYearId
        ? academicYears.find((y) => y.id === params.academicYearId || y.academicYearId === params.academicYearId)
        : null) ||
      academicYears.find((y) => y.isActive) ||
      academicYears[0] ||
      null;

    const ayId = targetAy?.id || targetAy?.academicYearId || "";
    const ayName = targetAy?.name || targetAy?.year || "";

    const targetSem =
      (params.semesterId ? semesters.find((s) => s.id === params.semesterId) : null) ||
      semesters.find((s) => s.isActive && (!ayId || s.academicYearId === ayId)) ||
      semesters.find((s) => s.isActive) ||
      semesters.find((s) => s.academicYearId === ayId) ||
      semesters[0] ||
      null;

    const semId = targetSem?.id || "";
    const semName = targetSem?.name || "";

    if (!scope.canViewRanking || !ayId || !semId) {
      return computeStudentRankings({
        academicYearId: ayId,
        academicYearName: ayName,
        semesterId: semId,
        semesterName: semName,
        scope,
        classes: [],
        students: [],
        subjects: [],
        umumAssessments: [],
        pondokAssessments: []
      });
    }

    // 1. ANNOUNCEMENT_READONLY (Guru Dashboard / Pengumuman Peringkat)
    if (scope.mode === "ANNOUNCEMENT_READONLY") {
      if (!params.forcePublish) {
        const rawAnnouncement = await readPublishedAnnouncementDoc();
        const parsed = parseRankingAnnouncementSnapshot(rawAnnouncement, ayId, semId, scope);
        if (parsed) {
          return parsed;
        }
      }

      // If viewer has privileged role (e.g. Admin/Pimpinan previewing Guru Dashboard),
      // compute live once and publish the sanitized announcement snapshot immediately.
      if (scope.canPublishAnnouncement) {
        const liveScope: RankingViewerScope = {
          mode: "ALL_GRADES",
          canViewRanking: true,
          canViewJuaraUmum: true,
          allowedClassIds: null,
          canPublishAnnouncement: true
        };
        const liveDataset = await computeLiveStudentRankings({
          ayId,
          ayName,
          semId,
          semName,
          scope: liveScope
        });
        const syncMeta = await syncPublishedAnnouncementSnapshot(
          liveDataset,
          params.user,
          Boolean(params.forcePublish)
        );
        return {
          ...liveDataset,
          scope,
          dataSource: syncMeta.synced ? "ANNOUNCEMENT" : "LIVE",
          publishedAt: syncMeta.publishedAt,
          publishedByName: syncMeta.publishedByName,
          contentHash: syncMeta.contentHash,
          announcementSynced: syncMeta.synced
        };
      }

      // If no announcement has been published yet, Wali Kelas safely falls back to their own homeroom class
      if (scope.fallbackHomeroomClassIds && scope.fallbackHomeroomClassIds.length > 0) {
        const homeroomFallbackScope: RankingViewerScope = {
          mode: "HOMEROOM_ONLY",
          canViewRanking: true,
          canViewJuaraUmum: false,
          allowedClassIds: scope.fallbackHomeroomClassIds,
          canPublishAnnouncement: false
        };
        return computeLiveStudentRankings({
          ayId,
          ayName,
          semId,
          semName,
          scope: homeroomFallbackScope
        });
      }

      // Pure Guru when announcement hasn't been synced yet -> return clean unpublished state (0 assessment reads!)
      const emptyAnnouncement = computeStudentRankings({
        academicYearId: ayId,
        academicYearName: ayName,
        semesterId: semId,
        semesterName: semName,
        scope,
        classes: [],
        students: [],
        subjects: [],
        umumAssessments: [],
        pondokAssessments: []
      });
      return {
        ...emptyAnnouncement,
        dataSource: "ANNOUNCEMENT_UNPUBLISHED",
        announcementSynced: false
      };
    }

    // 2. LIVE COMPUTATION (ALL_GRADES or HOMEROOM_ONLY)
    const liveDataset = await computeLiveStudentRankings({
      ayId,
      ayName,
      semId,
      semName,
      scope
    });

    if (scope.mode === "ALL_GRADES" && scope.canPublishAnnouncement) {
      const syncMeta = await syncPublishedAnnouncementSnapshot(
        liveDataset,
        params.user,
        Boolean(params.forcePublish)
      );
      return {
        ...liveDataset,
        publishedAt: syncMeta.publishedAt,
        publishedByName: syncMeta.publishedByName,
        contentHash: syncMeta.contentHash,
        announcementSynced: syncMeta.synced
      };
    }

    return liveDataset;
  },

  /**
   * Explicitly computes fresh live rankings (for privileged users only) and publishes
   * the sanitized announcement snapshot to `e_rapor_settings/dashboard_ranking_announcement`
   * so all teachers see the latest announcement immediately.
   */
  async publishRankingAnnouncement(
    params: FetchDashboardStudentRankingsParams
  ): Promise<StudentRankingDataset> {
    return this.getDashboardStudentRankings({
      ...params,
      forcePublish: true
    });
  }
};
