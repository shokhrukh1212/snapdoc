import { getProjectSourceDomain } from '../project-metadata';
import type { CapturedStep, SnapdocProject } from '../../types/step';
import type { ExportResult, NotionPageOption } from './types';
import { getNotionAuth } from './notion-auth';

const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_API_VERSION = '2026-03-11';
const NOTION_BLOCK_APPEND_LIMIT = 50;

interface NotionSearchResult {
  object?: string;
  id?: string;
  properties?: Record<string, NotionProperty>;
}

interface NotionProperty {
  title?: Array<{ plain_text?: string }>;
}

interface NotionFileUploadResponse {
  id: string;
  status?: string;
}

function getStepCaption(step: CapturedStep, index: number): string {
  return step.userEditedCaption ?? step.caption ?? `Step ${index + 1}`;
}

function getPageTitle(page: NotionSearchResult): string {
  const properties = page.properties ?? {};

  for (const property of Object.values(properties)) {
    if (!property.title || property.title.length === 0) {
      continue;
    }

    const title = property.title
      .map((part) => part.plain_text ?? '')
      .join('')
      .trim();

    if (title) {
      return title;
    }
  }

  return 'Untitled';
}

function getStepImage(step: CapturedStep): string | null {
  return step.croppedScreenshotDataUrl ?? step.screenshotDataUrl;
}

function parseDataUrl(dataUrl: string): { mimeType: string; bytes: Uint8Array } {
  const match = dataUrl.match(/^data:(.+?);base64,(.+)$/);
  if (!match) {
    throw new Error('Invalid screenshot data URL');
  }

  const [, mimeType, base64] = match;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return { mimeType, bytes };
}

function getFileExtension(mimeType: string): string {
  switch (mimeType) {
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/jpeg':
    default:
      return 'jpg';
  }
}

async function notionFetch(
  path: string,
  accessToken: string,
  options: RequestInit = {},
): Promise<Response> {
  return fetch(`${NOTION_API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Notion-Version': NOTION_API_VERSION,
      ...options.headers,
    },
  });
}

async function notionJsonFetch<TResponse>(
  path: string,
  accessToken: string,
  options: RequestInit = {},
): Promise<TResponse> {
  const response = await notionFetch(path, accessToken, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Notion request failed (${response.status}): ${errorBody}`);
  }

  return response.json() as Promise<TResponse>;
}

async function uploadNotionImage(
  accessToken: string,
  step: CapturedStep,
  index: number,
): Promise<string> {
  const imageDataUrl = getStepImage(step);

  if (!imageDataUrl) {
    throw new Error(`Step ${index + 1} is missing a screenshot.`);
  }

  const { mimeType, bytes } = parseDataUrl(imageDataUrl);
  const fileUpload = await notionJsonFetch<NotionFileUploadResponse>(
    '/file_uploads',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        mode: 'single_part',
        filename: `snapdoc-step-${index + 1}.${getFileExtension(mimeType)}`,
        content_type: mimeType,
      }),
    },
  );

  const formData = new FormData();
  formData.append(
    'file',
    new Blob([bytes], { type: mimeType }),
    `snapdoc-step-${index + 1}.${getFileExtension(mimeType)}`,
  );

  const uploadResponse = await notionFetch(`/file_uploads/${fileUpload.id}/send`, accessToken, {
    method: 'POST',
    body: formData,
  });

  if (!uploadResponse.ok) {
    const errorBody = await uploadResponse.text();
    throw new Error(
      `Notion image upload failed for step ${index + 1} (${uploadResponse.status}): ${errorBody}`,
    );
  }

  const uploaded = (await uploadResponse.json()) as NotionFileUploadResponse;

  if (uploaded.status !== 'uploaded') {
    throw new Error(`Notion image upload did not complete for step ${index + 1}.`);
  }

  return uploaded.id;
}

function buildStepBlocks(
  step: CapturedStep,
  index: number,
  fileUploadId: string,
): Array<Record<string, unknown>> {
  return [
    {
      object: 'block',
      type: 'numbered_list_item',
      numbered_list_item: {
        rich_text: [
          {
            type: 'text',
            text: {
              content: getStepCaption(step, index),
            },
          },
        ],
      },
    },
    {
      object: 'block',
      type: 'image',
      image: {
        type: 'file_upload',
        file_upload: {
          id: fileUploadId,
        },
      },
    },
    {
      object: 'block',
      type: 'paragraph',
      paragraph: {
        rich_text: [
          {
            type: 'text',
            text: {
              content: step.url,
              link: { url: step.url },
            },
            annotations: { color: 'gray' },
          },
        ],
      },
    },
  ];
}

async function appendBlocks(
  accessToken: string,
  parentBlockId: string,
  blocks: Array<Record<string, unknown>>,
): Promise<void> {
  for (let index = 0; index < blocks.length; index += NOTION_BLOCK_APPEND_LIMIT) {
    const chunk = blocks.slice(index, index + NOTION_BLOCK_APPEND_LIMIT);
    await notionJsonFetch(`/blocks/${parentBlockId}/children`, accessToken, {
      method: 'PATCH',
      body: JSON.stringify({
        children: chunk,
      }),
    });
  }
}

export async function searchNotionPages(
  query: string = '',
): Promise<NotionPageOption[]> {
  const auth = await getNotionAuth();

  if (!auth) {
    throw new Error('Notion is not connected.');
  }

  const data = await notionJsonFetch<{ results?: NotionSearchResult[] }>(
    '/search',
    auth.accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        query,
        filter: { property: 'object', value: 'page' },
        page_size: 20,
      }),
    },
  );

  return (data.results ?? [])
    .filter((result) => result.object === 'page' && typeof result.id === 'string')
    .map((page) => ({
      id: page.id as string,
      title: getPageTitle(page),
    }));
}

export async function exportToNotion(
  project: SnapdocProject,
  parentPageId: string,
): Promise<ExportResult> {
  try {
    const auth = await getNotionAuth();

    if (!auth) {
      throw new Error('Notion is not connected. Please connect in Settings.');
    }

    const createdPage = await notionJsonFetch<{ id: string; url?: string }>(
      '/pages',
      auth.accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          parent: { page_id: parentPageId },
          properties: {
            title: {
              title: [
                {
                  type: 'text',
                  text: { content: project.name },
                },
              ],
            },
          },
          children: [
            {
              object: 'block',
              type: 'paragraph',
              paragraph: {
                rich_text: [
                  {
                    type: 'text',
                    text: {
                      content: `Generated by Snapdoc on ${new Date(project.createdAt).toLocaleDateString()} · ${getProjectSourceDomain(project) ?? 'Unknown source'}`,
                    },
                    annotations: { italic: true, color: 'gray' },
                  },
                ],
              },
            },
            {
              object: 'block',
              type: 'divider',
              divider: {},
            },
          ],
        }),
      },
    );

    const fileUploadIds = await Promise.all(
      project.steps.map((step, index) => uploadNotionImage(auth.accessToken, step, index)),
    );

    const stepBlocks = project.steps.flatMap((step, index) =>
      buildStepBlocks(step, index, fileUploadIds[index]),
    );

    await appendBlocks(auth.accessToken, createdPage.id, stepBlocks);

    return {
      success: true,
      message: `Notion export complete: "${project.name}"`,
      url: createdPage.url ?? `https://notion.so/${createdPage.id.replace(/-/g, '')}`,
    };
  } catch (error) {
    return {
      success: false,
      message:
        error instanceof Error
          ? `${error.message} Download the Markdown package as a fallback.`
          : 'Failed to export to Notion. Download the Markdown package as a fallback.',
    };
  }
}
