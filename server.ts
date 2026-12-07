import express from "express";
import path from "path";
import fs from "fs";
import { createServer as createViteServer } from "vite";
import { initializeApp, cert, getApps, getApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore, FieldValue } from "firebase-admin/firestore";

const app = express();
const PORT = 3000;

// Configure same-origin CORS for API routes (avoid wildcard CORS on authenticated endpoints)
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const forwardedHost = (req.headers["x-forwarded-host"] as string) || "";
  const host = forwardedHost.split(",")[0].trim() || req.headers.host || "";
  const allowedAppUrl = (process.env.APP_URL || "").trim().replace(/\/+$/, "");

  let isAllowedOrigin = false;
  if (origin) {
    try {
      const originUrl = new URL(origin);
      if (host && originUrl.host === host) {
        isAllowedOrigin = true;
      } else if (allowedAppUrl && origin === allowedAppUrl) {
        isAllowedOrigin = true;
      }
    } catch {
      isAllowedOrigin = false;
    }
  }

  if (isAllowedOrigin && origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Accept");
  }

  if (req.method === "OPTIONS") {
    return res.status(isAllowedOrigin || !origin ? 204 : 403).end();
  }
  next();
});

// Explicit JSON body parsing
app.use(express.json());

// Handle malformed JSON request bodies gracefully with JSON response
app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err instanceof SyntaxError && "body" in err) {
    res.setHeader("Content-Type", "application/json");
    return res.status(400).json({
      success: false,
      message: "Format JSON pada body request tidak valid.",
    });
  }
  next();
});

// Load project configuration
let firebaseConfigJson: any = {};
try {
  const configPath = path.join(process.cwd(), "firebase-applet-config.json");
  if (fs.existsSync(configPath)) {
    firebaseConfigJson = JSON.parse(fs.readFileSync(configPath, "utf-8"));
  }
} catch (e) {
  console.warn("[Server] Could not load firebase-applet-config.json:", e);
}

const projectId = process.env.VITE_FIREBASE_PROJECT_ID || firebaseConfigJson.projectId || "smp-alkarim-rasyid";
const configuredFirestoreDatabaseId = (
  process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
  firebaseConfigJson.firestoreDatabaseId ||
  ""
).trim();

// Lazy Firebase Admin SDK Initializer
let adminApp: App | null = null;
let adminAuth: Auth | null = null;
let adminDb: Firestore | null = null;
let initError: string | null = null;

function getFirebaseAdmin(): { adminApp: App | null; adminAuth: Auth | null; adminDb: Firestore | null; initError: string | null } {
  if (!adminApp) {
    try {
      if (getApps().length === 0) {
        const rawKey = (process.env.FIREBASE_SERVICE_ACCOUNT_KEY || "").trim();
        let serviceAccount: any = null;

        if (rawKey) {
          if (rawKey.startsWith("{") && rawKey.endsWith("}")) {
            try {
              serviceAccount = JSON.parse(rawKey);
            } catch (saErr: any) {
              console.warn("[Server] Note: FIREBASE_SERVICE_ACCOUNT_KEY string is not valid JSON, using standard project credentials.");
            }
          } else if (fs.existsSync(rawKey)) {
            try {
              serviceAccount = JSON.parse(fs.readFileSync(rawKey, "utf-8"));
            } catch (saErr: any) {
              console.warn("[Server] Note: FIREBASE_SERVICE_ACCOUNT_KEY file could not be parsed as JSON, using standard project credentials.");
            }
          }
        }

        if (serviceAccount && (serviceAccount.project_id || serviceAccount.client_email)) {
          adminApp = initializeApp({
            credential: cert(serviceAccount),
            projectId: serviceAccount.project_id || projectId,
          });
        } else {
          adminApp = initializeApp({ projectId });
        }
      } else {
        adminApp = getApp();
      }
    } catch (err: any) {
      initError = err.message;
      console.error("[Server] Error initializing Firebase Admin App:", err.message);
    }
  }

  if (adminApp && !adminAuth) {
    try {
      adminAuth = getAuth(adminApp);
    } catch (err: any) {
      initError = err.message;
      console.error("[Server] Error getting Admin Auth:", err.message);
    }
  }

  if (adminApp && !adminDb) {
    try {
      adminDb =
        configuredFirestoreDatabaseId && configuredFirestoreDatabaseId !== "(default)"
          ? getFirestore(adminApp, configuredFirestoreDatabaseId)
          : getFirestore(adminApp);
    } catch (err: any) {
      initError = err.message;
      console.error("[Server] Error getting Admin Firestore:", err.message);
    }
  }

  return { adminApp, adminAuth, adminDb, initError };
}

// -------------------------------------------------------------
// API Endpoints
// -------------------------------------------------------------

app.get("/api/health", (_req, res) => {
  const { adminAuth, initError: err } = getFirebaseAdmin();
  res.setHeader("Content-Type", "application/json");
  return res.status(200).json({
    status: "ok",
    projectId,
    adminInitialized: !!adminAuth,
    initError: err || null,
  });
});

app.post("/api/recap-diagnostic", (req, res) => {
  try {
    fs.writeFileSync(
      path.join(process.cwd(), "diagnostic_halaqoh.json"),
      JSON.stringify(req.body, null, 2),
      "utf-8"
    );
    console.log("[HALAQOH-DIAGNOSTIC] Received and saved diagnostic data.");
    return res.status(200).json({ success: true });
  } catch (err: any) {
    console.error("[HALAQOH-DIAGNOSTIC] Error saving diagnostic data:", err);
    return res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/users/reset-password
 * Admin-only endpoint to reset a target user's Firebase Authentication password.
 * Verifies Firebase ID Token, validates authoritative Admin role from Firestore,
 * verifies target user consistency, updates password via Admin SDK, and records audit log.
 */
app.post("/api/users/reset-password", async (req, res) => {
  res.setHeader("Content-Type", "application/json");

  try {
    // 1. Ensure Firebase Admin SDK instances are available
    const { adminAuth: authAdmin, adminDb: dbAdmin } = getFirebaseAdmin();
    if (!authAdmin || !dbAdmin) {
      return res.status(503).json({
        success: false,
        message: "Layanan Firebase Admin SDK belum terkonfigurasi di server.",
      });
    }

    // 2. Require and verify Firebase ID Token from Authorization: Bearer <token>
    const authHeader = req.headers.authorization;
    if (typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Autentikasi diperlukan: Header Authorization Bearer tidak valid atau tidak ada.",
      });
    }

    const idToken = authHeader.slice(7).trim();
    if (!idToken) {
      return res.status(401).json({
        success: false,
        message: "Autentikasi diperlukan: Token Firebase kosong.",
      });
    }

    let callerUid = "";
    let callerTokenEmail = "";
    try {
      const decodedToken = await authAdmin.verifyIdToken(idToken);
      callerUid = decodedToken.uid;
      callerTokenEmail = typeof decodedToken.email === "string" ? decodedToken.email : "";
    } catch (tokenErr: any) {
      console.warn(`[RESET PASSWORD] Token verification failed (${tokenErr?.code || "INVALID_TOKEN"})`);
      return res.status(401).json({
        success: false,
        message: "Sesi login tidak valid atau telah kedaluwarsa. Silakan login ulang.",
      });
    }

    if (!callerUid || callerUid.includes("/")) {
      return res.status(401).json({
        success: false,
        message: "UID akun pada token autentikasi tidak valid.",
      });
    }

    // 3. Authoritative Admin role verification from Firestore users/{callerUid}
    let callerData: Record<string, any> = {};
    try {
      const callerDoc = await dbAdmin.collection("users").doc(callerUid).get();
      if (!callerDoc.exists) {
        return res.status(403).json({
          success: false,
          message: "Akses ditolak: Profil pengguna tidak ditemukan di sistem.",
        });
      }

      callerData = callerDoc.data() || {};
      if (callerData.isDeleted === true) {
        return res.status(403).json({
          success: false,
          message: "Akses ditolak: Akun Anda sudah tidak aktif.",
        });
      }

      if (callerData.status && callerData.status !== "Aktif") {
        return res.status(403).json({
          success: false,
          message: `Akses ditolak: Status akun Anda adalah "${callerData.status}".`,
        });
      }

      const callerRoles: string[] = [];
      if (typeof callerData.role === "string" && callerData.role.trim()) {
        callerRoles.push(callerData.role.trim().toLowerCase());
      }
      if (Array.isArray(callerData.roles)) {
        for (const r of callerData.roles) {
          if (typeof r === "string" && r.trim()) {
            callerRoles.push(r.trim().toLowerCase());
          }
        }
      }

      if (!callerRoles.includes("admin")) {
        return res.status(403).json({
          success: false,
          message: "Akses ditolak: Fitur reset password pengguna hanya diizinkan untuk Admin.",
        });
      }
    } catch (callerCheckErr: any) {
      console.error(`[RESET PASSWORD] Caller role lookup failed (${callerCheckErr?.code || "FIRESTORE_ERROR"}): ${callerCheckErr?.message || ""}`);
      return res.status(500).json({
        success: false,
        message: "Gagal memverifikasi hak akses Admin pada Firestore. Pastikan izin IAM Admin SDK sudah dikonfigurasi.",
      });
    }

    // 4. Validate request payload strictly (never trust operatorId/role from body)
    const rawTargetUid = req.body?.targetUid;
    const rawNewPassword = req.body?.newPassword;
    const rawConfirmPassword = req.body?.confirmPassword;

    if (
      typeof rawTargetUid !== "string" ||
      typeof rawNewPassword !== "string" ||
      typeof rawConfirmPassword !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Parameter targetUid, newPassword, dan confirmPassword harus berupa teks yang valid.",
      });
    }

    const targetUid = rawTargetUid.trim();
    if (!targetUid || targetUid.length > 128 || targetUid.includes("/")) {
      return res.status(400).json({
        success: false,
        message: "UID pengguna target tidak valid.",
      });
    }

    if (!rawNewPassword || rawNewPassword.trim().length === 0) {
      return res.status(400).json({
        success: false,
        message: "Password baru wajib diisi dan tidak boleh hanya berisi spasi.",
      });
    }

    if (rawNewPassword.length < 6 || rawNewPassword.length > 128) {
      return res.status(400).json({
        success: false,
        message: "Password baru harus terdiri dari 6 hingga 128 karakter.",
      });
    }

    if (rawNewPassword !== rawConfirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Konfirmasi password baru tidak cocok.",
      });
    }

    // 5. Verify target user exists in BOTH Firestore and Firebase Authentication
    let targetData: Record<string, any> = {};
    try {
      const targetDoc = await dbAdmin.collection("users").doc(targetUid).get();
      if (!targetDoc.exists || targetDoc.data()?.isDeleted === true) {
        return res.status(404).json({
          success: false,
          message: "Akun pengguna target tidak ditemukan atau sudah dihapus dari database.",
        });
      }
      targetData = targetDoc.data() || {};
    } catch (targetDbErr: any) {
      console.error(`[RESET PASSWORD] Target Firestore lookup failed (${targetDbErr?.code || "FIRESTORE_ERROR"}): ${targetDbErr?.message || ""}`);
      return res.status(500).json({
        success: false,
        message: "Gagal memeriksa data akun target di Firestore.",
      });
    }

    let targetAuthUser;
    try {
      targetAuthUser = await authAdmin.getUser(targetUid);
    } catch (targetAuthErr: any) {
      const errCode = targetAuthErr?.code || "AUTH_LOOKUP_ERROR";
      if (errCode === "auth/user-not-found") {
        return res.status(404).json({
          success: false,
          message: "Akun target tidak ditemukan di Firebase Authentication.",
        });
      }
      console.error(`[RESET PASSWORD] Target Auth lookup failed (${errCode}): ${targetAuthErr?.message || ""}`);
      return res.status(500).json({
        success: false,
        message: "Gagal memverifikasi akun target di Firebase Authentication. Pastikan izin IAM Firebase Auth Admin sudah aktif.",
      });
    }

    const dbEmail = typeof targetData.email === "string" ? targetData.email.trim().toLowerCase() : "";
    const authEmail = typeof targetAuthUser.email === "string" ? targetAuthUser.email.trim().toLowerCase() : "";
    if (dbEmail && authEmail && dbEmail !== authEmail) {
      return res.status(409).json({
        success: false,
        message: "Data email akun target di Firestore tidak sesuai dengan Firebase Authentication.",
      });
    }

    // 6. Update password in Firebase Authentication (preserving UID, email, and profile)
    try {
      await authAdmin.updateUser(targetUid, {
        password: rawNewPassword,
      });
    } catch (updateErr: any) {
      const errCode = updateErr?.code || "AUTH_UPDATE_ERROR";
      console.error(`[RESET PASSWORD] Auth updateUser failed (${errCode}): ${updateErr?.message || ""}`);
      if (errCode === "auth/weak-password" || errCode === "auth/invalid-password") {
        return res.status(400).json({
          success: false,
          message: "Password baru tidak memenuhi ketentuan keamanan Firebase Authentication (minimal 6 karakter).",
        });
      }
      if (errCode === "auth/user-not-found") {
        return res.status(404).json({
          success: false,
          message: "Akun target tidak ditemukan di Firebase Authentication.",
        });
      }
      return res.status(500).json({
        success: false,
        message: "Gagal memperbarui password akun di Firebase Authentication.",
      });
    }

    // 7. Record non-sensitive audit log in Firestore activity_logs
    const callerName =
      (typeof callerData.name === "string" && callerData.name.trim()) ||
      callerTokenEmail ||
      callerUid;
    const targetUserName =
      (typeof targetData.name === "string" && targetData.name.trim()) ||
      targetAuthUser.displayName ||
      targetUid;
    const targetEmail = targetAuthUser.email || targetData.email || "";

    console.log(
      `[RESET PASSWORD] Success: adminUid=${callerUid} targetUid=${targetUid} targetEmail=${targetEmail || "-"}`
    );

    let auditLogged = false;
    try {
      await dbAdmin.collection("activity_logs").add({
        userId: callerUid,
        userName: callerName,
        adminUid: callerUid,
        targetUid,
        targetEmail,
        action: "RESET_USER_PASSWORD_BY_ADMIN",
        collection: "users",
        documentId: targetUid,
        description: `Admin ${callerName} melakukan reset password untuk akun ${targetUserName} (${targetEmail || targetUid}).`,
        createdAt: FieldValue.serverTimestamp(),
      });
      auditLogged = true;
    } catch (auditErr: any) {
      console.warn(
        `[RESET PASSWORD] Audit log write warning (${auditErr?.code || "AUDIT_WRITE_FAILED"}): ${auditErr?.message || ""}`
      );
    }

    return res.status(200).json({
      success: true,
      auditLogged,
      message: auditLogged
        ? `Password akun ${targetUserName} berhasil diperbarui.`
        : `Password akun ${targetUserName} berhasil diperbarui, tetapi pencatatan audit log gagal disimpan.`,
    });
  } catch (error: any) {
    console.error(
      `[RESET PASSWORD UNEXPECTED ERROR] code=${error?.code || "UNKNOWN"} message=${error?.message || "Unexpected error"}`
    );
    return res.status(500).json({
      success: false,
      message: "Terjadi kesalahan internal saat memproses reset password.",
    });
  }
});

// Fallback JSON for unhandled API routes
app.all("/api/*", (_req, res) => {
  res.setHeader("Content-Type", "application/json");
  return res.status(404).json({
    success: false,
    message: "Endpoint API tidak ditemukan.",
  });
});

// Global Error Handler returning valid JSON
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("[Server Error]", err);
  res.setHeader("Content-Type", "application/json");
  return res.status(500).json({
    success: false,
    message: err.message || "Internal server error",
  });
});

// -------------------------------------------------------------
// Vite Middleware / Static Serving
// -------------------------------------------------------------

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

export default app;
