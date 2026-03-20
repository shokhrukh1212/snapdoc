# Chrome Web Store Submission Checklist

- Verify `npm run build` succeeds from a clean checkout
- Confirm the packaged extension opens the side panel and starts/stops capture correctly
- Confirm stopping capture opens the full-page editor for the new guide
- Confirm packaged Markdown export downloads a `.zip` containing `guide.md` and `images/`
- Confirm Notion export succeeds with screenshots in an authenticated workspace
- Confirm diff checking and re-capture work on a real SaaS workflow and on the local diff fixture
- Replace placeholder or missing production icon assets before submission
- Capture final Chrome Web Store screenshots from the production build using real SaaS examples such as Notion, GitHub, or Trello
- Avoid screenshots that show local fixtures, test pages, or placeholder copy
- Review manifest name, description, permissions, and store copy for consistency
- Prepare privacy disclosure copy describing local project storage and external Notion or AI usage
- Link the privacy policy that includes the exact trust language:
  - Only captures when you click Start.
  - No background recording.
  - Your guide data stays local unless you export it or use AI captions.
