# GroupKeys

Keyboard shortcuts for Chrome tab groups. Jump to a group with one key, send the current tab to a group, and keep only the group you're working in expanded.

## Features

- **9 slots, each with two shortcuts.** *Switch* opens a group; *Move tab* sends the current tab into it.
- **Point a slot by position or by name.**
  - *By position*: slot 1 is the first group from the left in the current window, slot 2 the second, and so on. Works right after install, no setup.
  - *By name*: slot 1 is the group called “Work”, wherever it sits. Matching ignores upper/lower case and can be exact, prefix or “contains”. Optionally create the group (with a color you pick) if it doesn't exist yet.
- **One group open at a time.** Switching collapses the other groups in that window. Press the same shortcut again to collapse the current group.
- **Returns to the tab you last used** in a group.
- **New tabs stay in your group.** Cmd/Ctrl+T, the New Tab button, and links opened in a new tab join the group you're in. Each can be turned off.
- **More commands:** next / previous group, back to the last used group, collapse or expand all, new tab in the current group, put the current tab in a new group, remove it from its group.
- **Toolbar popup** that lists this window's groups and their shortcuts.
- **Settings page** with live previews of which group each slot hits right now, settings sync through your Chrome profile, and import/export.

## Default shortcuts

Chrome lets an extension suggest at most four shortcuts:

| Command | macOS | Windows / Linux / ChromeOS |
| --- | --- | --- |
| Switch to slot 1–4 | Control+1 … Control+4 | Ctrl+Shift+1 … Ctrl+Shift+4 |

Everything else starts unassigned. Open **chrome://extensions/shortcuts** (or click *Edit shortcuts* in GroupKeys settings) to assign or change any shortcut. If another extension already uses a key, Chrome leaves that GroupKeys shortcut empty.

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
