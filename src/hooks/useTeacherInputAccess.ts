import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../contexts/AuthContext";
import { academicYearService } from "../services/academicYearService";
import { semesterService } from "../services/semester.service";
import { scheduleService } from "../services/schedule.service";
import { teacherAssignmentService, getTodayDateString } from "../services/teacherAssignment.service";
import { getTeacherIdentityCandidates, resolveTeacherIdentityProfile } from "../services/homeroom.service";
import { isUserProfileActive } from "../utils/homeroomCanonicalBindings";
import {
  hasSubjectTeachingRole,
  isPrivilegedRaporRole,
  resolveTeacherAllowedSubjectIds
} from "../utils/raporAccess";

/**
 * Lightweight, quota-efficient hook to detect whether an active non-privileged user
 * who does NOT already hold a standard subject-teaching role (e.g., Musrif / Guru Halaqoh /
 * custom non-standard role) has at least 1 active subject teaching assignment in the active period.
 *
 * Quota safety:
 * - Performs ZERO Firestore reads for Admin/Privileged users or users who already match hasSubjectTeachingRole(user).
 * - Never writes to Firestore.
 */
export function useTeacherInputAccess(): { hasActiveTeachingAssignment: boolean; isLoading: boolean } {
  const { user, activeRole } = useAuth();

  const isActive = isUserProfileActive(user);
  const alreadyHasAccessByRole =
    isPrivilegedRaporRole(user, activeRole) || hasSubjectTeachingRole(user);

  const shouldCheckAssignments = Boolean(user && isActive && !alreadyHasAccessByRole);

  const query = useQuery({
    queryKey: ["teacherInputEligibility", user?.uid, user?.teacherId, user?.email],
    enabled: shouldCheckAssignments,
    staleTime: 2 * 60 * 1000,
    retry: 0,
    queryFn: async () => {
      if (!user || !isUserProfileActive(user)) return false;

      const [identityProfile, years, sems] = await Promise.all([
        resolveTeacherIdentityProfile(user),
        academicYearService.getAcademicYears(),
        semesterService.getSemesters()
      ]);

      const candidateTeacherIds = getTeacherIdentityCandidates(
        user,
        identityProfile.canonicalTeacherId,
        identityProfile.extraCandidateIds
      );

      if (candidateTeacherIds.size === 0) return false;

      const activeYr = years.find((y) => y.isActive) || years[0];
      if (!activeYr?.id) return false;

      const semsForActiveYr = sems.filter(
        (s) => !s.academicYearId || s.academicYearId === activeYr.id
      );
      const activeSem =
        semsForActiveYr.find((s) => s.isActive) ||
        semsForActiveYr[0] ||
        sems.find((s) => s.isActive) ||
        sems[0];

      if (!activeSem?.id) return false;

      const [periodPointers, periodAssignments, schedules] = await Promise.all([
        teacherAssignmentService.getActiveTeacherAssignmentPointersByPeriod(activeYr.id, activeSem.id),
        teacherAssignmentService.getTeacherAssignmentsByPeriod(activeYr.id, activeSem.id),
        scheduleService.getSchedules(activeYr.id, activeSem.id)
      ]);

      const { subjectIds } = resolveTeacherAllowedSubjectIds({
        academicYearId: activeYr.id,
        semesterId: activeSem.id,
        candidateTeacherIds,
        periodPointers,
        periodAssignments,
        schedules,
        todayStr: getTodayDateString()
      });

      return subjectIds.size > 0;
    }
  });

  return {
    hasActiveTeachingAssignment: Boolean(query.data),
    isLoading: shouldCheckAssignments && query.isLoading
  };
}
