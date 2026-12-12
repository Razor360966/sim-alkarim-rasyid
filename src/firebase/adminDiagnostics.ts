import fs from "fs";
import { normalizeFirestoreDatabaseId, getFirestoreDatabaseDisplayLabel } from "./databaseId";

export type CredentialSource =
  | "service_account_json"
  | "service_account_file"
  | "adc_fallback"
  | "uninitialized";

export interface ParsedServiceAccountResult {
  configured: boolean;
  valid: boolean;
  source: CredentialSource;
  serviceAccount: Record<string, any> | null;
  error: string | null;
}

export interface ServerDatabaseConfig {
  projectId: string;
  firestoreDatabaseId: string | undefined;
  firestoreDatabaseDisplayId: string;
}

export interface FirestoreConnectivityResult {
  reachable: boolean;
  status:
    | "ok"
    | "not-found"
    | "permission-denied"
    | "unauthenticated"
    | "unavailable"
    | "timeout"
    | "not-initialized"
    | "error";
  error: string | null;
}

export function resolveServerDatabaseConfig(
  env: Record<string, string | undefined>,
  fallbackConfigJson: { projectId?: string; firestoreDatabaseId?: string } = {}
): ServerDatabaseConfig {
  const envProjectId = (env.VITE_FIREBASE_PROJECT_ID || "").trim();
  const fallbackProjectId = (fallbackConfigJson.projectId || "").trim();
  const projectId = envProjectId || fallbackProjectId || "smp-alkarim-rasyid";

  const hasDifferentEnvProject = Boolean(
    envProjectId && fallbackProjectId && envProjectId !== fallbackProjectId
  );

  const rawDatabaseId =
    env.VITE_FIREBASE_FIRESTORE_DATABASE_ID !== undefined
      ? env.VITE_FIREBASE_FIRESTORE_DATABASE_ID
      : hasDifferentEnvProject
        ? ""
        : fallbackConfigJson.firestoreDatabaseId || "";

  const firestoreDatabaseId = normalizeFirestoreDatabaseId(rawDatabaseId);
  const firestoreDatabaseDisplayId = getFirestoreDatabaseDisplayLabel(rawDatabaseId);

  return {
    projectId,
    firestoreDatabaseId,
    firestoreDatabaseDisplayId,
  };
}

export function parseServiceAccountConfig(
  rawKey?: string | null,
  expectedEnvProjectId?: string,
  options?: {
    fileExists?: (targetPath: string) => boolean;
    readFile?: (targetPath: string) => string;
  }
): ParsedServiceAccountResult {
  const trimmed = typeof rawKey === "string" ? rawKey.trim() : "";
  if (!trimmed) {
    return {
      configured: false,
      valid: false,
      source: "adc_fallback",
      serviceAccount: null,
      error: null,
    };
  }

  let parsed: any = null;
  let fromFile = false;

  const fileExistsFn = options?.fileExists ?? ((targetPath: string) => fs.existsSync(targetPath));
  const readFileFn = options?.readFile ?? ((targetPath: string) => fs.readFileSync(targetPath, "utf-8"));

  if (trimmed.startsWith("{")) {
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return {
        configured: true,
        valid: false,
        source: "adc_fallback",
        serviceAccount: null,
        error: "FIREBASE_SERVICE_ACCOUNT_KEY tidak berisi JSON yang valid.",
      };
    }
  } else if (fileExistsFn(trimmed)) {
    fromFile = true;
    try {
      const fileContent = readFileFn(trimmed);
      parsed = JSON.parse(fileContent);
    } catch {
      return {
        configured: true,
        valid: false,
        source: "adc_fallback",
        serviceAccount: null,
        error: "File FIREBASE_SERVICE_ACCOUNT_KEY gagal dibaca atau tidak berisi JSON yang valid.",
      };
    }
  } else {
    return {
      configured: true,
      valid: false,
      source: "adc_fallback",
      serviceAccount: null,
      error: "FIREBASE_SERVICE_ACCOUNT_KEY bukan JSON Service Account yang valid maupun path file yang ada.",
    };
  }

  if (!parsed || typeof parsed !== "object") {
    return {
      configured: true,
      valid: false,
      source: "adc_fallback",
      serviceAccount: null,
      error: "FIREBASE_SERVICE_ACCOUNT_KEY tidak menghasilkan objek Service Account.",
    };
  }

  const hasClientEmail = typeof parsed.client_email === "string" && parsed.client_email.trim().length > 0;
  const hasPrivateKey = typeof parsed.private_key === "string" && parsed.private_key.trim().length > 0;
  const hasProjectId = typeof parsed.project_id === "string" && parsed.project_id.trim().length > 0;

  if (!hasClientEmail || !hasPrivateKey || !hasProjectId) {
    return {
      configured: true,
      valid: false,
      source: "adc_fallback",
      serviceAccount: null,
      error:
        "FIREBASE_SERVICE_ACCOUNT_KEY tidak lengkap (memerlukan project_id, client_email, dan private_key).",
    };
  }

  const normalizedExpected = (expectedEnvProjectId || "").trim();
  if (normalizedExpected && parsed.project_id.trim() !== normalizedExpected) {
    return {
      configured: true,
      valid: false,
      source: "adc_fallback",
      serviceAccount: null,
      error: "project_id pada FIREBASE_SERVICE_ACCOUNT_KEY tidak sesuai dengan VITE_FIREBASE_PROJECT_ID.",
    };
  }

  return {
    configured: true,
    valid: true,
    source: fromFile ? "service_account_file" : "service_account_json",
    serviceAccount: parsed,
    error: null,
  };
}

export async function checkFirestoreConnectivity(
  adminDb: { doc: (path: string) => { get: () => Promise<unknown> } } | null,
  timeoutMs: number = 3000
): Promise<FirestoreConnectivityResult> {
  if (!adminDb) {
    return {
      reachable: false,
      status: "not-initialized",
      error: "Instance Firestore Admin SDK belum terinisialisasi.",
    };
  }

  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  try {
    await Promise.race([
      adminDb.doc("_health_check/ping").get(),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
          reject(new Error("HEALTH_TIMEOUT"));
        }, timeoutMs);
      }),
    ]);

    return {
      reachable: true,
      status: "ok",
      error: null,
    };
  } catch (err: any) {
    const code = err?.code;
    const msg = typeof err?.message === "string" ? err.message : "";
    const lower = msg.toLowerCase();

    if (msg === "HEALTH_TIMEOUT" || code === 4 || lower.includes("deadline_exceeded") || lower.includes("timeout")) {
      return {
        reachable: false,
        status: "timeout",
        error: "Pemeriksaan konektivitas Firestore dari server melebihi batas waktu.",
      };
    }

    if (code === 5 || lower.includes("not_found") || lower.includes("database") && lower.includes("does not exist")) {
      return {
        reachable: false,
        status: "not-found",
        error: "Database Firestore target tidak ditemukan (NOT_FOUND).",
      };
    }

    if (code === 7 || lower.includes("permission_denied") || lower.includes("permission-denied")) {
      return {
        reachable: false,
        status: "permission-denied",
        error: "Kredensial server tidak memiliki izin akses ke Firestore (PERMISSION_DENIED).",
      };
    }

    if (
      code === 16 ||
      lower.includes("unauthenticated") ||
      lower.includes("could not load the default credentials") ||
      lower.includes("metadata") ||
      lower.includes("credential")
    ) {
      return {
        reachable: false,
        status: "unauthenticated",
        error: "Kredensial server untuk Firestore belum valid atau tidak tersedia.",
      };
    }

    if (code === 14 || lower.includes("unavailable")) {
      return {
        reachable: false,
        status: "unavailable",
        error: "Layanan Firestore tidak dapat dijangkau dari server (UNAVAILABLE).",
      };
    }

    return {
      reachable: false,
      status: "error",
      error: "Gagal mengakses Firestore dari server.",
    };
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}
