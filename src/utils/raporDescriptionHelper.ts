import { ERaporAssessmentTpItem } from "../types/eRapor.types";

export type CompetencyCategory = "PERLU_PENINGKATAN" | "BAIK" | "SANGAT_BAIK" | "BELUM_DINILAI";

const DEFAULT_FALLBACK_KKM = 75;

/**
 * Resolves a valid numeric KKM (0-100), falling back safely only when subject KKM is unavailable.
 */
export function resolveEffectiveKkm(rawKkm?: number | string | null): number {
  if (rawKkm === null || rawKkm === undefined || rawKkm === "") {
    return DEFAULT_FALLBACK_KKM;
  }
  const num = Number(rawKkm);
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    return DEFAULT_FALLBACK_KKM;
  }
  return num;
}

/**
 * Detects whether a token looks like a technical identifier (Firestore doc ID, Firebase UID, UUID, TP ID, etc.)
 * rather than natural Indonesian prose.
 */
export function looksLikeTechnicalIdentifier(
  rawValue: string | null | undefined,
  knownIds: string[] = []
): boolean {
  const value = (rawValue || "").trim();
  if (!value) return true;

  // Direct match against known technical IDs (subjectId, tpId, studentId, etc.)
  const normalizedKnown = knownIds
    .map((id) => (id || "").trim())
    .filter((id) => id.length >= 6);
  if (normalizedKnown.some((id) => value === id || value.includes(id))) {
    return true;
  }

  // UUID pattern
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    return true;
  }

  // Ephemeral / prefixed technical IDs
  if (/^(ephemeral_tp_|tp_|subj_|cls_|ay_|sem_|doc[-_]|uid[-_])/i.test(value)) {
    return true;
  }

  // Bare TP / KD / CP / ATP code without prose (e.g. "TP 1", "TP-02", "KD 3.1")
  if (/^(TP|KD|CP|ATP)\s*[-_.]?\s*\d+(?:\.\d+)?[a-z]?$/i.test(value)) {
    return true;
  }

  // Single token (no spaces) that looks like a Firestore auto-ID / Firebase UID
  // Note: pure lowercase Indonesian words like "kewarganegaraan" have no uppercase or digits.
  if (!/\s/.test(value)) {
    const hasDigit = /\d/.test(value);
    const hasLower = /[a-z]/.test(value);
    const hasUpper = /[A-Z]/.test(value);
    if (/^[A-Za-z0-9_-]{12,}$/.test(value) && ((hasLower && hasUpper) || (hasDigit && (hasLower || hasUpper)) || value.includes("_"))) {
      return true;
    }
  }

  // Any embedded Firestore-like random token inside text (e.g., 16+ chars with mixed case + digit or 18+ alphanumeric mixed case)
  const tokens = value.split(/[\s.,;:!?()[\]"']+/).filter(Boolean);
  for (const tok of tokens) {
    if (tok.length >= 14 && /^[A-Za-z0-9_-]+$/.test(tok)) {
      const hasDigit = /\d/.test(tok);
      const hasLower = /[a-z]/.test(tok);
      const hasUpper = /[A-Z]/.test(tok);
      if ((hasLower && hasUpper && hasDigit) || (tok.length >= 16 && hasLower && hasUpper)) {
        return true;
      }
      if (tok.includes("_") && (hasDigit || tok.length >= 16)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Returns a clean human-readable subject name, never leaking Firestore doc IDs.
 */
export function sanitizeSubjectDisplayName(
  subjectName: string | null | undefined,
  subjectId?: string | null
): string {
  const trimmed = (subjectName || "").trim();
  const knownIds = subjectId ? [subjectId] : [];
  if (!trimmed || trimmed === "-" || looksLikeTechnicalIdentifier(trimmed, knownIds)) {
    return "mata pelajaran terkait";
  }
  return trimmed.replace(/\.+$/, "");
}

/**
 * Checks whether a TP title is a generic auto-generated placeholder from ERaporTeacherInput.
 */
function isGenericEphemeralTpTitle(title: string): boolean {
  const lower = title.trim().toLowerCase();
  return (
    lower.startsWith("memahami konsep dasar materi ") ||
    lower.startsWith("menerapkan latihan materi ") ||
    lower.startsWith("evaluasi pemahaman materi ") ||
    lower.startsWith("praktik dan penugasan materi ")
  );
}

/**
 * Checks whether a TP title is genuine descriptive competency text usable in report card prose.
 */
export function isValidTpDescription(
  tpTitle: string | null | undefined,
  knownIds: string[] = []
): boolean {
  const cleaned = (tpTitle || "").trim();
  if (!cleaned || cleaned.length < 4 || cleaned === "-") return false;
  if (looksLikeTechnicalIdentifier(cleaned, knownIds)) return false;
  if (isGenericEphemeralTpTitle(cleaned)) return false;
  // Require at least two alphabetic characters
  if (!/[a-zA-Z]{2,}/.test(cleaned)) return false;
  return true;
}

/**
 * Detects invalid, technical-ID-leaking, or legacy broken auto-generated descriptions.
 */
export function isCorruptedOrLegacyReportDescription(
  description: string | null | undefined,
  knownIds: string[] = []
): boolean {
  const text = (description || "").trim();
  if (!text || text === "-") return true;

  // Legacy broken placeholder pattern: "Telah mengikuti pembelajaran <ID/Mata Pelajaran>."
  if (/^Telah mengikuti pembelajaran\s+.+$/i.test(text)) {
    return true;
  }

  // Legacy all-caps template: "Menunjukkan penguasaan yang SANGAT BAIK dalam ..." or "BAIK dalam ..."
  if (/\bSANGAT BAIK\b/.test(text) || /\bpenguasaan BAIK\b/.test(text)) {
    return true;
  }

  // Technical identifiers / Firestore auto-IDs / UIDs / bare TP codes
  if (looksLikeTechnicalIdentifier(text, knownIds)) {
    return true;
  }

  return false;
}

/**
 * Classifies finalScore against the subject's effective KKM.
 */
export function classifyScoreByKkm(
  finalScore: number | null | undefined,
  kkm: number
): CompetencyCategory {
  if (finalScore === null || finalScore === undefined || !Number.isFinite(Number(finalScore))) {
    return "BELUM_DINILAI";
  }
  const score = Number(finalScore);
  if (score < kkm) return "PERLU_PENINGKATAN";
  if (score === kkm) return "BAIK";
  return "SANGAT_BAIK";
}

function formatTopicPhrase(rawTitle: string): string {
  const cleaned = rawTitle.trim().replace(/\.+$/, "");
  if (!cleaned) return "";
  // Preserve uppercase acronyms (e.g., "Pancasila", "IPA", "Al-Qur'an", "KKM")
  const firstWord = cleaned.split(/\s+/)[0] || "";
  if (firstWord.length > 1 && firstWord === firstWord.toUpperCase()) {
    return cleaned;
  }
  return cleaned.charAt(0).toLowerCase() + cleaned.slice(1);
}

function joinTopicsNatural(topics: string[]): string {
  if (topics.length === 0) return "";
  if (topics.length === 1) return topics[0];
  if (topics.length === 2) return `${topics[0]} dan ${topics[1]}`;
  return `${topics.slice(0, -1).join(", ")}, serta ${topics[topics.length - 1]}`;
}

/**
 * Generates formal, communicative Indonesian report card description based on:
 * - finalScore vs actual subject KKM
 * - sanitized subject name
 * - valid, deduplicated TP descriptions (when available)
 */
export function generateCompetencyDescription(params: {
  tpScores?: ERaporAssessmentTpItem[] | null;
  subjectName?: string | null;
  subjectId?: string | null;
  finalScore: number | null | undefined;
  kkm?: number | string | null;
}): string {
  const { tpScores = [], subjectName, subjectId, finalScore, kkm } = params;
  const effectiveKkm = resolveEffectiveKkm(kkm);
  const category = classifyScoreByKkm(finalScore, effectiveKkm);

  if (category === "BELUM_DINILAI") {
    return "Belum ada penilaian.";
  }

  const cleanSubject = sanitizeSubjectDisplayName(subjectName, subjectId);
  const subjectPart =
    cleanSubject === "mata pelajaran terkait"
      ? "mata pelajaran ini"
      : cleanSubject;

  // Base formal Indonesian sentence per category
  const baseSentence =
    category === "PERLU_PENINGKATAN"
      ? `Ananda perlu meningkatkan pemahaman dan penguasaan kompetensi dalam pembelajaran ${subjectPart}`
      : category === "BAIK"
      ? `Ananda telah menunjukkan pemahaman yang baik dalam pembelajaran ${subjectPart}`
      : `Ananda menunjukkan penguasaan kompetensi yang sangat baik dalam pembelajaran ${subjectPart}`;

  // Extract valid, scored TP items and deduplicate repeated topics
  const knownIds = [
    ...(subjectId ? [subjectId] : []),
    ...((tpScores || []).map((t) => t?.tpId || "").filter(Boolean))
  ];

  const validScoredTps = (tpScores || [])
    .filter((t) => t && t.score !== null && t.score !== undefined && Number.isFinite(Number(t.score)))
    .filter((t) => isValidTpDescription(t.tpTitle, knownIds))
    .map((t) => ({
      score: Number(t.score),
      title: formatTopicPhrase(t.tpTitle || ""),
      normKey: (t.tpTitle || "").trim().toLowerCase().replace(/\.+$/, "")
    }))
    .filter((t) => t.title.length > 0);

  // Deduplicate by normalized TP text (keep highest score representative for identical titles)
  const dedupMap = new Map<string, { score: number; title: string }>();
  for (const item of validScoredTps) {
    const existing = dedupMap.get(item.normKey);
    if (!existing || item.score > existing.score) {
      dedupMap.set(item.normKey, { score: item.score, title: item.title });
    }
  }
  const uniqueTps = Array.from(dedupMap.values());

  if (uniqueTps.length === 0) {
    return `${baseSentence}.`;
  }

  const strongTps = uniqueTps
    .filter((t) => t.score >= effectiveKkm)
    .sort((a, b) => b.score - a.score);
  const weakTps = uniqueTps
    .filter((t) => t.score < effectiveKkm)
    .sort((a, b) => a.score - b.score);

  const topStrongTopics = strongTps.slice(0, 2).map((t) => t.title);
  const topWeakTopics = weakTps.slice(0, 2).map((t) => t.title);

  if (category === "SANGAT_BAIK") {
    let sentence =
      topStrongTopics.length > 0
        ? `${baseSentence}, khususnya pada materi ${joinTopicsNatural(topStrongTopics)}.`
        : `${baseSentence}.`;
    if (topWeakTopics.length > 0) {
      sentence += ` Meskipun demikian, Ananda tetap perlu memperkuat penguasaan pada materi ${joinTopicsNatural(topWeakTopics)}.`;
    }
    return sentence;
  }

  if (category === "BAIK") {
    if (topStrongTopics.length > 0 && topWeakTopics.length > 0) {
      return `${baseSentence}, terutama pada materi ${joinTopicsNatural(topStrongTopics)}, serta perlu terus berlatih pada materi ${joinTopicsNatural(topWeakTopics)}.`;
    }
    if (topStrongTopics.length > 0) {
      return `${baseSentence}, khususnya pada materi ${joinTopicsNatural(topStrongTopics)}.`;
    }
    if (topWeakTopics.length > 0) {
      return `${baseSentence}, dengan tetap memperkuat materi ${joinTopicsNatural(topWeakTopics)}.`;
    }
    return `${baseSentence}.`;
  }

  // PERLU_PENINGKATAN
  if (topWeakTopics.length > 0 && topStrongTopics.length > 0) {
    return `${baseSentence}, terutama pada materi ${joinTopicsNatural(topWeakTopics)}, meskipun telah menunjukkan capaian cukup baik pada materi ${joinTopicsNatural(topStrongTopics)}.`;
  }
  if (topWeakTopics.length > 0) {
    return `${baseSentence}, khususnya pada materi ${joinTopicsNatural(topWeakTopics)}.`;
  }
  if (topStrongTopics.length > 0) {
    return `${baseSentence}, sementara pada materi ${joinTopicsNatural(topStrongTopics)} telah menunjukkan penguasaan yang cukup baik.`;
  }
  return `${baseSentence}.`;
}

/**
 * Resolves the final report description for display or persistence:
 * preserves valid teacher-written descriptions, and seamlessly replaces empty,
 * ID-leaking, or legacy broken descriptions with clean KKM-based Indonesian prose.
 */
export function resolveReportCompetencyDescription(params: {
  storedDescription?: string | null;
  tpScores?: ERaporAssessmentTpItem[] | null;
  subjectName?: string | null;
  subjectId?: string | null;
  finalScore: number | null | undefined;
  kkm?: number | string | null;
}): string {
  const { storedDescription, tpScores, subjectName, subjectId, finalScore, kkm } = params;

  if (finalScore === null || finalScore === undefined || !Number.isFinite(Number(finalScore))) {
    return "Belum ada penilaian.";
  }

  const knownIds = [
    ...(subjectId ? [subjectId] : []),
    ...((tpScores || []).map((t) => t?.tpId || "").filter(Boolean))
  ];

  const trimmed = (storedDescription || "").trim();
  if (trimmed && !isCorruptedOrLegacyReportDescription(trimmed, knownIds)) {
    return trimmed;
  }

  return generateCompetencyDescription({
    tpScores,
    subjectName,
    subjectId,
    finalScore,
    kkm
  });
}
