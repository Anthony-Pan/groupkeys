// GroupKeys "instant keys": number shortcuts that work on web pages without
// assigning anything on chrome://extensions/shortcuts. It only looks at which
// key was pressed; it never reads page content.
(() => {
  // When the extension is reloaded or updated, the copy injected earlier stays in
  // the page but can no longer talk to the extension. Remove it so this one works.
  const previous = window.__groupkeysInstantKeys;
  if (previous && typeof previous.teardown === "function") previous.teardown();

  const platform = navigator.userAgentData?.platform || navigator.platform || "";
  const autoModifier = /mac/i.test(platform) ? "ctrl" : "alt";
  let modifier = autoModifier;
  let enabled = true;

  const alive = () => {
    try { return Boolean(chrome.runtime?.id); } catch (_) { return false; }
  };

  function applySettings(settings) {
    enabled = settings?.instantKeys !== false;
    const value = settings?.pageKeysModifier;
    modifier = value === "ctrl" || value === "alt" ? value : autoModifier;
  }

  function onStorageChanged(changes, area) {
    if (area === "sync" && changes.settings) applySettings(changes.settings.newValue);
  }

  function onKeyDown(event) {
    if (!alive()) return teardown();
    if (!enabled || event.repeat || event.isComposing) return;
    const match = /^(?:Digit|Numpad)([1-9])$/.exec(event.code);
    if (!match) return;

    const wantCtrl = modifier === "ctrl";
    if (event.ctrlKey !== wantCtrl || event.altKey === wantCtrl || event.metaKey) return;

    const command = event.shiftKey ? `move-tab-to-group-${match[1]}` : `switch-group-${match[1]}`;
    event.preventDefault();
    event.stopImmediatePropagation();
    chrome.runtime.sendMessage({ type: "run", command }).catch(() => {});
  }

  function teardown() {
    window.removeEventListener("keydown", onKeyDown, true);
    try { chrome.storage.onChanged.removeListener(onStorageChanged); } catch (_) { /* context gone */ }
    if (window.__groupkeysInstantKeys?.teardown === teardown) delete window.__groupkeysInstantKeys;
  }

  window.addEventListener("keydown", onKeyDown, true);
  window.__groupkeysInstantKeys = { teardown };

  try {
    chrome.storage.sync.get("settings").then(({ settings }) => applySettings(settings), () => {});
    chrome.storage.onChanged.addListener(onStorageChanged);
  } catch (_) { /* extension context gone */ }
})();
