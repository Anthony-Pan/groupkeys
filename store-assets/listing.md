# Chrome Web Store listing draft

## Name
GroupKeys – Keyboard Shortcuts for Tab Groups
(The manifest name is "GroupKeys"; the store title comes from the manifest. To show the longer title, change "name" in manifest.json before upload.)

## Summary (manifest description, max 132 chars)
Keyboard shortcuts for Chrome tab groups: jump to a group by number or name, move tabs, and keep one group open at a time.

## Category
Workflow & Planning (alternative: Tools)

## Detailed description
GroupKeys gives Chrome's built-in tab groups real keyboard shortcuts.

Press Control+1 (Ctrl+Shift+1 on Windows) to open your first group. Only that group stays expanded, the rest fold away. Press it again to collapse it.

SLOTS, BY POSITION OR BY NAME
• 9 slots, each with a Switch shortcut and a Move shortcut (moves every selected tab)
• By position: slot 1 = first group from the left. Works right after install.
• By name: slot 1 = the group called "Work", wherever it is, even in another window
• Optionally create the named group, in the color you choose, if it doesn't exist

STAY FOCUSED
• Keep one group open at a time
• Return to the tab you last used in a group
• New tabs (Cmd/Ctrl+T, New Tab button, links) join the group you're in

MORE SHORTCUTS
Next / previous group · back to the last used group · collapse or expand all · new tab in this group · put this tab in a new group · remove it from its group

INSTANT KEYS
One click on the welcome page and Control+1…9 / Control+Shift+1…9 work on every web page, with nothing to assign.

PRIVATE BY DESIGN
No website access unless you turn on instant keys, no browsing-history permission, no network requests, no tracking. Settings sync through your own Chrome profile. Open source (MIT).

Set or change any shortcut at chrome://extensions/shortcuts.

## Privacy tab

**Single purpose:**
Provide keyboard shortcuts and automatic behavior for Chrome's built-in tab groups: switch between groups, move tabs into groups, and keep new tabs in the current group.

**Permission justification – tabGroups:**
Needed to read the titles, colors and order of the user's tab groups so a shortcut can find its target group, and to expand, collapse, create and name groups when the user presses a shortcut.

**Permission justification – storage:**
Saves the user's settings (which group each shortcut targets, behavior toggles) in chrome.storage.sync, and remembers the last-used tab per group for the current session in chrome.storage.session. Nothing is sent to the developer.

**Permission justification – scripting:**
Used only when the user turns on the optional "instant keys" feature: registers a content script that listens for the extension's number-key shortcuts (Control/Alt + 1–9) on web pages, so users don't have to assign 18 shortcuts by hand (Chrome allows only four suggested keys).

**Optional host permission – <all_urls>:**
Requested at runtime, only after the user clicks "Turn on instant keys". Needed so the keyboard listener can run on the pages where the user presses the shortcut. The script reads only keyboard events (which key + modifiers) and sends the slot number to the extension; it never reads page content or URLs and makes no network requests. The user can revoke it from the settings page.

**Remote code:** No, I am not using remote code.

**Data usage:** Collects none of the listed data types. Certify all three statements.

**Privacy policy URL:** https://github.com/Anthony-Pan/groupkeys/blob/main/PRIVACY.md

## Graphic assets
- Store icon: icons/icon128.png
- Screenshots (1280×800, 1–5): settings page, popup over a window with groups, before/after of switching
- Small promo tile 440×280: optional but recommended
