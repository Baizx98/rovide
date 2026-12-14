# Rovide

[简体中文](../README.md) · [Build and test](../CONTRIBUTING.md) · [Security](../SECURITY.md) · [MIT](../LICENSE)

Rovide is an open-source SSH client for Windows and Android. Organize hosts, run several terminals, move files over SFTP and reconnect to the same remote shell from your phone. A Rovide account is never required.

![Windows workspace with sample hosts and local CLI shortcuts](images/windows-workspace.png)

<p align="center">
  <img width="30%" src="images/android-hosts.png" alt="Grouped hosts">
  <img width="30%" src="images/android-terminal.png" alt="Switching between two live SSH sessions">
  <img width="30%" src="images/android-sync.png" alt="Encrypted Nutstore sync">
</p>

Windows terminals and local agents start in your home directory. Use Settings → General → Default folder to choose an existing folder or reset it. Press `Ctrl+,` to [preview colors](images/windows-settings.png) and change the workspace layout. Click [Sessions](images/windows-sessions.png) in the footer to inspect a connection, or double-click a session to switch to it.

## Start on Windows, continue on Android

1. Save an SSH host and verify its fingerprint through a trusted channel. Import a private key under **Keychain** if needed.
2. Click **tmux** beside a host and name the session `work`. The server must have tmux installed. Start your task and detach with `Ctrl+B`, then `D`.
3. On Android, add the same host or sync the vault. Tap **⋯ → 持久会话** beside the host, enter `work` and connect with the same remote user. A missing session is created automatically.

On Windows, use `Ctrl+K` outside the terminal or `Ctrl+Shift+P` in a terminal to search. Use the arrow keys and Enter to open a result. Entering a new address like `dev@lab.example.org:2222` prefills a host form on either platform. On Android, tap the session counter beside the terminal keys or swipe horizontally on that button or the title bar to switch sessions.

Ordinary SSH works without tmux. Windows also provides split panes, background tabs, local PowerShell, WSL and shortcuts to installed agent CLIs. Android supports direct SSH, multiple sessions, a terminal key row, local snippets and SFTP transfers via the system picker. Android currently uses a Chinese interface. It does not run a local shell or traverse jump hosts.

Android starts a foreground service for active connections so you can switch apps or select files. Allow notifications to return to the terminal with a tap. Closing the last connection or swiping the task away stops the service. Background sessions still depend on the app process and network. Use remote tmux when switching networks, closing the app or moving to another device. Server reboots end ordinary tmux sessions.

## Encrypted sync

Generate an [application password](https://help.jianguoyun.com/?p=2064) for Nutstore. Use a separate vault passphrase of at least 12 characters on both devices. Review changes, resolve conflicts and confirm each sync. Sync the device you edited first.

The encrypted snapshot can contain managed private keys, identity records, hosts and saved passwords. Terminal output, host key pins, command snippets and UI preferences stay local. Back up keys and the passphrase separately. Writes require a WebDAV service that honors conditional requests. Protocol tests use local fixtures. Live Nutstore account validation is pending.

## Build

Use Node.js 24 and the pnpm version in `package.json`. Start with `pnpm install --frozen-lockfile`.

- **Windows** requires Rust stable MSVC, C++ desktop tools, the Windows SDK, WebView2 and OpenSSH. Run `pnpm tauri dev` for development or `pnpm tauri build --features custom-protocol --no-bundle` for an optimized executable.
- **Android** requires JDK 17 and Android SDK 35. Run `pnpm android:web`, then `bash android/gradlew -p android testDebugUnitTest assembleDebug` from the repository root. On Windows use `pnpm android:build`. The APK targets Android 8 or later with a current WebView.

This is a development preview. [CI artifacts](https://github.com/Baizx98/rovide/actions/workflows/ci.yml) include an unsigned Windows executable and an Android debug APK. Debug signing keys can differ between builds. Back up data before uninstalling.
