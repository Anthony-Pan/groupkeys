// GroupKeys "instant keys": number shortcuts that work on web pages without
// assigning anything on chrome://extensions/shortcuts. It only looks at which
// key was pressed; it never reads page content.
(() => {
  if (window.__groupkeysInstantKeys) return;
  window.__groupkeysInstantKeys = true;

  const platform = navigator.userAgentData?.platform || navigator.platform || "";
  let modifier = /mac/i.test(platform) ? "ctrl" : "alt";
  let enabled = true;

  function applySettings(settings) {
    enabled = settings?.instantKeys !== false;
    const value = settings?.pageKeysModifier;
    modifier = value === "ctrl" || value === "alt" ? value : (/mac/i.test(platform) ? "ctrl" : "alt");
  }

  try {
    chrome.storage.sync.get("settings").then(({ settings }) => applySettings(settings), () => {});
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "sync" && changes.settings) applySettings(changes.settings.newValue);
    });
  } catch (_) { /* extension context gone */ }

  window.addEventListener("keydown", event => {
    if (!enabled || event.repeat || event.isComposing) return;
    const match = /^(?:Digit|Numpad)([1-9])$/.exec(event.code);
    if (!match) return;

    const wantCtrl = modifier === "ctrl";
    if (event.ctrlKey !== wantCtrl || event.altKey === wantCtrl || event.metaKey) return;

    const command = event.shiftKey ? `move-tab-to-group-${match[1]}` : `switch-group-${match[1]}`;
    event.preventDefault();
    event.stopImmediatePropagation();
    try {
      chrome.runtime.sendMessage({ type: "run", command }).catch(() => {});
    } catch (_) {
      // Extension was reloaded or removed; this old copy is orphaned.
    }
  }, true);
})();
