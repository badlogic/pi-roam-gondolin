// pi-env's daemon for a sandbox's guest (Alpine Linux, musl): a statically linked Linux build for the guest's
// architecture, which the sandbox links in read-only. Pi Roam's own daemons come first (`piEnvDaemons`: a release's
// are pi-env's published static builds), but only a static one runs in the guest: a checkout's cargo build links
// glibc. Else the plugin's own dependency on pi-env, whose `bin/` holds the published static builds.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { chmod, copyFile, mkdir, readFile, rename, stat } from "node:fs/promises";
import { dirname, join } from "node:path";

/** A guest architecture as pi-env's `bin/` names it. */
export type GuestArch = "x64" | "arm64";

/** Where the daemons come from: Pi Roam's (`piEnvDaemons().for`) and the folders a `node_modules` may be found in. */
export type DaemonSources = {
	readonly pi: (arch: GuestArch) => string | undefined;
	/** The plugin's folder: its `node_modules`, and those above it, are searched for pi-env's package. */
	readonly pluginFolder: string | undefined;
};

/** The daemon for `arch`: see the file's head. Throws, saying what is missing, when there is none. */
export function findDaemon(sources: DaemonSources, arch: GuestArch): string {
	const pi = sources.pi(arch);
	if (pi !== undefined && isStaticElf(pi)) return pi;
	const own = packagedDaemon(sources.pluginFolder, arch);
	if (own !== undefined && isStaticElf(own)) return own;
	throw new Error(
		`gondolin: no statically linked pi-env daemon for linux-${arch}` +
			(pi === undefined ? "" : ` (Pi Roam's, ${pi}, is linked dynamically)`) +
			": install the plugin's dependencies (npm install in its folder)",
	);
}

/** pi-env's published daemon for `arch` in a `node_modules` at or above `folder`, if installed. */
function packagedDaemon(folder: string | undefined, arch: GuestArch): string | undefined {
	for (let dir = folder; dir !== undefined; ) {
		const file = join(dir, "node_modules", "@earendil-works", "pi-env", "bin", `pi-env-linux-${arch}`, "pi-env");
		if (existsSync(file)) return file;
		const up = dirname(dir);
		dir = up === dir ? undefined : up;
	}
	return undefined;
}

/**
 * Whether `file` is an ELF executable without an interpreter (`PT_INTERP`): one that runs without the host's C library.
 * Reads its program headers; anything unreadable is no static ELF.
 */
export function isStaticElf(file: string): boolean {
	let bytes: Buffer;
	try {
		bytes = readFileSync(file);
	} catch {
		return false;
	}
	if (bytes.length < 64 || bytes.readUInt32BE(0) !== 0x7f454c46) return false;
	// 64-bit little-endian only: the daemons pi-env builds for x64 and arm64.
	if (bytes[4] !== 2 || bytes[5] !== 1) return false;
	const phoff = Number(bytes.readBigUInt64LE(0x20));
	const phentsize = bytes.readUInt16LE(0x36);
	const phnum = bytes.readUInt16LE(0x38);
	for (let i = 0; i < phnum; i++) {
		const at = phoff + i * phentsize;
		if (at + 4 > bytes.length) return false;
		// PT_INTERP: the dynamic loader it needs.
		if (bytes.readUInt32LE(at) === 3) return false;
	}
	return true;
}

/**
 * The daemon `file` copied into `folder` (made when missing) as `pi-env`, the folder the guest links in: a copy, so the
 * guest sees exactly that file and nothing beside it; copied again only when its contents changed.
 */
export async function stagedDaemon(file: string, folder: string): Promise<string> {
	await mkdir(folder, { recursive: true, mode: 0o700 });
	const target = join(folder, "pi-env");
	const wanted = hashOf(await readFile(file));
	const there = await stat(target).catch(() => undefined);
	if (there !== undefined && hashOf(await readFile(target)) === wanted) return folder;
	const partial = `${target}.partial`;
	await copyFile(file, partial);
	await chmod(partial, 0o755);
	await rename(partial, target);
	return folder;
}

/** A file's SHA-256. */
function hashOf(bytes: Buffer): string {
	return createHash("sha256").update(bytes).digest("hex");
}
