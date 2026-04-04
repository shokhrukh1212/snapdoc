import type {
  CaptionGenerationResult,
  CaptionResponse,
  ClaudeApiRequest,
  ClaudeApiResponse,
  StepPromptData,
} from '../types/ai';
import type { CapturedStep } from '../types/step';
import { getApiKey } from './api-key-manager';

const CLAUDE_API_URL = 'https://api.anthropic.com/v1/messages';
const CLAUDE_MODELS = [
  'claude-3-5-haiku-20241022',
  'claude-3-5-haiku-latest',
  'claude-3-haiku-20240307',
] as const;
const MAX_TOKENS = 1024;
const MAX_RETRIES = 2;
const INITIAL_RETRY_DELAY_MS = 1000;
const MAX_VALIDATION_ATTEMPTS = 2;
const MAX_CAPTION_WORDS = 12;
const WEAK_VERBS = ['observe', 'explore', 'notice'];
const RAW_DOM_TAG_NAMES = [
  'a',
  'article',
  'aside',
  'container',
  'div',
  'footer',
  'form',
  'header',
  'img',
  'input',
  'li',
  'main',
  'nav',
  'section',
  'span',
  'svg',
  'textarea',
] as const;
const GENERIC_TARGET_NOUNS = [
  'area',
  'button',
  'dropdown',
  'element',
  'field',
  'icon',
  'image',
  'item',
  'link',
  'menu',
] as const;
const APPROVED_VERBS = [
  'click',
  'select',
  'scroll',
  'open',
  'navigate',
  'enter',
  'type',
  'check',
  'uncheck',
  'choose',
  'toggle',
  'upload',
  'search',
];

function toStepPromptData(step: CapturedStep): StepPromptData {
  return {
    index: step.index,
    url: step.url,
    pageTitle: step.pageTitle,
    stepType: step.stepType,
    tagName: step.elementMetadata.tagName,
    innerText: step.elementMetadata.innerText,
    ariaLabel: step.elementMetadata.ariaLabel,
    placeholder: step.elementMetadata.placeholder,
    selector: step.selector,
    parentContext: step.elementMetadata.parentContext,
    inputType: step.elementMetadata.inputType,
    checked: step.elementMetadata.checked,
    associatedLabel: step.elementMetadata.associatedLabel,
  };
}

function buildSystemMessage(): string {
  return `You write short software tutorial steps.

Each caption must be a direct instruction.

Rules:
- Start with a strong imperative verb.
- Allowed verbs include Click, Select, Open, Navigate to, Enter, Type, Check, Uncheck, Toggle, Search, Upload.
- Never use weak verbs like Observe, Explore, Notice.
- Return only the instruction text. Do not include "Step N:" prefixes or numbering.
- Keep each caption to 12 words or fewer.
- Use the element label, visible text, placeholder, or page context.
- Never mention raw HTML or DOM element names like div, span, input, section, container, or a.
- Never fall back to vague targets like "the div", "the span", "the button", or "the input".
- Never mention CSS selectors, IDs, test fixtures, implementation names, or debugging labels.
- If you cannot identify a clear label, describe what the user can see, such as visible text, icon meaning, or surrounding area.
- If the target is still ambiguous, use a user-facing fallback like "the highlighted element" or "the highlighted field".
- If the action is text entry, use Enter or Type.
- If the action opens a new page or destination, use Open or Navigate to.

Respond with ONLY valid JSON in this exact format:
{"captions": ["Click Save", "Enter your email address", ...]}

No markdown, no explanation, no code fences - just the JSON object.`;
}

function buildUserMessage(stepsData: StepPromptData[]): string {
  const stepDescriptions = stepsData.map((step) => {
    const parts: string[] = [
      `Step ${step.index + 1}:`,
      `  Step type: ${step.stepType}`,
      `  URL: ${step.url}`,
      `  Page title: ${step.pageTitle}`,
      `  Element tag (for context only, do not mention it): ${step.tagName}`,
    ];

    // For checkbox/radio, provide explicit context so the AI generates
    // the right caption (e.g. "Check Send weekly summary") instead of
    // falling back to nearby element text.
    if (step.inputType === 'checkbox' || step.inputType === 'radio') {
      const verb =
        step.inputType === 'radio'
          ? 'Select'
          : step.checked
            ? 'Check'
            : 'Uncheck';
      parts.push(`  Action: ${verb}`);
      if (step.associatedLabel) {
        parts.push(`  Label: "${step.associatedLabel}"`);
      }
    }

    if (step.innerText) {
      parts.push(`  Text: "${step.innerText}"`);
    }

    if (step.ariaLabel) {
      parts.push(`  aria-label: "${step.ariaLabel}"`);
    }

    if (step.placeholder) {
      parts.push(`  placeholder: "${step.placeholder}"`);
    }

    if (step.selector) {
      parts.push(`  Selector: ${step.selector}`);
    }

    if (step.parentContext) {
      const parent = step.parentContext;
      const parentParts: string[] = [
        `tag="${parent.tagName}" (context only, do not mention this tag name)`,
      ];

      if (parent.role) {
        parentParts.push(`role="${parent.role}"`);
      }

      if (parent.ariaLabel) {
        parentParts.push(`aria-label="${parent.ariaLabel}"`);
      }

      if (parent.textSnippet) {
        parentParts.push(`text="${parent.textSnippet}"`);
      }

      parts.push(`  Parent: ${parentParts.join(' ')}`);
    }

    return parts.join('\n');
  });

  return `Generate captions for these ${stepsData.length} UI interaction steps:\n\n${stepDescriptions.join('\n\n')}`;
}

function parseCaptionResponse(responseText: string): CaptionResponse {
  let cleaned = responseText.trim();

  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '');
  }

  const parsed: unknown = JSON.parse(cleaned);

  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('captions' in parsed) ||
    !Array.isArray((parsed as CaptionResponse).captions)
  ) {
    throw new Error('Invalid caption response format: missing "captions" array');
  }

  const response = parsed as CaptionResponse;

  for (let index = 0; index < response.captions.length; index += 1) {
    if (typeof response.captions[index] !== 'string') {
      throw new Error(`Invalid caption at index ${index}: expected string`);
    }
  }

  return response;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function callClaudeApi(
  apiKey: string,
  steps: CapturedStep[],
): Promise<CaptionResponse> {
  const stepsData = steps.map(toStepPromptData);

  let lastError: Error | null = null;

  for (const model of CLAUDE_MODELS) {
    const requestBody: ClaudeApiRequest = {
      model,
      max_tokens: MAX_TOKENS,
      system: buildSystemMessage(),
      messages: [{ role: 'user', content: buildUserMessage(stepsData) }],
    };

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
      try {
        const response = await fetch(CLAUDE_API_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
          },
          body: JSON.stringify(requestBody),
        });

        if (response.status === 404) {
          const errorBody = await response.text().catch(() => 'Unknown error');
          lastError = new Error(`AI service error (404): ${errorBody}`);
          console.warn('[Snapdoc] Claude model unavailable, trying next model', {
            model,
            error: errorBody,
          });
          break;
        }

        if (response.status === 429) {
          const retryAfterHeader = response.headers.get('retry-after');
          const retryAfterSeconds = retryAfterHeader ? parseInt(retryAfterHeader, 10) : Number.NaN;
          const retryDelayMs = Number.isNaN(retryAfterSeconds)
            ? INITIAL_RETRY_DELAY_MS * Math.pow(3, attempt)
            : retryAfterSeconds * 1000;

          if (attempt < MAX_RETRIES) {
            console.warn(`[Snapdoc] Rate limited (429), retrying in ${retryDelayMs}ms`);
            await delay(retryDelayMs);
            continue;
          }

          throw new Error('Rate limited by the AI service. Please wait and try again.');
        }

        if (!response.ok) {
          const errorBody = await response.text().catch(() => 'Unknown error');

          if (response.status === 401) {
            throw new Error('Invalid API key. Please check your API key in settings.');
          }

          if (response.status === 400) {
            throw new Error(`Bad request to AI service: ${errorBody}`);
          }

          if (response.status >= 500 && attempt < MAX_RETRIES) {
            const retryDelayMs = INITIAL_RETRY_DELAY_MS * Math.pow(3, attempt);
            console.warn(`[Snapdoc] Server error (${response.status}), retrying in ${retryDelayMs}ms`);
            await delay(retryDelayMs);
            continue;
          }

          throw new Error(`AI service error (${response.status}): ${errorBody}`);
        }

        const responseData = (await response.json()) as ClaudeApiResponse;

        if (
          !responseData.content ||
          responseData.content.length === 0 ||
          responseData.content[0].type !== 'text'
        ) {
          throw new Error('Unexpected AI response format: no text content');
        }

        return parseCaptionResponse(responseData.content[0].text);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        if (
          lastError.message.includes('Invalid API key') ||
          lastError.message.includes('Bad request')
        ) {
          throw lastError;
        }

        if (attempt < MAX_RETRIES) {
          const retryDelayMs = INITIAL_RETRY_DELAY_MS * Math.pow(3, attempt);
          console.warn(
            `[Snapdoc] Caption request failed, retrying in ${retryDelayMs}ms`,
            lastError.message,
          );
          await delay(retryDelayMs);
          continue;
        }
      }
    }
  }

  throw lastError ?? new Error('Caption generation failed after trying all supported models');
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function stripStepPrefix(value: string): string {
  return value
    .replace(/^step\s*\d+\s*:\s*/i, '')
    .replace(/^\d+[\).\s:-]+/, '')
    .trim();
}

function containsUiNoise(value: string): boolean {
  return (
    /data-testid|fixture|test fixture|selector|aria-|#|^\[|:r|\bid\b|class=|nth-child/i.test(
      value,
    ) ||
    /[A-Za-z0-9_-]{18,}/.test(value)
  );
}

function stripLeadingVerbPhrase(value: string): string {
  return value
    .replace(/^navigate to\s+/i, '')
    .replace(/^scroll to\s+/i, '')
    .replace(/^(click|select|open|enter|type|check|uncheck|choose|toggle|upload|search)\s+/i, '')
    .trim();
}

function containsRawDomReference(value: string): boolean {
  const normalized = normalizeWhitespace(value).toLowerCase();

  if (/<\/?[a-z][a-z0-9-]*>/i.test(normalized)) {
    return true;
  }

  const remainder = stripLeadingVerbPhrase(normalized)
    .replace(/^(the|a|an)\s+/, '')
    .trim();

  if (!remainder) {
    return false;
  }

  const genericHighlightedTargetPattern = new RegExp(
    `^highlighted\\s+(${GENERIC_TARGET_NOUNS.join('|')})$`,
    'i',
  );

  if (genericHighlightedTargetPattern.test(remainder)) {
    return false;
  }

  const rawDomTagPattern = new RegExp(`\\b(${RAW_DOM_TAG_NAMES.join('|')})\\b`, 'i');
  if (rawDomTagPattern.test(remainder)) {
    return true;
  }

  const genericBareTargetPattern = new RegExp(`^(${GENERIC_TARGET_NOUNS.join('|')})$`, 'i');
  return genericBareTargetPattern.test(remainder);
}

function startsWithWeakVerb(value: string): boolean {
  const firstWord = value.split(/\s+/)[0]?.toLowerCase() ?? '';
  return WEAK_VERBS.includes(firstWord);
}

function startsWithApprovedVerb(value: string): boolean {
  const firstWord = value.split(/\s+/)[0]?.toLowerCase() ?? '';
  return APPROVED_VERBS.some((verb) => firstWord === verb || value.toLowerCase().startsWith(`${verb} `));
}

function countWords(value: string): number {
  return value.split(/\s+/).filter(Boolean).length;
}

function truncateDescription(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength)}...` : value;
}

function getSafeContextLabel(value: string | null | undefined, maxLength: number): string | null {
  const normalized = normalizeWhitespace(value ?? '');
  if (!normalized || containsUiNoise(normalized) || containsRawDomReference(normalized)) {
    return null;
  }

  return truncateDescription(normalized, maxLength);
}

function getPreferredVerb(step: CapturedStep): string {
  switch (step.stepType) {
    case 'input':
      return step.elementMetadata.placeholder ? 'Enter' : 'Type';
    case 'select':
      return 'Select';
    case 'scroll':
      return 'Scroll to';
    case 'navigate':
      return 'Open';
    case 'click':
    default:
      return 'Click';
  }
}

function getFallbackTarget(step: CapturedStep): string {
  switch (step.stepType) {
    case 'input':
      return 'the highlighted field';
    case 'select':
      return 'the highlighted option';
    case 'scroll':
      return 'the highlighted area';
    case 'navigate':
      return 'the highlighted item';
    case 'click':
    default:
      return 'the highlighted element';
  }
}

function getElementDescription(step: CapturedStep): { text: string; generic: boolean } {
  const meta = step.elementMetadata;
  const maxLength = step.stepType === 'input' ? 36 : 42;
  const primaryCandidates = [
    meta.ariaLabel,
    meta.innerText,
    meta.placeholder,
    meta.parentContext?.ariaLabel,
    meta.parentContext?.textSnippet,
  ];

  for (const candidate of primaryCandidates) {
    const safeLabel = getSafeContextLabel(candidate, maxLength);
    if (safeLabel) {
      return { text: safeLabel, generic: false };
    }
  }

  return { text: getFallbackTarget(step), generic: true };
}

function buildDeterministicCaption(step: CapturedStep): string {
  const verb = getPreferredVerb(step);
  const description = getElementDescription(step);
  const parentContext = getSafeContextLabel(
    step.elementMetadata.parentContext?.ariaLabel ??
      step.elementMetadata.parentContext?.textSnippet,
    32,
  );

  if (description.generic && parentContext) {
    return `${verb} ${description.text} in ${parentContext}`;
  }

  return `${verb} ${description.text}`;
}

function normalizeCaption(caption: string): string {
  return normalizeWhitespace(stripStepPrefix(caption))
    .replace(/[“”]/g, '"')
    .replace(/\s+([,.!?:;])/g, '$1');
}

function isValidCaption(caption: string): boolean {
  if (!caption) {
    return false;
  }

  if (countWords(caption) > MAX_CAPTION_WORDS) {
    return false;
  }

  if (containsUiNoise(caption)) {
    return false;
  }

  if (containsRawDomReference(caption)) {
    return false;
  }

  if (startsWithWeakVerb(caption) || !startsWithApprovedVerb(caption)) {
    return false;
  }

  return true;
}

function normalizeCaptions(
  captions: string[],
  steps: CapturedStep[],
): { captions: string[]; valid: boolean } {
  const normalizedCaptions = steps.map((step, index) => {
    const candidate = normalizeCaption(captions[index] ?? '');
    return isValidCaption(candidate)
      ? candidate
      : buildDeterministicCaption(step);
  });

  const valid = steps.every((step, index) =>
    isValidCaption(normalizeCaption(captions[index] ?? '')) ||
    normalizedCaptions[index] === buildDeterministicCaption(step),
  );

  return {
    captions: normalizedCaptions,
    valid,
  };
}

export function generateFallbackCaptions(steps: CapturedStep[]): string[] {
  return steps.map((step) => buildDeterministicCaption(step));
}

export async function generateCaptions(
  steps: CapturedStep[],
): Promise<CaptionGenerationResult> {
  if (steps.length === 0) {
    return { captions: [], source: 'fallback' };
  }

  const apiKey = await getApiKey();

  if (!apiKey) {
    return { captions: generateFallbackCaptions(steps), source: 'fallback' };
  }

  try {
    for (let attempt = 0; attempt <= MAX_VALIDATION_ATTEMPTS; attempt += 1) {
      const response = await callClaudeApi(apiKey, steps);
      const normalized = normalizeCaptions(response.captions, steps);

      if (response.captions.length === steps.length && normalized.valid) {
        return { captions: normalized.captions, source: 'ai' };
      }

      if (attempt === MAX_VALIDATION_ATTEMPTS) {
        return {
          captions: normalized.captions,
          source: 'fallback',
          error: 'AI captions did not meet quality rules. Snapdoc used deterministic captions instead.',
        };
      }
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Caption generation failed';
    console.error('[Snapdoc] AI caption generation failed, using fallback', errorMessage);
    return {
      captions: generateFallbackCaptions(steps),
      source: 'fallback',
      error: errorMessage,
    };
  }
}
