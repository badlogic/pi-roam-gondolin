// A sandbox's settings as its form shows them, and back: the folders one per line (`host:guest[:ro|:rw]`, Gondolin's
// own `--mount-hostfs` spelling, read-only without a suffix), the hosts one per line (or separated by spaces or
// commas), the numbers as typed. Pure, for both the make form and the Settings part.

import type { MessageData } from "@earendil-works/pi-roam/v1";
import type { Mount, SandboxSettings } from "./contract.ts";
import { messages } from "./messages.ts";

/** The form's fields, as typed. */
export type SettingsDraft = {
	readonly image: string;
	readonly folders: string;
	readonly hosts: string;
	readonly memory: string;
	readonly cpus: string;
	readonly disk: string;
	readonly idleMinutes: string;
};

/** `settings` as the form shows them. */
export function draftOf(settings: SandboxSettings): SettingsDraft {
	return {
		image: settings.image,
		folders: settings.mounts.map(lineOf).join("\n"),
		hosts: settings.allowedHosts.join("\n"),
		memory: String(settings.memory),
		cpus: String(settings.cpus),
		disk: String(settings.disk),
		idleMinutes: String(settings.idleMinutes),
	};
}

/** A folder's line. */
function lineOf(mount: Mount): string {
	return `${mount.host}:${mount.guest}:${mount.writable ? "rw" : "ro"}`;
}

/** The settings the form's fields say, or what is wrong with them (the first thing). */
export function settingsOf(
	draft: SettingsDraft,
): { readonly ok: true; readonly settings: SandboxSettings } | { readonly ok: false; readonly message: MessageData } {
	const image = draft.image.trim();
	if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(image) || image.length > 200)
		return { ok: false, message: messages.message("badImage") };
	const mounts: Mount[] = [];
	for (const raw of draft.folders.split("\n")) {
		const line = raw.trim();
		if (line === "") continue;
		const mount = mountOf(line);
		if (mount === undefined) return { ok: false, message: messages.message("badFolder", line) };
		mounts.push(mount);
	}
	const allowedHosts: string[] = [];
	for (const host of draft.hosts.split(/[\s,]+/)) {
		if (host === "") continue;
		if (!/^[A-Za-z0-9*._:[\]-]+$/.test(host) || host.length > 253)
			return { ok: false, message: messages.message("badHost", host) };
		allowedHosts.push(host);
	}
	const numbers = {
		memory: numberOf(draft.memory, 256, 65_536),
		cpus: numberOf(draft.cpus, 1, 64),
		disk: numberOf(draft.disk, 1, 1024),
		idleMinutes: numberOf(draft.idleMinutes, 0, 10_080),
	};
	if (Object.values(numbers).some((value) => value === undefined))
		return { ok: false, message: messages.message("badNumber") };
	return {
		ok: true,
		settings: {
			image,
			mounts,
			allowedHosts,
			memory: numbers.memory!,
			cpus: numbers.cpus!,
			disk: numbers.disk!,
			idleMinutes: numbers.idleMinutes!,
		},
	};
}

/** A folder's line read: `host:guest`, then `:ro` or `:rw` (read-only without one); both full paths. */
export function mountOf(line: string): Mount | undefined {
	const parts = line.split(":");
	let writable = false;
	if (parts.length === 3 && (parts[2] === "ro" || parts[2] === "rw")) writable = parts.pop() === "rw";
	if (parts.length !== 2) return undefined;
	const [host = "", guest = ""] = parts.map((part) => part.trim());
	if (!host.startsWith("/") || !guest.startsWith("/")) return undefined;
	return { host, guest, writable };
}

/** A whole number typed, within `min` and `max`. */
function numberOf(text: string, min: number, max: number): number | undefined {
	const trimmed = text.trim();
	if (!/^\d+$/.test(trimmed)) return undefined;
	const value = Number(trimmed);
	return value >= min && value <= max ? value : undefined;
}
