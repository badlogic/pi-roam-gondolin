// A sandbox's settings as its form holds them, and back: folders as rows (a host folder, the folder in the sandbox,
// read-only or read and write; the sandbox's folder follows the host folder's name, `/workspace/<name>`, until edited),
// secrets as rows (a name, the hosts it is for, and its value: kept, typed, or staged), the hosts one per line (or
// separated by spaces or commas), the numbers as typed. Pure, for the make form and the Settings part alike.

import type { MessageData } from "@earendil-works/pi-roam/v1";
import type { SandboxSettings, SecretChange, SettingsChange } from "./contract.ts";
import { messages } from "./messages.ts";

/** A folder row. */
export type FolderDraft = {
	readonly key: string;
	readonly host: string;
	readonly guest: string;
	/** Whether the person edited the sandbox's folder (else it follows the host folder's name). */
	readonly guestEdited: boolean;
	readonly writable: boolean;
};

/**
 * A secret row: its name and hosts as typed; whether the sandbox keeps a value for it (`kept`); a value typed and not
 * yet handed to the server (`typed`), or handed over (`handle`, from `SecretDrafts`).
 */
export type SecretDraft = {
	readonly key: string;
	readonly name: string;
	readonly hosts: string;
	readonly kept: boolean;
	readonly typed: string;
	readonly handle: string | undefined;
};

/** The form's fields. */
export type SettingsDraft = {
	readonly folders: readonly FolderDraft[];
	readonly secrets: readonly SecretDraft[];
	readonly hosts: string;
	readonly memory: string;
	readonly cpus: string;
	readonly disk: string;
	readonly idleMinutes: string;
};

/** A row's key: unique within the form. */
let keys = 0;
export function rowKey(): string {
	keys += 1;
	return `row-${keys}`;
}

/** `settings` as the form shows them (each secret's value kept). */
export function draftOf(settings: SandboxSettings): SettingsDraft {
	return {
		folders: settings.mounts.map((mount) => ({
			key: rowKey(),
			host: mount.host,
			guest: mount.guest,
			guestEdited: mount.guest !== guestFor(mount.host),
			writable: mount.writable,
		})),
		secrets: settings.secrets.map((secret) => ({
			key: rowKey(),
			name: secret.name,
			hosts: secret.hosts.join(" "),
			kept: true,
			typed: "",
			handle: undefined,
		})),
		hosts: settings.allowedHosts.join("\n"),
		memory: String(settings.memory),
		cpus: String(settings.cpus),
		disk: String(settings.disk),
		idleMinutes: String(settings.idleMinutes),
	};
}

/** The sandbox's folder a host folder defaults to: `/workspace/<its name>` (`/workspace` for `/`). */
export function guestFor(host: string): string {
	const name = host.replace(/\/+$/, "").split("/").pop() ?? "";
	const safe = name.replace(/[^A-Za-z0-9._-]/g, "-");
	return safe === "" || safe === "." || safe === ".." ? "/workspace" : `/workspace/${safe}`;
}

/** A new folder row. */
export function newFolder(): FolderDraft {
	return { key: rowKey(), host: "", guest: "", guestEdited: false, writable: false };
}

/** Folder row `row` with its host folder `host` (its sandbox folder following, unless edited). */
export function withHost(row: FolderDraft, host: string): FolderDraft {
	return { ...row, host, guest: row.guestEdited ? row.guest : host.trim() === "" ? "" : guestFor(host.trim()) };
}

/** A new secret row. */
export function newSecret(): SecretDraft {
	return { key: rowKey(), name: "", hosts: "", kept: false, typed: "", handle: undefined };
}

/** What the form's fields say: the change to send, a value still being handed over (`waiting`), or what is wrong. */
export type FormRead =
	| { readonly kind: "ready"; readonly settings: SettingsChange }
	| { readonly kind: "waiting" }
	| { readonly kind: "wrong"; readonly message: MessageData };

/** The change the form's fields say (see `FormRead`); empty rows are left out. */
export function settingsOf(draft: SettingsDraft): FormRead {
	const mounts: SettingsChange["mounts"][number][] = [];
	for (const row of draft.folders) {
		const host = row.host.trim();
		const guest = row.guest.trim();
		if (host === "" && guest === "") continue;
		if (!host.startsWith("/")) return wrong(messages.message("badHostFolder", host));
		if (!guest.startsWith("/")) return wrong(messages.message("badGuestFolder", guest));
		mounts.push({ host, guest, writable: row.writable });
	}
	const secrets: SecretChange[] = [];
	let waiting = false;
	for (const row of draft.secrets) {
		const name = row.name.trim();
		const hosts = splitHosts(row.hosts);
		if (name === "" && hosts.length === 0 && !row.kept && row.typed === "" && row.handle === undefined) continue;
		if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return wrong(messages.message("badSecretName", name));
		if (hosts.length === 0) return wrong(messages.message("secretNoHosts", name));
		const bad = hosts.find((host) => !isHostPattern(host));
		if (bad !== undefined) return wrong(messages.message("badHost", bad));
		if (row.handle !== undefined) secrets.push({ name, hosts, value: { kind: "staged", handle: row.handle } });
		else if (row.typed !== "") waiting = true;
		else if (row.kept) secrets.push({ name, hosts, value: { kind: "kept" } });
		else return wrong(messages.message("secretNoValue", name));
	}
	const allowedHosts = splitHosts(draft.hosts);
	const bad = allowedHosts.find((host) => !isHostPattern(host));
	if (bad !== undefined) return wrong(messages.message("badHost", bad));
	const memory = numberOf(draft.memory, 256, 65_536);
	const cpus = numberOf(draft.cpus, 1, 64);
	const disk = numberOf(draft.disk, 1, 1024);
	const idleMinutes = numberOf(draft.idleMinutes, 0, 10_080);
	if (memory === undefined || cpus === undefined || disk === undefined || idleMinutes === undefined)
		return wrong(messages.message("badNumber"));
	if (waiting) return { kind: "waiting" };
	return { kind: "ready", settings: { mounts, secrets, allowedHosts, memory, cpus, disk, idleMinutes } };
}

/** What is wrong, as a `FormRead`. */
function wrong(message: MessageData): FormRead {
	return { kind: "wrong", message };
}

/** Host patterns typed one per line, or separated by spaces or commas. */
export function splitHosts(text: string): string[] {
	return text.split(/[\s,]+/).filter((host) => host !== "");
}

/** Whether `host` is a host name pattern (`*` wildcards). */
function isHostPattern(host: string): boolean {
	return /^[A-Za-z0-9*._:[\]-]+$/.test(host) && host.length <= 253;
}

/** A whole number typed, within `min` and `max`. */
function numberOf(text: string, min: number, max: number): number | undefined {
	const trimmed = text.trim();
	if (!/^\d+$/.test(trimmed)) return undefined;
	const value = Number(trimmed);
	return value >= min && value <= max ? value : undefined;
}
