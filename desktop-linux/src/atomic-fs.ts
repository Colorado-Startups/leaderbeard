// SPDX-License-Identifier: Apache-2.0
// Node 24+ atomic 0600 filesystem writer with .bak backup and ancestor-symlink refusal.

import {
  chmodSync,
  closeSync,
  constants,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import {
  getLinuxDefaultConfigPath,
  mergeDesktopConfigContent,
  resolveSafeHomePath,
  type MergeSurfaceResult,
} from "./config-merge.ts";
import type { AiSurfaceId, SurfaceBuildOptions } from "../../mcp/surfaces.ts";

export interface InstallConfigOptions extends SurfaceBuildOptions {
  readonly surface: AiSurfaceId;
  readonly homeDir: string;
  readonly targetPath?: string;
}

export interface InstallConfigOutcome extends MergeSurfaceResult {
  readonly targetPath: string;
  readonly backupPath: string | null;
}

function getErrnoCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

/**
 * Verifies no component along absPath (nor the target itself) is a symbolic link.
 * Rejects dangling symlinks, non-directory ancestors, and non-regular target files.
 */
export function assertNoAncestorSymlinks(absPath: string): void {
  if (!absPath.startsWith("/")) {
    throw new Error(`Path must be absolute: ${absPath}`);
  }
  const segments = absPath.split("/").filter((s) => s.length > 0);
  if (segments.length === 0) {
    throw new Error("Path must not be filesystem root.");
  }

  let current = "";
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]!;
    if (seg === "." || seg === "..") {
      throw new Error(`Invalid path traversal segment "${seg}" in ${absPath}`);
    }
    current = `${current}/${seg}`;
    const isFinal = i === segments.length - 1;

    try {
      const st = lstatSync(current);
      if (st.isSymbolicLink()) {
        throw new Error(`Refusing symbolic link at path component: ${current}`);
      }
      if (!isFinal && !st.isDirectory()) {
        throw new Error(`Expected directory at ancestor path: ${current}`);
      }
      if (isFinal && !st.isFile()) {
        throw new Error(`Target path exists and is not a regular file: ${current}`);
      }
    } catch (err) {
      if (getErrnoCode(err) === "ENOENT") {
        // Ancestor does not exist yet; deeper components cannot exist either.
        break;
      }
      throw err;
    }
  }
}

function writeAtomic0600File(targetPath: string, content: string): void {
  const dir = dirname(targetPath);
  const suffix = randomBytes(8).toString("hex");
  const tmpPath = join(dir, `.leaderbeard-tmp-${process.pid}-${suffix}`);
  const flags =
    constants.O_WRONLY |
    constants.O_CREAT |
    constants.O_EXCL |
    (constants.O_NOFOLLOW ?? 0);

  let fd: number | null = null;
  try {
    fd = openSync(tmpPath, flags, 0o600);
    const bytes = Buffer.from(content, "utf8");
    let offset = 0;
    while (offset < bytes.length) {
      offset += writeSync(fd, bytes, offset, bytes.length - offset);
    }
    fsyncSync(fd);
    closeSync(fd);
    fd = null;
    chmodSync(tmpPath, 0o600);
    renameSync(tmpPath, targetPath);
    chmodSync(targetPath, 0o600);
  } catch (err) {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // Ignore close failure on unwind.
      }
    }
    try {
      unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup failure if temp file was never created.
    }
    throw err;
  }
}

function readExistingRegularFile(absPath: string): string | null {
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);
  let fd: number | null = null;
  try {
    fd = openSync(absPath, flags);
    return readFileSync(fd, "utf8");
  } catch (err) {
    if (getErrnoCode(err) === "ENOENT") {
      return null;
    }
    throw err;
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // Ignore close failure.
      }
    }
  }
}

/**
 * Atomically writes nextContent to targetPath with 0600 permissions, creating a 0600 .bak
 * backup of any existing regular file and refusing if any ancestor or target is a symlink.
 */
export function atomicWriteConfigWithBackup(
  targetPath: string,
  nextContent: string,
): { readonly backupPath: string | null } {
  const backupPath = `${targetPath}.bak`;
  assertNoAncestorSymlinks(targetPath);
  assertNoAncestorSymlinks(backupPath);

  const parentDir = dirname(targetPath);
  mkdirSync(parentDir, { recursive: true, mode: 0o700 });
  // Re-check after mkdir to prevent symlink races.
  assertNoAncestorSymlinks(targetPath);
  assertNoAncestorSymlinks(backupPath);

  const previous = readExistingRegularFile(targetPath);
  let createdBackup: string | null = null;
  if (previous !== null) {
    writeAtomic0600File(backupPath, previous);
    createdBackup = backupPath;
  }

  writeAtomic0600File(targetPath, nextContent);
  return { backupPath: createdBackup };
}

/** Resolves, merges, backs up (.bak), and atomically writes an AI Desktop config at mode 0600. */
export function mergeAndInstallDesktopConfig(options: InstallConfigOptions): InstallConfigOutcome {
  const rawTarget = options.targetPath ?? getLinuxDefaultConfigPath(options.surface);
  const targetPath = resolveSafeHomePath(rawTarget, options.homeDir);

  assertNoAncestorSymlinks(targetPath);
  const existingContent = readExistingRegularFile(targetPath) ?? "";

  const merged = mergeDesktopConfigContent({
    ...options,
    existingContent,
  });

  const { backupPath } = atomicWriteConfigWithBackup(targetPath, merged.mergedContent);
  return {
    ...merged,
    targetPath,
    backupPath,
  };
}
