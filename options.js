import {
  SLOT_COUNT, GROUP_COLORS, COLOR_HEX, DEFAULT_SETTINGS,
  loadSettings, saveSettings, normalizeSettings, onSettingsChanged
} from "./settings.js";
import { orderedGroups, resolveSlot } from "./groups.js";

const EXTRA_COMMANDS = [
  "next-group", "previous-group", "last-used-group", "toggle-current-group",
  "collapse-all-groups", "expand-all-groups", "new-tab-in-group",
  "group-current-tab", "ungroup-current-tab", "_execute_action"
];

const TOGGLES = [
  ["collapseOthers", "Keep one group open", "Switching to a group collapses the other groups in that window."],
  ["toggleOnRepeat", "Press again to collapse", "Pressing the shortcut of the group you’re already in collapses it."],
  ["rememberLastTab", "Return to the last tab", "Switching to a group opens the tab you last used there, not the first one."],
  ["inheritNewTabs", "New tabs join the current group", "Tabs from the New Tab button or Ctrl/⌘+T are added to the group you’re in."],
  ["inheritLinkTabs", "Links stay in their group", "Links opened in a new tab join the group of the page they came from."],
  ["searchAllWindows", "Find named groups in other windows", "A “by name” slot can jump to a group in another window if this one doesn’t have it."],
  ["unpinWhenMoving", "Unpin tabs when moving", "Chrome can’t group pinned tabs. When off, moving a pinned tab does nothing."]
];

const $ = selector => document.querySelector(selector);
let settings = normalizeSettings({});
let commands = new Map();
let windowId = null;

// ---------- saving ----------

let saveTimer;
let savedTimer;
let lastSavedJSON = "";
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const clean = await saveSettings(settings);
    lastSavedJSON = JSON.stringify(clean);
    const saved = $("#saved");
    saved.textContent = "Saved";
    saved.classList.add("show");
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => saved.classList.remove("show"), 1400);
    refreshPreviews();
  }, 250);
}

// ---------- shortcuts ----------

async function loadCommands() {
  const list = await chrome.commands.getAll();
  commands = new Map(list.map(command => [command.name, command]));
}

function keyText(name) {
  const shortcut = commands.get(name)?.shortcut;
  return shortcut || "Not set";
}

function fillKbd(el, name) {
  const text = keyText(name);
  el.textContent = text;
  el.classList.toggle("unset", text === "Not set");
}

function openShortcuts() {
  chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
}

function renderBanner() {
  const unset = [];
  for (let i = 1; i <= SLOT_COUNT; i++) {
    if (!commands.get(`switch-group-${i}`)?.shortcut) unset.push(i);
  }
  const banner = $("#shortcut-banner");
  const noneAtAll = [...commands.values()].every(command => !command.shortcut);
  if (noneAtAll) {
    $("#banner-title").textContent = "No shortcuts are assigned yet. Another extension may already use the default keys.";
    banner.hidden = false;
  } else if (unset.length === SLOT_COUNT) {
    $("#banner-title").textContent = "None of the slot shortcuts are assigned yet.";
    banner.hidden = false;
  } else {
    banner.hidden = true;
  }
}

// ---------- slots ----------

function renderSlots() {
  const list = $("#slots");
  const template = $("#slot-template");
  list.replaceChildren();

  settings.slots.forEach((slot, index) => {
    const row = template.content.firstElementChild.cloneNode(true);
    row.dataset.index = index;
    row.querySelector(".slot-num").textContent = index + 1;

    row.querySelectorAll(".segmented input").forEach(radio => {
      radio.name = `mode-${index}`;
      radio.checked = radio.value === slot.mode;
      radio.addEventListener("change", () => {
        if (!radio.checked) return;
        settings.slots[index].mode = radio.value;
        row.dataset.mode = radio.value;
        if (radio.value === "name") row.querySelector(".name").focus();
        scheduleSave();
      });
    });
    row.dataset.mode = slot.mode;

    const position = row.querySelector(".position");
    position.value = slot.position;
    position.addEventListener("input", () => {
      const n = Number.parseInt(position.value, 10);
      if (Number.isFinite(n) && n >= 1) {
        settings.slots[index].position = Math.min(50, n);
        scheduleSave();
      }
    });

    const name = row.querySelector(".name");
    name.value = slot.name;
    name.addEventListener("input", () => {
      settings.slots[index].name = name.value;
      scheduleSave();
    });

    const create = row.querySelector(".create-missing");
    create.checked = slot.createIfMissing;
    const colors = row.querySelector(".colors");
    colors.hidden = !slot.createIfMissing;
    create.addEventListener("change", () => {
      settings.slots[index].createIfMissing = create.checked;
      colors.hidden = !create.checked;
      scheduleSave();
    });

    for (const color of GROUP_COLORS) {
      const label = document.createElement("label");
      label.className = "swatch";
      label.title = color;
      label.style.setProperty("--c", COLOR_HEX[color]);
      const input = document.createElement("input");
      input.type = "radio";
      input.name = `color-${index}`;
      input.value = color;
      input.checked = slot.color === color;
      input.setAttribute("aria-label", color);
      input.addEventListener("change", () => {
        settings.slots[index].color = color;
        scheduleSave();
      });
      label.append(input);
      colors.append(label);
    }

    fillKbd(row.querySelector(".key-switch"), `switch-group-${index + 1}`);
    fillKbd(row.querySelector(".key-move"), `move-tab-to-group-${index + 1}`);
    list.append(row);
  });
}

function groupChip(group) {
  const chip = document.createElement("span");
  chip.className = "chip";
  chip.style.setProperty("--c", COLOR_HEX[group.color] || COLOR_HEX.grey);
  chip.textContent = group.title || "Unnamed group";
  return chip;
}

async function refreshPreviews() {
  if (windowId == null) return;
  const rows = document.querySelectorAll("#slots .slot");
  await Promise.all([...rows].map(async row => {
    const slot = settings.slots[Number(row.dataset.index)];
    const preview = row.querySelector(".slot-preview");
    const group = await resolveSlot(slot, windowId, settings).catch(() => null);
    preview.replaceChildren();
    if (group) {
      preview.append(groupChip(group));
      if (group.windowId !== windowId) {
        const note = document.createElement("span");
        note.className = "muted";
        note.textContent = " other window";
        preview.append(note);
      }
    } else {
      const none = document.createElement("span");
      none.className = "muted";
      if (slot.mode === "name" && !slot.name.trim()) none.textContent = "Type a group name";
      else if (slot.mode === "name" && slot.createIfMissing) none.textContent = "Will be created";
      else none.textContent = "No matching group";
      preview.append(none);
    }
  }));
}

// ---------- open groups ----------

async function renderOpenGroups() {
  if (windowId == null) return;
  const groups = await orderedGroups(windowId);
  const all = await chrome.tabGroups.query({});
  const titles = [...new Set(all.map(g => g.title).filter(Boolean))];
  $("#group-titles").replaceChildren(...titles.map(title => {
    const option = document.createElement("option");
    option.value = title;
    return option;
  }));

  const list = $("#open-groups");
  list.replaceChildren();
  if (!groups.length) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "No tab groups in this window yet. Right-click a tab and choose “Add tab to new group”.";
    list.append(empty);
    return;
  }
  groups.forEach((group, i) => {
    const li = document.createElement("li");
    const pos = document.createElement("span");
    pos.className = "pos";
    pos.textContent = `#${i + 1}`;
    const select = document.createElement("select");
    select.disabled = !group.title;
    select.title = group.title ? "Bind this group to a slot by name" : "Give the group a name first";
    const placeholder = new Option(group.title ? "Bind to slot…" : "Needs a name", "");
    select.append(placeholder);
    for (let s = 0; s < SLOT_COUNT; s++) select.append(new Option(`Slot ${s + 1}`, String(s)));
    select.addEventListener("change", () => {
      if (select.value === "") return;
      const s = Number(select.value);
      settings.slots[s] = { ...settings.slots[s], mode: "name", name: group.title };
      select.value = "";
      renderSlots();
      scheduleSave();
    });
    li.append(pos, groupChip(group), select);
    list.append(li);
  });
}

// ---------- extra commands ----------

function renderExtraCommands() {
  const list = $("#extra-commands");
  list.replaceChildren();
  for (const name of EXTRA_COMMANDS) {
    const command = commands.get(name);
    if (!command) continue;
    const li = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = name === "_execute_action" ? "Open the GroupKeys popup" : command.description;
    const kbd = document.createElement("kbd");
    fillKbd(kbd, name);
    li.append(label, kbd);
    list.append(li);
  }
}

// ---------- behavior ----------

function renderToggles() {
  const wrap = $("#toggles");
  wrap.replaceChildren();
  for (const [key, title, help] of TOGGLES) {
    const label = document.createElement("label");
    label.className = "toggle";
    const text = document.createElement("span");
    const strong = document.createElement("strong");
    strong.textContent = title;
    const small = document.createElement("span");
    small.textContent = help;
    text.append(strong, small);
    const input = document.createElement("input");
    input.type = "checkbox";
    input.role = "switch";
    input.id = `t-${key}`;
    input.checked = settings[key];
    input.addEventListener("change", () => {
      settings[key] = input.checked;
      scheduleSave();
    });
    label.append(text, input);
    wrap.append(label);
  }
  const nameMatch = $("#nameMatch");
  nameMatch.value = settings.nameMatch;
}

$("#nameMatch").addEventListener("change", event => {
  settings.nameMatch = event.target.value;
  scheduleSave();
});

// ---------- backup ----------

$("#export").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(settings, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: "groupkeys-settings.json" });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$("#import").addEventListener("click", () => $("#import-file").click());
$("#import-file").addEventListener("change", async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    settings = normalizeSettings(JSON.parse(await file.text()));
    renderAll();
    scheduleSave();
  } catch (_) {
    alert("That file isn’t a valid GroupKeys settings file.");
  }
});

$("#reset").addEventListener("click", () => {
  if (!confirm("Reset all GroupKeys settings to their defaults?")) return;
  settings = normalizeSettings(structuredClone(DEFAULT_SETTINGS));
  renderAll();
  scheduleSave();
});

// ---------- wiring ----------

function renderAll() {
  renderSlots();
  renderToggles();
  renderExtraCommands();
  renderBanner();
  refreshPreviews();
  renderOpenGroups();
}

document.querySelectorAll("[data-open-shortcuts]").forEach(button =>
  button.addEventListener("click", openShortcuts)
);

let refreshTimer;
function refreshGroupsSoon() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => { renderOpenGroups(); refreshPreviews(); }, 150);
}
for (const event of ["onCreated", "onUpdated", "onRemoved", "onMoved"]) {
  chrome.tabGroups[event].addListener(refreshGroupsSoon);
}
chrome.tabs.onMoved.addListener(refreshGroupsSoon);
chrome.tabs.onAttached.addListener(refreshGroupsSoon);

// Shortcuts may have been edited on chrome://extensions/shortcuts meanwhile.
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState !== "visible") return;
  await loadCommands();
  renderSlots();
  renderExtraCommands();
  renderBanner();
  refreshPreviews();
});

onSettingsChanged(next => {
  // Another device or the popup changed settings; only re-render if different.
  const json = JSON.stringify(next);
  if (json === lastSavedJSON || json === JSON.stringify(settings)) return;
  settings = next;
  renderAll();
});

(async () => {
  const [tab, loaded] = await Promise.all([chrome.tabs.getCurrent(), loadSettings()]);
  windowId = tab?.windowId ?? (await chrome.windows.getLastFocused()).id;
  settings = loaded;
  await loadCommands();
  renderAll();
})();
