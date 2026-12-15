# meet-auto

One keypress to join a Google Meet in Brave, and for the Timur call, present a page of your choice (e.g. Timur daily-standup).
It runs entirely on this computer, with no Claude or other online service involved.

| Shortcut | Command | What happens |
|---|---|---|
| your Timur shortcut (default `Super+Alt+D`) | `meet-auto timur` | Joins the **Timur** call and presents the page you chose in setup |
| your All Hands shortcut (default `Super+Alt+A`) | `meet-auto allhands` | Leaves the Timur call, joins **All Hands** (camera and mic on, nothing presented) |

For the Timur call, it:

1. Opens the Meet in your normal Brave (your existing Google and Timur logins) → **workspace 1** on the monitor you chose for the Meet
2. Opens or reuses the page you chose in setup, in its own window, full screen → **workspace 2** on the monitor you chose for the page
3. Clicks **Present** on the Timur page
4. Joins with **camera and mic on**
5. Clicks **Share screen** and shares the Timur **window** (no picker)
6. Shows a notification: "Joined and presenting", or why it stopped

For All Hands, it only does steps 1 and 4 (the Timur page isn't opened or shared).

## Requirements

- Omarchy / Hyprland
- Brave (`/usr/bin/brave`, which reads `~/.config/brave-flags.conf`)
- `jq`, `notify-send`
- Logged into Google and Timur in Brave

## Install

```bash
cd ~/Projects/meet-auto
./install.sh
```

At the end it asks for:

```
Timur Meet link: https://meet.google.com/abc-defg-hij
Page to present in the Timur call: https://your-app.example.com/daily-standup
All Hands Meet link: https://meet.google.com/klm-nopq-rst
Shortcut for Timur [SUPER + ALT + D]:
Shortcut for All Hands [SUPER + ALT + A]:

Monitors (left to right):
  1) DP-3  Dell Inc. DELL SE2419HR 1920x1080
  2) HDMI-A-1  Dell Inc. DELL SE2419HR 1920x1080
Monitor for the Meet (workspace 1) [DP-3]: 2
Monitor for the page (workspace 2) [HDMI-A-1]: 1
```

With one monitor (e.g. a laptop) it doesn't ask: the Meet goes on workspace 1 and the page on
workspace 2 of that monitor. If a saved monitor isn't connected when you run it, the windows go
to the monitors that are.

You can paste the full Meet link or only the code (`abc-defg-hij`). For shortcuts, type keys like
`super alt d`; a key already used by something else is refused and asked again. The answers
are saved in `~/.config/meet-auto/config`, and the shortcuts are written to `~/.config/hypr/bindings.lua`. If there's no config yet, the first shortcut press opens a
terminal and asks the same questions before joining.

Then **quit Brave completely and start it again**.

`install.sh` is safe to run again, for example after moving this folder. It:

- links `meet-auto` to `~/.local/bin/meet-auto`
- adds `extension/` to `--load-extension` in `~/.config/brave-flags.conf`, and adds
  `--auto-select-tab-capture-source-by-title=SHARE-ME`
- runs `meet-auto setup` (the questions above)

It backs up each file it changes first (`*.bak.<timestamp>`).

## Run

Press the shortcut, or from a terminal:

```bash
meet-auto timur
meet-auto allhands
```

On Monday: press the Timur shortcut. When that call ends, press the All Hands shortcut.

## What you'll see

- **"Meet auto-present started debugging this browser"** bar for a few seconds. The
  extension needs it to click Join and Share screen (Meet ignores clicks that aren't real).
  It disappears when the extension is done.
- **The Timur tab is titled `SHARE-ME`** while shared. That's how Brave knows which tab to
  share without asking.
- **Ordinary Meet links are not affected.** The extension only acts on links ending in
  `#meet-auto` (join and present) or `#meet-auto-join` (join only), which only the script opens.

## Files

| File | Purpose |
|---|---|
| `meet-auto` | Opens the Meet link in Brave and moves the windows to their workspaces |
| `extension/trigger.js` | Starts the extension when a Meet link ends in `#meet-auto` or `#meet-auto-join` |
| `extension/background.js` | Leaves the other call, opens/marks the Timur tab, joins, turns camera and mic on, presents |
| `extension/manifest.json` | Extension permissions |
| `install.sh` | Setup (see above) |
| `reload-extension` | Reloads `extension/` in Brave after you edit it (see below) |

## Change things

| To change | Edit |
|---|---|
| Meet links, page to present, shortcuts | Run `meet-auto setup` |
| Add another call | Add `STANDUP2_MEET=https://meet.google.com/xxx-xxxx-xxx` to `~/.config/meet-auto/config`, then in `meet-auto` add `standup2` to both `case` lists, copying the `allhands` lines (join only), and add a shortcut |
| Monitors | Run `meet-auto setup` |
| Workspace numbers (1 and 2) | `meet-auto`: `MEET_SLOT`, `APP_SLOT` |

After editing anything in `extension/`, reload it:

```bash
./reload-extension
```

Restarting Brave isn't enough: Brave keeps running a cached copy of the extension's
background script. The script restarts Brave with its DevTools port open, reloads the
extension through it, and restarts Brave normally (your tabs come back). Needs `node`.
Or by hand: `brave://extensions` → **Developer mode** on → reload ↻ on **Meet auto-present**.

## Troubleshooting

| Problem | Fix |
|---|---|
| Nothing happens on the shortcut | Run `meet-auto timur` in a terminal and read the output |
| Meet opens but doesn't join or present | Is **Meet auto-present** listed in `brave://extensions`? If not, run `./install.sh` and restart Brave |
| Notification "timed out waiting for …" | Google probably renamed a Meet button. Update the matching text in `extension/background.js` (`Join now`, `Turn on camera`, `Share screen`, `Leave call`, …) |
| Notification "Timur isn't logged in" | Log into Timur in Brave |
| Brave shows a tab picker instead of sharing | Brave was started before the flag was added. Quit Brave completely and start it again |
| Windows land on the wrong monitor | Run `meet-auto setup` and pick the monitors again |
| Extension errors | `brave://extensions` → Meet auto-present → **Service worker** → Console |

The log is in `~/.local/state/meet-auto.log` (written when started from a shortcut).

## Start over or uninstall

```bash
meet-auto reset       # remove your settings, restore default shortcuts; then run: meet-auto setup
meet-auto uninstall   # remove everything install.sh and setup added
```

Both ask before removing anything and back up the files they change. `uninstall` keeps this
folder (run `./install.sh` to install again). Restart Brave afterwards to unload the extension.
