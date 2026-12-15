#!/bin/bash

# Phantom Deinstallation Script
# Usage: curl -fsSL https://raw.githubusercontent.com/victorradael/phantom/master/scripts/uninstall.sh | bash
#   --desktop-only  remove only the old desktop (Electron) app and Mini Browser
# Your data in ~/.config/Phantom is never removed.

DESKTOP_ONLY=false
[ "$1" == "--desktop-only" ] && DESKTOP_ONLY=true

echo "Starting uninstallation of Phantom..."

# 1. Remove desktop .deb package (phantom)
if dpkg -l 2>/dev/null | grep -qE '^ii +phantom '; then
    echo "Removing Phantom desktop .deb package..."
    sudo apt-get remove -y phantom
fi

# 2. Remove Legacy .deb package (mini-browser)
if dpkg -l 2>/dev/null | grep -qE '^ii +mini-browser '; then
    echo "Removing Legacy Mini Browser .deb package..."
    sudo apt-get remove -y mini-browser
fi

# 3. Clean up desktop (AppImage) files
echo "Cleaning up desktop app files..."
[ -d "/opt/phantom" ] && sudo rm -rf "/opt/phantom"
[ -L /usr/local/bin/phantom ] || [ -f /usr/local/bin/phantom ] && sudo rm -f /usr/local/bin/phantom
rm -f "$HOME/.local/share/applications/phantom.desktop"

# 4. Clean up Legacy Mini Browser files (if any remain)
[ -d "/opt/mini-browser" ] && sudo rm -rf "/opt/mini-browser"
[ -d "/opt/Mini Browser" ] && sudo rm -rf "/opt/Mini Browser"
[ -f /usr/local/bin/mini-browser ] && sudo rm -f /usr/local/bin/mini-browser
rm -f "$HOME/.local/share/applications/mini-browser.desktop"

# 5. Remove the terminal app
if [ "$DESKTOP_ONLY" = false ]; then
    rm -rf "${PHANTOM_INSTALL_DIR:-$HOME/.local/share/phantom}"
    rm -f "${PHANTOM_BIN_DIR:-$HOME/.local/bin}/phantom"
fi

echo "Phantom has been uninstalled. Your data is kept in ~/.config/Phantom."
