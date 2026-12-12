import fs from "fs";
import path from "path";
import {
  userService,
  isUserStatusActive,
  resetLoginAuditCooldownForTests,
  runBestEffort
} from "../src/services/user.service";
import {
  verifyAuthenticatedSession,
  withTimeout,
  type VerifySessionDeps
} from "../src/contexts/AuthContext";
import type { UserProfile, UserSystem } from "../src/types";

let passed = 0;
let failed = 0;
const unhandledRejections: unknown[] = [];

process.on("unhandledRejection", (reason) => {
  unhandledRejections.push(reason);
  console.error("  ❌ UNHANDLED REJECTION DETECTED:", reason);
});

function assert(cond: boolean, label: string) {
  if (cond) {
    console.log(`  ✅ PASS: ${label}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${label}`);
    failed++;
  }
}

const makeUserSystem = (overrides: Partial<UserSystem> = {}): UserSystem => ({
  id: "uid-guru-1",
  userId: "uid-guru-1",
  teacherId: "teacher-1",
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
  ...overrides
});

const makeProfileFromDbUser = (dbUser: any): UserProfile => ({
  uid: dbUser.userId,
  userId: dbUser.userId,
  email: dbUser.email,
  username: dbUser.username || "",
  displayName: dbUser.name || dbUser.email,
  name: dbUser.name,
  role: dbUser.role,
  roles: dbUser.roles || [dbUser.role],
  status: dbUser.status,
  teacherId: dbUser.teacherId,
  teacherName: dbUser.teacherName,
  permissions: dbUser.permissions,
  lastLogin: dbUser.lastLogin,
  requirePasswordChange: false,
  createdAt: dbUser.createdAt
});

const makeBaseDeps = (overrides: Partial<VerifySessionDeps> = {}): VerifySessionDeps => {
  const storage = new Map<string, string>();
  return {
    syncUserOnLogin: async () => makeUserSystem(),
    buildProfile: async (dbUser) => makeProfileFromDbUser(dbUser),
    logLogin: async () => {},
    logoutAuth: async () => {},
    clearQueryCache: async () => {},
    getStoredActiveRole: (uid) => storage.get(`active_role_${uid}`) || null,
    toast: () => {},
    isStillAuthenticated: () => true,
    timeoutMs: 200,
    ...overrides
  };
};

async function runTests() {
  console.log("=== RUNNING AUTHENTICATION BOOTSTRAP & RECOVERY TEST SUITE (14 SCENARIOS) ===\n");

  // -------------------------------------------------------------------------
  // 1. Unauthenticated -> directed cleanly to login (loading ends, user null)
  // -------------------------------------------------------------------------
  console.log("1. Unauthenticated bootstrap -> unauthenticated (no hang):");
  {
    let cleared = false;
    const res = await verifyAuthenticatedSession(
      null,
      makeBaseDeps({
        clearQueryCache: async () => {
          cleared = true;
        }
      })
    );
    assert(res.outcome === "unauthenticated", "Unauthenticated session returns outcome='unauthenticated'");
    assert(cleared, "Unauthenticated session clears query cache cleanly");
  }

  // -------------------------------------------------------------------------
  // 2. Valid authenticated user -> enters without waiting for login_history
  // -------------------------------------------------------------------------
  console.log("\n2. Valid authenticated user -> enters without waiting for login_history:");
  {
    resetLoginAuditCooldownForTests();
    const neverResolves = new Promise<void>(() => {});
    const start = Date.now();
    const synced = await userService.syncUserOnLogin(
      { uid: "uid-valid-2", email: "guru2@smpalkarim.sch.id", displayName: "Guru Dua" },
      {
        getUser: async (uid) => makeUserSystem({ id: uid, userId: uid, teacherId: "T-002" }),
        updateLastLogin: async () => {},
        logLogin: () => neverResolves
      }
    );
    const sessionRes = await verifyAuthenticatedSession(
      { uid: "uid-valid-2", email: "guru2@smpalkarim.sch.id" },
      makeBaseDeps({
        syncUserOnLogin: async () => synced
      })
    );
    const elapsed = Date.now() - start;
    assert(elapsed < 100, `Bootstrap finished immediately (${elapsed}ms) despite pending login_history`);
    assert(sessionRes.outcome === "authenticated", "Authenticated outcome returned cleanly");
  }

  // -------------------------------------------------------------------------
  // 3. Slow Firestore updateDoc(lastLogin) -> still enters without blocking
  // -------------------------------------------------------------------------
  console.log("\n3. Slow Firestore updateDoc(lastLogin) -> still enters without blocking:");
  {
    resetLoginAuditCooldownForTests();
    const neverUpdateDoc = new Promise<void>(() => {});
    const start = Date.now();
    const synced = await userService.syncUserOnLogin(
      { uid: "uid-slow-update", email: "slow@smpalkarim.sch.id" },
      {
        getUser: async (uid) => makeUserSystem({ id: uid, userId: uid, teacherId: "T-003" }),
        updateLastLogin: () => neverUpdateDoc,
        logLogin: async () => {}
      }
    );
    const elapsed = Date.now() - start;
    assert(elapsed < 100, `syncUserOnLogin resolved in ${elapsed}ms without waiting on slow updateDoc`);
    assert(synced.teacherId === "T-003", "Verified profile fields preserved");
  }

  // -------------------------------------------------------------------------
  // 4. api.ipify.org abort/hang via real AbortController -> fallback 127.0.0.1
  // -------------------------------------------------------------------------
  console.log("\n4. api.ipify.org hang/abort via real AbortController -> fallback 127.0.0.1:");
  {
    let wasAborted = false;
    let writtenIp = "";
    const hangingFetch: typeof fetch = (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        if (init?.signal) {
          init.signal.addEventListener("abort", () => {
            wasAborted = true;
            reject(new Error("The operation was aborted."));
          });
        }
      });

    const start = Date.now();
    await userService.logLogin(
      "uid-ip-test",
      "ip@smpalkarim.sch.id",
      "IP Test",
      "Sukses",
      undefined,
      {
        fetchFn: hangingFetch,
        ipTimeoutMs: 40,
        writeHistoryDoc: async (payload) => {
          writtenIp = payload.ip;
        }
      }
    );
    const elapsed = Date.now() - start;
    assert(wasAborted, "Real AbortController aborted hanging api.ipify.org request");
    assert(writtenIp === "127.0.0.1", `Fallback IP is '127.0.0.1' (got '${writtenIp}')`);
    assert(elapsed < 300, `logLogin completed promptly in ${elapsed}ms`);
  }

  // -------------------------------------------------------------------------
  // 5. login_history addDoc failure -> enters safely without unhandled rejection
  // -------------------------------------------------------------------------
  console.log("\n5. login_history addDoc failure -> enters safely, no unhandled rejection:");
  {
    resetLoginAuditCooldownForTests();
    const synced = await userService.syncUserOnLogin(
      { uid: "uid-log-fail", email: "fail@smpalkarim.sch.id" },
      {
        getUser: async (uid) => makeUserSystem({ id: uid, userId: uid, teacherId: "T-005" }),
        updateLastLogin: async () => {},
        logLogin: async () => {
          throw new Error("Simulated login_history permission-denied");
        }
      }
    );
    await new Promise((r) => setTimeout(r, 20));
    assert(synced.userId === "uid-log-fail", "User entered safely when logLogin threw");
    assert(unhandledRejections.length === 0, "Zero unhandled rejections after failed logLogin");
  }

  // -------------------------------------------------------------------------
  // 6. logActivity failure -> enters/logs out safely without unhandled rejection
  // -------------------------------------------------------------------------
  console.log("\n6. logActivity failure -> register & best-effort logout safe:");
  {
    resetLoginAuditCooldownForTests();
    const syncedNew = await userService.syncUserOnLogin(
      { uid: "uid-new-actfail", email: "new@smpalkarim.sch.id", displayName: "New Teacher" },
      {
        getUser: async () => null,
        findTeacherByEmail: async () => ({ id: "T-NEW", name: "New Teacher" }),
        createUserDoc: async () => {},
        logRegisterActivity: async () => {
          throw new Error("Simulated activity_logs failure");
        },
        logLogin: async () => {}
      }
    );
    runBestEffort(
      Promise.reject(new Error("Simulated LOGOUT_USER failure")),
      "Simulated logout activity test"
    );
    await new Promise((r) => setTimeout(r, 20));
    assert(syncedNew.teacherId === "T-NEW", "First-time user synced with matched teacher despite logActivity failure");
    assert(unhandledRejections.length === 0, "Zero unhandled rejections after failed activity logs");
  }

  // -------------------------------------------------------------------------
  // 7. Missing Guru profile / empty teacherId -> NO automatic Guru access
  // -------------------------------------------------------------------------
  console.log("\n7. Missing Guru profile / empty teacherId -> rejected, no Guru access:");
  {
    let loggedOut = false;
    let loggedReason = "";
    const toastMsgs: string[] = [];

    resetLoginAuditCooldownForTests();
    let auditCalledForUnlinked = false;
    const unlinkedGuru = await userService.syncUserOnLogin(
      { uid: "uid-unlinked-guru", email: "unlinked@smpalkarim.sch.id" },
      {
        getUser: async (uid) => makeUserSystem({ id: uid, userId: uid, teacherId: null, role: "guru", roles: ["guru"] }),
        updateLastLogin: async () => {
          auditCalledForUnlinked = true;
        },
        logLogin: async () => {
          auditCalledForUnlinked = true;
        }
      }
    );
    assert(!auditCalledForUnlinked, "syncUserOnLogin did not emit Sukses audit for unlinked Guru");

    const res = await verifyAuthenticatedSession(
      { uid: "uid-unlinked-guru", email: "unlinked@smpalkarim.sch.id" },
      makeBaseDeps({
        syncUserOnLogin: async () => unlinkedGuru,
        logoutAuth: async () => {
          loggedOut = true;
        },
        logLogin: async (_u, _e, _n, status, reason) => {
          if (status === "Gagal") loggedReason = reason || "";
        },
        toast: (m) => toastMsgs.push(m)
      })
    );
    assert(res.outcome === "rejected", "Unlinked Guru session rejected");
    assert(loggedOut, "Unlinked Guru automatically signed out");
    assert(loggedReason.includes("Guru"), "Rejection logged with Guru reason");
    assert(toastMsgs.length === 1, "User notified of missing teacherId link");
  }

  // -------------------------------------------------------------------------
  // 8. Nonaktif & Ditangguhkan (plus empty/null) -> rejected
  // -------------------------------------------------------------------------
  console.log("\n8. Nonaktif & Ditangguhkan statuses -> rejected cleanly:");
  {
    for (const badStatus of ["Nonaktif", "Ditangguhkan", "Menunggu Aktivasi", "", null]) {
      let loggedOut = false;
      const res = await verifyAuthenticatedSession(
        { uid: `uid-status-${String(badStatus)}`, email: "inactive@smpalkarim.sch.id" },
        makeBaseDeps({
          syncUserOnLogin: async () => makeUserSystem({ status: badStatus as any }),
          logoutAuth: async () => {
            loggedOut = true;
          }
        })
      );
      assert(res.outcome === "rejected" && loggedOut, `Status '${String(badStatus)}' rejected & signed out`);
    }
    assert(isUserStatusActive({ status: undefined }) === true, "Legacy omitted status remains supported");
    assert(isUserStatusActive({ status: "Aktif", isDeleted: true }) === false, "Soft-deleted doc rejected");
  }

  // -------------------------------------------------------------------------
  // 9. Valid Guru -> teacherId preserved accurately
  // -------------------------------------------------------------------------
  console.log("\n9. Valid Guru -> teacherId preserved accurately:");
  {
    const res = await verifyAuthenticatedSession(
      { uid: "PSo0W3cV1Lc9mpfjCk7XIG89F6F3", email: "mahfudziah@smpalkarim.sch.id" },
      makeBaseDeps({
        syncUserOnLogin: async () =>
          makeUserSystem({
            id: "PSo0W3cV1Lc9mpfjCk7XIG89F6F3",
            userId: "PSo0W3cV1Lc9mpfjCk7XIG89F6F3",
            teacherId: "HbPaPMpYsAocAhDY10Vc",
            name: "Mahfudziah",
            role: "guru",
            roles: ["guru"]
          })
      })
    );
    assert(
      res.outcome === "authenticated" && res.user.teacherId === "HbPaPMpYsAocAhDY10Vc",
      "Valid Guru teacherId ('HbPaPMpYsAocAhDY10Vc') preserved through verification"
    );
  }

  // -------------------------------------------------------------------------
  // 10. Multi-role active_role_${uid} preserved (and invalid ignored)
  // -------------------------------------------------------------------------
  console.log("\n10. Multi-role active_role_${uid} preserved:");
  {
    const uid = "nfPAB6DKMGhyYjLpTplLSm3uMyn1";
    const resValid = await verifyAuthenticatedSession(
      { uid, email: "rakhman@smpalkarim.sch.id" },
      makeBaseDeps({
        syncUserOnLogin: async () =>
          makeUserSystem({
            id: uid,
            userId: uid,
            teacherId: "4lV8Pofm5hO3MS0Kt3vD",
            role: "wakil kepala sekolah",
            roles: ["admin", "wakil kepala sekolah", "guru"]
          }),
        getStoredActiveRole: (id) => (id === uid ? "guru" : null)
      })
    );
    assert(
      resValid.outcome === "authenticated" && resValid.user.role === "guru",
      "Stored valid active_role_uid ('guru') preserved for multi-role user"
    );

    const resInvalid = await verifyAuthenticatedSession(
      { uid, email: "rakhman@smpalkarim.sch.id" },
      makeBaseDeps({
        syncUserOnLogin: async () =>
          makeUserSystem({
            id: uid,
            userId: uid,
            teacherId: "4lV8Pofm5hO3MS0Kt3vD",
            role: "guru",
            roles: ["guru"]
          }),
        getStoredActiveRole: () => "admin"
      })
    );
    assert(
      resInvalid.outcome === "authenticated" && resInvalid.user.role === "guru",
      "Unauthorized stored active_role ('admin') ignored when not in user.roles"
    );
  }

  // -------------------------------------------------------------------------
  // 11. Refresh / cooldown dedupe prevents duplicate login audit spam
  // -------------------------------------------------------------------------
  console.log("\n11. Refresh & login-audit cooldown deduplication:");
  {
    resetLoginAuditCooldownForTests();
    let auditCount = 0;
    const deps = {
      getUser: async (uid: string) => makeUserSystem({ id: uid, userId: uid, teacherId: "T-011" }),
      updateLastLogin: async () => {
        auditCount++;
      },
      logLogin: async () => {
        auditCount++;
      }
    };
    await userService.syncUserOnLogin({ uid: "uid-cooldown", email: "c@smpalkarim.sch.id" }, deps);
    await userService.syncUserOnLogin({ uid: "uid-cooldown", email: "c@smpalkarim.sch.id" }, deps);
    assert(auditCount === 2, `First sync emitted 2 audit ops, second immediate sync skipped (total=${auditCount})`);
  }

  // -------------------------------------------------------------------------
  // 12. Logout clears query cache & state without blocking
  // -------------------------------------------------------------------------
  console.log("\n12. Logout cleans state & query cache cleanly:");
  {
    // Verify AuthContext source ensures non-blocking LOGOUT_USER & query cache clear
    const authCtxSrc = fs.readFileSync(path.resolve("src/contexts/AuthContext.tsx"), "utf-8");
    const hasBestEffortLogout = authCtxSrc.includes('runBestEffort(\n          userService.logActivity(') || authCtxSrc.includes('"LOGOUT_USER"');
    const clearsCacheOnLogout = authCtxSrc.includes("await clearQueryCache();") && authCtxSrc.includes("setUser(null);");
    assert(hasBestEffortLogout && clearsCacheOnLogout, "Logout dispatches LOGOUT_USER best-effort, clears query cache, and resets user");
  }

  // -------------------------------------------------------------------------
  // 13. Network timeout during syncUserOnLogin -> error/retry state, NO access
  // -------------------------------------------------------------------------
  console.log("\n13. Network timeout during syncUserOnLogin -> safe error outcome, never grants access:");
  {
    const neverSync = new Promise<UserSystem>(() => {});
    const start = Date.now();
    const res = await verifyAuthenticatedSession(
      { uid: "uid-timeout", email: "timeout@smpalkarim.sch.id" },
      makeBaseDeps({
        syncUserOnLogin: () => neverSync,
        timeoutMs: 50
      })
    );
    const elapsed = Date.now() - start;
    assert(res.outcome === "error", "Hung syncUserOnLogin times out to outcome='error' instead of hanging");
    assert(res.outcome === "error" && res.message.includes("batas waktu"), "Clear Indonesian timeout message returned");
    assert(elapsed < 250, `Timeout tripped promptly in ${elapsed}ms`);

    let withTimeoutCaught = false;
    try {
      await withTimeout(new Promise(() => {}), 25, "Batas waktu terlampaui");
    } catch (e: any) {
      withTimeoutCaught = e?.message === "Batas waktu terlampaui";
    }
    assert(withTimeoutCaught, "withTimeout rejects deterministically with clear message");
  }

  // -------------------------------------------------------------------------
  // 14. Offline/network error in syncUserOnLogin/getUser -> throws (no fake Aktif fallback)
  // -------------------------------------------------------------------------
  console.log("\n14. Offline/network failure in getUser -> throws error, never fabricates Aktif fallback:");
  {
    let syncThrew = false;
    try {
      await userService.syncUserOnLogin(
        { uid: "uid-offline", email: "offline@smpalkarim.sch.id" },
        {
          getUser: async () => {
            throw new Error("Failed to get document because the client is offline.");
          }
        }
      );
    } catch {
      syncThrew = true;
    }
    assert(syncThrew, "syncUserOnLogin propagates offline error instead of fabricating fallback user");

    const sessionRes = await verifyAuthenticatedSession(
      { uid: "uid-offline", email: "offline@smpalkarim.sch.id" },
      makeBaseDeps({
        syncUserOnLogin: async () => {
          throw new Error("Failed to get document because the client is offline.");
        }
      })
    );
    assert(sessionRes.outcome === "error", "verifyAuthenticatedSession returns error outcome (never grants fallback access)");
  }

  // -------------------------------------------------------------------------
  // Bonus: Verify Dev-only PWA guard & AuthContext/Login bypass removal
  // -------------------------------------------------------------------------
  console.log("\n15. Static structural checks (PWA dev guard & no login verification bypass):");
  {
    const pwaSrc = fs.readFileSync(path.resolve("src/contexts/PwaContext.tsx"), "utf-8");
    const authSrc = fs.readFileSync(path.resolve("src/contexts/AuthContext.tsx"), "utf-8");
    const userSvcSrc = fs.readFileSync(path.resolve("src/services/user.service.ts"), "utf-8");
    const firebaseCfgSrc = fs.readFileSync(path.resolve("src/firebase/config.ts"), "utf-8");

    assert(pwaSrc.includes("if (import.meta.env.DEV)"), "PwaContext checks import.meta.env.DEV to guard SW in dev mode");
    assert(pwaSrc.includes("reg.unregister()"), "PwaContext unregisters active SWs in dev mode");
    assert(
      !authSrc.includes('console.warn("Could not retrieve user document because of offline/network status during login:"'),
      "AuthContext.login no longer swallows getUser verification errors to bypass Firestore checks"
    );
    assert(
      !userSvcSrc.includes("returning temporary offline fallback profile"),
      "userService.getUser no longer returns fabricated offline fallback profile"
    );
    assert(authSrc.includes("Coba Lagi") && authSrc.includes("Kembali ke Halaman Login"), "AuthContext provides retry & login-return recovery UI");
    assert(
      firebaseCfgSrc.includes("experimentalAutoDetectLongPolling: true") && !firebaseCfgSrc.includes("persistentMultipleTabManager"),
      "firebase/config.ts enables experimentalAutoDetectLongPolling and avoids persistentMultipleTabManager lock hangs"
    );
  }

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed, ${unhandledRejections.length} unhandled rejections ===`);
  if (failed > 0 || unhandledRejections.length > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test runner crashed:", err);
  process.exit(1);
});
