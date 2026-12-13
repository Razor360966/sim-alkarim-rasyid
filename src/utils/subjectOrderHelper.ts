import { Subject } from "../types";
import { getSubjectGroupType } from "./subjectHelper";

export interface OrderableSubjectItem {
  id?: string;
  subjectId?: string;
  name?: string;
  subjectName?: string;
  group?: string;
  subjectType?: string;
  categoryType?: string;
  code?: string;
}

/**
 * Resolves canonical subject ID from either master Subject (`id`) or report item (`subjectId`).
 */
export function extractSubjectId(item: OrderableSubjectItem | null | undefined): string {
  if (!item) return "";
  return (item.subjectId || item.id || "").trim();
}

/**
 * Classifies a subject strictly into "UMUM" or "PONDOK" for ordering separation.
 */
export function resolveSubjectBucket(subject: OrderableSubjectItem | null | undefined): "UMUM" | "PONDOK" {
  const groupType = getSubjectGroupType(subject as Subject);
  return groupType === "KEPESANTRENAN" ? "PONDOK" : "UMUM";
}

/**
 * Filters master subjects to active, non-deleted records.
 */
export function filterActiveSubjects(subjects: Subject[]): Subject[] {
  return (subjects || []).filter((s) => {
    const legacyDeleted = (s as Subject & { isDeleted?: boolean }).isDeleted;
    return !legacyDeleted && s.isActive !== false;
  });
}

export function sanitizeSubjectOrderIds(ids?: string[] | null): string[] {
  if (!Array.isArray(ids)) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const rawId of ids) {
    const id = typeof rawId === "string" ? rawId.trim() : "";
    if (id && !seen.has(id)) {
      seen.add(id);
      cleaned.push(id);
    }
  }
  return cleaned;
}

/**
 * Applies Admin's manual subject order without alphabetical override.
 * - Items whose ID appears in `configuredOrderIds` come first in exact saved order.
 * - New or historical/inactive subjects not present in `configuredOrderIds` are appended safely
 *   at the end in deterministic order (preserving original relative order / fallback name).
 * - Deduplicates repeated non-empty subject IDs while preserving all distinct subjects.
 * - If `configuredOrderIds` is empty or undefined, items are returned unchanged in original order.
 */
export function applySubjectOrder<T extends OrderableSubjectItem>(
  items: T[],
  configuredOrderIds?: string[] | null
): T[] {
  if (!items || items.length === 0) return [];

  const seenItemIds = new Set<string>();
  const dedupedItems: T[] = [];
  for (const item of items) {
    const id = extractSubjectId(item);
    if (id) {
      if (seenItemIds.has(id)) continue;
      seenItemIds.add(id);
    }
    dedupedItems.push(item);
  }

  const sanitizedIds = sanitizeSubjectOrderIds(configuredOrderIds);
  if (sanitizedIds.length === 0) {
    return dedupedItems;
  }

  const orderIndex = new Map<string, number>();
  sanitizedIds.forEach((id, idx) => {
    orderIndex.set(id, idx);
  });

  const ordered: Array<{ item: T; rank: number }> = [];
  const unordered: T[] = [];

  for (const item of dedupedItems) {
    const id = extractSubjectId(item);
    if (id && orderIndex.has(id)) {
      ordered.push({ item, rank: orderIndex.get(id)! });
    } else {
      unordered.push(item);
    }
  }

  ordered.sort((a, b) => a.rank - b.rank);
  return [...ordered.map((entry) => entry.item), ...unordered];
}

/**
 * Merges active master subjects for Admin ordering panel:
 * preserves saved manual order for known active subjects and places newly added subjects
 * safely at the end in a stable default order.
 */
export function mergeActiveSubjectsForOrdering(
  activeSubjects: Subject[],
  savedOrderIds?: string[] | null
): Subject[] {
  const safeDefaultSorted = [...activeSubjects].sort((a, b) => {
    const groupCmp = (a.group || "A").localeCompare(b.group || "A");
    if (groupCmp !== 0) return groupCmp;
    return (a.name || "").localeCompare(b.name || "", "id");
  });
  return applySubjectOrder(safeDefaultSorted, savedOrderIds);
}

/**
 * Moves a subject ID up or down within a list by index (returns a new array).
 */
export function moveSubjectInList<T>(
  items: T[],
  index: number,
  direction: "UP" | "DOWN"
): T[] {
  if (index < 0 || index >= items.length) return items;
  const targetIndex = direction === "UP" ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= items.length) return items;
  const next = [...items];
  const [moved] = next.splice(index, 1);
  next.splice(targetIndex, 0, moved);
  return next;
}
