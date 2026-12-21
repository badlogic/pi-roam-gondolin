// A sandbox's settings checked beyond their schema, on the server before they are kept: paths normal, no folder
// linked twice, no guest path where the guest's own system or Gondolin's mounts are, no host folder that is or holds
// Pi's own data (its vault, its sessions), and each host folder there. Refusals carry a message for the person.

import { realpath, stat } from "node:fs/promises";
import { posix } from "node:path";
import { invalid } from "@earendil-works/pi-roam/v1";
import type { Mount, SandboxSettings } from "./contract.ts";
import { messages } from "./messages.ts";

/** Where pi-env's daemon is linked in, read-only, in every sandbox. */
export const GUEST_DAEMON_FOLDER = "/opt/pi-roam";

/** The guest's scratch folders in memory (Gondolin's set without `/root`, which stays on the system disk). */
export const GUEST_TMPFS = ["/tmp", "/var/tmp", "/var/cache", "/var/log"] as const;

/**
 * Guest paths no folder is linked at or below: the guest's own system (`/proc`, `/sys`, `/dev`, `/run`), Gondolin's
 * mounts (`/data`, the tree every mount is served from; `/etc/gondolin`), the daemon's folder, and the scratch folders
 * in memory (mounted over a folder linked there).
 */
const RESERVED = ["/proc", "/sys", "/dev", "/run", "/data", "/etc/gondolin", GUEST_DAEMON_FOLDER, ...GUEST_TMPFS];

/** `path` normal: `.` and `..` resolved, no trailing `/` (`/` itself stays). */
export function normalPath(path: string): string {
	const normal = posix.normalize(path);
	return normal.length > 1 && normal.endsWith("/") ? normal.slice(0, -1) : normal;
}

/** Whether `path` is `folder` or below it (both normal). */
export function within(path: string, folder: string): boolean {
	return folder === "/" || path === folder || path.startsWith(`${folder}/`);
}

/** The settings with their paths normal and their hosts deduplicated, in the order given. */
export function normalSettings(settings: SandboxSettings): SandboxSettings {
	return {
		...settings,
		mounts: settings.mounts.map((mount) => ({
			...mount,
			host: normalPath(mount.host),
			guest: normalPath(mount.guest),
		})),
		allowedHosts: [...new Set(settings.allowedHosts.map((host) => host.toLowerCase()))],
	};
}

/**
 * Refuses settings (normal ones) that link a guest path twice or at a reserved one, or a host folder that is missing,
 * no folder, or overlaps one of `hidden` (Pi's data and state folders, full paths). Answers the mounts with their host
 * folders as This device spells them (links followed), which is what the sandbox links in.
 */
export async function checkedMounts(settings: SandboxSettings, hidden: readonly string[]): Promise<Mount[]> {
	const guests = new Set<string>();
	const checked: Mount[] = [];
	for (const mount of settings.mounts) {
		const { guest } = mount;
		if (guest === "/" || RESERVED.some((folder) => within(guest, folder))) {
			throw invalid("args", `gondolin: ${guest} is reserved in the guest`, {
				message: messages.message("guestReserved", guest),
			});
		}
		if (guests.has(guest)) {
			throw invalid("args", `gondolin: ${guest} is linked twice`, {
				message: messages.message("guestTwice", guest),
			});
		}
		guests.add(guest);
		let host: string;
		try {
			host = await realpath(mount.host);
		} catch {
			throw invalid("args", `gondolin: ${mount.host} is missing`, {
				message: messages.message("hostMissing", mount.host),
			});
		}
		if (!(await stat(host)).isDirectory()) {
			throw invalid("args", `gondolin: ${mount.host} is no folder`, {
				message: messages.message("hostNoFolder", mount.host),
			});
		}
		if (hidden.some((folder) => within(host, folder) || within(folder, host))) {
			throw invalid("args", `gondolin: ${mount.host} holds Pi's own data`, {
				message: messages.message("hostHidden", mount.host),
			});
		}
		checked.push({ ...mount, host });
	}
	return checked;
}

/** Whether two settings run the same VM: everything but the idle minutes is the VM's. */
export function sameVm(a: SandboxSettings, b: SandboxSettings): boolean {
	return JSON.stringify({ ...a, idleMinutes: 0 }) === JSON.stringify({ ...b, idleMinutes: 0 });
}
