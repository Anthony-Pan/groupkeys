# GroupKeys

Keyboard shortcuts for Chrome tab groups. Jump to a group with one key, send the current tab to a group, and keep only the group you're working in expanded.

## Features

- **9 slots, each with two shortcuts.** *Switch* opens a group; *Move* sends the current tab into it — or every tab you've selected (Shift/⌘-click tabs first).
- **Point a slot by position or by name.**
  - *By position*: slot 1 is the first group from the left in the current window, slot 2 the second, and so on. Works right after install, no setup.
  - *By name*: slot 1 is the group called “Work”, wherever it sits. Matching ignores upper/lower case and can be exact, prefix or “contains”. Optionally create the group (with a color you pick) if it doesn't exist yet.
- **One group open at a time.** Switching collapses the other groups in that window. Press the same shortcut again to collapse the current group.
- **Returns to the tab you last used** in a group.
- **New tabs stay in your group.** Cmd/Ctrl+T, the New Tab button, and links opened in a new tab join the group you're in. Each can be turned off.
- **More commands:** next / previous group, back to the last used group, collapse or expand all, new tab in the current group, put the current tab in a new group, remove it from its group.
- **Toolbar popup**: type to filter this window's groups, arrow keys + Enter (or 1–9) to jump.
- **Settings page** with live previews of which group each slot hits right now, settings sync through your Chrome profile, and import/export.

## Shortcuts

Chrome lets an extension pre-assign at most four keys, so only *Switch to slot 1–4* come preset. Everything else is assigned once on **chrome://extensions/shortcuts** (GroupKeys settings → *Open Chrome shortcuts*). Recommended layout:

| Command | macOS | Windows / Linux / ChromeOS |
| --- | --- | --- |
| Switch to slot 1–9 | Control+1 … 9 (1–4 preset) | Ctrl+Shift+1 … 9 (1–4 preset) |
| Move selected tab(s) to slot 1–9 | Control+Shift+1 … 9 | Alt+Shift+1 … 9 |

If another extension already uses a key, Chrome leaves that GroupKeys shortcut empty. The settings page shows which keys are set.

## Install

**From the Chrome Web Store:** _link coming soon_.

**From source:**

1. Download or clone this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the repository folder.

## Permissions

| Permission | Why |
| --- | --- |
| `tabGroups` | Read group names, colors and order; expand, collapse, and create groups. |
| `storage` | Save your settings (synced through your Chrome profile) and remember the last tab per group for the current session. |

GroupKeys does not request access to websites or your browsing history, has no remote code, and makes no network requests. See [PRIVACY.md](PRIVACY.md).

## Notes

- Pinned tabs can't be in a group. Moving a pinned tab unpins it first (this can be turned off).
- “By position” counts groups in the window you're currently in.

## Development

Plain JavaScript (ES modules), Manifest V3, no build step.

```
background.js   service worker: commands and new-tab handling
settings.js     settings model, defaults, storage
groups.js       group lookup shared by all pages
options.*       settings page
popup.*         toolbar popup
```

Build a Chrome Web Store upload:

```sh
./scripts/package.sh   # writes dist/groupkeys-<version>.zip
```

## License

[MIT](LICENSE)
