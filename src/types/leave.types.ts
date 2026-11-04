import { Timestamp } from "firebase/firestore";

export type EmployeeType = "GURU" | "STAFF";

export type LeaveType = 
  | "TAHUNAN"
  | "SAKIT"
  | "IZIN"
  | "MELAHIRKAN"
  | "PENTING"
  | "LAINNYA";

export type LeaveStatus = "ACTIVE" | "COMPLETED" | "CANCELLED";

export interface LeaveHistoryEntry {
  action: "CREATED" | "UPDATED" | "CANCELLED";
  performedBy: string; // User UID
  performedByName: string;
  timestamp: string | Timestamp | any;
  details?: string;
  notes?: string;
  previousData?: {
    startDate?: string;
    endDate?: string;
    leaveType?: LeaveType;
    reason?: string;
    status?: LeaveStatus;
    employeeName?: string;
  };
}

export interface EmployeeLeave {
  id: string; // Document ID Firestore

  employeeId: string; // teacherId from teachers collection or user/staff ID
  employeeName: string;
  employeeType: EmployeeType;

  leaveType: LeaveType;

  startDate: string; // YYYY-MM-DD (WIB) - INKLUSIF
  endDate: string; // YYYY-MM-DD (WIB) - INKLUSIF

  reason: string;
  attachmentUrl?: string;

  status: LeaveStatus;

  createdBy: string;
  createdByName: string;

  createdAt: string | Timestamp | any;
  updatedAt: string | Timestamp | any;

  cancelledBy?: string;
  cancelledByName?: string;
  cancelledAt?: string | Timestamp | any;
  cancellationReason?: string;

  history?: LeaveHistoryEntry[];
}

export interface LeaveConflictInfo {
  hasConflict: boolean;
  conflictingLeave?: EmployeeLeave;
  message?: string;
}
