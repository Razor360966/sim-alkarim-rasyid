export function normalizeFirestoreDatabaseId(rawId?: string | null): string | undefined {
  if (typeof rawId !== "string") {
    return undefined;
  }

  const trimmed = rawId.trim();
  if (!trimmed) {
    return undefined;
  }

  const lower = trimmed.toLowerCase();
  if (lower === "default" || lower === "(default)") {
    return undefined;
  }

  return trimmed;
}

export function getFirestoreDatabaseDisplayLabel(rawId?: string | null): string {
  return normalizeFirestoreDatabaseId(rawId) ?? "(default)";
}

export interface FirebaseEnvSource {
  VITE_FIREBASE_API_KEY?: string;
  VITE_FIREBASE_AUTH_DOMAIN?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_STORAGE_BUCKET?: string;
  VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  VITE_FIREBASE_APP_ID?: string;
  VITE_FIREBASE_FIRESTORE_DATABASE_ID?: string;
  VITE_FIREBASE_MEASUREMENT_ID?: string;
}

export interface FirebaseConfigFallback {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  firestoreDatabaseId?: string;
  measurementId?: string;
}

export interface ResolvedFirebaseRuntimeConfig {
  firebaseConfig: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    storageBucket: string;
    messagingSenderId: string;
    appId: string;
    measurementId: string;
  };
  rawFirestoreDatabaseId: string;
  firestoreDatabaseId: string | undefined;
  firestoreDatabaseDisplayId: string;
}

export function resolveFirebaseRuntimeConfig(
  env: FirebaseEnvSource = {},
  fallback: FirebaseConfigFallback = {}
): ResolvedFirebaseRuntimeConfig {
  const envProjectId = typeof env.VITE_FIREBASE_PROJECT_ID === "string" ? env.VITE_FIREBASE_PROJECT_ID.trim() : "";
  const fallbackProjectId = typeof fallback.projectId === "string" ? fallback.projectId.trim() : "";
  const hasDifferentEnvProject = Boolean(envProjectId && fallbackProjectId && envProjectId !== fallbackProjectId);

  const pick = (envVal?: string, fallbackVal?: string): string => {
    const cleanedEnv = typeof envVal === "string" ? envVal.trim() : "";
    if (cleanedEnv) return cleanedEnv;
    return typeof fallbackVal === "string" ? fallbackVal.trim() : "";
  };

  // Never inherit another project's named firestoreDatabaseId when VITE_FIREBASE_PROJECT_ID overrides the fallback project.
  const rawFirestoreDatabaseId =
    env.VITE_FIREBASE_FIRESTORE_DATABASE_ID !== undefined
      ? String(env.VITE_FIREBASE_FIRESTORE_DATABASE_ID).trim()
      : hasDifferentEnvProject
        ? ""
        : String(fallback.firestoreDatabaseId || "").trim();

  const firestoreDatabaseId = normalizeFirestoreDatabaseId(rawFirestoreDatabaseId);

  return {
    firebaseConfig: {
      apiKey: pick(env.VITE_FIREBASE_API_KEY, fallback.apiKey),
      authDomain: pick(env.VITE_FIREBASE_AUTH_DOMAIN, fallback.authDomain),
      projectId: pick(env.VITE_FIREBASE_PROJECT_ID, fallback.projectId),
      storageBucket: pick(env.VITE_FIREBASE_STORAGE_BUCKET, fallback.storageBucket),
      messagingSenderId: pick(env.VITE_FIREBASE_MESSAGING_SENDER_ID, fallback.messagingSenderId),
      appId: pick(env.VITE_FIREBASE_APP_ID, fallback.appId),
      measurementId: pick(env.VITE_FIREBASE_MEASUREMENT_ID, fallback.measurementId),
    },
    rawFirestoreDatabaseId,
    firestoreDatabaseId,
    firestoreDatabaseDisplayId: firestoreDatabaseId ?? "(default)",
  };
}
