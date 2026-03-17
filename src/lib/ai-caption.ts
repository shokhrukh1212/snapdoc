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

function toStepPromptData(step: CapturedStep): StepPromptData {
  return {
    index: step.index,
    url: step.url,
    pageTitle: step.pageTitle,
    tagName: step.elementMetadata.tagName,
    innerText: step.elementMetadata.innerText,
    ariaLabel: step.elementMetadata.ariaLabel,
    placeholder: step.elementMetadata.placeholder,
    selector: step.selector,
    parentContext: step.elementMetadata.parentContext,
  };
}

function buildSystemMessage(): string {
  return `You are a technical writing assistant that generates concise, human-readable captions for UI interaction steps in a software tutorial.

Each caption must follow this format:
"Step N: [Verb] the [element description] [location context]"

Rules:
- Start each caption with "Step N:" where N is the step number (1-indexed).
- Use precise action verbs: "Click", "Select", "Open", "Navigate to", "Expand", "Toggle", "Enter text in", "Check", "Uncheck".
- Reference the element by its visible text, label, or aria-label - never by CSS selectors or tag names.
- Include brief location context when helpful (e.g., "in the navigation bar", "in the Settings panel").
- Keep each caption to one sentence, under 15 words after "Step N:".
- If an element has no visible text or label, describe it by its function based on context.
- Do not use generic phrases like "click here" or "the button".

Respond with ONLY valid JSON in this exact format:
{"captions": ["Step 1: ...", "Step 2: ...", ...]}

No markdown, no explanation, no code fences - just the JSON object.`;
}

function buildUserMessage(stepsData: StepPromptData[]): string {
  const stepDescriptions = stepsData.map((step) => {
    const parts: string[] = [
      `Step ${step.index + 1}:`,
      `  URL: ${step.url}`,
      `  Page title: ${step.pageTitle}`,
      `  Element: <${step.tagName}>`,
    ];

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
      const parentParts: string[] = [`<${parent.tagName}>`];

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

export function generateFallbackCaptions(steps: CapturedStep[]): string[] {
  return steps.map((step) => {
    const stepNumber = step.index + 1;
    const meta = step.elementMetadata;

    let elementDescription: string;

    if (meta.ariaLabel) {
      elementDescription = `"${meta.ariaLabel}"`;
    } else if (meta.innerText && meta.innerText.length > 0) {
      const truncated = meta.innerText.length > 30
        ? `${meta.innerText.slice(0, 30)}...`
        : meta.innerText;
      elementDescription = `"${truncated}"`;
    } else if (meta.placeholder) {
      elementDescription = `the "${meta.placeholder}" field`;
    } else {
      const tagDescriptions: Record<string, string> = {
        button: 'button',
        a: 'link',
        input: 'input field',
        select: 'dropdown',
        textarea: 'text area',
        img: 'image',
        svg: 'icon',
      };
      elementDescription = `the ${tagDescriptions[meta.tagName] ?? meta.tagName} element`;
    }

    return `Step ${stepNumber}: Click ${elementDescription}`;
  });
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
    const response = await callClaudeApi(apiKey, steps);

    if (response.captions.length !== steps.length) {
      console.warn(
        `[Snapdoc] AI returned ${response.captions.length} captions for ${steps.length} steps`,
      );
      const fallbacks = generateFallbackCaptions(steps);
      const captions = steps.map((_, index) => response.captions[index] ?? fallbacks[index]);
      return { captions, source: 'ai' };
    }

    return { captions: response.captions, source: 'ai' };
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
