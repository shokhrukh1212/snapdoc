import { jsPDF } from 'jspdf';
import { getProjectSourceDomain } from '../project-metadata';
import { getResolvedCaption } from '../step-editor';
import type { CapturedStep, SnapdocProject } from '../../types/step';
import { getExportFullScreenshot } from './screenshot-source';
import type { ExportResult } from './types';

export interface PdfExportOptions {
  includeFullSizeScreenshots: boolean;
  pageSize: 'A4' | 'Letter';
}

const PAGE_MARGIN = 48;
const SECTION_SPACING = 18;
const TEXT_LINE_HEIGHT = 14;
const URL_LINE_HEIGHT = 11;
const IMAGE_BOTTOM_SPACING = 18;
const DOWNLOAD_TIMEOUT_MS = 120_000;

function sanitizeFileName(value: string): string {
  return value.replace(/[^a-zA-Z0-9-_ ]/g, '').trim() || 'snapdoc-guide';
}

function normalizeText(value: string | null | undefined): string | null {
  const normalized = value?.replace(/\s+/g, ' ').trim();
  return normalized ? normalized : null;
}

function getStepCaption(step: CapturedStep, index: number): string {
  return normalizeText(getResolvedCaption(step)) ?? `Step ${index + 1}`;
}

function getStepPageTitle(step: CapturedStep): string | null {
  return normalizeText(step.pageTitle);
}

function splitText(doc: jsPDF, text: string, width: number): string[] {
  return doc.splitTextToSize(text, width) as string[];
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();

    image.onload = () => {
      resolve(image);
    };
    image.onerror = () => {
      reject(new Error('Failed to load screenshot for PDF export.'));
    };
    image.src = dataUrl;
  });
}

async function normalizeImageForPdf(dataUrl: string): Promise<{
  dataUrl: string;
  width: number;
  height: number;
}> {
  const image = await loadImage(dataUrl);
  const canvas = document.createElement('canvas');

  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;

  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Failed to prepare screenshot for PDF export.');
  }

  context.drawImage(image, 0, 0);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: image.naturalWidth,
    height: image.naturalHeight,
  };
}

function createPdfDocument(pageSize: PdfExportOptions['pageSize']): jsPDF {
  return new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: pageSize.toLowerCase() as 'a4' | 'letter',
    compress: true,
  });
}

function ensureSpace(
  doc: jsPDF,
  currentY: number,
  requiredHeight: number,
  pageHeight: number,
): number {
  if (currentY + requiredHeight <= pageHeight - PAGE_MARGIN) {
    return currentY;
  }

  doc.addPage();
  return PAGE_MARGIN;
}

function renderMetadataLine(
  doc: jsPDF,
  label: string,
  value: string,
  x: number,
  y: number,
): number {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(23, 23, 23);
  doc.text(`${label}:`, x, y);

  const labelWidth = doc.getTextWidth(`${label}: `);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(82, 82, 82);
  doc.text(value, x + labelWidth, y);

  return y + TEXT_LINE_HEIGHT;
}

async function waitForDownloadCompletion(downloadId: number, objectUrl: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    let timeoutId: number | null = null;

    function cleanup(): void {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      chrome.downloads.onChanged.removeListener(handleChange);
      URL.revokeObjectURL(objectUrl);
    }

    function finish(callback: () => void): void {
      if (settled) {
        return;
      }

      settled = true;
      cleanup();
      callback();
    }

    function handleChange(delta: chrome.downloads.DownloadDelta): void {
      if (delta.id !== downloadId || !delta.state?.current) {
        return;
      }

      if (delta.state.current === 'complete') {
        finish(resolve);
        return;
      }

      if (delta.state.current === 'interrupted') {
        finish(() => {
          reject(new Error('PDF download was interrupted.'));
        });
      }
    }

    timeoutId = window.setTimeout(() => {
      finish(() => {
        reject(new Error('PDF download timed out before completion.'));
      });
    }, DOWNLOAD_TIMEOUT_MS);

    chrome.downloads
      .search({ id: downloadId })
      .then((items) => {
        const item = items[0];

        if (item?.state === 'complete') {
          finish(resolve);
          return;
        }

        if (item?.state === 'interrupted') {
          finish(() => {
            reject(new Error('PDF download was interrupted.'));
          });
          return;
        }

        chrome.downloads.onChanged.addListener(handleChange);
      })
      .catch((error) => {
        finish(() => {
          reject(error instanceof Error ? error : new Error('Failed to monitor PDF download.'));
        });
      });
  });
}

export async function downloadPdf(
  project: SnapdocProject,
  options: PdfExportOptions,
): Promise<ExportResult> {
  if (!chrome.downloads) {
    throw new Error('Chrome downloads API is unavailable.');
  }

  const doc = createPdfDocument(options.pageSize);
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = pageWidth - PAGE_MARGIN * 2;
  const sourceDomain = getProjectSourceDomain(project) ?? 'Unknown source';
  const exportedDate = new Date().toLocaleDateString();
  const fileName = `${sanitizeFileName(project.name)}.pdf`;
  let cursorY = PAGE_MARGIN;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(23, 23, 23);
  doc.text(project.name, PAGE_MARGIN, cursorY);
  cursorY += 28;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(82, 82, 82);
  const introLines = splitText(
    doc,
    `Generated by Snapdoc. This guide preserves your current step order, edited captions, and screenshots.`,
    contentWidth,
  );
  doc.text(introLines, PAGE_MARGIN, cursorY);
  cursorY += introLines.length * TEXT_LINE_HEIGHT + 10;

  cursorY = renderMetadataLine(doc, 'Date', exportedDate, PAGE_MARGIN, cursorY);
  cursorY = renderMetadataLine(doc, 'Source', sourceDomain, PAGE_MARGIN, cursorY);
  cursorY = renderMetadataLine(
    doc,
    'Steps',
    `${project.steps.length}`,
    PAGE_MARGIN,
    cursorY,
  );
  cursorY += SECTION_SPACING;

  let previousPageTitle: string | null = null;

  for (let index = 0; index < project.steps.length; index += 1) {
    const step = project.steps[index];
    const pageTitle = getStepPageTitle(step);
    const caption = getStepCaption(step, index);
    const captionLines = splitText(doc, caption, contentWidth);
    const urlLines = splitText(doc, step.url, contentWidth);
    const stepImage = getExportFullScreenshot(step);

    if (pageTitle && pageTitle !== previousPageTitle) {
      cursorY = ensureSpace(doc, cursorY, 30, pageHeight);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(14);
      doc.setTextColor(23, 23, 23);
      doc.text(pageTitle, PAGE_MARGIN, cursorY);
      cursorY += 20;
      previousPageTitle = pageTitle;
    }

    const estimatedTextHeight =
      16 +
      captionLines.length * TEXT_LINE_HEIGHT +
      8 +
      urlLines.length * URL_LINE_HEIGHT +
      (stepImage ? 120 : 0) +
      IMAGE_BOTTOM_SPACING;
    cursorY = ensureSpace(doc, cursorY, estimatedTextHeight, pageHeight);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(23, 23, 23);
    doc.text(`Step ${index + 1}`, PAGE_MARGIN, cursorY);
    cursorY += 16;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(38, 38, 38);
    doc.text(captionLines, PAGE_MARGIN, cursorY);
    cursorY += captionLines.length * TEXT_LINE_HEIGHT + 8;

    doc.setFontSize(9);
    doc.setTextColor(107, 114, 128);
    doc.text(urlLines, PAGE_MARGIN, cursorY);
    cursorY += urlLines.length * URL_LINE_HEIGHT + 12;

    if (stepImage) {
      const normalizedImage = await normalizeImageForPdf(stepImage);
      const maxWidth = options.includeFullSizeScreenshots
        ? contentWidth
        : contentWidth * 0.62;
      let imageWidth = Math.min(maxWidth, contentWidth);
      let imageHeight = (normalizedImage.height / normalizedImage.width) * imageWidth;
      const remainingHeight = pageHeight - PAGE_MARGIN - cursorY;

      if (remainingHeight < 120) {
        doc.addPage();
        cursorY = PAGE_MARGIN;
      }

      const maxImageHeight = pageHeight - PAGE_MARGIN - cursorY;
      if (imageHeight > maxImageHeight) {
        const scale = maxImageHeight / imageHeight;
        imageHeight *= scale;
        imageWidth *= scale;
      }

      doc.addImage(
        normalizedImage.dataUrl,
        'PNG',
        PAGE_MARGIN,
        cursorY,
        imageWidth,
        imageHeight,
        undefined,
        'FAST',
      );
      cursorY += imageHeight + IMAGE_BOTTOM_SPACING;
    }

    const separatorY = Math.min(cursorY - 8, pageHeight - PAGE_MARGIN);
    if (index < project.steps.length - 1 && separatorY > PAGE_MARGIN) {
      doc.setDrawColor(229, 229, 229);
      doc.line(PAGE_MARGIN, separatorY, pageWidth - PAGE_MARGIN, separatorY);
      cursorY += 10;
    }
  }

  const blob = doc.output('blob') as Blob | null;
  if (!(blob instanceof Blob) || blob.size === 0) {
    throw new Error('Failed to generate PDF file.');
  }

  const objectUrl = URL.createObjectURL(blob);

  try {
    const downloadId = await chrome.downloads.download({
      url: objectUrl,
      filename: fileName,
      conflictAction: 'uniquify',
    });

    if (typeof downloadId !== 'number') {
      URL.revokeObjectURL(objectUrl);
      throw new Error('Failed to start PDF download.');
    }

    await waitForDownloadCompletion(downloadId, objectUrl);
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }

  return {
    success: true,
    message: `PDF exported: ${fileName}`,
    fileName,
  };
}
