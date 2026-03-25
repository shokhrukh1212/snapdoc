# Phase 32 Implementation

## Summary
- Remove the redundant first Markdown page-title heading when it duplicates the guide title.
- Tighten AI caption generation and deterministic fallback logic so captions never expose raw DOM terminology like `div` or `span`.

## Implementation Order
1. Update `src/lib/export/markdown-exporter.ts` to suppress the initial duplicate page-title heading while preserving later page-title section changes.
2. Update `src/lib/ai-caption.ts` prompt instructions so AI captions prefer visible labels/context and explicitly forbid raw DOM element names.
3. Strengthen local caption validation and deterministic fallback in `src/lib/ai-caption.ts` so vague DOM-based captions are rejected and replaced with user-facing fallback text.
4. Run `npm run build` to verify the extension still compiles.

## File Notes
- `src/lib/export/markdown-exporter.ts`
  - Normalize the guide title and step page title before comparing.
  - Skip the first page-title H2 when it matches the guide title.
  - Keep later page-title H2 blocks only when the page title changes to a different meaningful value.
- `src/lib/ai-caption.ts`
  - Expand the system prompt with explicit anti-DOM wording rules and fallback guidance.
  - Mark captions containing raw DOM element phrases as invalid.
  - Replace raw-tag fallback phrases like `the div` with safe, user-facing descriptions such as `the highlighted element`, `the highlighted field`, or contextual labels.

## Verification
- Markdown export starts with H1 + metadata and then goes directly to `## Step 1` when the first page title matches the guide title.
- Multi-page Markdown export still inserts page-title headings when the page title changes later in the guide.
- AI-generated and fallback captions do not contain raw DOM terms like `div`, `span`, `section`, `container`, or bare `input`.
- `npm run build` passes.
