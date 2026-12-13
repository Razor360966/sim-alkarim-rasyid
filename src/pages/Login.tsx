import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { useSchoolIdentity } from "../contexts/SchoolIdentityContext";
import { FormInput } from "../components/FormInput";
import { School, Loader2, ArrowRight, AlertTriangle } from "lucide-react";
import { motion } from "motion/react";

const loginSchema = z.object({
  identifier: z.string().min(1, { message: "Email atau Username wajib diisi" }),
  password: z.string().min(6, { message: "Kata sandi minimal 6 karakter" }),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export const Login: React.FC = () => {
  const { login, loginWithGoogle } = useAuth();
  const { toast } = useToast();
  const { identity } = useSchoolIdentity();
  const navigate = useNavigate();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);
  const [authNotice, setAuthNotice] = useState<{
    title: string;
    detail: string;
  } | null>(null);
  const [imgError, setImgError] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      identifier: "",
      password: "",
    },
  });

  const isBusy = isSubmitting || isGoogleSubmitting;

  const handleGoogleLogin = async () => {
    setIsGoogleSubmitting(true);
    setAuthNotice(null);
    try {
      await loginWithGoogle();
      toast("Berhasil masuk ke sistem dengan akun Google!", "success");
      navigate("/", { replace: true });
    } catch (error: any) {
      const code = String(error?.code || "").toLowerCase();
      if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
        toast("Login Google dibatalkan.", "info");
        return;
      }
      if (code === "auth/operation-not-allowed") {
        setAuthNotice({
          title: "Provider Google Sign-In Belum Diaktifkan",
          detail:
            "Aktifkan provider Google di Firebase Console → Authentication → Sign-in method, lalu coba masuk kembali."
        });
        toast("Login Google belum diaktifkan pada proyek Firebase ini.", "error");
        return;
      }
      console.warn("Google login error:", error);
      toast(error?.message || "Gagal masuk menggunakan akun Google.", "error");
    } finally {
      setIsGoogleSubmitting(false);
    }
  };

  const onSubmit = async (data: LoginFormValues) => {
    setIsSubmitting(true);
    setAuthNotice(null);
    try {
      await login(data.identifier, data.password);
      toast("Berhasil masuk ke sistem!", "success");
      navigate("/", { replace: true });
    } catch (error: any) {
      const code = String(error?.code || "").toLowerCase();
      const rawMessage = String(error?.message || "");
      let errMsg = rawMessage || "Email/Username atau kata sandi salah";

      if (code === "auth/operation-not-allowed" || rawMessage.toLowerCase().includes("operation-not-allowed")) {
        setAuthNotice({
          title: "Login Email & Kata Sandi Belum Diaktifkan",
          detail:
            "Proyek Firebase ini saat ini baru mengaktifkan login Google. Silakan gunakan tombol \"Masuk dengan Google\" di atas, atau aktifkan provider Email/Password di Firebase Console → Authentication → Sign-in method."
        });
        errMsg = "Login Email/Kata Sandi belum diaktifkan. Silakan gunakan Masuk dengan Google.";
      } else if (
        code === "auth/user-not-found" ||
        code === "auth/wrong-password" ||
        code === "auth/invalid-credential"
      ) {
        errMsg = "Email/Username atau kata sandi salah";
      } else if (code === "auth/network-request-failed") {
        errMsg = "Koneksi internet bermasalah";
      } else {
        console.warn("Login error:", error);
      }
      toast(errMsg, "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen w-screen items-center justify-center bg-gray-50 dark:bg-zinc-950 px-4 py-8 transition-colors duration-200">
      <div className="w-full max-w-md">
        
        {/* Header Logo */}
        <div className="flex flex-col items-center mb-8 text-center space-y-1">
          <div className="h-16 w-16 rounded-2xl bg-white dark:bg-zinc-900 flex items-center justify-center p-2 mb-2 border border-indigo-100 dark:border-zinc-800 shadow-md">
            {!imgError && identity.logoUrl ? (
              <img
                src={identity.logoUrl}
                alt={identity.schoolName}
                className="h-full w-full object-contain"
                onError={() => setImgError(true)}
              />
            ) : (
              <div className="h-12 w-12 rounded-xl bg-indigo-600 dark:bg-indigo-500 flex items-center justify-center text-white shadow-xs">
                <School className="h-6 w-6" />
              </div>
            )}
          </div>
          <h1 className="text-2xl font-black tracking-tight text-gray-900 dark:text-white">
            {identity.name}
          </h1>
          <p className="text-xs text-indigo-600 dark:text-indigo-400 font-bold uppercase tracking-wider">
            {identity.fullName}
          </p>
          <p className="text-xs text-gray-500 dark:text-zinc-400 font-medium">
            {identity.schoolName}
          </p>
        </div>

        {/* Card */}
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white dark:bg-zinc-900 rounded-3xl border border-gray-100 dark:border-zinc-800 shadow-xl p-8"
        >
          <div className="mb-5">
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">
              Selamat Datang Kembali
            </h2>
            <p className="text-xs text-gray-400 dark:text-zinc-400 mt-1">
              Masukkan akun terdaftar Anda untuk masuk ke sistem
            </p>
          </div>

          {authNotice && (
            <div
              role="alert"
              className="mb-5 rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 p-3.5 text-left"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                    {authNotice.title}
                  </p>
                  <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                    {authNotice.detail}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Google Sign-In (Enabled out-of-the-box by Firebase Provisioning) */}
          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={isBusy}
            className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 py-2.5 px-4 text-sm font-semibold text-gray-700 dark:text-zinc-100 shadow-xs hover:bg-gray-50 dark:hover:bg-zinc-700/80 transition-colors disabled:opacity-50 cursor-pointer"
          >
            {isGoogleSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-blue-400" />
                Menghubungkan ke Google...
              </>
            ) : (
              <>
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                Masuk dengan Google
              </>
            )}
          </button>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-gray-200 dark:bg-zinc-800" />
            <span className="text-[11px] font-medium text-gray-400 dark:text-zinc-500 uppercase tracking-wider">
              atau email / username
            </span>
            <div className="h-px flex-1 bg-gray-200 dark:bg-zinc-800" />
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <FormInput
              label="Email atau Username"
              type="text"
              placeholder="nama@sekolah.sch.id atau username"
              error={errors.identifier?.message}
              register={register("identifier")}
            />

            <FormInput
              label="Kata Sandi"
              type="password"
              placeholder="••••••••"
              error={errors.password?.message}
              register={register("password")}
            />

            <button
              type="submit"
              disabled={isBusy}
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 dark:bg-blue-500 py-3 text-sm font-semibold text-white shadow-xs hover:bg-blue-700 dark:hover:bg-blue-600 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Memverifikasi...
                </>
              ) : (
                <>
                  Masuk Sekarang
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>

          {/* Footer Info (No Register Link) */}
          <div className="mt-6 pt-6 border-t border-gray-100 dark:border-zinc-850 text-center space-y-1">
            <div className="text-[11px] text-gray-500 dark:text-zinc-400 font-medium">
              Sistem Akses Internal &bull; {identity.schoolName}
            </div>
            <div className="text-[10px] text-gray-400 dark:text-zinc-500 font-mono">
              {identity.name} v{identity.version} (Build {identity.buildNumber})
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
};

export default Login;
