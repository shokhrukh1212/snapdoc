## 1\. Overall Verdict

#### Almost ready for soft launch. The core loop works: capture → screenshot → captions → export → diff detection. That's genuinely impressive for a first build. But the product currently looks and feels like a developer tool tested on a localhost fixture, not a product someone would install from the Chrome Web Store and trust with their workflow. The gap between "it works" and "it's shippable" is about 2–3 focused days of polish.

## 2\. Critical Issues

### Issue 1: Guide names are raw ISO timestamps

The guide titles ("Guide 2026-03-18T17:21:31.090Z") are machine-generated and meaningless. Every user will have 5–10 of these within a week and won't be able to tell them apart.

- Why it matters: Users can't find their guides. This breaks the project library UX entirely.
- Severity: Critical
- Recommendation: Auto-name guides by the page title or domain on first capture (e.g., "Microsoft Teams — Settings" or "humanizeai.pro workflow"). Let users rename by clicking the title. Show the domain as a subtitle.

### Issue 2: Notion export has no screenshots

The Notion page shows steps with text captions and URLs but the callout says "Screenshots are available in the Markdown export. Notion image support coming soon." This makes the Notion export essentially useless — a step-by-step guide without screenshots is just a bulleted list.

- Why it matters: Notion is the #1 requested export platform in the Reddit research. Shipping it without images is shipping a broken feature. Users will try it once, see no images, and dismiss the product.
- Severity: Critical
- Recommendation: Either upload screenshots to Notion via their file upload API and embed as image blocks (the API supports this), or remove the Notion export option entirely until it works with images. A half-working export is worse than no export. If you ship it broken, add a clear label: "Text-only (images coming soon)" in the export dropdown so users aren't surprised.

### Issue 3: Caption quality is inconsistent and sometimes wrong

Looking at the captions:

- "Observe the main header text 'Humanize AI text'" — "Observe" is not an action. Users don't "observe" things in a step-by-step guide. They click, type, select, or navigate.
- "Explore the text editor in the Humanize AI section" — "Explore" is vague and not actionable.
- Why it matters: Captions are the text users read in the final document. If they're awkward or wrong, users edit every single one, and the time savings disappear. The whole value prop is "7 minutes instead of 55" — bad captions turn it into "30 minutes instead of 55."
- Severity: Critical
- Recommendation: Tighten the AI prompt. Every caption must start with an imperative verb (Click, Type, Select, Check, Navigate to, Open, Enter). Never use "Observe," "Explore," "Notice," or any passive verb. Include the element name and its location. Format: "Step N: [Verb] the [element label] [location context]." Also strip any selector artifacts or step numbers from the AI response.

### Issue 4: No onboarding/guidance

Fix:

- 1-time onboarding:

- “Click Start → perform flow → return here”

- Tooltip guidance during capture

### Issue 5: “Check for Changes” is vague

- What does it do?
- What happens after?
- Severity: 🔴 Medium
- Fix:

- Add explanation:  
  → “We compare your guide with the current UI.”

## 3\. UX and Product Weaknesses

### 3.1 The side panel is too narrow for screenshot review.

The screenshots in the editor are squeezed into roughly 350px width. For a tool whose entire value is visual documentation, the images are too small to evaluate. Users can't tell if the screenshot captured the right thing without squinting.

- Recommendation: Add a click-to-zoom or lightbox on screenshots. Tapping a step image should show it full-size in an overlay.

### 3.2 "Check for Changes" results lack actionable context.

Image 5 shows Step 2 as "Changed" with "Position changed" — but doesn't show what the old position was vs. the new one. The user has no way to evaluate whether this matters without re-capturing.

- Recommendation: Show a brief diff summary: "Moved from (340, 218) to (340, 295)" or "Button text changed from 'Enable alerts' to 'Enable notifications'." Even a simple "was → now" line helps.

### 3.3 The "How it works" instructions in the capture view are wasted space.

Image 7 shows three instructions that take up a third of the panel. After the first use, these are just clutter.

- Recommendation: Show them only on the first capture session (first-run experience), then collapse or hide them.

### 3.4 No guide naming or search. With 2–3 guides the current list is manageable.

At 15–20 guides it becomes unusable. There's no search, no folders, no tags, no sorting.

- Recommendation: For MVP, just add editable guide names and sort by last-modified. Search and folders are post-launch.

### 3.5 No confirmation before delete.

The "Delete" button next to each guide in Image 1 has no confirmation dialog. One accidental click destroys a guide permanently.

- Recommendation: Add a simple "Delete this guide?" confirmation modal. Takes 10 minutes to implement.

## 4\. Missing Polish

### 4.1 No extension icon badge during capture.

Image 8 shows "Capturing your workflow" in the side panel, but if the user switches away from the side panel (which they must, to interact with the page), there's no persistent indicator that capture is active. They might forget to stop.

- Recommendation: Set chrome.action.setBadgeText({text: "REC"}) with a red background during capture. Clear it on stop.

### 4.2 Markdown export formatting is bare.

The exported markdown (Image 6 area / bottom content) shows steps but with raw URLs as separate lines rather than integrated context. The format is functional but not polished — no horizontal rules between steps, no metadata block, no table of contents for long guides.

- Recommendation: Add a separator between steps. Include a metadata header (guide name, date, number of steps, source domain). Small formatting improvements make the output feel professional.

Fix:

- Clean templates:

- proper headings
- remove noise
- better formatting

- Add:

- title
- intro
- step grouping

### 4.3 The "Regenerate Captions" button regenerates all captions.

If a user has manually edited 10 captions and clicks this, do they lose all edits? There's no warning visible.

- Recommendation: Either add a confirmation ("This will replace all captions including your edits. Continue?")

### 4.4 Empty state design is too minimal.

Image 9 shows "No steps captured" with a dashed border — it looks like a placeholder the developer forgot to style, not a designed empty state.

- Recommendation: Add a small illustration or icon, and a CTA button ("Start your first capture" linking to the capture view).

### 4.5 Caption text says "Extension Diff Test Fixture" as the page context.

This is from your test fixture, but in production this would show the real page title. Make sure this is dynamically pulled from document.title, not hardcoded or using a fallback that leaks test names.

## 5\. Chrome Extension Risks

### 5.1 Permissions scope.

The extension needs activeTab, storage, unlimitedStorage, and probably tabs for captureVisibleTab. These are all reasonable and shouldn't trigger Chrome Web Store review flags. But make sure you're NOT requesting <all_urls> host permissions — use activeTab instead, which is granted per-click and looks less invasive to users.

### 5.2 Content script injection on sensitive pages.

If a user is on chrome://, chrome-extension://, or banking sites, the content script may fail silently. Make sure you handle these cases with a clear message ("Snapdoc can't capture on this page") rather than a silent failure.

### 5.3 Service worker suspension during long workflows.

If a user takes 5+ minutes between clicks during a capture session, the MV3 service worker may suspend. Verify that step data is persisted to chrome.storage.local after each capture event, not held in memory until stop.

### 5.4 Chrome Web Store listing.

You'll need: a clear description, at least 3–5 screenshots showing the capture → edit → export flow, a privacy policy (even a simple one on a GitHub Pages site), and the correct category (Productivity). The current UI screenshots with "Extension Diff Test Fixture" as the page content are NOT usable for the store listing — you need real-world examples (documenting a real SaaS tool like Notion, Trello, or GitHub).

### 5.5 Privacy policy requirement.

If you're sending screenshots or DOM data to GPT-4o for caption generation, you MUST disclose this in your privacy policy. Chrome Web Store reviewers check for this, and users will ask.

### 5.6 Users will think:

“Is this spying on me?”

Must clearly say:

- “Only captures when you click Start”
- “No background recording”
- “Data is local / safe”

### 1\. Export UX is weak — what I recommend

Right now “Export” opens a tiny dropdown with only “Markdown package” and “Notion.” That feels unfinished because the action sounds broad, but the menu feels narrow.

What I’d change:

- Rename the button to Export / Share
- Split the menu into two sections:

- Quick export: Markdown package, Notion
- Coming soon: Confluence, Google Docs, PDF, PowerPoint

- Add one-line helper text under each item:

- Markdown package — “Downloads a zip with markdown + images”
- Notion — “Creates a Notion-ready version”

- If only 2 exports truly work today, that is fine. Just make that explicit instead of implying a full export suite already exists.

Best UI:

- Click Export / Share
- A proper popover or modal opens
- Each export option is a card row with icon, name, short description, and state

That feels intentional instead of incomplete.

### 2\. Missing polish — recommendations for each

Spacing inconsistencies  
Make one spacing system and stick to it. Use fixed vertical rhythm like 8 / 12 / 16 / 24 / 32. Right now some cards and elements feel slightly uneven, which creates “prototype energy.”

Typography hierarchy weak  
Use a clearer ladder:

- page title: largest and boldest
- section title: medium bold
- card meta text: smaller muted
- captions/body: readable but quieter  
  Also reduce all-caps usage a bit. It’s okay for labels, but too much makes things feel noisy.

Buttons feel default  
Create distinct button styles:

- primary: strong fill
- secondary: neutral outline
- destructive: red
- subtle: low-emphasis  
  Also standardize radius, height, padding, and hover/pressed states.

No loading states  
You need visible processing states for:

- starting capture
- stopping capture
- generating captions
- checking for changes
- exporting  
  Use spinners or progress text like:
- “Capturing…”
- “Generating 3 step captions…”
- “Comparing against current page…”

No success states  
After actions, give confirmation:

- “Guide created”
- “Export downloaded”
- “Notion export ready”
- “2 changed steps found”  
  Use toast notifications or inline success banners.

No micro-interactions  
Add tiny feedback:

- button press states
- step card hover
- drag reorder visual response
- screenshot click feedback
- export item hover  
  These make the product feel responsive.

No animations  
You do not need fancy animation. Just add light motion:

- panel transitions
- step expand/collapse
- toast fade-in
- loading shimmer for screenshots  
  Keep them fast and subtle.

### 3\. Where to put “Only captures when you click Start / No background recording / Data is local / safe”

Put this in three places, not one.

First: on the capture screen, directly under the Start Capture button.  
Example:

“Only captures after you press Start. No background recording.”

Then smaller text below:

“Screenshots and workflow data are only collected during an active capture session.”

Second: in onboarding, before first capture.  
A short trust card:

- Only captures when you start
- No background recording
- You control what gets saved

Third: in Settings / Privacy  
A dedicated section called Privacy & Permissions with plain language.

This matters because users do not go hunting for safety info. It needs to appear right where the scary action happens.

Also, if you’re using side panel UI, that’s a good fit because Chrome’s side panel is designed for persistent, complementary UI alongside the page. ([Chrome for Developers](https://developer.chrome.com/docs/extensions/reference/api/sidePanel?utm_source=chatgpt.com))

### 4\. Side panel UX / full-page editor / your lightbox idea

Your lightbox idea is correct. You should add it.

The side panel is fine for:

- starting capture
- quick review
- checking status
- seeing a short step list

It is bad for:

- detailed screenshot review
- editing many steps
- reordering longer guides
- comparing diffs carefully

So the best flow is:

- User clicks the extension icon
- Side panel opens
- User starts capture
- After capture finishes, Snapdoc automatically opens the full-page editor in a new tab

This is better than trying to do everything inside the panel.

Important Chrome behavior point: a popup closes when the user clicks away, so it is not suitable for your main editing experience. A side panel can stay open and is much better for persistent workflow UI. ([Chrome for Developers](https://developer.chrome.com/docs/extensions/develop/ui/add-popup?utm_source=chatgpt.com))

How to make full-page editor work:

- Keep the side panel as the launcher and lightweight controller
- After capture, open a tab like:

- chrome-extension://<id>/editor.html?guide=123
- or your hosted web editor URL with guide id

- The editor tab becomes the main workspace

And yes, absolutely add:

- click-to-zoom
- lightbox overlay
- maybe “Open full size” action on each screenshot

That is not optional for a visual product.

### 5\. Where and how to put step counter and feedback on captured action

You need both in the side panel during capture.

Step counter  
Place it in the capture status card, directly under the capture heading.

Example:

- “Capturing your workflow”
- “3 steps captured”

That number should update live.

Feedback on captured action  
Place it right below the counter as a rolling event line.

Example:

- “Captured: Clicked ‘Save Draft Now’”
- “Captured: Checked ‘Enable change alerts’”
- “Captured: Entered text in Notes”

Even better:  
show the last 2–3 actions in a mini event feed.

This solves the user’s mental question:  
“Is this thing working?”

### 6\. Trust signals — how to create them and where to put them

You need four trust assets.

A. In-product trust copy  
Inside the extension:

- capture screen
- onboarding
- settings  
  Keep this plain, not legal.

B. Permissions explanation screen  
When a user installs or first opens it, explain each permission in human terms:

- Tabs — needed to know which page you’re documenting
- Active tab / screenshot access — needed to capture steps
- Storage — needed to save guides

Chrome warns that some permissions trigger warnings, so you need to reduce surprise and explain why each one exists. ([Chrome for Developers](https://developer.chrome.com/docs/extensions/reference/permissions-list?utm_source=chatgpt.com))

C. Privacy page  
On your website or hosted docs:

- what Snapdoc captures
- when it captures
- what is stored
- whether content leaves device
- whether AI processing is local or remote
- whether screenshots may be sent to a model

Be very explicit here. This is a launch requirement.

D. Chrome Web Store listing copy  
Include:

- “Captures only during active sessions”
- “No background recording”
- “Used to generate step-by-step documentation”

Where to put them:

- before first capture
- settings page
- website privacy page
- Chrome Store listing

### 7\. Onboarding / guidance — where and how to put them

Do a one-time onboarding the first time the user opens Snapdoc.

Keep it to 3 cards max:

Card 1: Start  
“Click Start Capture when you’re ready to document a workflow.”

Card 2: Perform  
“Use the current tab normally. We’ll capture meaningful steps.”

Card 3: Review  
“Return here to review screenshots, edit captions, and export.”

Then show a checkbox:

- “Don’t show again”

During capture, add one inline helper under the stop button:  
“Perform your workflow in the active tab. Return here when finished.”

That’s enough. Do not overbuild a tutorial.

### 8\. “Check for Changes” is vague — where to put the explanation

Put it directly under or next to the button, in small muted helper text.

Example:  
Check for Changes  
“Compare saved steps with the current page and flag anything that changed.”

Then, after click, show a loading state:  
“Re-capturing step references and comparing screenshots…”

And on the results screen, restate what happened:

- “1 unchanged”
- “2 changed”
- “1 needs review”

The main thing is: explain the action at the point of action, not in a docs page.

### My short overall recommendation

Use this structure:

- Side panel = start capture, status, lightweight review
- Full-page editor = serious editing, screenshot review, diff review, export
- Settings / Privacy = trust, permissions, data handling
- First-run onboarding = explain the 3-step flow
- Inline helper text = explain risky or unclear actions like Check for Changes

And yes — your screenshot lightbox idea is a strong fix. It is one of the highest-value UX improvements you can ship quickly.
