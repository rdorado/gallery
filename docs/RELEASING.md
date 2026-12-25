# Releasing Gallery (Windows & Ubuntu)

This guide covers building, validating, publishing, verifying, testing, and troubleshooting beta and stable desktop releases of **Gallery**.

## Overview & Packaging Architecture

Gallery uses **Electron Forge `8.1.2`** as its single Electron packager (no competing Electron packager is installed) with native packaging tools layered on top of Forge's unpacked output (`out/Gallery-win32-x64` and `out/Gallery-linux-x64`):

| Platform | Artifact | Tooling | Data Directory (Preserved Across Upgrades) |
| --- | --- | --- | --- |
| Windows (x64) | `Gallery-<version>-Setup.exe` | Electron Forge + NSIS (`packaging/windows/installer.nsi`) | `%APPDATA%\Gallery` |
| Windows (x64) | `Gallery-<version>-Portable.exe` | Electron Forge + NSIS (`packaging/windows/portable.nsi`) | `%APPDATA%\Gallery` |
| Ubuntu (amd64) | `Gallery-<version>-amd64.deb` | Electron Forge (`@electron-forge/maker-deb`) | `~/.config/Gallery` |
| Ubuntu (amd64) | `Gallery-<version>-amd64.snap` | Snapcraft (`snap/snapcraft.yaml`, `strict` / `core22`) | `$SNAP_USER_COMMON` |
| Linux (x86_64) | `Gallery-<version>-x86_64.AppImage` | `appimagetool` 1.9.1 (`scripts/build-linux-appimage.sh`) | `~/.config/Gallery` |

> **Port 3000**: Port 3000 is used **only** for local web/dev mode (`npm run dev`). Packaged desktop builds load `dist/renderer/index.html` over `file://`, communicate over Electron IPC, run completely offline, and do not require Node.js or any dev server.

### Snap Confinement & Permissions

`snap/snapcraft.yaml` uses **strict confinement** (never `classic` or unrestricted `system-files`). Key interfaces:
- `home` — access image folders inside your home directory (`~/Pictures`, `~/Downloads`, etc.).
- `removable-media` — access external USB/HDD/SSD drives under `/media`, `/run/media`, or `/mnt` once explicitly connected by the user:
  ```bash
  sudo snap connect gallery:removable-media
  ```
- `desktop`, `desktop-legacy`, `gsettings`, `opengl`, `wayland`, `x11`, `unity7`, `browser-support` — required desktop display and GPU rendering interfaces for Electron.

---

## 1. Manually Triggering a Build (No Release)

Use Mode A (`workflow_dispatch`) to build and test packages without creating a GitHub Release or publishing to any store:

1. Open the repository on GitHub and click **Actions**.
2. Select **Build and Release** in the left sidebar.
3. Click **Run workflow**, choose the branch to test, optionally enter a short note, and confirm.
4. Wait for **Validate, Lint, Test & Build**, **Build Windows**, and **Build Ubuntu** to complete.

No GitHub Release is created for manual runs.

## 2. Downloading Build Artifacts

1. Open the completed workflow run under **Actions → Build and Release**.
2. Scroll to **Artifacts** at the bottom of the summary page.
3. Download any of:
   - `windows-installer` (`Gallery-<version>-Setup.exe`)
   - `windows-portable` (`Gallery-<version>-Portable.exe`)
   - `ubuntu-deb` (`Gallery-<version>-amd64.deb`)
   - `ubuntu-snap` (`Gallery-<version>-amd64.snap`)
   - `linux-appimage` (`Gallery-<version>-x86_64.AppImage`)
4. Artifacts are retained for **14 days**. Failure runs also upload `logs-windows` and/or `logs-ubuntu` for troubleshooting.

## 3. Bumping the Version

Keep **`package.json`** and **`snap/snapcraft.yaml`** strictly in sync. The CI workflow fails immediately if they diverge or do not match the pushed Git tag.

1. Update `"version"` in `package.json` (for example, `"0.9.0-beta.1"` or `"1.0.0"`).
2. Update `version:` in `snap/snapcraft.yaml` to the exact same value (for example, `version: '0.9.0-beta.1'`).
3. Verify locally before tagging:
   ```bash
   npm run ci:validate-version
   npm run snap:validate
   npm run win:validate
   ```
4. Commit the version bump to your release branch.

## 4. Creating a Beta (Prerelease) Tag

Any SemVer tag containing a hyphen (such as `v0.9.0-beta.1` or `v1.0.0-rc.1`) is automatically marked as a **GitHub Prerelease**.

```bash
git checkout main
git pull
# Confirm package.json and snap/snapcraft.yaml both say 0.9.0-beta.1
node scripts/validate-ci-artifacts.mjs --check-version --tag=v0.9.0-beta.1
git tag -a v0.9.0-beta.1 -m "Gallery v0.9.0-beta.1"
git push origin v0.9.0-beta.1
```

Once pushed, GitHub Actions validates the tag, runs lint/tests/builds on both Windows and Ubuntu (`ubuntu-22.04`), verifies native modules (`sqlite3` and `sharp`/`@img`), generates `SHA256SUMS.txt`, and publishes a prerelease on GitHub Releases. If any build or validation step fails, **no release is created**.

## 5. Creating a Stable Release

Follow the same process with a non-hyphenated SemVer tag (for example, `1.0.0` / `v1.0.0`):

```bash
node scripts/validate-ci-artifacts.mjs --check-version --tag=v1.0.0
git tag -a v1.0.0 -m "Gallery v1.0.0"
git push origin v1.0.0
```

Because `v1.0.0` has no prerelease suffix, it is published as a standard GitHub Release. Existing releases with the same tag are **never** overwritten (the workflow fails to prevent duplicates).

## 6. Downloading Published Releases

1. Go to the repository's **Releases** page on GitHub.
2. Select the desired version (beta versions are labeled **Pre-release**).
3. Download the installer or portable package for your OS along with `SHA256SUMS.txt`.

## 7. Verifying SHA-256 Checksums

Always verify downloads against `SHA256SUMS.txt` from the same GitHub Release:

**Ubuntu / Linux (bash):**
```bash
sha256sum -c SHA256SUMS.txt --ignore-missing
```

**Windows (PowerShell):**
```powershell
Get-FileHash .\Gallery-<version>-Setup.exe -Algorithm SHA256
# Compare the printed Hash (case-insensitive) with the entry in SHA256SUMS.txt
```

## 8. Troubleshooting Failed Builds

1. Open the failed job in GitHub Actions and download `logs-windows` or `logs-ubuntu` from the **Artifacts** panel if present.
2. Common causes:
   - **Tag mismatch**: `package.json` version, `snap/snapcraft.yaml` version, and pushed `v*` tag must match exactly.
   - **Lockfile drift**: CI uses `bun install --frozen-lockfile`. Run `bun install` locally and commit the updated `bun.lock` after dependency changes.
   - **Duplicate release**: If a tag's release already exists, do not delete blindly—cut the next patch/beta version instead.
   - **Missing NSIS (`makensis`)**: The Windows job checks for `makensis` and installs it via Chocolatey if absent. If Chocolatey times out, re-run the failed job.
   - **Snapcraft `core22` mismatch**: The Ubuntu job deliberately runs on `ubuntu-22.04` to match `base: core22` for `--destructive-mode`. Do not switch the runner to `ubuntu-24.04` without updating `snap/snapcraft.yaml` or switching to LXD builds.
   - **`appimagetool` checksum failure**: `scripts/build-linux-appimage.sh` verifies the SHA-256 of pinned `appimagetool` `1.9.1`. Check GitHub availability or update the version and SHA-256 together after verifying the upstream release.

## 9. SQLite (`sqlite3`) & Native Module Troubleshooting

Gallery depends on two native Node addons:
- `sqlite3` (`5.1.7`, N-API v6) — `node_modules/sqlite3/build/Release/node_sqlite3.node`
- `sharp` (`^0.35.6`, N-API) + `@img/*` — `node_modules/@img/**/lib/*.node`

Both are explicitly unpacked outside `app.asar` via `forge.config.cjs`:
```js
asar: {
  unpack: '**/*.{node,so,so.*,dll}',
  unpackDir: '{dist/assets,dist/electron/main/workers,node_modules/sqlite3,node_modules/sharp,node_modules/@img}',
}
```

If packaging validation fails or the app throws `ERR_DLOPEN_FAILED` / `Could not locate the bindings file`:
1. Confirm the build ran on the **target OS** (`windows-latest` for `.exe`, `ubuntu-22.04` for `.deb`/`.snap`/`.AppImage`). Do not ship cross-compiled native `.node` files.
2. Confirm `node scripts/validate-ci-artifacts.mjs --check-packaged=<dir>` reports at least 1 `sqlite3` `.node` binary and at least 1 `@img` `.node` binary.
3. On Windows, make sure the Visual C++ Redistributable is present on minimal VMs if loading native DLLs fails.
4. On Linux, check `out/logs/forge-deb.log` to ensure `node_modules/@img/sharp-linux-x64` was installed by `bun install --frozen-lockfile`.
5. Remember: `forge.config.cjs` excludes local `/gallery.db*` files from `app.asar`. Never bundle a developer database inside a release package.

## 10. Code Signing & Windows SmartScreen Warnings

Beta builds are currently **unsigned** (no Authenticode certificate configured). When running `Gallery-<version>-Setup.exe` or `Gallery-<version>-Portable.exe`:
- Windows SmartScreen may display **"Windows protected your PC"**.
- Beta testers can verify the SHA-256 checksum first, then click **More info → Run anyway**.

**Adding Code Signing Later:**
- **Windows (Authenticode)**: Store the signing certificate (`.pfx` base64 or Azure Trusted Signing credentials) in GitHub Actions Secrets, sign `out/Gallery-win32-x64/gallery.exe` before compiling NSIS, and sign both `Gallery-<version>-Setup.exe` and `Gallery-<version>-Portable.exe` with `signtool.exe` (including a timestamp server).
- **Linux Snap**: Connect Snapcraft store credentials (`SNAPCRAFT_STORE_CREDENTIALS`) in a separate manual/release publishing step only when ready to publish to the Snap Store.

## 11. Installing, Testing & Upgrading Packages

Run this checklist on a clean Windows VM/machine and a clean Ubuntu 22.04/24.04 machine before promoting a beta to stable:

1. **Windows Installer (`Setup.exe`)**
   - Install without admin privileges (installs to `%LOCALAPPDATA%\Programs\Gallery`).
   - Verify Start Menu and optional Desktop shortcuts launch Gallery with the correct icon.
   - Register a folder, index images, add favorites/tags, close the app.
   - Install a newer version over the existing one and confirm all indexed data and thumbnails in `%APPDATA%\Gallery` remain intact.
   - Uninstall via Windows Settings / Add or Remove Programs and confirm application files/shortcuts are removed while `%APPDATA%\Gallery` is **preserved**.
2. **Windows Portable (`Portable.exe`)**
   - Run on a clean machine with no Node.js or dev tools installed.
   - Confirm first launch extracts to `%LOCALAPPDATA%\Gallery-Portable\<version>` and opens Gallery; second launch opens immediately.
   - Confirm database/thumbnails persist under `%APPDATA%\Gallery`.
3. **Ubuntu `.deb`**
   - Install: `sudo apt install ./Gallery-<version>-amd64.deb`
   - Launch from app menu or `gallery`, test folder registration and thumbnail generation.
   - Upgrade with a newer `.deb` and confirm `~/.config/Gallery/gallery.db` is preserved.
4. **Ubuntu `.snap`**
   - Install: `sudo snap install ./Gallery-<version>-amd64.snap --dangerous`
   - Optionally connect external drive access: `sudo snap connect gallery:removable-media`
   - Launch `gallery`, verify home folder indexing and persistence in `$SNAP_USER_COMMON`.
5. **Linux `.AppImage`**
   - Make executable and run: `chmod +x Gallery-<version>-x86_64.AppImage && ./Gallery-<version>-x86_64.AppImage`
   - Confirm it runs without Node.js or port 3000 and persists data in `~/.config/Gallery`.

## 12. Rollback Procedure

If a published beta or stable release has a critical regression:

1. **Mark the faulty release** on GitHub Releases as a prerelease or edit its release notes with a warning linking to the last known-good version (do not delete tags silently unless necessary).
2. **Back up user data before downgrading**:
   - Windows: copy `%APPDATA%\Gallery`
   - Ubuntu `.deb` / `.AppImage`: copy `~/.config/Gallery`
   - Ubuntu Snap: copy `~/snap/gallery/common`
3. **Reinstall the previous known-good artifact** (Windows `Setup.exe`, `.deb`, `.AppImage`, or `.snap`). Note that if a future release introduces a SQLite schema migration (beyond v1), older binaries should only be run against a matching backup database.
4. **Fix forward**: Patch the issue, bump the version (`package.json` and `snap/snapcraft.yaml`), push a new tag, and run the release workflow again.
