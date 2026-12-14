import { ERaporAssessmentTpItem } from "../types/eRapor.types";

export type CompetencyCategory =
  | "PERLU_PENINGKATAN"
  | "BAIK"
  | "SANGAT_BAIK"
  | "BELUM_DINILAI"
  | "KKM_TIDAK_TERSEDIA";

/**
 * Resolves a valid numeric KKM (0-100).
 * Returns null when KKM is genuinely absent/invalid so callers never silently
 * fabricate a misleading competency predicate without an actual subject KKM.
 */
export function resolveEffectiveKkm(rawKkm?: number | string | null): number | null {
  if (rawKkm === null || rawKkm === undefined || rawKkm === "") {
    return null;
  }
  const num = Number(rawKkm);
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    return null;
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
    if (
      /^[A-Za-z0-9_-]{12,}$/.test(value) &&
      ((hasLower && hasUpper) || (hasDigit && (hasLower || hasUpper)) || value.includes("_"))
    ) {
      return true;
    }
  }

  // Any embedded Firestore-like random token inside text (e.g., 14+ chars mixed case + digit or 16+ mixed case)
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
 * Detects stale unassessed / missing-KKM placeholder strings that were previously persisted
 * before scores or KKM were filled, so they are never treated as custom teacher prose once
 * a valid finalScore (and KKM) exists.
 */
export function isUnassessedPlaceholderDescription(
  description: string | null | undefined
): boolean {
  const text = (description || "").trim();
  if (!text || text === "-") return true;

  if (/^Belum\s+(ada\s+penilaian|ada\s+nilai|dinilai)\.?$/i.test(text)) {
    return true;
  }

  if (
    /^Capaian\s+kompetensi\s+pada\s+pembelajaran\s+.+\s+belum\s+dapat\s+ditentukan\s+karena\s+KKM\s+belum\s+tersedia\.?$/i.test(
      text
    )
  ) {
    return true;
  }

  return false;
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

  // Stale unassessed placeholder (e.g. "Belum ada penilaian." saved before scores were filled)
  if (isUnassessedPlaceholderDescription(text)) {
    return true;
  }

  // Legacy broken placeholder pattern: "Telah mengikuti pembelajaran <ID/Mata Pelajaran>."
  if (/^Telah mengikuti pembelajaran\s+.+$/i.test(text)) {
    return true;
  }

  // Legacy all-caps template: "Menunjukkan penguasaan yang SANGAT BAIK dalam ..." or "BAIK dalam ..."
  if (/\bSANGAT BAIK\b/.test(text) || /\bpenguasaan BAIK\b/.test(text)) {
    return true;
  }

  // Older auto-generated templates (including previous "Ananda ..." phrasing) should be refreshed
  // so every report reflects the current canonical KKM rules and phrasing.
  if (
    /^Ananda\s+(perlu meningkatkan|telah menunjukkan|menunjukkan penguasaan)/i.test(text) ||
    /^(Perlu meningkatkan pemahaman dan penguasaan kompetensi|Telah menunjukkan pemahaman yang baik|Menunjukkan penguasaan kompetensi yang sangat baik)\s+(pada|dalam)\s+pembelajaran\b/i.test(
      text
    )
  ) {
    return true;
  }

  // Technical identifiers / Firestore auto-IDs / UIDs / bare TP codes
  if (looksLikeTechnicalIdentifier(text, knownIds)) {
    return true;
  }

  return false;
}

/**
 * Detects whether a stored description contradicts the actual finalScore vs KKM category.
 * Prevents stale/misaligned descriptions (e.g., score 72 < KKM 75 claiming "sangat baik").
 */
export function doesDescriptionContradictCategory(
  description: string | null | undefined,
  category: CompetencyCategory
): boolean {
  const text = (description || "").trim();
  if (!text) return true;

  const claimsSangatBaik =
    /\bsangat\s+baik\b|\bsangat\s+menguasai\b|\bsangat\s+mahir\b|\bsangat\s+tinggi\b/i.test(text);
  const claimsBaikTuntas =
    /\bpemahaman\s+yang\s+baik\b|\bpenguasaan\s+(yang\s+)?baik\b|\bkompetensi\s+yang\s+baik\b|\btelah\s+tuntas\b/i.test(
      text
    );
  const claimsPerluPeningkatan =
    /\bperlu\s+meningkatkan\b|\bperlu\s+bimbingan\b|\bbelum\s+tuntas\b|\bkurang\s+memahami\b/i.test(
      text
    );
  const claimsBelumDinilai =
    /\bbelum\s+ada\s+penilaian\b|\bbelum\s+dinilai\b|\bbelum\s+ada\s+nilai\b/i.test(text);

  if (category === "BELUM_DINILAI" || category === "KKM_TIDAK_TERSEDIA") {
    return claimsSangatBaik || claimsBaikTuntas || claimsPerluPeningkatan;
  }
  if (category === "PERLU_PENINGKATAN") {
    // Score < KKM must NEVER claim "Sangat Baik", full "Baik / Tuntas", or "Belum ada penilaian"
    return claimsSangatBaik || claimsBaikTuntas || claimsBelumDinilai;
  }
  if (category === "BAIK") {
    // Score == KKM must NEVER claim "Sangat Baik", "Perlu Meningkatkan", or "Belum ada penilaian"
    return claimsSangatBaik || claimsPerluPeningkatan || claimsBelumDinilai;
  }
  if (category === "SANGAT_BAIK") {
    // Score > KKM must NEVER claim overall "Perlu Meningkatkan" / "Belum Tuntas" or "Belum ada penilaian"
    return claimsPerluPeningkatan || claimsBelumDinilai;
  }
  return false;
}

/**
 * Classifies finalScore against the subject's effective KKM.
 */
export function classifyScoreByKkm(
  finalScore: number | null | undefined,
  kkm: number | null | undefined
): CompetencyCategory {
  if (finalScore === null || finalScore === undefined || !Number.isFinite(Number(finalScore))) {
    return "BELUM_DINILAI";
  }
  const effectiveKkm = resolveEffectiveKkm(kkm);
  if (effectiveKkm === null) {
    return "KKM_TIDAK_TERSEDIA";
  }
  const score = Number(finalScore);
  if (score < effectiveKkm) return "PERLU_PENINGKATAN";
  if (score === effectiveKkm) return "BAIK";
  return "SANGAT_BAIK";
}

function formatTopicPhrase(rawTitle: string): string {
  const cleaned = rawTitle.trim().replace(/\.+$/, "");
  if (!cleaned) return "";
  // Preserve uppercase acronyms (e.g., "Pancasila", "IPA", "Al-Qur'an", "KKM", "HTML")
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

export interface ExtendedTpScoreItem extends ERaporAssessmentTpItem {
  subjectId?: string;
}

/**
 * Filters TP items to strictly those belonging to the target subjectId (when ownership metadata
 * or validTpIds are provided), preventing cross-subject TP contamination.
 */
export function filterTpItemsForSubject(
  tpScores: ExtendedTpScoreItem[] | null | undefined,
  subjectId?: string | null,
  validTpIds?: Set<string> | string[] | null
): ExtendedTpScoreItem[] {
  const items = Array.isArray(tpScores) ? tpScores : [];
  const allowedSet =
    validTpIds instanceof Set
      ? validTpIds
      : Array.isArray(validTpIds) && validTpIds.length > 0
      ? new Set(validTpIds)
      : null;

  return items.filter((item) => {
    if (!item) return false;
    // If TP item carries an explicit subjectId, it MUST match this subjectId
    if (subjectId && item.subjectId && item.subjectId !== subjectId) {
      return false;
    }
    // If authoritative TP IDs for this subject were loaded, exclude TPs from other subjects
    // (still allow ephemeral_tp_* placeholders to be handled by isValidTpDescription)
    if (
      allowedSet &&
      allowedSet.size > 0 &&
      item.tpId &&
      !item.tpId.startsWith("ephemeral_tp_") &&
      !allowedSet.has(item.tpId)
    ) {
      return false;
    }
    return true;
  });
}

/**
 * Generates formal, communicative Indonesian Rapor Umum competency description based on:
 * - finalScore vs actual subject KKM (by subjectId)
 * - sanitized subject name
 * - valid, deduplicated, subject-owned TP descriptions (when available)
 *
 * Canonical KKM rules:
 * - finalScore < KKM  => "Perlu meningkatkan pemahaman dan penguasaan kompetensi pada pembelajaran [mapel]."
 * - finalScore == KKM => "Telah menunjukkan pemahaman yang baik dalam pembelajaran [mapel]."
 * - finalScore > KKM  => "Menunjukkan penguasaan kompetensi yang sangat baik dalam pembelajaran [mapel]."
 */
export function generateCompetencyDescription(params: {
  tpScores?: ExtendedTpScoreItem[] | null;
  subjectName?: string | null;
  subjectId?: string | null;
  finalScore: number | null | undefined;
  kkm?: number | string | null;
  validTpIds?: Set<string> | string[] | null;
}): string {
  const { tpScores = [], subjectName, subjectId, finalScore, kkm, validTpIds } = params;
  const effectiveKkm = resolveEffectiveKkm(kkm);
  const category = classifyScoreByKkm(finalScore, effectiveKkm);

  if (category === "BELUM_DINILAI") {
    return "Belum ada penilaian.";
  }

  const cleanSubject = sanitizeSubjectDisplayName(subjectName, subjectId);
  const subjectPart =
    cleanSubject === "mata pelajaran terkait" ? "mata pelajaran ini" : cleanSubject;

  if (category === "KKM_TIDAK_TERSEDIA" || effectiveKkm === null) {
    return `Capaian kompetensi pada pembelajaran ${subjectPart} belum dapat ditentukan karena KKM belum tersedia.`;
  }

  // Canonical formal Indonesian base sentence per KKM category
  const baseSentence =
    category === "PERLU_PENINGKATAN"
      ? `Perlu meningkatkan pemahaman dan penguasaan kompetensi pada pembelajaran ${subjectPart}`
      : category === "BAIK"
      ? `Telah menunjukkan pemahaman yang baik dalam pembelajaran ${subjectPart}`
      : `Menunjukkan penguasaan kompetensi yang sangat baik dalam pembelajaran ${subjectPart}`;

  // Filter strictly to TPs belonging to this subjectId, then validate and deduplicate
  const subjectOwnedTps = filterTpItemsForSubject(tpScores, subjectId, validTpIds);
  const knownIds = [
    ...(subjectId ? [subjectId] : []),
    ...subjectOwnedTps.map((t) => t?.tpId || "").filter(Boolean)
  ];

  const validScoredTps = subjectOwnedTps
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
      sentence += ` Meskipun demikian, tetap perlu memperkuat penguasaan pada materi ${joinTopicsNatural(topWeakTopics)}.`;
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

  // PERLU_PENINGKATAN (score < KKM): never praise as "Sangat Baik"
  if (topWeakTopics.length > 0 && topStrongTopics.length > 0) {
    return `${baseSentence}, terutama pada materi ${joinTopicsNatural(topWeakTopics)}, meskipun telah menunjukkan capaian cukup baik pada materi ${joinTopicsNatural(topStrongTopics)}.`;
  }
  if (topWeakTopics.length > 0) {
    return `${baseSentence}, khususnya pada materi ${joinTopicsNatural(topWeakTopics)}.`;
  }
  if (topStrongTopics.length > 0) {
    return `${baseSentence}, sementara pada materi ${joinTopicsNatural(topStrongTopics)} telah menunjukkan capaian yang cukup baik.`;
  }
  return `${baseSentence}.`;
}

/**
 * Resolves the final Rapor Umum competency description for display or persistence:
 * - Always rejects empty, ID-leaking, legacy, or KKM-contradictory stored descriptions
 * - Preserves genuinely custom teacher-written descriptions ONLY when clean AND consistent with finalScore vs KKM
 * - Never fabricates descriptions if finalScore or KKM is missing
 */
export function resolveReportCompetencyDescription(params: {
  storedDescription?: string | null;
  tpScores?: ExtendedTpScoreItem[] | null;
  subjectName?: string | null;
  subjectId?: string | null;
  finalScore: number | null | undefined;
  kkm?: number | string | null;
  validTpIds?: Set<string> | string[] | null;
}): string {
  const { storedDescription, tpScores, subjectName, subjectId, finalScore, kkm, validTpIds } = params;

  if (finalScore === null || finalScore === undefined || !Number.isFinite(Number(finalScore))) {
    return "Belum ada penilaian.";
  }

  const effectiveKkm = resolveEffectiveKkm(kkm);
  const category = classifyScoreByKkm(finalScore, effectiveKkm);

  if (category === "KKM_TIDAK_TERSEDIA") {
    return generateCompetencyDescription({
      tpScores,
      subjectName,
      subjectId,
      finalScore,
      kkm: null,
      validTpIds
    });
  }

  const knownIds = [
    ...(subjectId ? [subjectId] : []),
    ...((tpScores || []).map((t) => t?.tpId || "").filter(Boolean))
  ];

  const trimmed = (storedDescription || "").trim();
  if (
    trimmed &&
    !isCorruptedOrLegacyReportDescription(trimmed, knownIds) &&
    !doesDescriptionContradictCategory(trimmed, category)
  ) {
    return trimmed;
  }

  return generateCompetencyDescription({
    tpScores,
    subjectName,
    subjectId,
    finalScore,
    kkm: effectiveKkm,
    validTpIds
  });
}

/**
 * Resolves Ketercapaian Kompetensi specifically for Rapor Pondok.
 * Preserves teacher-written Pondok ketercapaian and NEVER applies Rapor Umum KKM competency prose.
 */
export function resolvePondokKetercapaianDescription(params: {
  storedKetercapaian?: string | null;
  subjectName?: string | null;
  subjectId?: string | null;
  finalScore: number | null | undefined;
}): string {
  const { storedKetercapaian, subjectName, subjectId, finalScore } = params;

  if (finalScore === null || finalScore === undefined || !Number.isFinite(Number(finalScore))) {
    return "Belum ada penilaian.";
  }

  const knownIds = subjectId ? [subjectId] : [];
  const trimmed = (storedKetercapaian || "").trim();

  if (
    trimmed &&
    trimmed !== "-" &&
    !isUnassessedPlaceholderDescription(trimmed) &&
    !looksLikeTechnicalIdentifier(trimmed, knownIds)
  ) {
    return trimmed;
  }

  const cleanSubject = sanitizeSubjectDisplayName(subjectName, subjectId);
  return `Deskripsi ketercapaian untuk ${cleanSubject} belum diisi.`;
}
