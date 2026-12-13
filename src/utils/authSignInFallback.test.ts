import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  authService,
  AuthServiceError,
  classifyFirebaseSignInError
} from "../services/authService";

test("classifyFirebaseSignInError maps auth/operation-not-allowed and common sign-in codes clearly", () => {
  const opNotAllowed = classifyFirebaseSignInError({
    code: "auth/operation-not-allowed",
    message: "Firebase: Error (auth/operation-not-allowed)."
  });
  assert.ok(opNotAllowed instanceof AuthServiceError);
  assert.equal(opNotAllowed.code, "auth/operation-not-allowed");
  assert.ok(opNotAllowed.message.includes("Google"));
  assert.ok(opNotAllowed.message.includes("Email/Password"));

  const invalidCred = classifyFirebaseSignInError({ code: "auth/invalid-credential" });
  assert.equal(invalidCred.code, "auth/invalid-credential");
  assert.equal(invalidCred.message, "Email/Username atau kata sandi salah.");

  const popupClosed = classifyFirebaseSignInError({ code: "auth/popup-closed-by-user" });
  assert.equal(popupClosed.code, "auth/popup-closed-by-user");
  assert.ok(popupClosed.message.includes("dibatalkan"));

  const popupBlocked = classifyFirebaseSignInError({ code: "auth/popup-blocked" });
  assert.equal(popupBlocked.code, "auth/popup-blocked");
  assert.ok(popupBlocked.message.includes("Popup"));
});

test("authService.authenticate converts auth/operation-not-allowed into descriptive AuthServiceError", async () => {
  await assert.rejects(
    async () => {
      await authService.authenticate("razor6155@gmail.com", "secret123", {
        signIn: async () => {
          const err: any = new Error("Firebase: Error (auth/operation-not-allowed).");
          err.code = "auth/operation-not-allowed";
          throw err;
        }
      });
    },
    (err: any) => {
      assert.ok(err instanceof AuthServiceError);
      assert.equal(err.code, "auth/operation-not-allowed");
      assert.ok(err.message.includes("Masuk") || err.message.includes("Google"));
      return true;
    }
  );
});

test("authService.authenticateWithGoogle authenticates and maps popup cancellation safely", async () => {
  const user = await authService.authenticateWithGoogle({
    signInWithGoogle: async () => ({
      user: { uid: "uid-google-1", email: "razor6155@gmail.com" } as any
    })
  });
  assert.equal(user.uid, "uid-google-1");
  assert.equal(user.email, "razor6155@gmail.com");

  await assert.rejects(
    async () => {
      await authService.authenticateWithGoogle({
        signInWithGoogle: async () => {
          const err: any = new Error("Firebase: Error (auth/popup-closed-by-user).");
          err.code = "auth/popup-closed-by-user";
          throw err;
        }
      });
    },
    (err: any) => {
      assert.ok(err instanceof AuthServiceError);
      assert.equal(err.code, "auth/popup-closed-by-user");
      return true;
    }
  );
});

test("Login.tsx and AuthContext.tsx wire Google Sign-In and auth/operation-not-allowed guidance", () => {
  const loginSrc = fs.readFileSync(path.resolve("src/pages/Login.tsx"), "utf8");
  assert.ok(loginSrc.includes("loginWithGoogle"));
  assert.ok(loginSrc.includes("Masuk dengan Google"));
  assert.ok(loginSrc.includes("auth/operation-not-allowed"));
  assert.ok(loginSrc.includes("authNotice"));

  const authCtxSrc = fs.readFileSync(path.resolve("src/contexts/AuthContext.tsx"), "utf8");
  assert.ok(authCtxSrc.includes("loginWithGoogle"));
  assert.ok(authCtxSrc.includes("authService.authenticateWithGoogle"));
});
