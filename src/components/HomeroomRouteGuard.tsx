import React from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useHomeroomAssignment } from "../hooks/useHomeroomAssignment";
import { canAccessHomeroomRapor, isPrivilegedRaporRole } from "../utils/raporAccess";
import { PageLoading } from "./PageLoading";
import { ShieldAlert, BookOpen, LayoutDashboard, RefreshCw, AlertTriangle } from "lucide-react";

interface HomeroomRouteGuardProps {
  children?: React.ReactNode;
  mode?: "homeroom" | "privileged";
}

export const HomeroomRouteGuard: React.FC<HomeroomRouteGuardProps> = ({
  children,
  mode = "homeroom"
}) => {
  const { user, activeRole } = useAuth();
  const { isHomeroomTeacher, isLoading, isError, error, refetch } = useHomeroomAssignment();

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const isPrivileged = isPrivilegedRaporRole(user, activeRole);

  if (isPrivileged) {
    return <>{children}</>;
  }

  if (mode === "privileged") {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-4">
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl max-w-lg w-full p-8 text-center shadow-lg space-y-5">
          <div className="w-16 h-16 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-2xl flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-900">
            <ShieldAlert className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <h2 className="text-xl font-bold text-slate-800 dark:text-zinc-100">
              Akses Khusus Admin & Pimpinan
            </h2>
            <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
              Halaman ini hanya dapat diakses oleh Administrator, Operator, Tim Kurikulum, atau Pimpinan Sekolah.
            </p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              to="/"
              className="w-full sm:w-auto px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <LayoutDashboard className="w-4 h-4" />
              Ke Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return <PageLoading />;
  }

  if (isError) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-4">
        <div className="bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-900/60 rounded-2xl max-w-lg w-full p-8 text-center shadow-lg space-y-5">
          <div className="w-16 h-16 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-2xl flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-900">
            <AlertTriangle className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <h2 className="text-xl font-bold text-slate-800 dark:text-zinc-100">
              Gagal Memverifikasi Status Wali Kelas
            </h2>
            <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
              {error || "Terjadi kendala saat memeriksa data penugasan Wali Kelas dari database."}
            </p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => refetch()}
              className="w-full sm:w-auto px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              <RefreshCw className="w-4 h-4" />
              Coba Lagi
            </button>
            <Link
              to="/"
              className="w-full sm:w-auto px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <LayoutDashboard className="w-4 h-4" />
              Ke Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (canAccessHomeroomRapor(user, activeRole, isHomeroomTeacher)) {
    return <>{children}</>;
  }

  // Not privileged and not an active homeroom teacher -> Access Restricted
  return (
    <div className="min-h-[70vh] flex items-center justify-center p-4">
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl max-w-lg w-full p-8 text-center shadow-lg space-y-5">
        <div className="w-16 h-16 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-2xl flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-900">
          <ShieldAlert className="w-8 h-8" />
        </div>
        
        <div className="space-y-2">
          <h2 className="text-xl font-bold text-slate-800 dark:text-zinc-100">
            Akses Khusus Wali Kelas
          </h2>
          <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
            Halaman ini hanya dapat diakses oleh Guru yang aktif ditugaskan sebagai <strong>Wali Kelas</strong> pada tahun pelajaran yang berlaku, atau oleh Admin dan Pimpinan Sekolah.
          </p>
        </div>

        <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link
            to="/e-rapor/input"
            className="w-full sm:w-auto px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm"
          >
            <BookOpen className="w-4 h-4" />
            Input Nilai Mapel
          </Link>
          <Link
            to="/"
            className="w-full sm:w-auto px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <LayoutDashboard className="w-4 h-4" />
            Ke Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
};

export default HomeroomRouteGuard;
