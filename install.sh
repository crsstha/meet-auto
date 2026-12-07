#!/usr/bin/env bash
# Sets up meet-auto from this folder. Safe to run again (e.g. after moving it).
#   1. links ./meet-auto to ~/.local/bin/meet-auto
#   2. loads ./extension in Brave and adds the tab-share flag (~/.config/brave-flags.conf)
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
echo "✓ ~/.local/bin/meet-auto -> $DIR/meet-auto"

# 2. Brave flags: put this extension on the --load-extension line (dropping any
#    older meet-auto copy) and add the flag that auto-picks the SHARE-ME tab.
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
  { print }
  END {
    if (!found) print "--load-extension=" ext
    print "--auto-select-tab-capture-source-by-title=SHARE-ME"
  }
' "$FLAGS.bak.$stamp" >"$FLAGS"
echo "✓ Brave flags updated ($FLAGS, backup: $FLAGS.bak.$stamp)"

# 3. Meet links, page to present and shortcuts (change later with: meet-auto setup)
echo
if [[ -t 0 ]]; then
  "$DIR/meet-auto" setup
else
  echo "! Run 'meet-auto setup' in a terminal to choose the Meet links and shortcuts."
fi

echo
echo "Now quit Brave completely and start it again so it loads the extension."
