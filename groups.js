// Tab-group lookup helpers shared by the background worker, options page and popup.

export const NO_GROUP = -1; // chrome.tabGroups.TAB_GROUP_ID_NONE

function normalizeTitle(value) {
  return (value || "").trim().toLocaleLowerCase();
}

export function titleMatches(title, name, mode = "exact") {
  const t = normalizeTitle(title);
  const n = normalizeTitle(name);
  if (!n) return false;
  if (mode === "prefix") return t.startsWith(n);
  if (mode === "contains") return t.includes(n);
  return t === n;
}

// Groups in a window, ordered left to right as they appear in the tab strip.
export async function orderedGroups(windowId) {
  const [groups, tabs] = await Promise.all([
    chrome.tabGroups.query({ windowId }),
    chrome.tabs.query({ windowId })
  ]);
  const firstIndex = new Map();
  for (const tab of tabs) {
    if (tab.groupId === NO_GROUP) continue;
    const seen = firstIndex.get(tab.groupId);
    if (seen === undefined || tab.index < seen) firstIndex.set(tab.groupId, tab.index);
  }
  return groups
    .filter(group => firstIndex.has(group.id))
    .sort((a, b) => firstIndex.get(a.id) - firstIndex.get(b.id));
}

// Find the group a slot points to, from the perspective of `windowId`.
export async function resolveSlot(slot, windowId, settings) {
  if (!slot) return null;
  if (slot.mode === "position") {
    const groups = await orderedGroups(windowId);
    return groups[slot.position - 1] || null;
  }
  if (!slot.name || !slot.name.trim()) return null;
  const query = settings.searchAllWindows ? {} : { windowId };
  const groups = await chrome.tabGroups.query(query);
  const matches = groups.filter(group => titleMatches(group.title, slot.name, settings.nameMatch));
  if (!matches.length) return null;
  // Prefer an exact title match, then the current window.
  const exact = matches.filter(group => titleMatches(group.title, slot.name, "exact"));
  const pool = exact.length ? exact : matches;
  return pool.find(group => group.windowId === windowId) || pool[0];
}

export function describeSlot(slot) {
  if (slot.mode === "position") return `Group #${slot.position} in the window`;
  return slot.name ? `“${slot.name}”` : "Not set";
}
