import type { StepElementMetadata } from './step';

export interface StepPromptData {
  index: number;
  url: string;
  pageTitle: string;
  stepType: 'click' | 'input' | 'navigate' | 'scroll' | 'select' | 'checkbox';
  tagName: string;
  innerText: string | null;
  ariaLabel: string | null;
  placeholder: string | null;
  selector: string;
  parentContext: StepElementMetadata['parentContext'];
  /** For checkbox/radio: the input type */
  inputType?: string | null;
  /** For checkbox/radio: whether checked after interaction */
  checked?: boolean | null;
  /** For checkbox/radio: the human-readable label */
  associatedLabel?: string | null;
}

export interface CaptionResponse {
  captions: string[];
}

export interface ClaudeMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ClaudeApiRequest {
  model: string;
  max_tokens: number;
  system: string;
  messages: ClaudeMessage[];
}

export interface ClaudeApiResponse {
  id: string;
  type: 'message';
  content: Array<{
    type: 'text';
    text: string;
  }>;
  stop_reason: string | null;
}

export interface CaptionGenerationResult {
  captions: string[];
  source: 'ai' | 'fallback';
  error?: string;
}
