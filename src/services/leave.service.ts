import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  query,
  where,
  orderBy,
  serverTimestamp,
  addDoc,
  Timestamp
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "../firebase/config";
import { EmployeeLeave, LeaveConflictInfo, LeaveHistoryEntry, LeaveStatus, LeaveType, EmployeeType } from "../types";

export const LEAVES_COLLECTION = "employee_leaves";

/**
 * Returns today's date formatted as YYYY-MM-DD in Asia/Jakarta timezone (WIB)
 */
export function getTodayWibDateStr(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta"
    }).format(new Date());
  } catch (e) {
    const d = new Date();
    return d.toISOString().split("T")[0];
  }
}

/**
 * Calculate calendar days inclusive (e.g. 5 Nov to 7 Nov = 3 days)
 */
export function calculateCalendarDays(startDate: string, endDate: string): number {
  if (!startDate || !endDate) return 0;
  try {
    const s = new Date(startDate + "T00:00:00+07:00");
    const e = new Date(endDate + "T00:00:00+07:00");
    const diffMs = e.getTime() - s.getTime();
    if (diffMs < 0) return 0;
    return Math.round(diffMs / (1000 * 60 * 60 * 24)) + 1;
  } catch (err) {
    return 0;
  }
}

/**
 * Resolves the dynamic status of a leave based on today's date:
 * - If status is CANCELLED -> stays CANCELLED
 * - If status is ACTIVE and endDate < todayWib -> COMPLETED
 * - Otherwise -> ACTIVE
 */
export function resolveLeaveEffectiveStatus(leave: EmployeeLeave, todayWib = getTodayWibDateStr()): LeaveStatus {
  if (leave.status === "CANCELLED") {
    return "CANCELLED";
  }
  if (leave.endDate && leave.endDate < todayWib) {
    return "COMPLETED";
  }
  return "ACTIVE";
}

export const leaveService = {
  /**
   * Get all employee leaves sorted chronologically
   */
  async getLeaves(filters?: {
    employeeType?: EmployeeType;
    employeeId?: string;
    leaveType?: LeaveType;
    status?: LeaveStatus;
    startDate?: string;
    endDate?: string;
  }): Promise<EmployeeLeave[]> {
    try {
      const colRef = collection(db, LEAVES_COLLECTION);
      const snap = await getDocs(colRef);
      const todayWib = getTodayWibDateStr();

      const items: EmployeeLeave[] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data();
        const item: EmployeeLeave = {
          id: docSnap.id,
          ...data
        } as EmployeeLeave;

        // Apply effective status resolution
        const effectiveStatus = resolveLeaveEffectiveStatus(item, todayWib);

        // Client-side filtering
        let match = true;
        if (filters?.employeeType && item.employeeType !== filters.employeeType) match = false;
        if (filters?.employeeId && item.employeeId !== filters.employeeId) match = false;
        if (filters?.leaveType && item.leaveType !== filters.leaveType) match = false;
        if (filters?.status) {
          if (filters.status === "COMPLETED") {
            if (effectiveStatus !== "COMPLETED") match = false;
          } else if (filters.status === "ACTIVE") {
            if (effectiveStatus !== "ACTIVE") match = false;
          } else if (filters.status === "CANCELLED") {
            if (item.status !== "CANCELLED") match = false;
          }
        }
        if (filters?.startDate && item.endDate < filters.startDate) match = false;
        if (filters?.endDate && item.startDate > filters.endDate) match = false;

        if (match) {
          items.push(item);
        }
      });

      // Sort by startDate descending (newest first), then createdAt descending
      items.sort((a, b) => {
        const dateA = a.startDate || "";
        const dateB = b.startDate || "";
        if (dateA !== dateB) return dateB.localeCompare(dateA);
        const createdA = typeof a.createdAt === "string" ? a.createdAt : "";
        const createdB = typeof b.createdAt === "string" ? b.createdAt : "";
        return createdB.localeCompare(createdA);
      });

      return items;
    } catch (error) {
      return handleFirestoreError(error, OperationType.LIST, LEAVES_COLLECTION);
    }
  },

  /**
   * Get all active leaves that overlap with a specific date range [filterStartDate, filterEndDate]
   * Overlapping rule: leave.startDate <= filterEndDate && leave.endDate >= filterStartDate
   * Strictly excludes CANCELLED leaves.
   */
  async getActiveLeaves(filterStartDate?: string, filterEndDate?: string): Promise<EmployeeLeave[]> {
    try {
      const colRef = collection(db, LEAVES_COLLECTION);
      const snap = await getDocs(colRef);
      const todayWib = getTodayWibDateStr();

      const items: EmployeeLeave[] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data() as EmployeeLeave;
        // Strictly exclude cancelled leaves
        if (data.status === "CANCELLED") return;

        const item: EmployeeLeave = {
          id: docSnap.id,
          ...data
        };

        let overlaps = true;
        if (filterStartDate && item.endDate < filterStartDate) overlaps = false;
        if (filterEndDate && item.startDate > filterEndDate) overlaps = false;

        if (overlaps) {
          items.push(item);
        }
      });

      return items;
    } catch (error) {
      console.error("[leaveService.getActiveLeaves] Error querying leaves:", error);
      return [];
    }
  },

  /**
   * Check for overlapping active leaves for the same employee
   */
  async checkLeaveConflict(
    employeeId: string,
    startDate: string,
    endDate: string,
    excludeLeaveId?: string
  ): Promise<LeaveConflictInfo> {
    if (!employeeId || !startDate || !endDate) {
      return { hasConflict: false };
    }

    try {
      const colRef = collection(db, LEAVES_COLLECTION);
      const q = query(colRef, where("employeeId", "==", employeeId));
      const snap = await getDocs(q);

      for (const docSnap of snap.docs) {
        if (excludeLeaveId && docSnap.id === excludeLeaveId) continue;
        const leave = docSnap.data() as EmployeeLeave;

        // Skip cancelled leaves
        if (leave.status === "CANCELLED") continue;

        // Overlap condition for inclusive date ranges:
        // [leave.startDate, leave.endDate] overlaps [startDate, endDate]
        // if !(leave.endDate < startDate || leave.startDate > endDate)
        const isOverlap = !(leave.endDate < startDate || leave.startDate > endDate);
        if (isOverlap) {
          return {
            hasConflict: true,
            conflictingLeave: { id: docSnap.id, ...leave },
            message: `Terdapat cuti aktif untuk pegawai ini pada periode ${leave.startDate} s/d ${leave.endDate} (${leave.leaveType}: ${leave.reason}). Harap sesuaikan tanggal atau batalkan cuti sebelumnya terlebih dahulu.`
          };
        }
      }

      return { hasConflict: false };
    } catch (error) {
      console.error("[leaveService.checkLeaveConflict] Error checking conflicts:", error);
      return { hasConflict: false };
    }
  },

  /**
   * Create a new employee leave
   */
  async createLeave(
    payload: {
      employeeId: string;
      employeeName: string;
      employeeType: EmployeeType;
      leaveType: LeaveType;
      startDate: string;
      endDate: string;
      reason: string;
      attachmentUrl?: string;
    },
    user: { uid: string; name?: string; displayName?: string }
  ): Promise<EmployeeLeave> {
    // 1. Validation
    if (!payload.employeeId || !payload.employeeName) {
      throw new Error("Pegawai wajib dipilih.");
    }
    if (!payload.leaveType) {
      throw new Error("Jenis cuti wajib dipilih.");
    }
    if (!payload.startDate || !payload.endDate) {
      throw new Error("Tanggal mulai dan tanggal selesai wajib diisi.");
    }
    if (payload.endDate < payload.startDate) {
      throw new Error("Tanggal selesai tidak boleh lebih awal dari tanggal mulai.");
    }
    if (!payload.reason || !payload.reason.trim()) {
      throw new Error("Alasan/keterangan cuti wajib diisi.");
    }

    // 2. Conflict Check
    const conflict = await this.checkLeaveConflict(payload.employeeId, payload.startDate, payload.endDate);
    if (conflict.hasConflict) {
      throw new Error(conflict.message || "Terdapat konflik cuti aktif yang tumpang tindih untuk pegawai ini.");
    }

    const colRef = collection(db, LEAVES_COLLECTION);
    const newDocRef = doc(colRef);
    const id = newDocRef.id;

    const performedByName = user.displayName || user.name || "Administrator";
    const nowIso = new Date().toISOString();

    const initialHistory: LeaveHistoryEntry = {
      action: "CREATED",
      performedBy: user.uid,
      performedByName,
      timestamp: nowIso,
      details: `Pencatatan cuti baru (${payload.leaveType}) untuk periode ${payload.startDate} s/d ${payload.endDate}.`
    };

    const newLeave: Omit<EmployeeLeave, "id"> = {
      employeeId: payload.employeeId,
      employeeName: payload.employeeName,
      employeeType: payload.employeeType,
      leaveType: payload.leaveType,
      startDate: payload.startDate,
      endDate: payload.endDate,
      reason: payload.reason.trim(),
      attachmentUrl: payload.attachmentUrl?.trim() || "",
      status: "ACTIVE",
      createdBy: user.uid,
      createdByName: performedByName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      history: [initialHistory]
    };

    try {
      await setDoc(newDocRef, newLeave);
      return {
        id,
        ...newLeave,
        createdAt: nowIso,
        updatedAt: nowIso
      } as EmployeeLeave;
    } catch (error) {
      return handleFirestoreError(error, OperationType.CREATE, `${LEAVES_COLLECTION}/${id}`);
    }
  },

  /**
   * Update an existing leave record
   */
  async updateLeave(
    id: string,
    payload: {
      employeeType?: EmployeeType;
      leaveType?: LeaveType;
      startDate?: string;
      endDate?: string;
      reason?: string;
      attachmentUrl?: string;
    },
    user: { uid: string; name?: string; displayName?: string }
  ): Promise<void> {
    const docRef = doc(db, LEAVES_COLLECTION, id);
    const snap = await getDoc(docRef);

    if (!snap.exists()) {
      throw new Error("Data cuti tidak ditemukan.");
    }

    const existing = snap.data() as EmployeeLeave;
    if (existing.status === "CANCELLED") {
      throw new Error("Cuti yang sudah dibatalkan tidak dapat diubah.");
    }

    const newStartDate = payload.startDate || existing.startDate;
    const newEndDate = payload.endDate || existing.endDate;

    if (newEndDate < newStartDate) {
      throw new Error("Tanggal selesai tidak boleh lebih awal dari tanggal mulai.");
    }

    // Check conflict if dates changed
    if (newStartDate !== existing.startDate || newEndDate !== existing.endDate) {
      const conflict = await this.checkLeaveConflict(existing.employeeId, newStartDate, newEndDate, id);
      if (conflict.hasConflict) {
        throw new Error(conflict.message || "Perubahan tanggal bertabrakan dengan cuti aktif lain.");
      }
    }

    const performedByName = user.displayName || user.name || "Administrator";
    const nowIso = new Date().toISOString();

    const historyEntry: LeaveHistoryEntry = {
      action: "UPDATED",
      performedBy: user.uid,
      performedByName,
      timestamp: nowIso,
      details: "Perubahan data cuti oleh pengelola.",
      previousData: {
        startDate: existing.startDate,
        endDate: existing.endDate,
        leaveType: existing.leaveType,
        reason: existing.reason,
        status: existing.status
      }
    };

    const currentHistory = Array.isArray(existing.history) ? existing.history : [];
    const updatedHistory = [...currentHistory, historyEntry];

    const updatePayload: any = {
      updatedAt: serverTimestamp(),
      history: updatedHistory
    };

    if (payload.employeeType) updatePayload.employeeType = payload.employeeType;
    if (payload.leaveType) updatePayload.leaveType = payload.leaveType;
    if (payload.startDate) updatePayload.startDate = payload.startDate;
    if (payload.endDate) updatePayload.endDate = payload.endDate;
    if (payload.reason !== undefined) updatePayload.reason = payload.reason.trim();
    if (payload.attachmentUrl !== undefined) updatePayload.attachmentUrl = payload.attachmentUrl.trim();

    try {
      await updateDoc(docRef, updatePayload);
    } catch (error) {
      return handleFirestoreError(error, OperationType.UPDATE, `${LEAVES_COLLECTION}/${id}`);
    }
  },

  /**
   * Cancel a leave record (Zero permanent deletion, soft cancellation with reason)
   */
  async cancelLeave(
    id: string,
    reason: string,
    user: { uid: string; name?: string; displayName?: string }
  ): Promise<void> {
    if (!reason || !reason.trim()) {
      throw new Error("Alasan pembatalan cuti wajib diisi.");
    }

    const docRef = doc(db, LEAVES_COLLECTION, id);
    const snap = await getDoc(docRef);

    if (!snap.exists()) {
      throw new Error("Data cuti tidak ditemukan.");
    }

    const existing = snap.data() as EmployeeLeave;
    if (existing.status === "CANCELLED") {
      throw new Error("Cuti ini sudah dalam status dibatalkan.");
    }

    const performedByName = user.displayName || user.name || "Administrator";
    const nowIso = new Date().toISOString();

    const historyEntry: LeaveHistoryEntry = {
      action: "CANCELLED",
      performedBy: user.uid,
      performedByName,
      timestamp: nowIso,
      details: `Cuti dibatalkan dengan alasan: ${reason.trim()}`,
      previousData: {
        startDate: existing.startDate,
        endDate: existing.endDate,
        leaveType: existing.leaveType,
        reason: existing.reason,
        status: existing.status
      }
    };

    const currentHistory = Array.isArray(existing.history) ? existing.history : [];
    const updatedHistory = [...currentHistory, historyEntry];

    try {
      await updateDoc(docRef, {
        status: "CANCELLED",
        cancelledBy: user.uid,
        cancelledByName: performedByName,
        cancelledAt: serverTimestamp(),
        cancellationReason: reason.trim(),
        updatedAt: serverTimestamp(),
        history: updatedHistory
      });
    } catch (error) {
      return handleFirestoreError(error, OperationType.UPDATE, `${LEAVES_COLLECTION}/${id}`);
    }
  },

  /**
   * Get single leave document by ID
   */
  async getLeaveById(id: string): Promise<EmployeeLeave | null> {
    try {
      const docRef = doc(db, LEAVES_COLLECTION, id);
      const snap = await getDoc(docRef);
      if (!snap.exists()) return null;
      return { id: snap.id, ...snap.data() } as EmployeeLeave;
    } catch (error) {
      return handleFirestoreError(error, OperationType.GET, `${LEAVES_COLLECTION}/${id}`);
    }
  }
};
