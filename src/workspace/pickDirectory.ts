import { execFile } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { release } from "node:os";
import { posix, win32 } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function isWindowsPath(value: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(value) || value.startsWith("\\\\");
}

function isWsl(): boolean {
  return (
    process.platform === "linux" &&
    (Boolean(process.env.WSL_DISTRO_NAME) || release().toLowerCase().includes("microsoft"))
  );
}

/** Infers the parent directory from a previously used file or folder path. */
export function inferParentDir(
  filePath?: string,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const trimmed = filePath?.trim();
  if (!trimmed) return undefined;

  if (platform === "win32" || isWindowsPath(trimmed)) {
    const cleaned = trimmed.replace(/[\\/]+$/, "");
    if (!cleaned) return undefined;
    // Bare drive like "D:" stays "D:\"
    if (/^[a-zA-Z]:$/.test(cleaned)) return `${cleaned}\\`;
    return win32.dirname(cleaned);
  }

  const cleaned = trimmed.replace(/\/+$/, "");
  if (!cleaned) return "/";
  return posix.dirname(cleaned);
}

/** Walks up until an existing directory is found so OS pickers never fail on stale paths. */
export function resolveExistingDir(dir?: string): string | undefined {
  let current = dir?.trim();
  if (!current) return undefined;

  while (current) {
    try {
      if (existsSync(current) && statSync(current).isDirectory()) return current;
    } catch {
      return undefined;
    }
    const parent = inferParentDir(current);
    if (!parent || parent === current) return undefined;
    current = parent;
  }
  return undefined;
}

async function toWindowsPath(linuxPath: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync("wslpath", ["-w", linuxPath]);
    const converted = stdout.trim();
    if (converted) return converted;
  } catch {
    // Fallback for standard /mnt/<drive>/... mounts.
  }
  const match = /^\/mnt\/([a-zA-Z])(\/.*)?$/.exec(linuxPath);
  if (match) {
    const drive = match[1].toUpperCase();
    const rest = (match[2] ?? "").replace(/\//g, "\\");
    return `${drive}:${rest || "\\"}`;
  }
  return linuxPath;
}

async function toWslPath(windowsPath: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync("wslpath", ["-u", windowsPath]);
    const converted = stdout.trim();
    if (converted) return converted;
  } catch {
    // Fallback for standard <drive>:\... paths.
  }
  const match = /^([a-zA-Z]):[\\/](.*)$/.exec(windowsPath);
  if (match) {
    const drive = match[1].toLowerCase();
    const rest = match[2].replace(/\\/g, "/").replace(/\/+$/, "");
    return rest ? `/mnt/${drive}/${rest}` : `/mnt/${drive}`;
  }
  return windowsPath;
}

const POWERSHELL_PICKER = [
  "Add-Type -AssemblyName System.Windows.Forms",
  "[System.Windows.Forms.Application]::EnableVisualStyles()",
  "$owner = New-Object System.Windows.Forms.Form",
  "$owner.TopMost = $true",
  "$dlg = New-Object System.Windows.Forms.FolderBrowserDialog",
  "$dlg.Description = $env:BLOCKOUT_PICK_TITLE",
  "if ($dlg.PSObject.Properties['UseDescriptionForTitle']) { $dlg.UseDescriptionForTitle = $true }",
  "$dlg.ShowNewFolderButton = $true",
  "if ($env:BLOCKOUT_PICK_DIR -and (Test-Path -LiteralPath $env:BLOCKOUT_PICK_DIR)) {",
  "  $dlg.SelectedPath = $env:BLOCKOUT_PICK_DIR",
  "  if ($dlg.PSObject.Properties['InitialDirectory']) { $dlg.InitialDirectory = $env:BLOCKOUT_PICK_DIR }",
  "}",
  "$result = $dlg.ShowDialog($owner)",
  "$owner.Dispose()",
  "if ($result -eq [System.Windows.Forms.DialogResult]::OK) {",
  "  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
  "  [Console]::Write($dlg.SelectedPath)",
  "}",
].join("; ");

async function pickWithPowerShell(
  initialDir: string | undefined,
  title: string,
  wsl: boolean,
): Promise<string | null> {
  const winInitial = initialDir ? (wsl ? await toWindowsPath(initialDir) : initialDir) : "";
  const { stdout } = await execFileAsync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-STA", "-Command", POWERSHELL_PICKER],
    {
      windowsHide: true,
      env: {
        ...process.env,
        BLOCKOUT_PICK_DIR: winInitial,
        BLOCKOUT_PICK_TITLE: title,
      },
    },
  );
  const picked = stdout.trim();
  if (!picked) return null;
  return wsl ? toWslPath(picked) : picked;
}

async function pickOnMac(initialDir: string | undefined, title: string): Promise<string | null> {
  const script = [
    "on run argv",
    "  set promptText to item 1 of argv",
    '  if (count of argv) > 1 and (item 2 of argv) is not "" then',
    "    return POSIX path of (choose folder with prompt promptText default location (POSIX file (item 2 of argv)))",
    "  else",
    "    return POSIX path of (choose folder with prompt promptText)",
    "  end if",
    "end run",
  ].join("\n");
  try {
    const args = ["-e", script, "--", title, ...(initialDir ? [initialDir] : [])];
    const { stdout } = await execFileAsync("osascript", args);
    const picked = stdout.trim();
    if (!picked) return null;
    return picked.length > 1 ? picked.replace(/\/+$/, "") : picked;
  } catch (error) {
    const err = error as { code?: number; stderr?: string };
    if (err.code === 1 && err.stderr?.includes("-128")) return null;
    throw error;
  }
}

async function pickOnLinux(initialDir: string | undefined, title: string): Promise<string | null> {
  const zenityArgs = ["--file-selection", "--directory", `--title=${title}`];
  if (initialDir) {
    zenityArgs.push(`--filename=${initialDir.endsWith("/") ? initialDir : `${initialDir}/`}`);
  }
  try {
    const { stdout } = await execFileAsync("zenity", zenityArgs);
    return stdout.trim() || null;
  } catch (error) {
    const err = error as { code?: number | string };
    if (err.code === 1) return null;
    if (err.code !== "ENOENT") throw error;
  }

  try {
    const { stdout } = await execFileAsync("kdialog", [
      "--getexistingdirectory",
      initialDir ?? "",
      "--title",
      title,
    ]);
    return stdout.trim() || null;
  } catch (error) {
    const err = error as { code?: number | string };
    if (err.code === 1) return null;
    if (err.code === "ENOENT") {
      throw new Error("No native folder picker found (install zenity or kdialog)");
    }
    throw error;
  }
}

export interface PickDirectoryOptions {
  initialDir?: string;
  title?: string;
}

/** Opens the OS-native directory picker and returns the selected path, or null if cancelled. */
export async function pickDirectory(options: PickDirectoryOptions = {}): Promise<string | null> {
  const title = options.title ?? "Select Unreal project folder";
  const initialDir = resolveExistingDir(options.initialDir);

  if (process.platform === "win32") {
    return pickWithPowerShell(initialDir, title, false);
  }
  if (process.platform === "darwin") {
    return pickOnMac(initialDir, title);
  }
  if (isWsl()) {
    return pickWithPowerShell(initialDir, title, true);
  }
  return pickOnLinux(initialDir, title);
}
