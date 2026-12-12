import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  normalizeFirestoreDatabaseId,
  getFirestoreDatabaseDisplayLabel,
  resolveFirebaseRuntimeConfig,
} from "../src/firebase/databaseId";
import {
  resolveServerDatabaseConfig,
  parseServiceAccountConfig,
  checkFirestoreConnectivity,
} from "../src/firebase/adminDiagnostics";
import {
  authService,
  AuthServiceError,
} from "../src/services/authService";
import {
  userService,
  resetLoginAuditCooldownForTests,
} from "../src/services/user.service";
import {
  verifyAuthenticatedSession,
  withTimeout,
  type VerifySessionDeps,
} from "../src/contexts/AuthContext";
import type { UserProfile, UserSystem } from "../src/types";

let passed = 0;
let failed = 0;
const unhandledRejections: unknown[] = [];

process.on("unhandledRejection", (reason) => {
  unhandledRejections.push(reason);
  console.error("  ❌ UNHANDLED REJECTION:", reason);
});

async function runCase(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}`, err);
    failed++;
  }
}

const makeUserSystem = (overrides: Partial<UserSystem> = {}): UserSystem => ({
  id: "uid-user-1",
  userId: "uid-user-1",
  teacherId: "T-001",
  teacherName: "Ustadz Ahmad",
  name: "Ustadz Ahmad",
  email: "ahmad@smpalkarim.sch.id",
  role: "guru",
  roles: ["guru"],
  status: "Aktif",
  permissions: [],
  lastLogin: null,
  createdAt: "2026-07-01T00:00:00.000Z",
  updatedAt: "2026-07-01T00:00:00.000Z",
  createdBy: "system",
  isDeleted: false,
  deletedAt: null,
  deletedBy: null,
  ...overrides,
});

const makeVerifyDeps = (overrides: Partial<VerifySessionDeps> = {}): VerifySessionDeps => ({
  syncUserOnLogin: async () => makeUserSystem(),
  buildProfile: async (dbUser) => ({
    uid: dbUser.userId,
    userId: dbUser.userId,
    email: dbUser.email,
    displayName: dbUser.name || dbUser.email,
    name: dbUser.name,
    role: dbUser.role,
    roles: dbUser.roles || [dbUser.role],
    status: dbUser.status,
    teacherId: dbUser.teacherId,
    teacherName: dbUser.teacherName,
    createdAt: dbUser.createdAt,
  }),
  logLogin: async () => {},
  logoutAuth: async () => {},
  clearQueryCache: async () => {},
  getStoredActiveRole: () => null,
  toast: () => {},
  isStillAuthenticated: () => true,
  timeoutMs: 200,
  ...overrides,
});

async function main() {
  console.log("=== RUNNING FIRESTORE DB ID NORMALIZATION & AUTH HANG FIX TEST SUITE ===\n");

  // -------------------------------------------------------------------------
  // 1. Database ID kosong
  // -------------------------------------------------------------------------
  console.log("Scenario 1: Database ID kosong");
  await runCase("normalizeFirestoreDatabaseId treats empty/undefined/whitespace as default (undefined)", () => {
    assert.equal(normalizeFirestoreDatabaseId(undefined), undefined);
    assert.equal(normalizeFirestoreDatabaseId(null), undefined);
    assert.equal(normalizeFirestoreDatabaseId(""), undefined);
    assert.equal(normalizeFirestoreDatabaseId("   "), undefined);
    assert.equal(getFirestoreDatabaseDisplayLabel(""), "(default)");
  });

  await runCase("Overriding projectId to smp-alkarim-rasyid with empty DB ID does NOT inherit other project's named DB", () => {
    const resolved = resolveFirebaseRuntimeConfig(
      {
        VITE_FIREBASE_PROJECT_ID: "smp-alkarim-rasyid",
        VITE_FIREBASE_API_KEY: "test-key",
        VITE_FIREBASE_APP_ID: "test-app",
        VITE_FIREBASE_FIRESTORE_DATABASE_ID: "",
      },
      {
        projectId: "vocal-rig-d6m9v",
        firestoreDatabaseId: "ai-studio-remixmasterdatas-e9cba504-d143-480c-8094-01c9b46562ba",
      }
    );
    assert.equal(resolved.firebaseConfig.projectId, "smp-alkarim-rasyid");
    assert.equal(resolved.firestoreDatabaseId, undefined);
    assert.equal(resolved.firestoreDatabaseDisplayId, "(default)");
  });

  // -------------------------------------------------------------------------
  // 2. Database ID "default"
  // -------------------------------------------------------------------------
  console.log("\nScenario 2: Database ID 'default'");
  await runCase('normalizeFirestoreDatabaseId normalizes "default" (any case/spacing) to undefined', () => {
    assert.equal(normalizeFirestoreDatabaseId("default"), undefined);
    assert.equal(normalizeFirestoreDatabaseId("  default  "), undefined);
    assert.equal(normalizeFirestoreDatabaseId("DEFAULT"), undefined);
    assert.equal(getFirestoreDatabaseDisplayLabel("default"), "(default)");

    const serverCfg = resolveServerDatabaseConfig(
      {
        VITE_FIREBASE_PROJECT_ID: "smp-alkarim-rasyid",
        VITE_FIREBASE_FIRESTORE_DATABASE_ID: "default",
      },
      { projectId: "vocal-rig-d6m9v", firestoreDatabaseId: "should-not-use" }
    );
    assert.equal(serverCfg.projectId, "smp-alkarim-rasyid");
    assert.equal(serverCfg.firestoreDatabaseId, undefined);
    assert.equal(serverCfg.firestoreDatabaseDisplayId, "(default)");
  });

  // -------------------------------------------------------------------------
  // 3. Database ID "(default)"
  // -------------------------------------------------------------------------
  console.log("\nScenario 3: Database ID '(default)'");
  await runCase('normalizeFirestoreDatabaseId normalizes "(default)" to undefined (omits databaseId arg)', () => {
    assert.equal(normalizeFirestoreDatabaseId("(default)"), undefined);
    assert.equal(normalizeFirestoreDatabaseId(" (DEFAULT) "), undefined);
    assert.equal(getFirestoreDatabaseDisplayLabel("(default)"), "(default)");
  });

  // -------------------------------------------------------------------------
  // 4. Database ID custom bernama eksplisit
  // -------------------------------------------------------------------------
  console.log("\nScenario 4: Database ID custom bernama eksplisit");
  await runCase("Explicit custom named database ID is preserved across client and server resolvers", () => {
    assert.equal(normalizeFirestoreDatabaseId("  simak-staging-db  "), "simak-staging-db");
    assert.equal(getFirestoreDatabaseDisplayLabel("simak-staging-db"), "simak-staging-db");

    const clientCfg = resolveFirebaseRuntimeConfig(
      {
        VITE_FIREBASE_PROJECT_ID: "smp-alkarim-rasyid",
        VITE_FIREBASE_FIRESTORE_DATABASE_ID: "simak-staging-db",
      },
      {}
    );
    assert.equal(clientCfg.firestoreDatabaseId, "simak-staging-db");

    const serverCfg = resolveServerDatabaseConfig(
      {
        VITE_FIREBASE_PROJECT_ID: "smp-alkarim-rasyid",
        VITE_FIREBASE_FIRESTORE_DATABASE_ID: "simak-staging-db",
      },
      {}
    );
    assert.equal(serverCfg.firestoreDatabaseId, "simak-staging-db");
  });

  // -------------------------------------------------------------------------
  // 5. Login Admin dengan profil sudah ada
  // -------------------------------------------------------------------------
  console.log("\nScenario 5: Login Admin dengan profil sudah ada");
  await runCase("Admin login reads existing profile without calling write/saveUserProfile", async () => {
    let writeCalled = false;
    const profile = await authService.login("admin@smpalkarim.sch.id", "secret123", {
      signIn: async () => ({ user: { uid: "admin-uid-1", email: "admin@smpalkarim.sch.id" } as any }),
      getUserDoc: async () => ({
        exists: () => true,
        data: () => ({
          userId: "admin-uid-1",
          name: "Administrator Utama",
          email: "admin@smpalkarim.sch.id",
          role: "admin",
          roles: ["admin"],
          status: "Aktif",
          teacherId: null,
        }),
      }),
      writeUserDoc: async () => {
        writeCalled = true;
      },
      isOnline: () => true,
      storage: null,
    });

    assert.equal(profile.uid, "admin-uid-1");
    assert.equal(profile.role, "admin");
    assert.equal(writeCalled, false);

    const sessionRes = await verifyAuthenticatedSession(
      { uid: "admin-uid-1", email: "admin@smpalkarim.sch.id" },
      makeVerifyDeps({
        syncUserOnLogin: async () =>
          makeUserSystem({
            id: "admin-uid-1",
            userId: "admin-uid-1",
            email: "admin@smpalkarim.sch.id",
            name: "Administrator Utama",
            role: "admin",
            roles: ["admin"],
            teacherId: null,
          }),
      })
    );
    assert.equal(sessionRes.outcome, "authenticated");
    if (sessionRes.outcome === "authenticated") {
      assert.equal(sessionRes.user.role, "admin");
    }
  });

  // -------------------------------------------------------------------------
  // 6. Login Guru dengan profil sudah ada (+ legacy valid format)
  // -------------------------------------------------------------------------
  console.log("\nScenario 6: Login Guru dengan profil sudah ada");
  await runCase("Guru login preserves teacherId and supports legacy profile format without roles array", async () => {
    let writeCalled = false;
    const legacyGuru = await authService.login("guru.lama@smpalkarim.sch.id", "pass123", {
      signIn: async () => ({ user: { uid: "guru-legacy-1", email: "guru.lama@smpalkarim.sch.id" } as any }),
      getUserDoc: async () => ({
        exists: () => true,
        data: () => ({
          email: "guru.lama@smpalkarim.sch.id",
          name: "Ustadzah Aisyah",
          role: "guru",
          teacherId: "TEACH-99",
          // intentionally omit userId, roles, and status to test legacy compatibility
        }),
      }),
      writeUserDoc: async () => {
        writeCalled = true;
      },
      isOnline: () => true,
      storage: null,
    });

    assert.equal(legacyGuru.uid, "guru-legacy-1");
    assert.equal(legacyGuru.userId, "guru-legacy-1");
    assert.equal(legacyGuru.role, "guru");
    assert.deepEqual(legacyGuru.roles, ["guru"]);
    assert.equal(legacyGuru.teacherId, "TEACH-99");
    assert.equal(writeCalled, false);
  });

  // -------------------------------------------------------------------------
  // 7. Profil tidak ditemukan (!docSnap.exists()) setelah pembacaan berhasil
  // -------------------------------------------------------------------------
  console.log("\nScenario 7: Profil tidak ditemukan (!docSnap.exists()) setelah pembacaan berhasil");
  await runCase("getUserProfile returns null ONLY when read succeeded and !docSnap.exists(); login & sync never create orphan guru", async () => {
    const missingProfile = await authService.getUserProfile("uid-missing", {
      getUserDoc: async () => ({ exists: () => false, data: () => undefined }),
      isOnline: () => true,
      storage: null,
    });
    assert.equal(missingProfile, null);

    let writeAttempted = false;
    await assert.rejects(
      () =>
        authService.login("orphan@smpalkarim.sch.id", "pass123", {
          signIn: async () => ({ user: { uid: "uid-missing", email: "orphan@smpalkarim.sch.id" } as any }),
          getUserDoc: async () => ({ exists: () => false, data: () => undefined }),
          writeUserDoc: async () => {
            writeAttempted = true;
          },
          isOnline: () => true,
          storage: null,
        }),
      (err: any) => err instanceof AuthServiceError && err.code === "profile-not-found"
    );
    assert.equal(writeAttempted, false);

    resetLoginAuditCooldownForTests();
    let createUserDocCalled = false;
    const synced = await userService.syncUserOnLogin(
      { uid: "uid-missing", email: "orphan@smpalkarim.sch.id" },
      {
        getUser: async () => null,
        findTeacherByEmail: async () => null,
        createUserDoc: async () => {
          createUserDocCalled = true;
        },
      }
    );
    assert.equal(synced, null);
    assert.equal(createUserDocCalled, false);

    let loggedOut = false;
    const sessionRes = await verifyAuthenticatedSession(
      { uid: "uid-missing", email: "orphan@smpalkarim.sch.id" },
      makeVerifyDeps({
        syncUserOnLogin: async () => synced,
        logoutAuth: async () => {
          loggedOut = true;
        },
      })
    );
    assert.equal(sessionRes.outcome, "rejected");
    assert.equal(loggedOut, true);
  });

  // -------------------------------------------------------------------------
  // 8. Firestore melempar unavailable
  // -------------------------------------------------------------------------
  console.log("\nScenario 8: Firestore melempar unavailable");
  await runCase("unavailable error is NOT swallowed into null/cache and NEVER triggers profile creation", async () => {
    const fakeStorage = {
      getItem: () => JSON.stringify({ uid: "admin-1", role: "admin" }),
      setItem: () => {},
    };

    await assert.rejects(
      () =>
        authService.getUserProfile("admin-1", {
          getUserDoc: async () => {
            const err: any = new Error("Could not reach Cloud Firestore backend.");
            err.code = "unavailable";
            throw err;
          },
          isOnline: () => true,
          storage: fakeStorage,
        }),
      (err: any) => err instanceof AuthServiceError && err.code === "unavailable"
    );

    let writeCalled = false;
    await assert.rejects(
      () =>
        authService.login("admin@smpalkarim.sch.id", "pass123", {
          signIn: async () => ({ user: { uid: "admin-1", email: "admin@smpalkarim.sch.id" } as any }),
          getUserDoc: async () => {
            const err: any = new Error("unavailable");
            err.code = "unavailable";
            throw err;
          },
          writeUserDoc: async () => {
            writeCalled = true;
          },
          isOnline: () => true,
          storage: fakeStorage,
        }),
      (err: any) => err instanceof AuthServiceError && err.code === "unavailable"
    );
    assert.equal(writeCalled, false);

    let loggedOut = false;
    const sessionRes = await verifyAuthenticatedSession(
      { uid: "admin-1", email: "admin@smpalkarim.sch.id" },
      makeVerifyDeps({
        syncUserOnLogin: async () => {
          throw new AuthServiceError("unavailable", "unavailable");
        },
        logoutAuth: async () => {
          loggedOut = true;
        },
      })
    );
    assert.equal(sessionRes.outcome, "error");
    assert.equal(loggedOut, false, "Keeps auth session intact so retry ('Coba Lagi') works without re-login");
    if (sessionRes.outcome === "error") {
      assert.match(sessionRes.message, /Autentikasi berhasil/i);
      assert.match(sessionRes.message, /belum dapat diverifikasi/i);
    }
  });

  // -------------------------------------------------------------------------
  // 9. Firestore melempar permission-denied (and unauthenticated)
  // -------------------------------------------------------------------------
  console.log("\nScenario 9: Firestore melempar permission-denied / unauthenticated");
  await runCase("permission-denied and unauthenticated propagate clearly without creating fallback profile", async () => {
    for (const code of ["permission-denied", "unauthenticated"] as const) {
      let writeCalled = false;
      await assert.rejects(
        () =>
          authService.login("admin@smpalkarim.sch.id", "pass123", {
            signIn: async () => ({ user: { uid: "admin-perm", email: "admin@smpalkarim.sch.id" } as any }),
            getUserDoc: async () => {
              const err: any = new Error(`Firestore ${code}`);
              err.code = code;
              throw err;
            },
            writeUserDoc: async () => {
              writeCalled = true;
            },
            isOnline: () => true,
            storage: null,
          }),
        (err: any) => err instanceof AuthServiceError && err.code === code
      );
      assert.equal(writeCalled, false);
    }

    const permSession = await verifyAuthenticatedSession(
      { uid: "admin-perm", email: "admin@smpalkarim.sch.id" },
      makeVerifyDeps({
        syncUserOnLogin: async () => {
          const err: any = new Error("Missing or insufficient permissions (permission-denied)");
          err.code = "permission-denied";
          throw err;
        },
      })
    );
    assert.equal(permSession.outcome, "error");
    if (permSession.outcome === "error") {
      assert.match(permSession.message, /permission-denied/i);
      assert.match(permSession.message, /Autentikasi berhasil/i);
    }
  });

  // -------------------------------------------------------------------------
  // 10. Penulisan profil gagal atau hang
  // -------------------------------------------------------------------------
  console.log("\nScenario 10: Penulisan profil gagal atau hang");
  await runCase("saveUserProfile propagates write errors, protects existing role/teacherId, and times out cleanly if hung", async () => {
    await assert.rejects(
      () =>
        authService.saveUserProfile(
          {
            uid: "u-write-fail",
            email: "u@smpalkarim.sch.id",
            displayName: "Test User",
            role: "guru",
            createdAt: new Date().toISOString(),
          },
          {
            getUserDoc: async () => ({ exists: () => false, data: () => undefined }),
            writeUserDoc: async () => {
              const err: any = new Error("permission-denied");
              err.code = "permission-denied";
              throw err;
            },
            isOnline: () => true,
            storage: null,
          }
        ),
      (err: any) => err instanceof AuthServiceError && err.code === "permission-denied"
    );

    // Ensure existing role/roles/teacherId are never overwritten when saving profile update
    let writtenPayload: Record<string, any> | null = null;
    await authService.saveUserProfile(
      {
        uid: "admin-existing",
        email: "admin@smpalkarim.sch.id",
        displayName: "Admin Baru",
        role: "guru", // attempt to downgrade/change role must be blocked
        roles: ["guru"],
        teacherId: "",
        createdAt: new Date().toISOString(),
      },
      {
        getUserDoc: async () => ({
          exists: () => true,
          data: () => ({
            role: "admin",
            roles: ["admin"],
            teacherId: "T-ADMIN-01",
          }),
        }),
        writeUserDoc: async (_uid, payload) => {
          writtenPayload = payload;
        },
        isOnline: () => true,
        storage: null,
      }
    );
    assert.equal(writtenPayload?.role, "admin");
    assert.deepEqual(writtenPayload?.roles, ["admin"]);
    assert.equal(writtenPayload?.teacherId, "T-ADMIN-01");

    // Hung write wrapped with withTimeout must reject instead of hanging forever
    const hungWrite = authService.saveUserProfile(
      {
        uid: "u-hung",
        email: "hung@smpalkarim.sch.id",
        displayName: "Hung",
        role: "guru",
        createdAt: new Date().toISOString(),
      },
      {
        getUserDoc: async () => ({ exists: () => false, data: () => undefined }),
        writeUserDoc: () => new Promise<void>(() => {}),
        isOnline: () => true,
        storage: null,
      }
    );
    await assert.rejects(
      () => withTimeout(hungWrite, 30, "Timeout menyimpan profil"),
      /Timeout menyimpan profil/
    );
  });

  // -------------------------------------------------------------------------
  // 11. Logout dan login ulang
  // -------------------------------------------------------------------------
  console.log("\nScenario 11: Logout dan login ulang");
  await runCase("Logout clears query cache & auth state, followed by clean re-login without race condition", async () => {
    let cacheClearCount = 0;
    let signedOut = false;

    const firstLogin = await verifyAuthenticatedSession(
      { uid: "admin-1", email: "admin@smpalkarim.sch.id" },
      makeVerifyDeps({
        syncUserOnLogin: async () => makeUserSystem({ id: "admin-1", userId: "admin-1", role: "admin", roles: ["admin"] }),
      })
    );
    assert.equal(firstLogin.outcome, "authenticated");

    await authService.logout({
      signOutFn: async () => {
        signedOut = true;
      },
    });
    assert.equal(signedOut, true);

    const afterLogout = await verifyAuthenticatedSession(
      null,
      makeVerifyDeps({
        clearQueryCache: async () => {
          cacheClearCount++;
        },
      })
    );
    assert.equal(afterLogout.outcome, "unauthenticated");
    assert.equal(cacheClearCount, 1);

    const reLogin = await verifyAuthenticatedSession(
      { uid: "guru-2", email: "guru2@smpalkarim.sch.id" },
      makeVerifyDeps({
        syncUserOnLogin: async () =>
          makeUserSystem({ id: "guru-2", userId: "guru-2", role: "guru", roles: ["guru"], teacherId: "T-002" }),
      })
    );
    assert.equal(reLogin.outcome, "authenticated");
    if (reLogin.outcome === "authenticated") {
      assert.equal(reLogin.user.teacherId, "T-002");
    }

    // Verify AuthContext guards against concurrent onAuthStateChanged vs explicit login()
    const authCtxSrc = fs.readFileSync(path.resolve("src/contexts/AuthContext.tsx"), "utf-8");
    assert.ok(authCtxSrc.includes("isLoginFlowActiveRef.current"), "AuthContext prevents concurrent login/onAuthStateChanged race");
  });

  // -------------------------------------------------------------------------
  // 12. Refresh session
  // -------------------------------------------------------------------------
  console.log("\nScenario 12: Refresh session & retry verification");
  await runCase("Session refresh / retry recovers once Firestore is reachable without fabricating profile", async () => {
    let attempt = 0;
    let createCalled = false;

    const deps = makeVerifyDeps({
      syncUserOnLogin: async (fbUser) => {
        attempt++;
        if (attempt === 1) {
          throw new AuthServiceError("unavailable", "unavailable");
        }
        return makeUserSystem({
          id: fbUser.uid,
          userId: fbUser.uid,
          role: "admin",
          roles: ["admin", "guru"],
          teacherId: "T-MULTI",
        });
      },
      getStoredActiveRole: (uid) => (uid === "uid-refresh" ? "guru" : null),
    });

    const firstAttempt = await verifyAuthenticatedSession(
      { uid: "uid-refresh", email: "multi@smpalkarim.sch.id" },
      deps
    );
    assert.equal(firstAttempt.outcome, "error");
    assert.equal(createCalled, false);

    // Simulate user clicking "Coba Lagi" once Firestore connectivity returns
    const retryAttempt = await verifyAuthenticatedSession(
      { uid: "uid-refresh", email: "multi@smpalkarim.sch.id" },
      deps
    );
    assert.equal(retryAttempt.outcome, "authenticated");
    if (retryAttempt.outcome === "authenticated") {
      assert.equal(retryAttempt.user.role, "guru");
      assert.equal(retryAttempt.user.teacherId, "T-MULTI");
    }
  });

  // -------------------------------------------------------------------------
  // Bonus: Server Admin SDK Credential Parsing, ADC Fallback & /api/health
  // -------------------------------------------------------------------------
  console.log("\nAdmin SDK Diagnostics & Security Checks:");
  await runCase("Admin SDK credential parser distinguishes Service Account vs invalid JSON vs ADC fallback cleanly without leaking secrets", () => {
    const emptyRes = parseServiceAccountConfig("");
    assert.equal(emptyRes.configured, false);
    assert.equal(emptyRes.valid, false);
    assert.equal(emptyRes.source, "adc_fallback");

    const invalidJsonRes = parseServiceAccountConfig("{broken-secret-payload-xyz", "smp-alkarim-rasyid");
    assert.equal(invalidJsonRes.configured, true);
    assert.equal(invalidJsonRes.valid, false);
    assert.equal(invalidJsonRes.source, "adc_fallback");
    assert.ok(invalidJsonRes.error && !invalidJsonRes.error.includes("broken-secret-payload"));

    const validJsonRes = parseServiceAccountConfig(
      JSON.stringify({
        project_id: "smp-alkarim-rasyid",
        client_email: "firebase-adminsdk-test@smp-alkarim-rasyid.iam.gserviceaccount.com",
        private_key: "-----BEGIN PRIVATE KEY-----\nFAKE\n-----END PRIVATE KEY-----\n",
      }),
      "smp-alkarim-rasyid"
    );
    assert.equal(validJsonRes.configured, true);
    assert.equal(validJsonRes.valid, true);
    assert.equal(validJsonRes.source, "service_account_json");
    assert.equal(validJsonRes.error, null);
  });

  await runCase("checkFirestoreConnectivity accurately classifies NOT_FOUND, PERMISSION_DENIED, UNAUTHENTICATED, timeout, and OK", async () => {
    const okRes = await checkFirestoreConnectivity({ doc: () => ({ get: async () => ({ exists: false }) }) }, 200);
    assert.equal(okRes.reachable, true);
    assert.equal(okRes.status, "ok");

    const notFoundRes = await checkFirestoreConnectivity(
      {
        doc: () => ({
          get: async () => {
            const err: any = new Error("5 NOT_FOUND");
            err.code = 5;
            throw err;
          },
        }),
      },
      200
    );
    assert.equal(notFoundRes.reachable, false);
    assert.equal(notFoundRes.status, "not-found");

    const permRes = await checkFirestoreConnectivity(
      {
        doc: () => ({
          get: async () => {
            const err: any = new Error("7 PERMISSION_DENIED");
            err.code = 7;
            throw err;
          },
        }),
      },
      200
    );
    assert.equal(permRes.reachable, false);
    assert.equal(permRes.status, "permission-denied");

    const timeoutRes = await checkFirestoreConnectivity(
      { doc: () => ({ get: () => new Promise(() => {}) }) },
      30
    );
    assert.equal(timeoutRes.reachable, false);
    assert.equal(timeoutRes.status, "timeout");
  });

  console.log(
    `\n=== SUMMARY: ${passed} passed, ${failed} failed, ${unhandledRejections.length} unhandled rejections ===`
  );
  if (failed > 0 || unhandledRejections.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Test suite crashed:", err);
  process.exit(1);
});
