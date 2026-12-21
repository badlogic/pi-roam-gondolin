// A sandbox's settings as its form holds them, and back: folder rows with their access and the sandbox folder
// following the host folder's name, secret rows by how their value stands, the default hosts.
import assert from "node:assert/strict";
import { it } from "node:test";
import { DEFAULT_ALLOWED_HOSTS, DEFAULT_SETTINGS } from "../contract.ts";
import { draftOf, guestFor, newFolder, newSecret, settingsOf, withHost } from "../form.ts";

it("defaults the sandbox folder from the host folder's name until it is edited", () => {
	assert.equal(guestFor("/home/me/code/my app/"), "/workspace/my-app");
	assert.equal(guestFor("/"), "/workspace");
	const row = withHost(newFolder(), "/srv/data");
	assert.equal(row.guest, "/workspace/data");
	const edited = { ...row, guest: "/mnt/d", guestEdited: true };
	assert.equal(withHost(edited, "/srv/other").guest, "/mnt/d");
});

it("round-trips the settings through the form, each secret's value kept", () => {
	const settings = {
		...DEFAULT_SETTINGS,
		mounts: [
			{ host: "/srv/x", guest: "/workspace/x", writable: true },
			{ host: "/srv/y", guest: "/data-y", writable: false },
		],
		secrets: [{ name: "GITHUB_TOKEN", hosts: ["api.github.com", "github.com"] }],
	};
	const read = settingsOf(draftOf(settings));
	assert.ok(read.kind === "ready");
	assert.deepEqual(read.settings.mounts, settings.mounts);
	assert.deepEqual(read.settings.secrets, [
		{ name: "GITHUB_TOKEN", hosts: ["api.github.com", "github.com"], value: { kind: "kept" } },
	]);
	assert.deepEqual(read.settings.allowedHosts, [...DEFAULT_ALLOWED_HOSTS]);
});

it("waits while a typed secret value isn't handed over, and sends its handle once it is", () => {
	const draft = draftOf(DEFAULT_SETTINGS);
	const secret = { ...newSecret(), name: "TOKEN", hosts: "api.example.com" };
	assert.equal(settingsOf({ ...draft, secrets: [{ ...secret, typed: "s3cret" }] }).kind, "waiting");
	const staged = settingsOf({ ...draft, secrets: [{ ...secret, handle: "h1" }] });
	assert.ok(staged.kind === "ready");
	assert.deepEqual(staged.settings.secrets[0]?.value, { kind: "staged", handle: "h1" });
	const none = settingsOf({ ...draft, secrets: [secret] });
	assert.ok(none.kind === "wrong" && none.message.key === "secretNoValue");
});

it("refuses a relative folder, a bad secret name, a bad host or number with the person's words", () => {
	const draft = draftOf(DEFAULT_SETTINGS);
	const folder = settingsOf({ ...draft, folders: [{ ...newFolder(), host: "rel", guest: "/w" }] });
	assert.ok(folder.kind === "wrong" && folder.message.key === "badHostFolder");
	const name = settingsOf({ ...draft, secrets: [{ ...newSecret(), name: "9X", hosts: "a.com", handle: "h" }] });
	assert.ok(name.kind === "wrong" && name.message.key === "badSecretName");
	const host = settingsOf({ ...draft, hosts: "ok.com bad/host" });
	assert.ok(host.kind === "wrong" && host.message.key === "badHost");
	const memory = settingsOf({ ...draft, memory: "12" });
	assert.ok(memory.kind === "wrong" && memory.message.key === "badNumber");
	// Empty rows are left out.
	const empty = settingsOf({ ...draft, folders: [newFolder()], secrets: [newSecret()] });
	assert.ok(empty.kind === "ready" && empty.settings.mounts.length === 0 && empty.settings.secrets.length === 0);
});

it("reads a sandbox's settings as version 1 kept them: no image, no secrets, the rest as they were", async () => {
	const { settingsFromV1 } = await import("../store.ts");
	const v1 = {
		image: "alpine-base:0.5.0",
		mounts: [{ host: "/srv/a", guest: "/work/a", writable: true }],
		allowedHosts: [],
		memory: 1024,
		cpus: 1,
		disk: 4,
		idleMinutes: 0,
	};
	assert.deepEqual(settingsFromV1(v1), {
		mounts: v1.mounts,
		secrets: [],
		allowedHosts: [],
		memory: 1024,
		cpus: 1,
		disk: 4,
		idleMinutes: 0,
	});
});
