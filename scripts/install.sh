#!/bin/bash

# Phantom Installation Script (terminal app)
# Usage: curl -fsSL https://raw.githubusercontent.com/victorradael/phantom/master/scripts/install.sh | bash
#
# Installs the single-file `phantom.mjs` bundle from the latest GitHub release into
# ~/.local/share/phantom and a `phantom` launcher into ~/.local/bin (no sudo needed).
# Override with PHANTOM_INSTALL_DIR / PHANTOM_BIN_DIR. Your data in ~/.config/Phantom is kept.

set -e

REPO="victorradael/phantom"
GITHUB_API="https://api.github.com/repos/$REPO/releases/latest"
INSTALL_DIR="${PHANTOM_INSTALL_DIR:-$HOME/.local/share/phantom}"
BIN_DIR="${PHANTOM_BIN_DIR:-$HOME/.local/bin}"
MIN_NODE_MAJOR=20

# Check dependencies
if ! command -v curl &> /dev/null; then
    echo "Error: curl is not installed. Please install it and try again."
    exit 1
fi

if ! command -v node &> /dev/null; then
    echo "Error: Node.js $MIN_NODE_MAJOR+ is required. Install it from https://nodejs.org or your package manager."
    exit 1
fi

NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [ "$NODE_MAJOR" -lt "$MIN_NODE_MAJOR" ]; then
    echo "Error: Node.js $MIN_NODE_MAJOR+ is required (found $(node -v))."
    exit 1
fi

# The desktop (Electron) Phantom and the legacy Mini Browser are replaced by the
# terminal app. Remove them first; user data in ~/.config/Phantom is not touched.
if dpkg -l 2>/dev/null | grep -qE '^ii +(phantom|mini-browser) ' || [ -d "/opt/phantom" ] || [ -d "/opt/mini-browser" ]; then
    echo "Desktop version of Phantom detected. Removing it (your links and workspaces are kept)..."
    curl -fsSL "https://raw.githubusercontent.com/$REPO/master/scripts/uninstall.sh" | bash -s -- --desktop-only || {
        echo "Warning: Uninstallation script encountered an error. Attempting to continue..."
    }
fi

echo "Fetching latest release information..."
RELEASE_RESPONSE=$(curl -s -L -w "%{http_code}" "$GITHUB_API")
HTTP_CODE="${RELEASE_RESPONSE:${#RELEASE_RESPONSE}-3}"
RELEASE_DATA="${RELEASE_RESPONSE:0:${#RELEASE_RESPONSE}-3}"

if [ "$HTTP_CODE" -eq 404 ]; then
    echo "Error: No releases found for $REPO."
    exit 1
elif [ "$HTTP_CODE" -ne 200 ]; then
    echo "Error: GitHub API returned status code $HTTP_CODE."
    exit 1
fi

# Parse the release JSON with Node (already a requirement)
read -r VERSION DOWNLOAD_URL < <(printf '%s' "$RELEASE_DATA" | node -e '
    let raw = ""
    process.stdin.on("data", (c) => raw += c).on("end", () => {
        const release = JSON.parse(raw)
        const asset = (release.assets || []).find((a) => a.name === "phantom.mjs")
        console.log(release.tag_name || "", asset ? asset.browser_download_url : "")
    })
')

if [ -z "$VERSION" ]; then
    echo "Error: Could not extract version from GitHub API response."
    exit 1
fi
if [ -z "$DOWNLOAD_URL" ]; then
    echo "Error: Release $VERSION does not contain the terminal app (phantom.mjs)."
    exit 1
fi

echo "Installing Phantom $VERSION..."
mkdir -p "$INSTALL_DIR" "$BIN_DIR"
TMP_FILE=$(mktemp)
curl -fsSL "$DOWNLOAD_URL" -o "$TMP_FILE"
mv "$TMP_FILE" "$INSTALL_DIR/phantom.mjs"
chmod 755 "$INSTALL_DIR/phantom.mjs"

cat > "$BIN_DIR/phantom" <<EOF
#!/bin/sh
exec node "$INSTALL_DIR/phantom.mjs" "\$@"
EOF
chmod 755 "$BIN_DIR/phantom"

echo "Phantom $VERSION installed successfully! Run: phantom"

case ":$PATH:" in
    *":$BIN_DIR:"*) ;;
    *) echo "Note: $BIN_DIR is not in your PATH. Add this to your shell profile:"
       echo "  export PATH=\"$BIN_DIR:\$PATH\"" ;;
esac
