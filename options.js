import {
  SLOT_COUNT, GROUP_COLORS, COLOR_HEX, DEFAULT_SETTINGS,
  loadSettings, saveSettings, normalizeSettings, onSettingsChanged, resolvePageModifier
} from "./settings.js";
import { orderedGroups, resolveSlot } from "./groups.js";

const IS_MAC = /Mac/i.test(navigator.userAgentData?.platform || navigator.platform);
const RECOMMENDED = IS_MAC
  ? { switch: n => `⌃${n}`, move: n => `⌃⇧${n}` }
  : { switch: n => `Ctrl+Shift+${n}`, move: n => `Alt+Shift+${n}` };

const EXTRA_COMMANDS = [
  "next-group", "previous-group", "last-used-group", "toggle-current-group",
  "collapse-all-groups", "expand-all-groups", "new-tab-in-group",
  "group-current-tab", "ungroup-current-tab", "_execute_action"
];

const TOGGLES = [
  ["collapseOthers", "Keep one group open", "Switching to a group collapses the others in that window."],
  ["toggleOnRepeat", "Press again to collapse", "Pressing the Switch key of the group you’re in folds it away."],
  ["rememberLastTab", "Return to the last tab", "Switching opens the tab you last used in that group."],
  ["inheritNewTabs", "New tabs join the current group", `The New Tab button and ${IS_MAC ? "⌘T" : "Ctrl+T"} add the tab to the group you’re in.`],
  ["inheritLinkTabs", "Links stay in their group", "Links opened in a new tab join the group of the page they came from."],
  ["searchAllWindows", "Look in other windows", "A Name slot can jump to a group in another window if this one doesn’t have it."],
  ["unpinWhenMoving", "Unpin tabs when moving", "Chrome can’t group pinned tabs. When off, pinned tabs are skipped."]
];

const $ = selector => document.querySelector(selector);
let settings = normalizeSettings({});
let commands = new Map();
let windowId = null;
let instantOn = false;
const ALL_SITES = { origins: ["<all_urls>"] };

function instantKey(n, move = false) {
  const mod = resolvePageModifier(settings.pageKeysModifier);
  if (IS_MAC) return `${mod === "ctrl" ? "⌃" : "⌥"}${move ? "⇧" : ""}${n}`;
  return `${mod === "ctrl" ? "Ctrl" : "Alt"}+${move ? "Shift+" : ""}${n}`;
}

// ---------- saving ----------

let saveTimer;
let toastTimer;
let lastSavedJSON = "";
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const clean = await saveSettings(settings);
    lastSavedJSON = JSON.stringify(clean);
    const toast = $("#saved");
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 1300);
    refreshPreviews();
  }, 250);
}

// ---------- shortcuts ----------

async function loadCommands() {
  const list = await chrome.commands.getAll();
  commands = new Map(list.map(command => [command.name, command]));
}

const shortcutOf = name => commands.get(name)?.shortcut || "";

function fillKey(el, name) {
  const shortcut = shortcutOf(name);
  el.textContent = shortcut || "Not set";
  el.classList.toggle("unset", !shortcut);
  el.title = shortcut ? "" : "Assign on chrome://extensions/shortcuts";
}

function openShortcuts() {
  chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
}

function renderSetup() {
  let missing = 0;
  for (let i = 1; i <= SLOT_COUNT; i++) {
    if (!shortcutOf(`switch-group-${i}`)) missing++;
    if (!shortcutOf(`move-tab-to-group-${i}`)) missing++;
  }
  const setup = $("#setup");
  // Instant keys cover web pages; without them, nudge towards Chrome shortcuts.
  setup.hidden = instantOn || missing === 0 || !$("#instant").hidden;
  $("#setup-title").textContent = missing === SLOT_COUNT * 2
    ? "No slot keys are assigned yet"
    : `${missing} of ${SLOT_COUNT * 2} slot keys still need a shortcut`;
}

function renderRecommended() {
  const list = $("#rec-list");
  list.replaceChildren();
  for (let i = 1; i <= SLOT_COUNT; i++) {
    const li = document.createElement("li");
    const key = document.createElement("span");
    key.className = "slot-key";
    key.textContent = i;
    li.append(key);
    for (const [kind, name] of [["switch", `switch-group-${i}`], ["move", `move-tab-to-group-${i}`]]) {
      const cell = document.createElement("div");
      cell.className = "rec-cell";
      const kbd = document.createElement("kbd");
      fillKey(kbd, name);
      cell.append(kbd);
      const hint = document.createElement("span");
      if (shortcutOf(name)) {
        hint.className = "ok";
        hint.textContent = "✓";
      } else if (instantOn) {
        hint.className = "instant";
        hint.textContent = `${instantKey(i, kind === "move")} on web pages`;
      } else {
        hint.className = "suggest";
        hint.textContent = `try ${RECOMMENDED[kind](i)}`;
      }
      cell.append(hint);
      li.append(cell);
    }
    list.append(li);
  }
}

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
    fillKey(kbd, name);
    li.append(label, kbd);
    list.append(li);
  }
}

// ---------- instant keys ----------

async function refreshInstant() {
  instantOn = await chrome.permissions.contains(ALL_SITES);
  const sw = instantKey("1") + "–9";
  const mv = instantKey("1", true) + "–9";
  document.querySelectorAll("[data-switch-label]").forEach(el => { el.textContent = sw; });
  document.querySelectorAll("[data-move-label]").forEach(el => { el.textContent = mv; });
  document.querySelectorAll("[data-mod]").forEach(el => { el.textContent = instantKey("").replace(/\+$/, ""); });

  $("#instant").hidden = instantOn;
  const pill = $("#instant-pill");
  pill.textContent = instantOn ? "On" : "Off";
  pill.className = `pill ${instantOn ? "on" : "off"}`;
  $("#instant-help").textContent = instantOn
    ? `${sw} switch groups and ${mv} move selected tabs on web pages. On the New Tab page and chrome:// pages, only Chrome shortcuts work.`
    : `Off. Turn on to use ${sw} / ${mv} on any web page without assigning Chrome shortcuts.`;
  $("#toggle-instant").textContent = instantOn ? "Turn off" : "Turn on";
  $("#pageKeysModifier").value = settings.pageKeysModifier;
  renderSetup();
  renderRecommended();
}

async function enableInstant() {
  // Must run inside the click handler: Chrome only shows the prompt on a user gesture.
  const granted = await chrome.permissions.request(ALL_SITES);
  if (granted) await chrome.runtime.sendMessage({ type: "sync-instant-keys" }).catch(() => {});
  await refreshInstant();
}

async function disableInstant() {
  await chrome.permissions.remove(ALL_SITES);
  await refreshInstant();
}

$("#enable-instant").addEventListener("click", enableInstant);
$("#toggle-instant").addEventListener("click", () => (instantOn ? disableInstant() : enableInstant()));
$("#pageKeysModifier").addEventListener("change", event => {
  settings.pageKeysModifier = event.target.value;
  scheduleSave();
  refreshInstant();
});
chrome.permissions.onAdded.addListener(refreshInstant);
chrome.permissions.onRemoved.addListener(refreshInstant);

// ---------- slots ----------

function renderSlots() {
  const list = $("#slot-list");
  const template = $("#slot-template");
  list.replaceChildren();

  settings.slots.forEach((slot, index) => {
    const row = template.content.firstElementChild.cloneNode(true);
    row.dataset.index = index;
    row.dataset.mode = slot.mode;
    row.querySelector(".slot-key").textContent = index + 1;

    row.querySelectorAll(".seg input").forEach(radio => {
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

    const position = row.querySelector(".position");
    position.value = slot.position;
    const setPosition = n => {
      const value = Math.min(50, Math.max(1, n));
      position.value = value;
      settings.slots[index].position = value;
      scheduleSave();
    };
    position.addEventListener("input", () => {
      const n = Number.parseInt(position.value, 10);
      if (Number.isFinite(n) && n >= 1) setPosition(n);
    });
    row.querySelectorAll(".step").forEach(button => button.addEventListener("click", () => {
      setPosition(settings.slots[index].position + Number(button.dataset.step));
    }));

    const name = row.querySelector(".name");
    name.value = slot.name;
    name.addEventListener("input", () => {
      settings.slots[index].name = name.value;
      scheduleSave();
    });

    const create = row.querySelector(".create-missing");
    const colorWrap = row.querySelector(".color-wrap");
    const colorBtn = row.querySelector(".color-btn");
    const colors = row.querySelector(".colors");
    const paintButton = () => {
      colorBtn.style.setProperty("--c", COLOR_HEX[settings.slots[index].color]);
      colorBtn.title = `New group color: ${settings.slots[index].color}`;
    };
    paintButton();
    create.checked = slot.createIfMissing;
    colorWrap.hidden = !slot.createIfMissing;
    create.addEventListener("change", () => {
      settings.slots[index].createIfMissing = create.checked;
      colorWrap.hidden = !create.checked;
      scheduleSave();
    });
    colorBtn.addEventListener("click", event => {
      event.stopPropagation();
      const open = colors.hidden;
      document.querySelectorAll(".colors").forEach(el => { el.hidden = true; });
      colors.hidden = !open;
    });
    for (const color of GROUP_COLORS) {
      const label = document.createElement("label");
      label.className = "swatch";
      label.title = color[0].toUpperCase() + color.slice(1);
      label.style.setProperty("--c", COLOR_HEX[color]);
      const input = document.createElement("input");
      input.type = "radio";
      input.name = `color-${index}`;
      input.value = color;
      input.checked = slot.color === color;
      input.setAttribute("aria-label", color);
      input.addEventListener("change", () => {
        settings.slots[index].color = color;
        paintButton();
        colors.hidden = true;
        scheduleSave();
      });
      label.append(input);
      colors.append(label);
    }

    fillKey(row.querySelector(".key-switch"), `switch-group-${index + 1}`);
    fillKey(row.querySelector(".key-move"), `move-tab-to-group-${index + 1}`);
    list.append(row);
  });
}

function chip(group) {
  const el = document.createElement("span");
  el.className = "chip";
  el.style.setProperty("--c", COLOR_HEX[group.color] || COLOR_HEX.grey);
  const text = document.createElement("span");
  text.textContent = group.title || "Unnamed group";
  el.append(text);
  return el;
}

async function refreshPreviews() {
  if (windowId == null) return;
  const rows = document.querySelectorAll("#slot-list .slot");
  await Promise.all([...rows].map(async row => {
    const slot = settings.slots[Number(row.dataset.index)];
    const preview = row.querySelector(".slot-preview");
    const group = await resolveSlot(slot, windowId, settings).catch(() => null);
    preview.replaceChildren();
    if (group) {
      preview.append(chip(group));
      if (group.windowId !== windowId) {
        const note = document.createElement("span");
        note.className = "note";
        note.textContent = "other window";
        preview.append(note);
      }
      return;
    }
    const none = document.createElement("span");
    none.className = "none";
    if (slot.mode === "name" && !slot.name.trim()) none.textContent = "Type a name";
    else if (slot.mode === "name" && slot.createIfMissing) none.textContent = "Created on first use";
    else none.textContent = "No group";
    preview.append(none);
  }));
}

// ---------- open groups ----------

async function renderOpenGroups() {
  if (windowId == null) return;
  const [groups, all, tabs] = await Promise.all([
    orderedGroups(windowId), chrome.tabGroups.query({}), chrome.tabs.query({ windowId })
  ]);
  const titles = [...new Set(all.map(g => g.title).filter(Boolean))];
  $("#group-titles").replaceChildren(...titles.map(title => Object.assign(document.createElement("option"), { value: title })));

  const list = $("#open-groups");
  list.replaceChildren();
  if (!groups.length) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "No tab groups in this window yet. Right-click a tab → “Add tab to new group”.";
    list.append(empty);
    return;
  }
  groups.forEach((group, i) => {
    const li = document.createElement("li");
    const pos = Object.assign(document.createElement("span"), { className: "pos", textContent: i + 1 });
    const count = tabs.filter(t => t.groupId === group.id).length;
    const countEl = Object.assign(document.createElement("span"), {
      className: "count", textContent: `${count} tab${count === 1 ? "" : "s"}`
    });
    const select = document.createElement("select");
    select.className = "select";
    select.disabled = !group.title;
    select.title = group.title ? "Bind this group to a slot by name" : "Name the group in Chrome first";
    select.append(new Option(group.title ? "Bind to slot…" : "Needs a name", ""));
    for (let s = 0; s < SLOT_COUNT; s++) select.append(new Option(`Slot ${s + 1}`, String(s)));
    select.addEventListener("change", () => {
      if (select.value === "") return;
      const s = Number(select.value);
      settings.slots[s] = { ...settings.slots[s], mode: "name", name: group.title };
      select.value = "";
      renderSlots();
      scheduleSave();
    });
    li.append(pos, chip(group), countEl, select);
    list.append(li);
  });
}

// ---------- behavior ----------

function renderToggles() {
  const wrap = $("#toggles");
  wrap.replaceChildren();
  for (const [key, title, help] of TOGGLES) {
    const label = document.createElement("label");
    label.className = "row";
    const text = document.createElement("div");
    text.className = "row-text";
    text.append(
      Object.assign(document.createElement("div"), { className: "row-title", textContent: title }),
      Object.assign(document.createElement("div"), { className: "row-help", textContent: help })
    );
    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "switch";
    input.setAttribute("role", "switch");
    input.checked = settings[key];
    input.addEventListener("change", () => {
      settings[key] = input.checked;
      scheduleSave();
    });
    label.append(text, input);
    wrap.append(label);
  }
  $("#nameMatch").value = settings.nameMatch;
}

$("#nameMatch").addEventListener("change", event => {
  settings.nameMatch = event.target.value;
  scheduleSave();
});

// ---------- backup ----------

$("#export").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(settings, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement("a"), { href: url, download: "groupkeys-settings.json" }).click();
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

// ---------- nav ----------

const navLinks = [...document.querySelectorAll(".nav a")];
const observer = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    navLinks.forEach(a => a.classList.toggle("active", a.getAttribute("href") === `#${entry.target.id}`));
  }
}, { rootMargin: "-20% 0px -70% 0px" });
document.querySelectorAll("main .section").forEach(section => observer.observe(section));

// ---------- wiring ----------

function renderShortcutViews() {
  renderSetup();
  renderRecommended();
  renderExtraCommands();
}

function renderAll() {
  refreshInstant();
  renderSlots();
  renderToggles();
  renderShortcutViews();
  refreshPreviews();
  renderOpenGroups();
}

document.addEventListener("click", event => {
  if (!event.target.closest(".color-wrap")) document.querySelectorAll(".colors").forEach(el => { el.hidden = true; });
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") document.querySelectorAll(".colors").forEach(el => { el.hidden = true; });
});
document.querySelectorAll("[data-open-shortcuts]").forEach(el => el.addEventListener("click", openShortcuts));

let refreshTimer;
function refreshGroupsSoon() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => { renderOpenGroups(); refreshPreviews(); }, 150);
}
for (const event of ["onCreated", "onUpdated", "onRemoved", "onMoved"]) {
  chrome.tabGroups[event].addListener(refreshGroupsSoon);
}
for (const event of ["onMoved", "onAttached", "onDetached", "onRemoved", "onUpdated"]) {
  chrome.tabs[event].addListener(refreshGroupsSoon);
}

// Keys may have been edited on chrome://extensions/shortcuts in the meantime.
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState !== "visible") return;
  await loadCommands();
  document.querySelectorAll("#slot-list .slot").forEach(row => {
    const n = Number(row.dataset.index) + 1;
    fillKey(row.querySelector(".key-switch"), `switch-group-${n}`);
    fillKey(row.querySelector(".key-move"), `move-tab-to-group-${n}`);
  });
  renderShortcutViews();
});

onSettingsChanged(next => {
  const json = JSON.stringify(next);
  if (json === lastSavedJSON || json === JSON.stringify(settings)) return;
  settings = next;
  renderAll();
});

(async () => {
  $("#version").textContent = `v${chrome.runtime.getManifest().version}`;
  const [tab, loaded] = await Promise.all([chrome.tabs.getCurrent(), loadSettings()]);
  windowId = tab?.windowId ?? (await chrome.windows.getLastFocused()).id;
  settings = loaded;
  await loadCommands();
  renderAll();
  if (new URLSearchParams(location.search).has("welcome")) {
    await refreshInstant();
    const hero = $("#instant");
    if (!hero.hidden) hero.classList.add("flash");
  }
})();
