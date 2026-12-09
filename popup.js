import { SLOT_COUNT, COLOR_HEX, loadSettings, resolvePageModifier } from "./settings.js";
import { orderedGroups, resolveSlot } from "./groups.js";

const list = document.getElementById("groups");
const filter = document.getElementById("filter");
let items = [];      // { group, el }
let selected = 0;

async function focusGroup(groupId) {
  await chrome.runtime.sendMessage({ type: "focus-group", groupId });
  window.close();
}

function select(index) {
  const visible = items.filter(item => !item.el.hidden);
  if (!visible.length) return;
  selected = (index + visible.length) % visible.length;
  visible.forEach((item, i) => item.el.setAttribute("aria-selected", String(i === selected)));
  visible[selected].el.scrollIntoView({ block: "nearest" });
}

function applyFilter() {
  const q = filter.value.trim().toLowerCase();
  for (const item of items) {
    item.el.hidden = q && !(item.group.title || "unnamed group").toLowerCase().includes(q);
  }
  select(0);
}

async function render() {
  const [win, settings, commands] = await Promise.all([
    chrome.windows.getLastFocused({ windowTypes: ["normal"] }),
    loadSettings(),
    chrome.commands.getAll()
  ]);
  const shortcutOf = new Map(commands.map(c => [c.name, c.shortcut]));
  const [groups, tabs] = await Promise.all([orderedGroups(win.id), chrome.tabs.query({ windowId: win.id })]);
  const activeTab = tabs.find(t => t.active);

  const slotsByGroup = new Map();
  for (let i = 0; i < SLOT_COUNT; i++) {
    const group = await resolveSlot(settings.slots[i], win.id, settings).catch(() => null);
    if (!group || group.windowId !== win.id || slotsByGroup.has(group.id)) continue;
    slotsByGroup.set(group.id, i + 1);
  }

  list.replaceChildren();
  items = [];
  if (!groups.length) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "No tab groups in this window yet.\nRight-click a tab → “Add tab to new group”.";
    empty.style.whiteSpace = "pre-line";
    list.append(empty);
    return;
  }

  for (const group of groups) {
    const li = document.createElement("li");
    li.className = "item";
    li.setAttribute("role", "option");
    li.style.setProperty("--c", COLOR_HEX[group.color] || COLOR_HEX.grey);

    const dot = Object.assign(document.createElement("span"), { className: "dot" });
    const title = Object.assign(document.createElement("span"), { className: "title", textContent: group.title || "Unnamed group" });
    li.append(dot, title);

    if (activeTab?.groupId === group.id) {
      li.append(Object.assign(document.createElement("span"), { className: "current-tag", textContent: "Current" }));
    }
    const count = tabs.filter(t => t.groupId === group.id).length;
    li.append(Object.assign(document.createElement("span"), { className: "meta", textContent: String(count) }));

    const slot = slotsByGroup.get(group.id);
    if (slot) {
      const shortcut = shortcutOf.get(`switch-group-${slot}`);
      const kbd = document.createElement("kbd");
      if (shortcut) {
        kbd.textContent = shortcut;
      } else if (settings.instantKeys) {
        const mod = resolvePageModifier(settings.pageKeysModifier);
        const mac = /mac/i.test(navigator.userAgentData?.platform || navigator.platform);
        kbd.textContent = mac ? `${mod === "ctrl" ? "⌃" : "⌥"}${slot}` : `${mod === "ctrl" ? "Ctrl" : "Alt"}+${slot}`;
        kbd.title = "Works on web pages";
      } else {
        kbd.textContent = String(slot);
        kbd.classList.add("unset");
        kbd.title = `Slot ${slot} has no shortcut yet`;
      }
      li.append(kbd);
    }

    li.addEventListener("click", () => focusGroup(group.id));
    li.addEventListener("mousemove", () => {
      const visible = items.filter(item => !item.el.hidden);
      const i = visible.findIndex(item => item.el === li);
      if (i !== selected) select(i);
    });
    list.append(li);
    items.push({ group, el: li });
  }
  select(Math.max(0, groups.findIndex(g => g.id === activeTab?.groupId)));
}

filter.addEventListener("input", applyFilter);
document.addEventListener("keydown", event => {
  const visible = items.filter(item => !item.el.hidden);
  if (event.key === "ArrowDown") { event.preventDefault(); select(selected + 1); }
  else if (event.key === "ArrowUp") { event.preventDefault(); select(selected - 1); }
  else if (event.key === "Enter" && visible[selected]) { event.preventDefault(); focusGroup(visible[selected].group.id); }
  else if (/^[1-9]$/.test(event.key) && !filter.value) {
    const item = items[Number(event.key) - 1];
    if (item) { event.preventDefault(); focusGroup(item.group.id); }
  }
});

document.getElementById("settings").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
  window.close();
});
document.getElementById("shortcuts").addEventListener("click", () => {
  chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
  window.close();
});

render();
