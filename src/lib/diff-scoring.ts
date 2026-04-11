/**
 * Pure scoring utilities for the diff engine.
 *
 * These are exported separately so they can be unit tested without a DOM.
 * The injected browser function in diff-engine.ts duplicates this logic
 * inline (because injected functions must be self-contained with no imports).
 */

const MAX_TEXT_LENGTH = 200;

export function normalizeTextForScoring(value: string | null | undefined): string {
  if (!value) return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT_LENGTH);
}

/** Tokenize into lowercase word set for Jaccard computation. */
export function tokenizeToSet(text: string): Set<string> {
  const tokens = text.toLowerCase().match(/\w+/g) ?? [];
  return new Set(tokens);
}

/**
 * Token-level Jaccard similarity in [0, 1].
 * Empty + empty => 1 (identity). Non-empty + empty => 0.
 */
export function jaccardSimilarity(a: string, b: string): number {
  const normA = normalizeTextForScoring(a);
  const normB = normalizeTextForScoring(b);
  if (!normA && !normB) return 1;
  if (!normA || !normB) return 0;
  const tokA = tokenizeToSet(normA);
  const tokB = tokenizeToSet(normB);
  let intersection = 0;
  for (const t of tokA) {
    if (tokB.has(t)) intersection += 1;
  }
  const union = tokA.size + tokB.size - intersection;
  return union === 0 ? 1 : intersection / union;
}

export interface ScoringSignals {
  /** 0–1: how similar are text tokens */
  textSimilarity: number;
  /** true if data-testid matches exactly */
  testIdMatch: boolean;
  /** true if element id matches exactly */
  idMatch: boolean;
  /** 0–1: aria-label similarity */
  ariaLabelSimilarity: number;
  /** true if tag name matches */
  tagMatch: boolean;
  /** 0–1: class overlap Jaccard */
  classOverlap: number;
  /** 0–1: position proximity (decays with distance) */
  positionProximity: number;
  /** 0–1: parent context match score */
  parentContextScore: number;
}

export interface IdentityScoringSignals {
  selectorMatched: boolean;
  stableAttributeMatched: boolean;
  semanticValueSimilarity: number;
  containerMatch: number;
  fingerprintSimilarity: number;
  tagRoleMatch: number;
  classOverlap: number;
  positionScore: number;
}

/**
 * Compute a weighted confidence score from the individual signals.
 * Weights sum to 1.0.
 */
export function computeConfidenceScore(signals: ScoringSignals): number {
  const score =
    0.35 * signals.textSimilarity +
    0.20 * (signals.testIdMatch || signals.idMatch ? 1 : 0) +
    0.15 * signals.ariaLabelSimilarity +
    0.10 * signals.parentContextScore +
    0.10 * (signals.tagMatch ? 1 : 0) +
    0.05 * signals.classOverlap +
    0.05 * signals.positionProximity;

  return Math.min(1, score);
}

export function computeIdentityScore(signals: IdentityScoringSignals): number {
  const score =
    0.25 * (signals.selectorMatched ? 1 : 0) +
    0.20 * (signals.stableAttributeMatched ? 1 : 0) +
    0.20 * signals.semanticValueSimilarity +
    0.15 * signals.containerMatch +
    0.10 * signals.fingerprintSimilarity +
    0.05 * signals.tagRoleMatch +
    0.03 * signals.classOverlap +
    0.02 * signals.positionScore;

  return Math.min(1, score);
}

/**
 * Derive a primary change type label from a list of change types.
 * Used by UI components to show the most informative single label.
 */
export function derivePrimaryChangeLabel(changeTypes: string[]): string {
  if (changeTypes.includes('removed')) return 'Removed';
  if (changeTypes.includes('replaced')) return 'Replaced';
  if (changeTypes.includes('text_changed') && changeTypes.includes('moved')) return 'Text & Moved';
  if (changeTypes.includes('text_changed')) return 'Text changed';
  if (changeTypes.includes('moved')) return 'Moved';
  if (changeTypes.includes('context_changed')) return 'Context changed';
  if (changeTypes.includes('attribute_changed')) return 'Attribute changed';
  if (changeTypes.includes('structure_changed')) return 'Structure changed';
  if (changeTypes.includes('low_confidence_match')) return 'Low confidence';
  return 'Changed';
}
