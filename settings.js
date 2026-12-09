// Shared settings model for GroupKeys (background, options page and popup).

export const SLOT_COUNT = 9;

export const GROUP_COLORS = [
  "grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange"
];

// Approximate colours Chrome uses for tab groups, for previews in our own UI.
export const COLOR_HEX = {
  grey: "#5f6368", blue: "#1a73e8", red: "#d93025", yellow: "#f9ab00",
  green: "#1e8e3e", pink: "#d01884", purple: "#a142f4", cyan: "#007b83",
  orange: "#fa903e"
};

export const NAME_MATCH_MODES = ["exact", "prefix", "contains"];

export function defaultSlot(index) {
  return {
    // "position": the Nth group (left to right) in the current window.
    // "name": the group whose title matches `name`.
    mode: "position",
    position: index + 1,
    name: "",
    createIfMissing: false,
    color: GROUP_COLORS[(index + 1) % GROUP_COLORS.length]
  };
}

export const DEFAULT_SETTINGS = Object.freeze({
  schema: 1,
  slots: Array.from({ length: SLOT_COUNT }, (_, i) => defaultSlot(i)),
  collapseOthers: true,      // keep only the target group expanded
  toggleOnRepeat: true,      // pressing the active group's shortcut again collapses it
  inheritNewTabs: true,      // Cmd/Ctrl+T and the New Tab button join the current group
  inheritLinkTabs: true,     // links opened in a new tab join the opener's group
  rememberLastTab: true,     // switching returns to the last tab you used in that group
  nameMatch: "exact",        // how slot names are compared with group titles
  searchAllWindows: true,    // name slots may jump to a group in another window
  unpinWhenMoving: true,     // pinned tabs are unpinned so they can be grouped
  instantKeys: true,         // number shortcuts handled directly on web pages
  pageKeysModifier: "auto"   // instant keys: "auto" (Control on Mac, Alt elsewhere), "ctrl" or "alt"
});

export const PAGE_KEY_MODIFIERS = ["auto", "ctrl", "alt"];

// Which modifier the instant keys use on this computer.
export function resolvePageModifier(setting, platform = globalThis.navigator?.userAgentData?.platform || globalThis.navigator?.platform || "") {
  if (setting === "ctrl" || setting === "alt") return setting;
  return /mac/i.test(platform) ? "ctrl" : "alt";
}

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function normalizeSlot(raw, index) {
  const base = defaultSlot(index);
  if (!raw || typeof raw !== "object") return base;
  return {
    mode: raw.mode === "name" ? "name" : "position",
    position: clampInt(raw.position, 1, 50, base.position),
    name: typeof raw.name === "string" ? raw.name.slice(0, 100) : "",
    createIfMissing: Boolean(raw.createIfMissing),
    color: GROUP_COLORS.includes(raw.color) ? raw.color : base.color
  };
}

export function normalizeSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const out = { schema: 1 };
  out.slots = Array.from({ length: SLOT_COUNT }, (_, i) =>
    normalizeSlot(Array.isArray(src.slots) ? src.slots[i] : undefined, i)
  );
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (key === "schema" || key === "slots") continue;
    const fallback = DEFAULT_SETTINGS[key];
    if (typeof fallback === "boolean") {
      out[key] = typeof src[key] === "boolean" ? src[key] : fallback;
    }
  }
  out.nameMatch = NAME_MATCH_MODES.includes(src.nameMatch) ? src.nameMatch : "exact";
  out.pageKeysModifier = PAGE_KEY_MODIFIERS.includes(src.pageKeysModifier) ? src.pageKeysModifier : "auto";
  return out;
}

// Older personal builds stored only group names in storage.local.
async function migrateLegacy() {
  const { groupNames } = await chrome.storage.local.get("groupNames");
  if (!Array.isArray(groupNames)) return null;
  const settings = normalizeSettings({});
  settings.slots = settings.slots.map((slot, i) => {
    const name = typeof groupNames[i] === "string" ? groupNames[i].trim() : "";
    if (!name || name === `Group ${i + 1}`) return slot;
    return { ...slot, mode: "name", name };
  });
  return settings;
}

export async function loadSettings() {
  const { settings } = await chrome.storage.sync.get("settings");
  if (settings) return normalizeSettings(settings);
  const migrated = await migrateLegacy();
  if (migrated) {
    await chrome.storage.sync.set({ settings: migrated });
    await chrome.storage.local.remove("groupNames");
    return migrated;
  }
  return normalizeSettings({});
}

export async function saveSettings(settings) {
  const clean = normalizeSettings(settings);
  await chrome.storage.sync.set({ settings: clean });
  return clean;
}

export function onSettingsChanged(callback) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync" && changes.settings) {
      callback(normalizeSettings(changes.settings.newValue));
    }
  });
}
