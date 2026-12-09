import { SLOT_COUNT, loadSettings, onSettingsChanged, normalizeSettings } from "./settings.js";
import { NO_GROUP, orderedGroups, resolveSlot } from "./groups.js";

const LOG = "[GroupKeys]";

let settings = normalizeSettings({});
const settingsReady = loadSettings()
  .then(loaded => { settings = loaded; })
  .catch(error => console.warn(LOG, "Using default settings:", error));
onSettingsChanged(next => { settings = next; });

// ---------------------------------------------------------------------------
// Per-window memory (kept in storage.session so it survives worker restarts).
// ---------------------------------------------------------------------------

const activeGroupByWindow = new Map();   // windowId -> groupId (or -1)
const suppressAutoGroup = new Set();      // windowIds where we are creating a tab ourselves

const sessionReady = chrome.storage.session.get(null).then(items => {
  for (const [key, value] of Object.entries(items)) {
    const match = key.match(/^activeGroup_(\d+)$/);
    if (match) activeGroupByWindow.set(Number(match[1]), value);
  }
});

async function saveActiveGroup(windowId, groupId) {
  if (windowId == null) return;
  const previous = activeGroupByWindow.get(windowId);
  activeGroupByWindow.set(windowId, groupId);
  const update = { [`activeGroup_${windowId}`]: groupId };
  if (previous !== undefined && previous !== groupId && previous !== NO_GROUP) {
    update[`previousGroup_${windowId}`] = previous;
  }
  await chrome.storage.session.set(update);
}

async function rememberTab(groupId, tabId) {
  if (groupId == null || groupId === NO_GROUP) return;
  await chrome.storage.session.set({ [`lastTab_${groupId}`]: tabId });
}

async function recordActiveTab(windowId, tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    await saveActiveGroup(windowId, tab.groupId);
    await rememberTab(tab.groupId, tabId);
  } catch (_) {
    // The tab closed before it could be read.
  }
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

async function focusedWindowId() {
  const win = await chrome.windows.getLastFocused({ windowTypes: ["normal"] });
  return win.id;
}

async function activeTabIn(windowId) {
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  return tab;
}

let badgeTimer;
async function flashBadge(text, color = "#d93025") {
  try {
    await chrome.action.setBadgeBackgroundColor({ color });
    await chrome.action.setBadgeText({ text });
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(() => chrome.action.setBadgeText({ text: "" }), 1500);
  } catch (_) { /* badge is cosmetic */ }
}

async function setCollapsed(groupId, collapsed) {
  try {
    await chrome.tabGroups.update(groupId, { collapsed });
  } catch (error) {
    console.warn(LOG, "Could not update group", groupId, error);
  }
}

async function collapseOthersInWindow(windowId, keepGroupId) {
  const groups = await chrome.tabGroups.query({ windowId });
  await Promise.all(groups.map(group => {
    const shouldCollapse = group.id !== keepGroupId;
    return group.collapsed === shouldCollapse ? null : setCollapsed(group.id, shouldCollapse);
  }));
}

// Create a tab without the auto-group listener interfering.
async function createTabQuietly(props) {
  suppressAutoGroup.add(props.windowId);
  try {
    return await chrome.tabs.create(props);
  } finally {
    setTimeout(() => suppressAutoGroup.delete(props.windowId), 500);
  }
}

// ---------------------------------------------------------------------------
// Core actions
// ---------------------------------------------------------------------------

async function focusGroup(group, { allowToggle = false } = {}) {
  const active = await activeTabIn(group.windowId);

  if (allowToggle && settings.toggleOnRepeat && active &&
      active.groupId === group.id && !group.collapsed) {
    await setCollapsed(group.id, true);
    // Keep remembering this group so a new tab still joins it.
    await saveActiveGroup(group.windowId, group.id);
    return;
  }

  const tabs = await chrome.tabs.query({ groupId: group.id });
  if (!tabs.length) return;
  tabs.sort((a, b) => a.index - b.index);

  let target = tabs[0];
  if (settings.rememberLastTab) {
    const key = `lastTab_${group.id}`;
    const saved = (await chrome.storage.session.get(key))[key];
    target = tabs.find(tab => tab.id === saved) || target;
  }

  // Activate first, then collapse: collapsing the group that holds the active
  // tab would make Chrome pick (or create) some other tab.
  await chrome.windows.update(group.windowId, { focused: true });
  await chrome.tabs.update(target.id, { active: true });
  if (group.collapsed) await setCollapsed(group.id, false);
  if (settings.collapseOthers) await collapseOthersInWindow(group.windowId, group.id);

  await saveActiveGroup(group.windowId, group.id);
  await rememberTab(group.id, target.id);
}

async function createGroupForSlot(slot, windowId, tabId) {
  const groupId = await chrome.tabs.group({
    tabIds: [tabId],
    createProperties: { windowId }
  });
  await chrome.tabGroups.update(groupId, { title: slot.name.trim(), color: slot.color });
  return chrome.tabGroups.get(groupId);
}

async function switchToSlot(index) {
  const slot = settings.slots[index];
  const windowId = await focusedWindowId();
  const group = await resolveSlot(slot, windowId, settings);
  if (group) return focusGroup(group, { allowToggle: true });

  if (slot.mode === "name" && slot.createIfMissing && slot.name.trim()) {
    const tab = await createTabQuietly({ windowId, active: true });
    const created = await createGroupForSlot(slot, windowId, tab.id);
    if (settings.collapseOthers) await collapseOthersInWindow(windowId, created.id);
    await saveActiveGroup(windowId, created.id);
    await rememberTab(created.id, tab.id);
    return;
  }
  await flashBadge(String(index + 1));
}

// Moves the selected tabs (Shift/Cmd-click to select several) or just the active tab.
async function moveActiveTabToSlot(index) {
  const slot = settings.slots[index];
  const windowId = await focusedWindowId();
  const tab = await activeTabIn(windowId);
  if (!tab || tab.id == null) return;

  let tabs = await chrome.tabs.query({ windowId, highlighted: true });
  if (!tabs.some(t => t.id === tab.id)) tabs = [tab];
  tabs.sort((a, b) => a.index - b.index);

  const pinned = tabs.filter(t => t.pinned);
  if (pinned.length) {
    if (!settings.unpinWhenMoving) {
      tabs = tabs.filter(t => !t.pinned);
      if (!tabs.length) return flashBadge("PIN");
    } else {
      for (const t of pinned) await chrome.tabs.update(t.id, { pinned: false });
    }
  }

  let group = await resolveSlot(slot, windowId, settings);
  if (!group) {
    if (slot.mode === "name" && slot.createIfMissing && slot.name.trim()) {
      group = await createGroupForSlot(slot, windowId, tabs[0].id);
    } else {
      return flashBadge(String(index + 1));
    }
  }

  const toMove = tabs.filter(t => t.groupId !== group.id);
  if (toMove.length) {
    const ids = toMove.map(t => t.id);
    if (windowId !== group.windowId) {
      await chrome.tabs.move(ids, { windowId: group.windowId, index: -1 });
    }
    await chrome.tabs.group({ tabIds: ids, groupId: group.id });
  }

  await chrome.windows.update(group.windowId, { focused: true });
  await chrome.tabs.update(tab.id, { active: true });
  await setCollapsed(group.id, false);
  if (settings.collapseOthers) await collapseOthersInWindow(group.windowId, group.id);
  await saveActiveGroup(group.windowId, group.id);
  await rememberTab(group.id, tab.id);
}

async function cycleGroup(step) {
  const windowId = await focusedWindowId();
  const [groups, tab] = await Promise.all([orderedGroups(windowId), activeTabIn(windowId)]);
  if (!groups.length) return flashBadge("0");

  let target;
  const currentIndex = tab ? groups.findIndex(group => group.id === tab.groupId) : -1;
  if (currentIndex >= 0) {
    target = groups[(currentIndex + step + groups.length) % groups.length];
  } else {
    // Active tab is ungrouped: pick the nearest group in that direction.
    const tabs = await chrome.tabs.query({ windowId });
    const firstIndex = id => Math.min(...tabs.filter(t => t.groupId === id).map(t => t.index));
    const position = tab ? tab.index : 0;
    if (step > 0) target = groups.find(g => firstIndex(g.id) > position) || groups[0];
    else target = [...groups].reverse().find(g => firstIndex(g.id) < position) || groups[groups.length - 1];
  }
  return focusGroup(target);
}

async function switchToPreviousGroup() {
  const windowId = await focusedWindowId();
  const key = `previousGroup_${windowId}`;
  const previousId = (await chrome.storage.session.get(key))[key];
  if (previousId == null) return flashBadge("–");
  try {
    const group = await chrome.tabGroups.get(previousId);
    return focusGroup(group);
  } catch (_) {
    return flashBadge("–");
  }
}

async function toggleCurrentGroup() {
  const windowId = await focusedWindowId();
  const tab = await activeTabIn(windowId);
  if (!tab || tab.groupId === NO_GROUP) return flashBadge("–");
  const group = await chrome.tabGroups.get(tab.groupId);
  await setCollapsed(group.id, !group.collapsed);
}

async function setAllCollapsed(collapsed) {
  const windowId = await focusedWindowId();
  const groups = await chrome.tabGroups.query({ windowId });
  if (!collapsed) {
    await Promise.all(groups.map(group => setCollapsed(group.id, false)));
    return;
  }
  // Collapse the active tab's group last so Chrome has fewer tabs to jump to.
  const tab = await activeTabIn(windowId);
  const others = groups.filter(group => group.id !== tab?.groupId);
  await Promise.all(others.map(group => setCollapsed(group.id, true)));
  if (tab && tab.groupId !== NO_GROUP) await setCollapsed(tab.groupId, true);
}

async function newTabInCurrentGroup() {
  const windowId = await focusedWindowId();
  const tab = await activeTabIn(windowId);
  if (!tab || tab.groupId === NO_GROUP) {
    await createTabQuietly({ windowId, active: true });
    return;
  }
  const groupTabs = await chrome.tabs.query({ groupId: tab.groupId });
  const lastIndex = Math.max(...groupTabs.map(t => t.index));
  const created = await createTabQuietly({ windowId, index: lastIndex + 1, active: true });
  await chrome.tabs.group({ tabIds: [created.id], groupId: tab.groupId });
}

async function groupActiveTab() {
  const windowId = await focusedWindowId();
  const tab = await activeTabIn(windowId);
  if (!tab || tab.groupId !== NO_GROUP) return;
  if (tab.pinned) await chrome.tabs.update(tab.id, { pinned: false });
  const groupId = await chrome.tabs.group({ tabIds: [tab.id], createProperties: { windowId } });
  if (settings.collapseOthers) await collapseOthersInWindow(windowId, groupId);
  await saveActiveGroup(windowId, groupId);
}

async function ungroupActiveTab() {
  const windowId = await focusedWindowId();
  const tab = await activeTabIn(windowId);
  if (!tab || tab.groupId === NO_GROUP) return;
  await chrome.tabs.ungroup(tab.id);
  await saveActiveGroup(windowId, NO_GROUP);
}

// ---------------------------------------------------------------------------
// Command routing
// ---------------------------------------------------------------------------

const SIMPLE_COMMANDS = {
  "next-group": () => cycleGroup(1),
  "previous-group": () => cycleGroup(-1),
  "last-used-group": switchToPreviousGroup,
  "toggle-current-group": toggleCurrentGroup,
  "collapse-all-groups": () => setAllCollapsed(true),
  "expand-all-groups": () => setAllCollapsed(false),
  "new-tab-in-group": newTabInCurrentGroup,
  "group-current-tab": groupActiveTab,
  "ungroup-current-tab": ungroupActiveTab
};

async function runCommand(command) {
  await settingsReady;
  await sessionReady;
  const switchMatch = command.match(/^switch-group-(\d)$/);
  const moveMatch = command.match(/^move-tab-to-group-(\d)$/);
  if (switchMatch) {
    const index = Number(switchMatch[1]) - 1;
    if (index >= 0 && index < SLOT_COUNT) return switchToSlot(index);
  } else if (moveMatch) {
    const index = Number(moveMatch[1]) - 1;
    if (index >= 0 && index < SLOT_COUNT) return moveActiveTabToSlot(index);
  } else if (Object.hasOwn(SIMPLE_COMMANDS, command)) {
    return SIMPLE_COMMANDS[command]();
  }
}

chrome.commands.onCommand.addListener(command => {
  runCommand(command).catch(error => console.error(LOG, command, error));
});

// The popup asks the worker to do things so focus changes don't cut it short.
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== "object") return false;
  let work = null;
  if (message.type === "run" && typeof message.command === "string") {
    work = runCommand(message.command);
  } else if (message.type === "sync-instant-keys") {
    work = syncInstantKeys({ injectIntoOpenTabs: true });
  } else if (message.type === "focus-group" && Number.isInteger(message.groupId)) {
    work = settingsReady
      .then(() => chrome.tabGroups.get(message.groupId))
      .then(group => focusGroup(group));
  }
  if (!work) return false;
  work.then(() => sendResponse({ ok: true }),
            error => sendResponse({ ok: false, error: String(error) }));
  return true;
});

// ---------------------------------------------------------------------------
// New tabs inherit the current group
// ---------------------------------------------------------------------------

chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  recordActiveTab(windowId, tabId);
});

chrome.tabs.onCreated.addListener(async created => {
  // Read the remembered group synchronously, before onActivated for the new
  // tab overwrites it with "ungrouped".
  const cached = activeGroupByWindow.get(created.windowId);
  if (suppressAutoGroup.has(created.windowId)) return;

  try {
    await settingsReady;
    if (created.groupId !== NO_GROUP || created.pinned) return;

    let sourceGroupId = NO_GROUP;
    if (created.openerTabId != null) {
      if (!settings.inheritLinkTabs) return;
      try {
        sourceGroupId = (await chrome.tabs.get(created.openerTabId)).groupId;
      } catch (_) { return; }
    } else {
      if (!settings.inheritNewTabs) return;
      if (cached !== undefined) {
        sourceGroupId = cached;
      } else {
        await sessionReady;
        const key = `activeGroup_${created.windowId}`;
        sourceGroupId = (await chrome.storage.session.get(key))[key] ?? NO_GROUP;
      }
    }
    if (sourceGroupId == null || sourceGroupId === NO_GROUP) return;

    const group = await chrome.tabGroups.get(sourceGroupId);
    if (group.windowId !== created.windowId) return;

    const current = await chrome.tabs.get(created.id);
    if (current.groupId !== NO_GROUP || current.pinned) return;

    await chrome.tabs.group({ tabIds: [created.id], groupId: sourceGroupId });
    if (current.active) {
      if (settings.collapseOthers) await collapseOthersInWindow(created.windowId, sourceGroupId);
      await saveActiveGroup(created.windowId, sourceGroupId);
      await rememberTab(sourceGroupId, created.id);
    }
  } catch (error) {
    console.warn(LOG, "Could not add new tab to group:", error);
  }
});

chrome.windows.onRemoved.addListener(windowId => {
  activeGroupByWindow.delete(windowId);
  chrome.storage.session.remove([`activeGroup_${windowId}`, `previousGroup_${windowId}`]);
});

// ---------------------------------------------------------------------------
// Instant keys (optional): number shortcuts handled inside web pages
// ---------------------------------------------------------------------------

const INSTANT_KEYS_ID = "groupkeys-instant-keys";
const ALL_SITES = { origins: ["<all_urls>"] };

async function syncInstantKeys({ injectIntoOpenTabs = false } = {}) {
  const granted = await chrome.permissions.contains(ALL_SITES);
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids: [INSTANT_KEYS_ID] });
  if (granted && !registered.length) {
    await chrome.scripting.registerContentScripts([{
      id: INSTANT_KEYS_ID,
      js: ["instant-keys.js"],
      matches: ["<all_urls>"],
      allFrames: true,
      matchOriginAsFallback: true,
      runAt: "document_start",
      persistAcrossSessions: true
    }]);
  } else if (!granted && registered.length) {
    await chrome.scripting.unregisterContentScripts({ ids: [INSTANT_KEYS_ID] });
  }
  if (granted && injectIntoOpenTabs) {
    // Pages that were already open don't get the script until reloaded; add it now.
    const tabs = await chrome.tabs.query({});
    await Promise.all(tabs.map(tab => chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      files: ["instant-keys.js"]
    }).catch(() => null)));
  }
  return granted;
}

chrome.permissions.onAdded.addListener(() => {
  syncInstantKeys({ injectIntoOpenTabs: true }).catch(error => console.warn(LOG, error));
});
chrome.permissions.onRemoved.addListener(() => {
  syncInstantKeys().catch(error => console.warn(LOG, error));
});

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------

async function initializeActiveGroups() {
  try {
    const tabs = await chrome.tabs.query({ active: true });
    for (const tab of tabs) await saveActiveGroup(tab.windowId, tab.groupId);
  } catch (error) {
    console.warn(LOG, "Could not initialize:", error);
  }
}

chrome.runtime.onStartup.addListener(() => {
  initializeActiveGroups();
  syncInstantKeys().catch(error => console.warn(LOG, error));
});
chrome.runtime.onInstalled.addListener(details => {
  initializeActiveGroups();
  syncInstantKeys({ injectIntoOpenTabs: true }).catch(error => console.warn(LOG, error));
  if (details.reason === "install") chrome.tabs.create({ url: "options.html?welcome=1" });
});

// Handle for automated tests (reachable only from the service worker console).
globalThis.__groupkeys = { runCommand, syncInstantKeys, getSettings: () => settings };
