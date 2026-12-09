import { SLOT_COUNT, COLOR_HEX, loadSettings } from "./settings.js";
import { orderedGroups, resolveSlot } from "./groups.js";

const list = document.getElementById("groups");

async function render() {
  const [win, settings, commands] = await Promise.all([
    chrome.windows.getLastFocused({ windowTypes: ["normal"] }),
    loadSettings(),
    chrome.commands.getAll()
  ]);
  const shortcutOf = new Map(commands.map(c => [c.name, c.shortcut]));
  const groups = await orderedGroups(win.id);

  // Which slots point at which group right now.
  const slotsByGroup = new Map();
  for (let i = 0; i < SLOT_COUNT; i++) {
    const group = await resolveSlot(settings.slots[i], win.id, settings).catch(() => null);
    if (!group || group.windowId !== win.id) continue;
    if (!slotsByGroup.has(group.id)) slotsByGroup.set(group.id, []);
    slotsByGroup.get(group.id).push(i + 1);
  }

  const [activeTab] = await chrome.tabs.query({ active: true, windowId: win.id });
  list.replaceChildren();

  if (!groups.length) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "No tab groups in this window. Right-click a tab → “Add tab to new group”.";
    list.append(empty);
    return;
  }

  for (const group of groups) {
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "group";
    if (activeTab?.groupId === group.id) button.classList.add("current");
    button.style.setProperty("--c", COLOR_HEX[group.color] || COLOR_HEX.grey);

    const dot = document.createElement("span");
    dot.className = "dot";
    const title = document.createElement("span");
    title.className = "title";
    title.textContent = group.title || "Unnamed group";
    const keys = document.createElement("span");
    keys.className = "keys";
    for (const slot of slotsByGroup.get(group.id) || []) {
      const kbd = document.createElement("kbd");
      const shortcut = shortcutOf.get(`switch-group-${slot}`);
      kbd.textContent = shortcut || `Slot ${slot}`;
      if (!shortcut) {
        kbd.classList.add("unset");
        kbd.title = "Slot " + slot + " has no shortcut yet";
      }
      keys.append(kbd);
    }
    button.append(dot, title, keys);
    button.addEventListener("click", async () => {
      await chrome.runtime.sendMessage({ type: "focus-group", groupId: group.id });
      window.close();
    });
    li.append(button);
    list.append(li);
  }
}

document.getElementById("settings").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
  window.close();
});
document.getElementById("shortcuts").addEventListener("click", () => {
  chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
  window.close();
});

render();
