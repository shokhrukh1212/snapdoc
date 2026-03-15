# Snapdoc — Chrome Extension

## Screenshots to polished docs in seconds

---

### 1. Target User

**Marcus — Senior IT support lead, 34 — Austin, Texas**

Marcus manages onboarding documentation for a 200-person company. Every time a SaaS tool updates its UI, he has to redo the step-by-step guides. He currently screen-records himself clicking through a workflow, re-watches the video, manually screenshots key frames, crops each image to the same size in Preview, drags them into Notion, and writes descriptions next to each one. A 12-step guide takes him about 55 minutes.

---

### 2. Problem Scenario

The company just migrated from Slack to Microsoft Teams (web app). Marcus needs to create an onboarding guide: "How to Set Up Your Teams Profile and Join Your Department Channel." He opens Notion, starts a screen recording, clicks through the 14-step process, and then stares at a 4-minute video he now has to manually decompose into screenshots. He checks the clock. It's 2:15 PM. He knows this will take him until 3:30.

---

### 3. Discovery

Marcus posts in r/sysadmin: "Tools for creating decent documentation with screenshots? I spend more time resizing screenshots than writing text." Someone replies: "Try Snapdoc. It's a Chrome extension that watches your clicks and builds the guide for you." He visits the Chrome Web Store, sees the demo showing a 14-step guide created in 90 seconds, and installs the extension with one click.

---

### 4. First-Time Experience

1. Marcus clicks the Snapdoc icon in his Chrome toolbar. A side panel opens with a single large button: **"Start Capture."** Below it: "Just do your workflow normally. I'll handle the screenshots."

2. He clicks Start, navigates to Microsoft Teams in the same browser tab, and begins the workflow: clicks his profile icon, opens Settings, uploads a photo, edits his display name, navigates to the channel browser, searches for his department, clicks Join.

3. Each time he clicks a meaningful UI element, the extension reads the DOM to identify exactly what he clicked (tag, label, aria attributes, CSS selector) and silently captures a screenshot via `captureVisibleTab`. A small badge on the extension icon ticks up: 1… 3… 7… 14. He doesn't hear a shutter sound or see a flash. It's invisible.

4. He clicks **"Stop Capture"** in the side panel. Snapdoc displays an editor showing 14 auto-captured screenshots, each cropped to the relevant area of the page, with a yellow highlight around the exact button or field he clicked. Next to each screenshot is an AI-generated caption: "Step 3: Click your profile picture in the top-left corner of the Teams sidebar."

5. Marcus scans the steps. Step 8 captured a loading spinner (irrelevant). He deletes it with one click. Step 11's caption says "Click the search field" — he edits it to "Type your department name in the search bar." Total editing time: 2 minutes.

6. He clicks **"Export to Notion"** and authenticates. The guide appears in his Notion workspace as a formatted page with numbered steps, consistently-sized screenshots, and the highlighted annotations. He's done. It's 2:22 PM.

---

### 5. Typical Daily Usage

Two weeks later, Teams pushes a UI update. The Settings page looks different. Marcus opens the old Snapdoc project in the side panel, clicks **"Check for Changes."** The extension revisits each step's URL and queries the saved CSS selectors. Three selectors return different results: steps 4, 5, and 9 have changed UI (a button was renamed, a menu moved, a new checkbox appeared). The other 11 selectors match perfectly — those steps are still current. Marcus clicks **"Re-capture changed steps,"** walks through just those three steps, and Snapdoc auto-replaces the screenshots and regenerates captions. He approves and re-exports to Notion. The entire update took 4 minutes instead of 55.

---

### 6. Key Features in Action

**DOM-based element detection.** When Marcus clicks a button, the content script reads `event.target` directly from the DOM — tag name, id, classes, aria-label, innerText, and bounding rect. It generates a stable CSS selector (e.g., `#settings-gear-btn` or `[data-testid="join-channel"]`). This powers both the annotation overlay (yellow highlight box injected via CSS before the screenshot) and the caption generation ("Click the Settings gear icon" instead of "Click here"). No OCR. No computer vision. 100% deterministic.

**Consistent sizing engine.** `element.getBoundingClientRect()` gives exact pixel coordinates. The extension crops each screenshot to show the clicked element plus surrounding context. A click on a small dropdown gets cropped to the menu area plus parent container. A full-page navigation gets the whole viewport. Every image in the final doc is the same width.

**Selector-based diff engine.** Each step stores its URL, CSS selector, element text, and position. To check for changes, the extension navigates to the URL and runs `document.querySelector(selector)`. If null → element removed (step outdated). If text changed → label updated. If position changed → layout shifted. Zero false positives from font rendering or cursor position. Deterministic, not visual.

---

### 7. Value Moment

The value moment is the first export. Marcus looks at the Notion page — 14 numbered steps, clean screenshots, highlighted UI elements, readable captions — and realizes it took him 7 minutes total. The same guide would have taken 55 minutes the old way. He thinks: "I just got 48 minutes of my afternoon back."

---

### 8. Why the User Keeps Using It

Marcus now uses Snapdoc for every documentation task. He's built 23 guides in six weeks. The project library in the side panel becomes the team's documentation hub. When new hires join, he sends them Snapdoc-generated guides. When tools update, he runs "Check for Changes" and re-captures only the broken steps in minutes. The compound time savings — not just creating docs, but maintaining them — is what makes it indispensable.

---

### 9. Monetization Moment

Marcus hits the 5-doc/month free limit in week two. He upgrades to Pro ($12/month) without hesitation because the math is obvious: $12/month saves him 10+ hours/month of manual work. At month three, he asks IT to put the whole support team (4 people) on the Team plan ($8/user/month). The purchasing decision takes one email because he can show before/after timelines.
