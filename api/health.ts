import type { IncomingMessage, ServerResponse } from "http";
import fs from "fs";
import path from "path";
import { initializeApp, cert, getApps, getApp, App } from "firebase-admin/app";
import { getAuth, Auth } from "firebase-admin/auth";
import { getFirestore, Firestore } from "firebase-admin/firestore";
import {
  resolveServerDatabaseConfig,
  parseServiceAccountConfig,
  checkFirestoreConnectivity,
  type CredentialSource,
} from "../src/firebase/adminDiagnostics";

let adminApp: App | null = null;
let adminAuth: Auth | null = null;
let adminDb: Firestore | null = null;
let initError: string | null = null;
let credentialSource: CredentialSource = "uninitialized";
let serviceAccountConfigured = false;
let serviceAccountValid = false;

let firebaseConfigJson: any = {};
try {
  const configPath = path.join(process.cwd(), "firebase-applet-config.json");
  if (fs.existsSync(configPath)) {
    firebaseConfigJson = JSON.parse(fs.readFileSync(configPath, "utf-8"));
  }
} catch {
  // Ignore fallback
}

const serverDbConfig = resolveServerDatabaseConfig(process.env, firebaseConfigJson);
const projectId = serverDbConfig.projectId;
const configuredFirestoreDatabaseId = serverDbConfig.firestoreDatabaseId;
const firestoreDatabaseDisplayId = serverDbConfig.firestoreDatabaseDisplayId;

function getAdmin() {
  if (!adminApp) {
    const parsedSa = parseServiceAccountConfig(
      process.env.FIREBASE_SERVICE_ACCOUNT_KEY,
      process.env.VITE_FIREBASE_PROJECT_ID
    );
    serviceAccountConfigured = parsedSa.configured;

    try {
      if (getApps().length === 0) {
        if (parsedSa.valid && parsedSa.serviceAccount) {
          adminApp = initializeApp({
            credential: cert(parsedSa.serviceAccount),
            projectId: parsedSa.serviceAccount.project_id || projectId,
          });
          credentialSource = parsedSa.source;
          serviceAccountValid = true;
          initError = null;
        } else {
          adminApp = initializeApp({ projectId });
          credentialSource = "adc_fallback";
          serviceAccountValid = false;
          initError = parsedSa.error || "FIREBASE_SERVICE_ACCOUNT_KEY belum dikonfigurasi; menggunakan fallback ADC (bukan Service Account).";
        }
      } else {
        adminApp = getApp();
        credentialSource = parsedSa.valid ? parsedSa.source : "adc_fallback";
        serviceAccountValid = parsedSa.valid;
        initError = parsedSa.error || initError;
      }
    } catch (e: any) {
      serviceAccountValid = false;
      credentialSource = "uninitialized";
      initError = e?.message || "Firebase Admin init error";
      console.error("[API Health] Firebase Admin init error:", initError);
    }
  }

  if (adminApp && !adminAuth) {
    try {
      adminAuth = getAuth(adminApp);
    } catch (e: any) {
      initError = e?.message || initError;
      console.error("[API Health] Firebase Admin Auth error:", e?.message);
    }
  }

  if (adminApp && !adminDb) {
    try {
      adminDb = configuredFirestoreDatabaseId
        ? getFirestore(adminApp, configuredFirestoreDatabaseId)
        : getFirestore(adminApp);
    } catch (e: any) {
      initError = e?.message || initError;
      console.error("[API Health] Firebase Admin Firestore error:", e?.message);
    }
  }

  return { adminAuth, adminDb, initError, credentialSource, serviceAccountConfigured, serviceAccountValid };
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Accept");
  res.setHeader("Content-Type", "application/json");

  if (req.method === "OPTIONS") {
    res.statusCode = 200;
    res.end();
    return;
  }

  if (req.method !== "GET") {
    res.statusCode = 405;
    res.end(JSON.stringify({ success: false, message: `Method ${req.method} tidak diizinkan. Gunakan GET.` }));
    return;
  }

  const {
    adminAuth: auth,
    adminDb: dbAdmin,
    initError: err,
    credentialSource: credSource,
    serviceAccountConfigured: saConfigured,
    serviceAccountValid: saValid,
  } = getAdmin();

  const firestoreCheck = await checkFirestoreConnectivity(dbAdmin, 3000);

  res.statusCode = 200;
  res.end(
    JSON.stringify({
      status: "ok",
      projectId,
      databaseId: firestoreDatabaseDisplayId,
      adminInitialized: !!auth,
      serviceAccountConfigured: saConfigured,
      serviceAccountValid: saValid,
      credentialSource: credSource,
      firestoreReachable: firestoreCheck.reachable,
      firestoreStatus: firestoreCheck.status,
      firestoreError: firestoreCheck.error,
      initError: err || null,
    })
  );
}
