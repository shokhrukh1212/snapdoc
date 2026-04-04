import type { StepCardStep } from './StepCard';

function buildMockScreenshot(
  title: string,
  subtitle: string,
  accent: string,
): string {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
      <rect width="640" height="360" fill="#f8fafc"/>
      <rect x="20" y="20" width="600" height="52" rx="12" fill="#ffffff" stroke="#e5e7eb"/>
      <rect x="20" y="92" width="260" height="228" rx="16" fill="#ffffff" stroke="#e5e7eb"/>
      <rect x="300" y="92" width="320" height="228" rx="16" fill="#ffffff" stroke="#e5e7eb"/>
      <rect x="40" y="116" width="180" height="24" rx="8" fill="${accent}" opacity="0.18"/>
      <text x="40" y="54" fill="#111827" font-family="system-ui, -apple-system, sans-serif" font-size="24" font-weight="600">${title}</text>
      <text x="40" y="154" fill="#6b7280" font-family="system-ui, -apple-system, sans-serif" font-size="18">${subtitle}</text>
    </svg>
  `;

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

export const stepCardExamples: StepCardStep[] = [
  {
    id: 'asana-1',
    stepNumber: 1,
    thumbnailScreenshot: buildMockScreenshot('Asana workspace', 'Create Project modal', '#2563eb'),
    detailScreenshot: buildMockScreenshot('Asana workspace', 'Create Project modal', '#2563eb'),
    actionType: 'click',
    targetElement: 'Create project',
    caption: 'Click the Create project button in the top-right workspace toolbar',
    notes: '',
    sourceUrl: 'https://app.asana.com/0/home',
    thumbnailAnnotationBounds: { x: 67, y: 18, width: 20, height: 18 },
    detailAnnotationBounds: { x: 67, y: 18, width: 20, height: 18 },
    hasFullScreenshot: true,
    status: 'updated',
  },
  {
    id: 'asana-2',
    stepNumber: 2,
    thumbnailScreenshot: buildMockScreenshot('Project template picker', 'Blank project option', '#10b981'),
    detailScreenshot: buildMockScreenshot('Project template picker', 'Blank project option', '#10b981'),
    actionType: 'select',
    targetElement: 'Blank project',
    caption: 'Select the Blank project template to start from scratch',
    notes: '',
    sourceUrl: 'https://app.asana.com/0/project-templates',
    thumbnailAnnotationBounds: { x: 10, y: 44, width: 28, height: 32 },
    detailAnnotationBounds: { x: 10, y: 44, width: 28, height: 32 },
    hasFullScreenshot: true,
    status: 'updated',
  },
  {
    id: 'asana-3',
    stepNumber: 3,
    thumbnailScreenshot: buildMockScreenshot('Project details', 'Name and privacy controls', '#f59e0b'),
    detailScreenshot: buildMockScreenshot('Project details', 'Name and privacy controls', '#f59e0b'),
    actionType: 'input',
    targetElement: 'Project name field',
    caption: 'Enter Q3 Launch Plan into the Project name field',
    notes: 'Use the same naming convention as the release brief.',
    sourceUrl: 'https://app.asana.com/0/new-project/details',
    thumbnailAnnotationBounds: { x: 12, y: 22, width: 42, height: 20 },
    detailAnnotationBounds: { x: 12, y: 22, width: 42, height: 20 },
    hasFullScreenshot: true,
  },
  {
    id: 'asana-4',
    stepNumber: 4,
    thumbnailScreenshot: buildMockScreenshot('Timeline view', 'Project schedule panel', '#8b5cf6'),
    detailScreenshot: buildMockScreenshot('Timeline view', 'Project schedule panel', '#8b5cf6'),
    actionType: 'navigate',
    targetElement: 'Timeline tab',
    caption: 'Navigate to the Timeline tab to review upcoming milestones',
    notes: '',
    sourceUrl: 'https://app.asana.com/0/project/120123456789/timeline',
    thumbnailAnnotationBounds: { x: 24, y: 10, width: 18, height: 14 },
    detailAnnotationBounds: { x: 24, y: 10, width: 18, height: 14 },
    hasFullScreenshot: true,
  },
  {
    id: 'asana-5',
    stepNumber: 5,
    thumbnailScreenshot: buildMockScreenshot('Task list', 'Priority section', '#ef4444'),
    detailScreenshot: buildMockScreenshot('Task list', 'Priority section', '#ef4444'),
    actionType: 'scroll',
    targetElement: 'Priority tasks section',
    caption: 'Scroll down until the Priority tasks section is fully visible',
    notes: '',
    sourceUrl: 'https://app.asana.com/0/project/120123456789/list',
    thumbnailAnnotationBounds: { x: 8, y: 54, width: 60, height: 28 },
    detailAnnotationBounds: { x: 8, y: 54, width: 60, height: 28 },
    hasFullScreenshot: true,
  },
  {
    id: 'asana-6',
    stepNumber: 6,
    thumbnailScreenshot: buildMockScreenshot('Share project', 'Team access dialog', '#06b6d4'),
    detailScreenshot: buildMockScreenshot('Share project', 'Team access dialog', '#06b6d4'),
    actionType: 'click',
    targetElement: 'Share button',
    caption: 'Click the Share button to invite the launch team to this project',
    notes: 'Share with the entire launch program team before closing the setup flow.',
    sourceUrl: 'https://app.asana.com/0/project/120123456789/share',
    thumbnailAnnotationBounds: { x: 74, y: 18, width: 14, height: 16 },
    detailAnnotationBounds: { x: 74, y: 18, width: 14, height: 16 },
    hasFullScreenshot: true,
    status: 'deleted',
  },
];
