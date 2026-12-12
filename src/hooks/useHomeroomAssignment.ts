import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../contexts/AuthContext";
import { homeroomService } from "../services/homeroom.service";
import { Class, AcademicYear } from "../types";
import { classifyFirestoreError, FirestoreErrorKind } from "../utils/firestoreError";

export interface HomeroomAssignmentResult {
  isHomeroomTeacher: boolean;
  assignedClasses: Class[];
  assignedClass: Class | null;
  activeAcademicYear: AcademicYear | null;
  canonicalTeacherId: string | null;
  extraCandidateIds: string[];
  isLoading: boolean;
  isError: boolean;
  error: string | null;
  errorKind: FirestoreErrorKind | null;
  refetch: () => void;
}

export function useHomeroomAssignment(): HomeroomAssignmentResult {
  const { user } = useAuth();

  const query = useQuery({
    queryKey: ["homeroomAssignment", user?.uid, user?.teacherId, user?.email],
    queryFn: () => homeroomService.getHomeroomStatus(user),
    enabled: !!user,
    staleTime: 2 * 60 * 1000, // 2 minutes
    retry: (failureCount, err) => {
      const kind = classifyFirestoreError(err);
      if (kind === "permission-denied" || kind === "failed-precondition" || kind === "unauthenticated") {
        return false;
      }
      return failureCount < 1;
    }
  });

  const errorMessage = query.error
    ? (query.error instanceof Error ? query.error.message : String(query.error))
    : null;

  return {
    isHomeroomTeacher: query.data?.isHomeroomTeacher ?? false,
    assignedClasses: query.data?.assignedClasses ?? [],
    assignedClass: query.data?.assignedClasses?.[0] ?? null,
    activeAcademicYear: query.data?.activeAcademicYear ?? null,
    canonicalTeacherId: query.data?.canonicalTeacherId ?? null,
    extraCandidateIds: query.data?.extraCandidateIds ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    error: errorMessage,
    errorKind: query.error ? classifyFirestoreError(query.error) : null,
    refetch: query.refetch,
  };
}
