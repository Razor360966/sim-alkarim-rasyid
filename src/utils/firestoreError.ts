export type FirestoreErrorKind =
  | "permission-denied"
  | "failed-precondition"
  | "not-found"
  | "unauthenticated"
  | "unavailable"
  | "unknown";

function extractErrorCodeAndMessage(err: unknown): { code: string; message: string } {
  if (!err || typeof err !== "object") {
    return { code: "", message: typeof err === "string" ? err : "" };
  }
  const anyErr = err as Record<string, any>;
  const code = typeof anyErr.code === "string" ? anyErr.code.toLowerCase() : "";
  const message = typeof anyErr.message === "string" ? anyErr.message : "";
  return { code, message };
}

export function classifyFirestoreError(err: unknown): FirestoreErrorKind {
  const { code, message } = extractErrorCodeAndMessage(err);
  const lowerMsg = message.toLowerCase();

  if (
    code === "permission-denied" ||
    code.endsWith("/permission-denied") ||
    lowerMsg.includes("missing or insufficient permissions") ||
    lowerMsg.includes("permission-denied")
  ) {
    return "permission-denied";
  }

  if (
    code === "failed-precondition" ||
    code.endsWith("/failed-precondition") ||
    lowerMsg.includes("failed-precondition") ||
    lowerMsg.includes("requires an index") ||
    lowerMsg.includes("the query requires an index")
  ) {
    return "failed-precondition";
  }

  if (code === "not-found" || code.endsWith("/not-found")) {
    return "not-found";
  }

  if (
    code === "unauthenticated" ||
    code.endsWith("/unauthenticated") ||
    lowerMsg.includes("unauthenticated")
  ) {
    return "unauthenticated";
  }

  if (
    code === "unavailable" ||
    code.endsWith("/unavailable") ||
    lowerMsg.includes("failed to get document because the client is offline") ||
    lowerMsg.includes("unavailable")
  ) {
    return "unavailable";
  }

  return "unknown";
}

export function isPermissionDeniedFirestoreError(err: unknown): boolean {
  return classifyFirestoreError(err) === "permission-denied";
}

export function formatFirestoreErrorMessage(
  err: unknown,
  contextLabel: string,
  permissionHint?: string
): string {
  const kind = classifyFirestoreError(err);
  const { message } = extractErrorCodeAndMessage(err);

  if (kind === "permission-denied") {
    const hintText = permissionHint ? ` ${permissionHint}` : "";
    return `Akses ditolak (permission-denied) saat ${contextLabel}.${hintText}`;
  }

  if (kind === "failed-precondition") {
    return `Konfigurasi/indeks database belum siap (failed-precondition) saat ${contextLabel}. Hubungi Administrator untuk memeriksa indeks Firestore.`;
  }

  if (kind === "not-found") {
    return `Data ${contextLabel} tidak ditemukan (not-found).`;
  }

  if (kind === "unauthenticated") {
    return `Sesi login Anda tidak valid atau telah berakhir (unauthenticated) saat ${contextLabel}. Silakan login ulang.`;
  }

  if (kind === "unavailable") {
    return `Koneksi ke server database sedang terganggu (unavailable) saat ${contextLabel}. Periksa koneksi internet Anda lalu coba lagi.`;
  }

  if (message && !message.includes("FirebaseError")) {
    return message;
  }

  return `Gagal memproses ${contextLabel}. Silakan muat ulang atau hubungi Administrator.`;
}
