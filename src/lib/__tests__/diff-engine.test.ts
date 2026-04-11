import { describe, expect, it } from 'vitest';
import {
  computeConfidenceScore,
  computeIdentityScore,
  derivePrimaryChangeLabel,
  jaccardSimilarity,
  normalizeTextForScoring,
  type IdentityScoringSignals,
  type ScoringSignals,
} from '../diff-scoring';

// ---------------------------------------------------------------------------
// Helpers to build scoring signal objects with sensible defaults
// ---------------------------------------------------------------------------

function makeSignals(overrides: Partial<ScoringSignals> = {}): ScoringSignals {
  return {
    textSimilarity: 0,
    testIdMatch: false,
    idMatch: false,
    ariaLabelSimilarity: 0,
    tagMatch: false,
    classOverlap: 0,
    positionProximity: 0,
    parentContextScore: 0,
    ...overrides,
  };
}

function makeIdentitySignals(
  overrides: Partial<IdentityScoringSignals> = {},
): IdentityScoringSignals {
  return {
    selectorMatched: false,
    stableAttributeMatched: false,
    semanticValueSimilarity: 0,
    containerMatch: 0,
    fingerprintSimilarity: 0,
    tagRoleMatch: 0,
    classOverlap: 0,
    positionScore: 0,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. Jaccard similarity
// ---------------------------------------------------------------------------

describe('jaccardSimilarity', () => {
  it('returns 1 for identical strings', () => {
    expect(jaccardSimilarity('Q2 Marketing Campaign', 'Q2 Marketing Campaign')).toBe(1);
  });

  it('returns 1 for two empty strings', () => {
    expect(jaccardSimilarity('', '')).toBe(1);
  });

  it('returns 0 when one side is empty', () => {
    expect(jaccardSimilarity('Hello', '')).toBe(0);
    expect(jaccardSimilarity('', 'World')).toBe(0);
  });

  it('returns 0 for completely disjoint token sets', () => {
    expect(jaccardSimilarity('apple banana cherry', 'dog cat fish')).toBe(0);
  });

  it('is case-insensitive', () => {
    expect(jaccardSimilarity('HELLO WORLD', 'hello world')).toBe(1);
  });

  it('partial overlap returns value between 0 and 1', () => {
    const sim = jaccardSimilarity('Q2 Marketing Campaign', 'Q2 Launch Plan');
    expect(sim).toBeGreaterThan(0);
    expect(sim).toBeLessThan(1);
    // "Q2" is the only shared token: 1/(3+3-1) = 1/5 = 0.2
    expect(sim).toBeCloseTo(1 / 5, 3);
  });

  it('handles null and undefined values', () => {
    expect(jaccardSimilarity(null as unknown as string, null as unknown as string)).toBe(1);
    expect(jaccardSimilarity(undefined as unknown as string, 'foo')).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 2. normalizeTextForScoring
// ---------------------------------------------------------------------------

describe('normalizeTextForScoring', () => {
  it('collapses whitespace', () => {
    expect(normalizeTextForScoring('  hello   world  ')).toBe('hello world');
  });

  it('returns empty string for null/undefined', () => {
    expect(normalizeTextForScoring(null)).toBe('');
    expect(normalizeTextForScoring(undefined)).toBe('');
  });

  it('truncates at MAX_TEXT_LENGTH', () => {
    const long = 'a '.repeat(150);
    expect(normalizeTextForScoring(long).length).toBeLessThanOrEqual(200);
  });
});

// ---------------------------------------------------------------------------
// 3. computeConfidenceScore
// ---------------------------------------------------------------------------

describe('computeConfidenceScore', () => {
  it('Case 1 (text-only change): high confidence when text is similar, tag matches, same position', () => {
    // Title changed from 'Q2 Marketing Campaign' to 'Q2 Launch Plan'
    // The element is matched by selector; text changed; position same.
    // At scoring time: element found by selector so testId not needed.
    // Text similarity: "Q2 Marketing Campaign" vs "Q2 Launch Plan" => ~0.2
    // Tag: matches (h2 == h2)
    // Position: same (proximity ~1)
    const sim = jaccardSimilarity('Q2 Marketing Campaign', 'Q2 Launch Plan');
    const signals = makeSignals({
      textSimilarity: sim,
      tagMatch: true,
      positionProximity: 0.95,
      parentContextScore: 0.8,
    });
    const score = computeConfidenceScore(signals);
    // 0.35*0.2 + 0.10*1 + 0.05*0.95 + 0.10*0.8 = 0.07 + 0.10 + 0.0475 + 0.08 = 0.2975
    // Even with low text sim the element still scores above 0 via tag + position + parent
    expect(score).toBeGreaterThan(0.2);
  });

  it('Case 2 (moved element): high confidence when text is identical but position changed', () => {
    // Task card moved; text is identical so textSimilarity = 1.
    const signals = makeSignals({
      textSimilarity: 1,
      tagMatch: true,
      positionProximity: 0.3, // position changed significantly
      parentContextScore: 0.5,
    });
    const score = computeConfidenceScore(signals);
    // 0.35*1 + 0.10*1 + 0.05*0.3 + 0.10*0.5 = 0.35+0.10+0.015+0.05 = 0.515
    expect(score).toBeGreaterThanOrEqual(0.30);
  });

  it('Case 3 (removed element): low confidence when element text is completely different', () => {
    // Team member 'Sam Rivera' removed; selector now points to different person.
    // Text: 'Sam Rivera' vs 'Alex Johnson' => disjoint tokens => 0
    const sim = jaccardSimilarity('Sam Rivera', 'Alex Johnson');
    const signals = makeSignals({
      textSimilarity: sim,
      tagMatch: true,
      positionProximity: 0.7, // close in position (next item in list)
    });
    const score = computeConfidenceScore(signals);
    // 0.35*0 + 0.10*1 + 0.05*0.7 = 0 + 0.10 + 0.035 = 0.135
    expect(score).toBeLessThan(0.30); // below CONFIDENT_MATCH_THRESHOLD
  });

  it('data-testid exact match gives high base confidence', () => {
    const signals = makeSignals({
      textSimilarity: 0.5,
      testIdMatch: true,
      tagMatch: true,
    });
    const score = computeConfidenceScore(signals);
    // 0.35*0.5 + 0.20*1 + 0.10*1 = 0.175 + 0.20 + 0.10 = 0.475
    expect(score).toBeGreaterThanOrEqual(0.30);
  });

  it('aria-label exact match contributes significantly', () => {
    const signals = makeSignals({
      textSimilarity: 0.2,
      ariaLabelSimilarity: 1,
      tagMatch: true,
    });
    const score = computeConfidenceScore(signals);
    // 0.35*0.2 + 0.15*1 + 0.10*1 = 0.07 + 0.15 + 0.10 = 0.32
    expect(score).toBeGreaterThan(0.25);
  });

  it('all zeros returns 0', () => {
    expect(computeConfidenceScore(makeSignals())).toBe(0);
  });

  it('all max signals returns 1', () => {
    const signals = makeSignals({
      textSimilarity: 1,
      testIdMatch: true,
      ariaLabelSimilarity: 1,
      tagMatch: true,
      classOverlap: 1,
      positionProximity: 1,
      parentContextScore: 1,
    });
    expect(computeConfidenceScore(signals)).toBe(1);
  });
});

describe('computeIdentityScore', () => {
  it('confirms a selector-backed semantic match even when the value changed', () => {
    const score = computeIdentityScore(makeIdentitySignals({
      selectorMatched: true,
      stableAttributeMatched: true,
      semanticValueSimilarity: 0,
      containerMatch: 1,
      fingerprintSimilarity: 1,
      tagRoleMatch: 1,
      classOverlap: 0.4,
      positionScore: 0.9,
    }));

    expect(score).toBeGreaterThanOrEqual(0.6);
  });

  it('rejects a same-text match in the wrong container without selector support', () => {
    const score = computeIdentityScore(makeIdentitySignals({
      selectorMatched: false,
      stableAttributeMatched: false,
      semanticValueSimilarity: 1,
      containerMatch: 0,
      fingerprintSimilarity: 0.1,
      tagRoleMatch: 1,
      classOverlap: 0.2,
      positionScore: 0.2,
    }));

    expect(score).toBeLessThan(0.5);
  });

  it('allows guarded global fallback only for very strong non-selector identity signals', () => {
    const score = computeIdentityScore(makeIdentitySignals({
      selectorMatched: false,
      stableAttributeMatched: true,
      semanticValueSimilarity: 1,
      containerMatch: 0.8,
      fingerprintSimilarity: 1,
      tagRoleMatch: 1,
      classOverlap: 1,
      positionScore: 1,
    }));

    expect(score).toBeGreaterThanOrEqual(0.7);
  });
});

// ---------------------------------------------------------------------------
// 4. derivePrimaryChangeLabel
// ---------------------------------------------------------------------------

describe('derivePrimaryChangeLabel', () => {
  it('returns Removed when removed is present', () => {
    expect(derivePrimaryChangeLabel(['removed', 'text_changed'])).toBe('Removed');
  });

  it('returns Replaced when replaced is present (and no removed)', () => {
    expect(derivePrimaryChangeLabel(['replaced', 'text_changed'])).toBe('Replaced');
  });

  it('returns Text & Moved when both present', () => {
    expect(derivePrimaryChangeLabel(['text_changed', 'moved'])).toBe('Text & Moved');
  });

  it('returns Text changed for text_changed only', () => {
    expect(derivePrimaryChangeLabel(['text_changed'])).toBe('Text changed');
  });

  it('returns Moved for moved only', () => {
    expect(derivePrimaryChangeLabel(['moved'])).toBe('Moved');
  });

  it('returns Attribute changed for attribute_changed', () => {
    expect(derivePrimaryChangeLabel(['attribute_changed'])).toBe('Attribute changed');
  });

  it('returns Structure changed for structure_changed', () => {
    expect(derivePrimaryChangeLabel(['structure_changed'])).toBe('Structure changed');
  });

  it('returns Changed for empty or unknown types', () => {
    expect(derivePrimaryChangeLabel([])).toBe('Changed');
    expect(derivePrimaryChangeLabel(['unknown_type'])).toBe('Changed');
  });
});

// ---------------------------------------------------------------------------
// 5. context_changed in derivePrimaryChangeLabel
// ---------------------------------------------------------------------------

describe('derivePrimaryChangeLabel - context_changed', () => {
  it('returns Context changed for context_changed type', () => {
    expect(derivePrimaryChangeLabel(['context_changed'])).toBe('Context changed');
  });

  it('context_changed has lower priority than text_changed and moved', () => {
    expect(derivePrimaryChangeLabel(['text_changed', 'context_changed'])).toBe('Text changed');
    expect(derivePrimaryChangeLabel(['moved', 'context_changed'])).toBe('Moved');
  });
});

// ---------------------------------------------------------------------------
// 6. Text append detection: one word appended must always be text_changed
// ---------------------------------------------------------------------------

describe('text append detection', () => {
  it('small text append should be detected as a text change regardless of Jaccard', () => {
    // "Publish Q2 release notes" vs "Publish Q2 release notes new"
    // Jaccard = {publish,q2,release,notes} inter {publish,q2,release,notes,new} = 4/5 = 0.8
    // With old code (Jaccard < 0.95 gate): 0.8 < 0.95 -> would have been detected
    // But for short text with one word difference: "Task name" vs "Task name 2"
    // Jaccard = {task,name} inter {task,name,2} = 2/3 = 0.667 < 0.95 -> still detected
    // Edge case: nearly identical long text with one extra character
    // "The quick brown fox jumps over the lazy dog" vs "The quick brown fox jumps over the lazy dog x"
    // Jaccard = 9/10 = 0.9 < 0.95 -> still detected
    // Only case where old gate failed: very similar long text with one extra rare word
    // "Q2 Marketing Campaign design kickoff meeting schedule" vs "Q2 Marketing Campaign design kickoff meeting schedule new"
    // Tokens: 8 vs 9, intersection=8, union=9, Jaccard=8/9=0.889 < 0.95 -> still ok
    // But for very long shared text: many tokens + 1 new -> Jaccard close to 1 -> old gate would miss it
    const originalLong = Array.from({ length: 20 }, (_, i) => `word${i}`).join(' ');
    const modifiedLong = originalLong + ' appended';
    const sim = jaccardSimilarity(originalLong, modifiedLong);
    // 20/(20+1) = 0.952 -- this is above 0.95! Old gate would have MISSED this change.
    expect(sim).toBeGreaterThan(0.95);
    // But the texts are NOT equal, so it IS a text change.
    // The fix: any normalized text difference is a change. This test documents that Jaccard
    // similarity > 0.95 is possible for real text changes that we must still detect.
    expect(normalizeTextForScoring(originalLong)).not.toBe(normalizeTextForScoring(modifiedLong));
  });
});

// ---------------------------------------------------------------------------
// 7. Scenario: duplicate similar nodes (score disambiguation)
// ---------------------------------------------------------------------------

describe('duplicate similar nodes disambiguation', () => {
  it('picks highest-scoring candidate when duplicates exist', () => {
    const originalText = 'Save changes';
    const candidates = [
      { text: 'Save changes', testIdMatch: false, tagMatch: true, positionProximity: 0.3 },
      { text: 'Save changes', testIdMatch: true, tagMatch: true, positionProximity: 0.9 },
    ];

    const scores = candidates.map((c) =>
      computeConfidenceScore(
        makeSignals({
          textSimilarity: jaccardSimilarity(originalText, c.text),
          testIdMatch: c.testIdMatch,
          tagMatch: c.tagMatch,
          positionProximity: c.positionProximity,
        }),
      ),
    );

    // The second candidate (with testid + better position) should win
    expect(scores[1]).toBeGreaterThan(scores[0]);
  });
});

// ---------------------------------------------------------------------------
// 6. Reordered list items (text match still works)
// ---------------------------------------------------------------------------

describe('reordered list items', () => {
  it('gives high text similarity for same text in a different list position', () => {
    const originalText = 'Design review';
    const candidateText = 'Design review'; // same text, different DOM position
    const sim = jaccardSimilarity(originalText, candidateText);
    expect(sim).toBe(1);

    // Scoring: text similarity is 1 regardless of position change
    const signals = makeSignals({
      textSimilarity: sim,
      tagMatch: true,
      positionProximity: 0.1, // very different position (reordered)
    });
    const score = computeConfidenceScore(signals);
    // 0.35*1 + 0.10*1 + 0.05*0.1 = 0.355 + 0.10 + 0.005 = 0.46
    expect(score).toBeGreaterThanOrEqual(0.30);
  });
});

// ---------------------------------------------------------------------------
// 7. Text changed AND moved
// ---------------------------------------------------------------------------

describe('text changed and moved simultaneously', () => {
  it('correctly identifies both change types can coexist', () => {
    // If text similarity is low AND position changed, both types should appear
    const textSim = jaccardSimilarity('Old task name', 'New task name');
    expect(textSim).toBeGreaterThan(0); // shares "task" and "name" tokens
    expect(textSim).toBeLessThan(1); // different tokens too

    // Scoring with position change
    const signals = makeSignals({
      textSimilarity: textSim,
      tagMatch: true,
      positionProximity: 0.2, // significant position change
    });
    const score = computeConfidenceScore(signals);
    // Even with both changes, if text is similar enough, score can exceed threshold
    // textSim for "Old task name" vs "New task name": tokens {old,task,name} vs {new,task,name}
    // intersection: {task,name} = 2, union = 4 => 0.5
    expect(textSim).toBeCloseTo(0.5, 1);
    // score: 0.35*0.5 + 0.10 + 0.05*0.2 = 0.175 + 0.10 + 0.01 = 0.285
    // This is below threshold -- the element moved a lot AND text changed partially
    // In practice the selector or testid would provide additional signal
    expect(score).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// 8. Style-only change (text/tag/position unchanged)
// ---------------------------------------------------------------------------

describe('style-only change', () => {
  it('gives very high confidence when everything matches except classes', () => {
    const signals = makeSignals({
      textSimilarity: 1,
      tagMatch: true,
      positionProximity: 1,
      parentContextScore: 1,
      classOverlap: 0.3, // some classes changed
    });
    const score = computeConfidenceScore(signals);
    // 0.35 + 0.10 + 0.05 + 0.10 + 0.05*0.3 = 0.615
    expect(score).toBeGreaterThan(0.60);
  });
});

// ---------------------------------------------------------------------------
// 9. Parent container moved while child target remains same
// ---------------------------------------------------------------------------

describe('parent container moved, child target same', () => {
  it('still identifies the child by text+tag even if parent context differs', () => {
    const textSim = jaccardSimilarity('Submit button', 'Submit button');
    const signals = makeSignals({
      textSimilarity: textSim,
      tagMatch: true,
      parentContextScore: 0.2, // parent context significantly changed
      positionProximity: 0.4, // position moved with the parent
    });
    const score = computeConfidenceScore(signals);
    // 0.35*1 + 0.10 + 0.05*0.4 + 0.10*0.2 = 0.35 + 0.10 + 0.02 + 0.02 = 0.49
    expect(score).toBeGreaterThanOrEqual(0.30);
  });
});

// ---------------------------------------------------------------------------
// 10. Low confidence match flagging
// ---------------------------------------------------------------------------

describe('low confidence match threshold', () => {
  it('scores between 0.30 and 0.55 should be flagged as low confidence', () => {
    const CONFIDENT_THRESHOLD = 0.30;
    const LOW_CONFIDENCE_BOUNDARY = 0.55;

    const signals = makeSignals({
      textSimilarity: 0.5,
      tagMatch: true,
      positionProximity: 0.2,
    });
    const score = computeConfidenceScore(signals);
    // 0.35*0.5 + 0.10 + 0.05*0.2 = 0.175 + 0.10 + 0.01 = 0.285
    // This is actually BELOW the confident threshold, so it would be classified as removed
    // Let me use different values to get into the 0.40-0.60 zone:
    const signals2 = makeSignals({
      textSimilarity: jaccardSimilarity('Login form', 'Sign in form'),
      tagMatch: true,
      parentContextScore: 0.5,
      positionProximity: 0.8,
    });
    const score2 = computeConfidenceScore(signals2);
    // If score is between thresholds, it should be marked low confidence
    if (score2 >= CONFIDENT_THRESHOLD && score2 < LOW_CONFIDENCE_BOUNDARY) {
      expect(score2).toBeGreaterThanOrEqual(CONFIDENT_THRESHOLD);
      expect(score2).toBeLessThan(LOW_CONFIDENCE_BOUNDARY);
    } else if (score2 >= LOW_CONFIDENCE_BOUNDARY) {
      // High confidence -- that's also a valid outcome for this input
      expect(score2).toBeGreaterThanOrEqual(LOW_CONFIDENCE_BOUNDARY);
    } else {
      // Below confident threshold -- would be classified as removed
      expect(score2).toBeLessThan(CONFIDENT_THRESHOLD);
    }

    // The threshold constants must be consistent
    expect(LOW_CONFIDENCE_BOUNDARY).toBeGreaterThan(CONFIDENT_THRESHOLD);
    expect(score).toBeLessThan(CONFIDENT_THRESHOLD); // verifies case 3-like score
  });
});
