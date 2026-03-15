export default defineContentScript({
  matches: ['<all_urls>'],
  main() {
    console.log('Snapdoc content script loaded on:', window.location.href);
  },
});
