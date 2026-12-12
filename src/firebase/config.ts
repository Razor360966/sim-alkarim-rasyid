import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore, initializeFirestore, memoryLocalCache } from "firebase/firestore";
import firebaseConfigJson from "../../firebase-applet-config.json";
import { resolveFirebaseRuntimeConfig } from "./databaseId";

// Read Firebase configuration from environment variables safely, falling back to firebase-applet-config.json
const metaEnv = (import.meta as any).env || {};
const resolvedRuntime = resolveFirebaseRuntimeConfig(metaEnv, firebaseConfigJson);

export const firebaseConfig = resolvedRuntime.firebaseConfig;
export const firestoreDatabaseId = resolvedRuntime.firestoreDatabaseId;
export const firestoreDatabaseDisplayId = resolvedRuntime.firestoreDatabaseDisplayId;

// Check if Firebase is properly configured
export const isFirebaseConfigured = !!(
  firebaseConfig.apiKey &&
  firebaseConfig.projectId &&
  firebaseConfig.appId
);

let app: any = null;
let auth: any = null;
let db: any = null;

if (isFirebaseConfigured) {
  app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
  auth = getAuth(app);
  // Use memoryLocalCache + experimentalAutoDetectLongPolling to prevent IndexedDB multi-tab lock
  // and WebChannel streaming stalls inside iframes/proxies during initial auth verification.
  const firestoreSettings = {
    localCache: memoryLocalCache(),
    experimentalAutoDetectLongPolling: true,
    ignoreUndefinedProperties: true
  };
  try {
    db = firestoreDatabaseId
      ? initializeFirestore(app, firestoreSettings, firestoreDatabaseId)
      : initializeFirestore(app, firestoreSettings);
  } catch (err) {
    // If already initialized, fallback to getFirestore without databaseId for default DB
    db = firestoreDatabaseId ? getFirestore(app, firestoreDatabaseId) : getFirestore(app);
  }
}

export { app, auth, db };
export default app;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errMsg = error instanceof Error ? error.message : String(error);
  const isOffline = errMsg.toLowerCase().includes("offline") || 
                    errMsg.toLowerCase().includes("unavailable") || 
                    errMsg.toLowerCase().includes("network") ||
                    errMsg.toLowerCase().includes("failed to get document") ||
                    errMsg.toLowerCase().includes("timeout");

  const errInfo: FirestoreErrorInfo = {
    error: errMsg,
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo: auth?.currentUser?.providerData?.map((provider: any) => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  
  if (isOffline) {
    console.warn('Firestore Offline/Network Warning: ', JSON.stringify(errInfo));
  } else {
    console.error('Firestore Error: ', JSON.stringify(errInfo));
  }
  
  throw new Error(JSON.stringify(errInfo));
}
