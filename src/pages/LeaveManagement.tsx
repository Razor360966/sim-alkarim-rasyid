import React, { useState, useEffect, useMemo } from "react";
import { 
  CalendarOff, 
  Plus, 
  Search, 
  Filter, 
  Calendar, 
  User, 
  AlertCircle, 
  CheckCircle2, 
  XCircle, 
  Clock, 
  Eye, 
  Edit3, 
  Trash2, 
  FileText, 
  ExternalLink, 
  ShieldAlert,
  Loader2,
  RefreshCw,
  Info,
  CalendarDays
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { leaveService } from "../services/leave.service";
import { teacherService } from "../services/teacherService";
import { 
  EmployeeLeave, 
  EmployeeType, 
  LeaveType, 
  LeaveStatus, 
  LeaveConflictInfo 
} from "../types/leave.types";
import { Teacher } from "../types";
import { isRealGuru } from "../utils/teacherFilterHelper";

const LEAVE_TYPE_LABELS: Record<LeaveType, string> = {
  TAHUNAN: "Cuti Tahunan",
  SAKIT: "Cuti Sakit",
  IZIN: "Cuti Izin",
  MELAHIRKAN: "Cuti Melahirkan",
  PENTING: "Cuti Alasan Penting",
  LAINNYA: "Cuti Lainnya"
};

const LEAVE_TYPE_COLORS: Record<LeaveType, { bg: string; text: string; border: string }> = {
  TAHUNAN: { bg: "bg-blue-50 text-blue-700", text: "text-blue-700", border: "border-blue-200" },
  SAKIT: { bg: "bg-amber-50 text-amber-700", text: "text-amber-700", border: "border-amber-200" },
  IZIN: { bg: "bg-purple-50 text-purple-700", text: "text-purple-700", border: "border-purple-200" },
  MELAHIRKAN: { bg: "bg-pink-50 text-pink-700", text: "text-pink-700", border: "border-pink-200" },
  PENTING: { bg: "bg-orange-50 text-orange-700", text: "text-orange-700", border: "border-orange-200" },
  LAINNYA: { bg: "bg-slate-100 text-slate-700", text: "text-slate-700", border: "border-slate-300" }
};

export default function LeaveManagement() {
  const { user } = useAuth();
  const { toast } = useToast();

  // Role validation: Strictly Admin, Operator, and Wakakur
  const isAuthorized = useMemo(() => {
    if (!user) return false;
    const roles = (user.roles || [user.role || ""]).map(r => (r || "").toLowerCase().trim());
    return roles.some(r => 
      r === "admin" || 
      r === "superadmin" || 
      r === "operator" || 
      r.includes("wakakur") || 
      r.includes("kurikulum")
    );
  }, [user]);

  // Data state
  const [leaves, setLeaves] = useState<EmployeeLeave[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [filterEmployeeType, setFilterEmployeeType] = useState<string>("ALL");
  const [filterLeaveType, setFilterLeaveType] = useState<string>("ALL");
  const [filterStatus, setFilterStatus] = useState<string>("ALL");
  const [filterStartDate, setFilterStartDate] = useState<string>("");
  const [filterEndDate, setFilterEndDate] = useState<string>("");

  // Modals
  const [isFormModalOpen, setIsFormModalOpen] = useState<boolean>(false);
  const [editingLeave, setEditingLeave] = useState<EmployeeLeave | null>(null);

  const [isDetailModalOpen, setIsDetailModalOpen] = useState<boolean>(false);
  const [selectedLeave, setSelectedLeave] = useState<EmployeeLeave | null>(null);

  const [isCancelModalOpen, setIsCancelModalOpen] = useState<boolean>(false);
  const [leaveToCancel, setLeaveToCancel] = useState<EmployeeLeave | null>(null);
  const [cancellationReason, setCancellationReason] = useState<string>("");
  const [isSubmittingCancel, setIsSubmittingCancel] = useState<boolean>(false);

  // Load initial data
  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);

    try {
      const [leavesData, teachersData] = await Promise.all([
        leaveService.getLeaves(),
        teacherService.getTeachers()
      ]);
      setLeaves(leavesData);
      setTeachers(teachersData);
    } catch (err: any) {
      console.error("Error loading leave data:", err);
      toast("Gagal memuat data cuti: " + (err.message || "Terjadi kesalahan"), "error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (isAuthorized) {
      loadData();
    }
  }, [isAuthorized]);

  // Calculate stats
  const stats = useMemo(() => {
    const total = leaves.length;
    const active = leaves.filter(l => l.status === "ACTIVE").length;
    const completed = leaves.filter(l => l.status === "COMPLETED").length;
    const cancelled = leaves.filter(l => l.status === "CANCELLED").length;
    return { total, active, completed, cancelled };
  }, [leaves]);

  // Filtered leaves
  const filteredLeaves = useMemo(() => {
    return leaves.filter(item => {
      // Search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = (item.employeeName || "").toLowerCase().includes(q);
        const matchReason = (item.reason || "").toLowerCase().includes(q);
        if (!matchName && !matchReason) return false;
      }

      // Employee Type
      if (filterEmployeeType !== "ALL" && item.employeeType !== filterEmployeeType) {
        return false;
      }

      // Leave Type
      if (filterLeaveType !== "ALL" && item.leaveType !== filterLeaveType) {
        return false;
      }

      // Status
      if (filterStatus !== "ALL" && item.status !== filterStatus) {
        return false;
      }

      // Date Range
      if (filterStartDate && item.endDate < filterStartDate) {
        return false;
      }
      if (filterEndDate && item.startDate > filterEndDate) {
        return false;
      }

      return true;
    });
  }, [leaves, searchQuery, filterEmployeeType, filterLeaveType, filterStatus, filterStartDate, filterEndDate]);

  // Handle Cancel Leave
  const handleConfirmCancel = async () => {
    if (!leaveToCancel) return;
    if (!cancellationReason.trim()) {
      toast("Alasan pembatalan cuti wajib diisi", "error");
      return;
    }

    setIsSubmittingCancel(true);
    try {
      await leaveService.cancelLeave(
        leaveToCancel.id,
        cancellationReason.trim(),
        user ? { uid: user.uid, name: user.name || user.email } : undefined
      );
      toast("Cuti berhasil dibatalkan. Perhitungan absensi mengajar guru otomatis kembali ke jadwal normal.", "success");
      setIsCancelModalOpen(false);
      setLeaveToCancel(null);
      setCancellationReason("");
      loadData(true);
    } catch (err: any) {
      console.error("Error cancelling leave:", err);
      toast("Gagal membatalkan cuti: " + (err.message || "Terjadi kesalahan"), "error");
    } finally {
      setIsSubmittingCancel(false);
    }
  };

  // If not authorized
  if (!isAuthorized) {
    return (
      <div className="p-8 max-w-4xl mx-auto">
        <div className="bg-red-50 border border-red-200 rounded-xl p-6 text-center">
          <ShieldAlert className="w-12 h-12 text-red-600 mx-auto mb-3" />
          <h2 className="text-xl font-bold text-red-900 mb-2">Akses Terbatas</h2>
          <p className="text-red-700 text-sm max-w-md mx-auto mb-4">
            Halaman Manajemen Cuti hanya dapat diakses dan dikelola oleh Administrator dan Waka Kurikulum (Wakakur). Guru dan Staff hanya berstatus sebagai penerima pencatatan cuti.
          </p>
          <div className="text-xs text-red-500 font-mono">
            Role terdeteksi: {user?.roles?.join(", ") || user?.role || "Tidak terdefinisi"}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-emerald-100 text-emerald-800 rounded-xl">
              <CalendarOff className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Manajemen Cuti Guru & Staff</h1>
              <p className="text-sm text-slate-500 mt-0.5">
                Pengelolaan cuti resmi pegawai terintegrasi otomatis dengan sistem absensi mengajar SIMAK
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => loadData(true)}
            disabled={refreshing || loading}
            className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors border border-slate-200"
            title="Refresh Data"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin text-emerald-600" : ""}`} />
          </button>
          <button
            onClick={() => {
              setEditingLeave(null);
              setIsFormModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-medium text-sm shadow-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Catat Cuti Baru</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">Total Cuti</p>
            <p className="text-2xl font-bold text-slate-800 mt-1">{stats.total}</p>
          </div>
          <div className="p-3 bg-slate-50 text-slate-600 rounded-lg">
            <CalendarDays className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-emerald-200 bg-emerald-50/20 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-emerald-700 uppercase tracking-wider">Cuti Aktif</p>
            <p className="text-2xl font-bold text-emerald-700 mt-1">{stats.active}</p>
          </div>
          <div className="p-3 bg-emerald-100 text-emerald-700 rounded-lg">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-blue-200 bg-blue-50/20 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-blue-700 uppercase tracking-wider">Cuti Selesai</p>
            <p className="text-2xl font-bold text-blue-700 mt-1">{stats.completed}</p>
          </div>
          <div className="p-3 bg-blue-100 text-blue-700 rounded-lg">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-rose-200 bg-rose-50/20 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-rose-700 uppercase tracking-wider">Dibatalkan</p>
            <p className="text-2xl font-bold text-rose-700 mt-1">{stats.cancelled}</p>
          </div>
          <div className="p-3 bg-rose-100 text-rose-700 rounded-lg">
            <XCircle className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Info Notice Banner */}
      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-sm text-emerald-800 flex items-start gap-3">
        <Info className="w-5 h-5 text-emerald-600 mt-0.5 shrink-0" />
        <div className="space-y-1">
          <p className="font-semibold text-emerald-900">Ketentuan Integrasi Absensi Mengajar</p>
          <p className="text-emerald-700 leading-relaxed text-xs sm:text-sm">
            Setiap cuti Guru berstatus <strong>Aktif</strong> otomatis memproses ketidakhadiran pada jadwal mengajar tanpa membuat record QR fiktif. Jika ada guru pengganti, JP akan dihitung sebagai <em>Digantikan</em> bagi guru asli dan <em>Menggantikan</em> bagi guru pengganti.
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* Search */}
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Cari nama pegawai atau alasan..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* Employee Type Filter */}
          <div>
            <select
              value={filterEmployeeType}
              onChange={e => setFilterEmployeeType(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="ALL">Semua Tipe Pegawai</option>
              <option value="GURU">Guru</option>
              <option value="STAFF">Staff / Tenaga Kependidikan</option>
            </select>
          </div>

          {/* Leave Type Filter */}
          <div>
            <select
              value={filterLeaveType}
              onChange={e => setFilterLeaveType(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="ALL">Semua Jenis Cuti</option>
              <option value="TAHUNAN">Cuti Tahunan</option>
              <option value="SAKIT">Cuti Sakit</option>
              <option value="IZIN">Cuti Izin</option>
              <option value="MELAHIRKAN">Cuti Melahirkan</option>
              <option value="PENTING">Cuti Alasan Penting</option>
              <option value="LAINNYA">Cuti Lainnya</option>
            </select>
          </div>

          {/* Status Filter */}
          <div>
            <select
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="ALL">Semua Status</option>
              <option value="ACTIVE">Aktif</option>
              <option value="COMPLETED">Selesai</option>
              <option value="CANCELLED">Dibatalkan</option>
            </select>
          </div>
        </div>

        {/* Date Range Sub-row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-500 font-medium">Periode Cuti:</span>
            <input
              type="date"
              value={filterStartDate}
              onChange={e => setFilterStartDate(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-200 rounded-md text-xs focus:ring-1 focus:ring-emerald-500"
            />
            <span className="text-slate-400">s/d</span>
            <input
              type="date"
              value={filterEndDate}
              onChange={e => setFilterEndDate(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-200 rounded-md text-xs focus:ring-1 focus:ring-emerald-500"
            />
          </div>

          {(searchQuery || filterEmployeeType !== "ALL" || filterLeaveType !== "ALL" || filterStatus !== "ALL" || filterStartDate || filterEndDate) && (
            <button
              onClick={() => {
                setSearchQuery("");
                setFilterEmployeeType("ALL");
                setFilterLeaveType("ALL");
                setFilterStatus("ALL");
                setFilterStartDate("");
                setFilterEndDate("");
              }}
              className="text-xs text-rose-600 hover:text-rose-800 font-medium underline"
            >
              Reset Semua Filter
            </button>
          )}
        </div>
      </div>

      {/* Table Data */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-500">
            <Loader2 className="w-8 h-8 animate-spin mx-auto mb-3 text-emerald-600" />
            <p className="text-sm">Memuat data cuti pegawai...</p>
          </div>
        ) : filteredLeaves.length === 0 ? (
          <div className="p-12 text-center text-slate-500">
            <CalendarOff className="w-10 h-10 mx-auto mb-3 text-slate-300" />
            <p className="font-medium text-slate-700">Tidak ada data cuti yang ditemukan</p>
            <p className="text-xs text-slate-400 mt-1">
              {leaves.length === 0 
                ? "Belum ada pencatatan cuti di sistem. Klik tombol 'Catat Cuti Baru' untuk menambahkan." 
                : "Tidak ada data yang sesuai dengan kriteria filter."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase text-[11px] tracking-wider">
                <tr>
                  <th className="py-3 px-4 w-12 text-center">No</th>
                  <th className="py-3 px-4">Pegawai</th>
                  <th className="py-3 px-4">Tipe</th>
                  <th className="py-3 px-4">Jenis Cuti</th>
                  <th className="py-3 px-4">Periode</th>
                  <th className="py-3 px-4">Durasi</th>
                  <th className="py-3 px-4">Alasan</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Dicatat Oleh</th>
                  <th className="py-3 px-4 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLeaves.map((item, idx) => {
                  const typeColor = LEAVE_TYPE_COLORS[item.leaveType] || LEAVE_TYPE_COLORS.LAINNYA;
                  
                  // Compute duration in days
                  let durationDays = 1;
                  try {
                    const d1 = new Date(item.startDate + "T00:00:00Z");
                    const d2 = new Date(item.endDate + "T00:00:00Z");
                    durationDays = Math.max(1, Math.round((d2.getTime() - d1.getTime()) / (1000 * 3600 * 24)) + 1);
                  } catch (e) {}

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 text-center text-slate-400 font-mono text-xs">
                        {idx + 1}
                      </td>

                      <td className="py-3 px-4 font-medium text-slate-900">
                        {item.employeeName}
                      </td>

                      <td className="py-3 px-4">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium ${
                          item.employeeType === "GURU" 
                            ? "bg-indigo-50 text-indigo-700 border border-indigo-200" 
                            : "bg-slate-100 text-slate-700 border border-slate-200"
                        }`}>
                          {item.employeeType === "GURU" ? "Guru" : "Staff"}
                        </span>
                      </td>

                      <td className="py-3 px-4">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border ${typeColor.bg} ${typeColor.border}`}>
                          {LEAVE_TYPE_LABELS[item.leaveType] || item.leaveType}
                        </span>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap text-xs text-slate-600">
                        <div className="font-medium text-slate-800">{item.startDate}</div>
                        <div className="text-slate-400">s/d {item.endDate}</div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap text-xs text-slate-600 font-medium">
                        {durationDays} hari
                      </td>

                      <td className="py-3 px-4 max-w-[200px] truncate text-slate-600" title={item.reason}>
                        {item.reason}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        {item.status === "ACTIVE" && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-100 text-emerald-800">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse"></span>
                            Aktif
                          </span>
                        )}
                        {item.status === "COMPLETED" && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600">
                            Selesai
                          </span>
                        )}
                        {item.status === "CANCELLED" && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-100 text-rose-700">
                            Dibatalkan
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap text-xs text-slate-500">
                        <div>{item.createdByName || "Admin"}</div>
                        <div className="text-[10px] text-slate-400">
                          {item.createdAt ? new Date(item.createdAt).toLocaleDateString("id-ID") : "-"}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          {/* Detail Button */}
                          <button
                            onClick={() => {
                              setSelectedLeave(item);
                              setIsDetailModalOpen(true);
                            }}
                            className="p-1.5 text-slate-500 hover:text-emerald-600 hover:bg-slate-100 rounded transition-colors"
                            title="Lihat Detail & Riwayat Audit"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {/* Edit Button (only if not cancelled) */}
                          {item.status !== "CANCELLED" && (
                            <button
                              onClick={() => {
                                setEditingLeave(item);
                                setIsFormModalOpen(true);
                              }}
                              className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-slate-100 rounded transition-colors"
                              title="Edit Data Cuti"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                          )}

                          {/* Cancel Button (only if not cancelled) */}
                          {item.status !== "CANCELLED" && (
                            <button
                              onClick={() => {
                                setLeaveToCancel(item);
                                setCancellationReason("");
                                setIsCancelModalOpen(true);
                              }}
                              className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-slate-100 rounded transition-colors"
                              title="Batalkan Cuti"
                            >
                              <XCircle className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL 1: Form Create / Edit Leave */}
      {isFormModalOpen && (
        <LeaveFormModal
          isOpen={isFormModalOpen}
          onClose={() => {
            setIsFormModalOpen(false);
            setEditingLeave(null);
          }}
          onSuccess={() => {
            setIsFormModalOpen(false);
            setEditingLeave(null);
            loadData(true);
          }}
          editingLeave={editingLeave}
          teachers={teachers}
          currentUser={user ? { uid: user.uid, name: user.name || user.email } : undefined}
        />
      )}

      {/* MODAL 2: Detail & Audit Trail */}
      {isDetailModalOpen && selectedLeave && (
        <LeaveDetailModal
          isOpen={isDetailModalOpen}
          onClose={() => {
            setIsDetailModalOpen(false);
            setSelectedLeave(null);
          }}
          leave={selectedLeave}
        />
      )}

      {/* MODAL 3: Cancel Leave Confirmation */}
      {isCancelModalOpen && leaveToCancel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-md w-full overflow-hidden p-6 space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="p-2 bg-rose-100 rounded-full">
                <AlertCircle className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-slate-900">Batalkan Cuti Pegawai</h3>
            </div>

            <p className="text-sm text-slate-600">
              Apakah Anda yakin ingin membatalkan cuti untuk <strong>{leaveToCancel.employeeName}</strong> periode <strong>{leaveToCancel.startDate} s/d {leaveToCancel.endDate}</strong>?
            </p>

            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
              <strong>Ketentuan:</strong> Data cuti tidak akan dihapus fisik dari sistem, melainkan ditandai sebagai <em>CANCELLED</em> untuk menjaga riwayat audit. Perhitungan jadwal absensi mengajar guru akan otomatis dikembalikan ke normal.
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">
                Alasan Pembatalan <span className="text-rose-500">*</span>
              </label>
              <textarea
                rows={3}
                placeholder="Tuliskan alasan pembatalan cuti (misal: guru bersangkutan kembali bertugas lebih awal, jadwal ditunda)..."
                value={cancellationReason}
                onChange={e => setCancellationReason(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-rose-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setIsCancelModalOpen(false);
                  setLeaveToCancel(null);
                  setCancellationReason("");
                }}
                disabled={isSubmittingCancel}
                className="px-4 py-2 border border-slate-200 text-slate-600 hover:bg-slate-50 rounded-lg text-sm font-medium"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmCancel}
                disabled={isSubmittingCancel || !cancellationReason.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-sm font-medium disabled:opacity-50 transition-colors"
              >
                {isSubmittingCancel ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Memproses...</span>
                  </>
                ) : (
                  <span>Konfirmasi Pembatalan</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// -------------------------------------------------------------
// Component: LeaveFormModal
// -------------------------------------------------------------
interface LeaveFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  editingLeave: EmployeeLeave | null;
  teachers: Teacher[];
  currentUser?: { uid: string; name: string };
}

function LeaveFormModal({
  isOpen,
  onClose,
  onSuccess,
  editingLeave,
  teachers,
  currentUser
}: LeaveFormModalProps) {
  const { toast } = useToast();

  const [employeeId, setEmployeeId] = useState<string>(editingLeave?.employeeId || "");
  const [employeeType, setEmployeeType] = useState<EmployeeType>(editingLeave?.employeeType || "GURU");
  const [leaveType, setLeaveType] = useState<LeaveType>(editingLeave?.leaveType || "TAHUNAN");
  const [startDate, setStartDate] = useState<string>(editingLeave?.startDate || new Date().toISOString().split("T")[0]);
  const [endDate, setEndDate] = useState<string>(editingLeave?.endDate || new Date().toISOString().split("T")[0]);
  const [reason, setReason] = useState<string>(editingLeave?.reason || "");
  const [attachmentUrl, setAttachmentUrl] = useState<string>(editingLeave?.attachmentUrl || "");

  const [conflict, setConflict] = useState<LeaveConflictInfo | null>(null);
  const [checkingConflict, setCheckingConflict] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);

  // Auto-detect employeeType when teacher changes
  const handleSelectEmployee = (id: string) => {
    setEmployeeId(id);
    const selected = teachers.find(t => (t.id || t.teacherId) === id);
    if (selected) {
      const isGuru = isRealGuru(selected);
      setEmployeeType(isGuru ? "GURU" : "STAFF");
    }
  };

  // Conflict detection effect
  useEffect(() => {
    let active = true;
    const check = async () => {
      if (!employeeId || !startDate || !endDate) {
        setConflict(null);
        return;
      }
      if (startDate > endDate) {
        setConflict(null);
        return;
      }

      setCheckingConflict(true);
      try {
        const result = await leaveService.checkLeaveConflict(
          employeeId,
          startDate,
          endDate,
          editingLeave?.id
        );
        if (active) {
          setConflict(result);
        }
      } catch (e) {
        console.warn("Failed checking leave conflict:", e);
      } finally {
        if (active) setCheckingConflict(false);
      }
    };

    check();
    return () => {
      active = false;
    };
  }, [employeeId, startDate, endDate, editingLeave?.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!employeeId) {
      toast("Pilih pegawai terlebih dahulu", "error");
      return;
    }
    if (!startDate || !endDate) {
      toast("Tanggal mulai dan tanggal selesai wajib diisi", "error");
      return;
    }
    if (startDate > endDate) {
      toast("Tanggal mulai tidak boleh melebihi tanggal selesai", "error");
      return;
    }
    if (!reason.trim()) {
      toast("Alasan atau keterangan cuti wajib diisi", "error");
      return;
    }
    if (conflict && conflict.hasConflict) {
      toast("Pegawai ini sudah memiliki cuti aktif pada rentang tanggal tersebut!", "error");
      return;
    }

    const selectedTeacher = teachers.find(t => (t.id || t.teacherId) === employeeId);
    const employeeName = selectedTeacher?.name || editingLeave?.employeeName || "Pegawai";

    setSaving(true);
    try {
      if (editingLeave) {
        await leaveService.updateLeave(
          editingLeave.id,
          {
            employeeType,
            leaveType,
            startDate,
            endDate,
            reason: reason.trim(),
            attachmentUrl: attachmentUrl.trim() || undefined
          },
          currentUser
        );
        toast("Data cuti berhasil diperbarui", "success");
      } else {
        await leaveService.createLeave(
          {
            employeeId,
            employeeName,
            employeeType,
            leaveType,
            startDate,
            endDate,
            reason: reason.trim(),
            attachmentUrl: attachmentUrl.trim() || undefined
          },
          currentUser
        );
        toast("Pencatatan cuti baru berhasil disimpan", "success");
      }
      onSuccess();
    } catch (err: any) {
      console.error("Error saving leave:", err);
      toast("Gagal menyimpan cuti: " + (err.message || "Terjadi kesalahan"), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in overflow-y-auto">
      <div className="bg-white rounded-xl shadow-2xl border border-slate-200 max-w-xl w-full my-8 overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-emerald-100 text-emerald-800 rounded-lg">
              <CalendarOff className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900">
                {editingLeave ? "Edit Data Cuti" : "Catat Cuti Baru"}
              </h3>
              <p className="text-xs text-slate-500">
                {editingLeave ? "Perbarui informasi cuti resmi" : "Catat cuti resmi Guru atau Staff"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
          >
            <XCircle className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Employee Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Pilih Pegawai (Guru / Staff) <span className="text-rose-500">*</span>
            </label>
            <select
              value={employeeId}
              onChange={e => handleSelectEmployee(e.target.value)}
              disabled={!!editingLeave}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-100"
              required
            >
              <option value="">-- Pilih Guru atau Staff --</option>
              {teachers.map(t => {
                const isGuru = isRealGuru(t);
                const id = t.id || t.teacherId || "";
                return (
                  <option key={id} value={id}>
                    {t.name} ({isGuru ? "Guru" : "Staff / PTK"})
                  </option>
                );
              })}
            </select>
          </div>

          {/* Row: Employee Type & Leave Type */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tipe Pegawai
              </label>
              <select
                value={employeeType}
                onChange={e => setEmployeeType(e.target.value as EmployeeType)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="GURU">Guru (Tenaga Pendidik)</option>
                <option value="STAFF">Staff (Tenaga Kependidikan)</option>
              </select>
              <p className="text-[10px] text-slate-400 mt-1">
                {employeeType === "GURU"
                  ? "Cuti guru akan otomatis diintegrasikan dengan jadwal absensi mengajar."
                  : "Cuti staff dicatat untuk dokumentasi kepegawaian."}
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Jenis Cuti <span className="text-rose-500">*</span>
              </label>
              <select
                value={leaveType}
                onChange={e => setLeaveType(e.target.value as LeaveType)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              >
                <option value="TAHUNAN">Cuti Tahunan</option>
                <option value="SAKIT">Cuti Sakit</option>
                <option value="IZIN">Cuti Izin</option>
                <option value="MELAHIRKAN">Cuti Melahirkan</option>
                <option value="PENTING">Cuti Alasan Penting</option>
                <option value="LAINNYA">Cuti Lainnya</option>
              </select>
            </div>
          </div>

          {/* Row: Date Pickers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tanggal Mulai (Inklusif) <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tanggal Selesai (Inklusif) <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              />
            </div>
          </div>

          {/* Conflict Warning Indicator */}
          {checkingConflict && (
            <div className="flex items-center gap-2 text-xs text-slate-500 py-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Memeriksa tumpang-tindih tanggal cuti...</span>
            </div>
          )}

          {conflict && conflict.hasConflict && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 space-y-1">
              <div className="flex items-center gap-2 font-bold text-rose-900">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>Terdeteksi Tumpang-Tindih Jadwal Cuti!</span>
              </div>
              <p>
                Pegawai ini telah memiliki cuti aktif: <strong>{conflict.conflictingLeave?.startDate} s/d {conflict.conflictingLeave?.endDate}</strong> ({conflict.conflictingLeave?.leaveType}). Mohon sesuaikan tanggal agar tidak bertabrakan.
              </p>
            </div>
          )}

          {/* Reason Field */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Alasan / Keterangan Cuti <span className="text-rose-500">*</span>
            </label>
            <textarea
              rows={3}
              placeholder="Contoh: Mengikuti acara keluarga di luar kota / rawat inap di rumah sakit..."
              value={reason}
              onChange={e => setReason(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              required
            />
          </div>

          {/* Attachment URL Field */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Tautan Surat / Dokumen Pendukung (Opsional)
            </label>
            <input
              type="url"
              placeholder="https://drive.google.com/... atau tautan surat keterangan sakit"
              value={attachmentUrl}
              onChange={e => setAttachmentUrl(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* Form Actions */}
          <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 border border-slate-200 text-slate-600 hover:bg-slate-50 rounded-lg text-sm font-medium"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving || (conflict?.hasConflict ?? false)}
              className="inline-flex items-center gap-2 px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-medium disabled:opacity-50 transition-colors shadow-sm"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Menyimpan...</span>
                </>
              ) : (
                <span>{editingLeave ? "Simpan Perubahan" : "Simpan Cuti"}</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// -------------------------------------------------------------
// Component: LeaveDetailModal
// -------------------------------------------------------------
interface LeaveDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  leave: EmployeeLeave;
}

function LeaveDetailModal({ isOpen, onClose, leave }: LeaveDetailModalProps) {
  const typeColor = LEAVE_TYPE_COLORS[leave.leaveType] || LEAVE_TYPE_COLORS.LAINNYA;

  let durationDays = 1;
  try {
    const d1 = new Date(leave.startDate + "T00:00:00Z");
    const d2 = new Date(leave.endDate + "T00:00:00Z");
    durationDays = Math.max(1, Math.round((d2.getTime() - d1.getTime()) / (1000 * 3600 * 24)) + 1);
  } catch (e) {}

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in overflow-y-auto">
      <div className="bg-white rounded-xl shadow-2xl border border-slate-200 max-w-xl w-full my-8 overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-emerald-100 text-emerald-800 rounded-lg">
              <CalendarOff className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900">Detail & Riwayat Cuti</h3>
              <p className="text-xs text-slate-500">ID Dokumen: {leave.id}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
          >
            <XCircle className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-5">
          {/* Status Banner */}
          <div className="flex items-center justify-between p-3 rounded-lg border bg-slate-50">
            <div>
              <p className="text-xs text-slate-500">Status Saat Ini</p>
              <div className="flex items-center gap-2 mt-0.5">
                {leave.status === "ACTIVE" && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                    <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse"></span>
                    Aktif
                  </span>
                )}
                {leave.status === "COMPLETED" && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-200 text-slate-700">
                    Selesai
                  </span>
                )}
                {leave.status === "CANCELLED" && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-700">
                    Dibatalkan
                  </span>
                )}
              </div>
            </div>

            <div className="text-right">
              <p className="text-xs text-slate-500">Durasi Kalender</p>
              <p className="text-base font-bold text-slate-800">{durationDays} Hari</p>
            </div>
          </div>

          {/* Cancellation Info if cancelled */}
          {leave.status === "CANCELLED" && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 space-y-1">
              <p className="font-bold text-rose-900">Informasi Pembatalan Cuti:</p>
              <p>Dibatalkan oleh: <strong>{leave.cancelledByName || "Admin"}</strong></p>
              {leave.cancelledAt && <p>Waktu pembatalan: {new Date(leave.cancelledAt).toLocaleString("id-ID")}</p>}
              <p>Alasan pembatalan: <em>{leave.cancellationReason || "Tidak dicantumkan"}</em></p>
            </div>
          )}

          {/* Metadata Grid */}
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 bg-slate-50 rounded-lg border border-slate-100">
              <p className="text-slate-400">Nama Pegawai</p>
              <p className="font-semibold text-slate-800 text-sm mt-0.5">{leave.employeeName}</p>
              <p className="text-slate-500 mt-0.5">Tipe: {leave.employeeType === "GURU" ? "Guru (Tenaga Pendidik)" : "Staff"}</p>
            </div>

            <div className="p-3 bg-slate-50 rounded-lg border border-slate-100">
              <p className="text-slate-400">Jenis Cuti</p>
              <p className={`font-semibold text-sm mt-0.5 ${typeColor.text}`}>
                {LEAVE_TYPE_LABELS[leave.leaveType] || leave.leaveType}
              </p>
            </div>

            <div className="p-3 bg-slate-50 rounded-lg border border-slate-100 col-span-2">
              <p className="text-slate-400">Periode Cuti</p>
              <p className="font-semibold text-slate-800 text-sm mt-0.5">
                {leave.startDate} s.d. {leave.endDate}
              </p>
            </div>

            <div className="p-3 bg-slate-50 rounded-lg border border-slate-100 col-span-2">
              <p className="text-slate-400">Alasan / Keterangan</p>
              <p className="text-slate-800 text-xs sm:text-sm mt-1 leading-relaxed whitespace-pre-wrap">
                {leave.reason}
              </p>
            </div>

            {leave.attachmentUrl && (
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-100 col-span-2">
                <p className="text-slate-400">Dokumen Pendukung</p>
                <a
                  href={leave.attachmentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-emerald-600 hover:text-emerald-700 font-medium text-xs mt-1 underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Buka Dokumen Pendukung</span>
                </a>
              </div>
            )}
          </div>

          {/* Audit History Log */}
          <div>
            <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
              Riwayat Audit & Aktivitas
            </h4>
            <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-44 overflow-y-auto">
              {leave.history && leave.history.length > 0 ? (
                leave.history.map((h, i) => (
                  <div key={i} className="p-2.5 text-xs space-y-0.5">
                    <div className="flex items-center justify-between text-slate-500">
                      <span className="font-semibold text-slate-700">
                        {h.action === "CREATED" ? "Cuti Dibuat" : h.action === "UPDATED" ? "Data Diperbarui" : "Cuti Dibatalkan"}
                      </span>
                      <span className="text-[10px]">
                        {new Date(h.timestamp).toLocaleString("id-ID")}
                      </span>
                    </div>
                    <p className="text-slate-600 text-[11px]">
                      Oleh: <strong>{h.performedByName || "Sistem"}</strong> {h.notes && `— ${h.notes}`}
                    </p>
                  </div>
                ))
              ) : (
                <div className="p-3 text-center text-slate-400 text-xs">
                  Tidak ada riwayat aktivitas tercatat
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
