#!/usr/bin/env bash
# Sets up meet-auto from this folder. Safe to run again (e.g. after moving it).
#   1. links ./meet-auto to ~/.local/bin/meet-auto
#   2. loads ./extension in Brave and adds the screen-share flag (~/.config/brave-flags.conf)
#      and sets ./share-picker as Hyprland's share picker (~/.config/hypr/xdph.conf),
#      so the Timur window is shared without a picker
#   3. runs "meet-auto setup": asks for the Meet links, the page to present and
#      the shortcuts (~/.config/meet-auto/config, ~/.config/hypr/bindings.lua)
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
EXT="$DIR/extension"
FLAGS="$HOME/.config/brave-flags.conf"
stamp=$(date +%s)

# 1. Command
mkdir -p "$HOME/.local/bin"
chmod +x "$DIR/meet-auto"
ln -sfn "$DIR/meet-auto" "$HOME/.local/bin/meet-auto"
chmod +x "$DIR/share-picker"
ln -sfn "$DIR/share-picker" "$HOME/.local/bin/meet-auto-share-picker"
echo "✓ ~/.local/bin/meet-auto -> $DIR/meet-auto"

# 2. Brave flags: put this extension on the --load-extension line (dropping any
#    older meet-auto copy) and add the flag that accepts the screen-share picker's
#    choice without a second dialog (the old tab-share flag is dropped).
touch "$FLAGS"
cp "$FLAGS" "$FLAGS.bak.$stamp"
awk -v ext="$EXT" '
  /^--load-extension=/ {
    n = split(substr($0, 18), paths, ",")
    out = ""
    for (i = 1; i <= n; i++)
      if (paths[i] != "" && paths[i] !~ /meet-auto\/extension$/) out = out (out ? "," : "") paths[i]
    print "--load-extension=" out (out ? "," : "") ext
    found = 1
    next
  }
  /^--auto-select-tab-capture-source-by-title=/ { next }
  /^--auto-select-screen-capture-source$/ { next }
  { print }
  END {
    if (!found) print "--load-extension=" ext
    print "--auto-select-screen-capture-source"
  }
' "$FLAGS.bak.$stamp" >"$FLAGS"
echo "✓ Brave flags updated ($FLAGS, backup: $FLAGS.bak.$stamp)"

# Hyprland's share picker: share-picker picks the Timur window right after
# "meet-auto timur" and otherwise opens the normal picker.
XDPH="$HOME/.config/hypr/xdph.conf"
PICKER="$HOME/.local/bin/meet-auto-share-picker"
if [[ -f $XDPH ]]; then
  cp "$XDPH" "$XDPH.bak.$stamp"
  if grep -q '^\s*custom_picker_binary' "$XDPH"; then
    sed -i "s#^\(\s*\)custom_picker_binary = .*#\1custom_picker_binary = $PICKER#" "$XDPH"
  elif grep -q '^screencopy\s*{' "$XDPH"; then
    sed -i "s#^screencopy\s*{#&\n    custom_picker_binary = $PICKER#" "$XDPH"
  else
    printf '\nscreencopy {\n    custom_picker_binary = %s\n}\n' "$PICKER" >>"$XDPH"
  fi
else
  mkdir -p "$(dirname "$XDPH")"
  printf 'screencopy {\n    custom_picker_binary = %s\n}\n' "$PICKER" >"$XDPH"
fi
systemctl --user restart xdg-desktop-portal-hyprland 2>/dev/null || true
echo "✓ Share picker set ($XDPH)"

# 3. Meet links, page to present and shortcuts (change later with: meet-auto setup)
echo
if [[ -t 0 ]]; then
  "$DIR/meet-auto" setup
else
  echo "! Run 'meet-auto setup' in a terminal to choose the Meet links and shortcuts."
fi

echo
echo "Now quit Brave completely and start it again so it loads the extension."
