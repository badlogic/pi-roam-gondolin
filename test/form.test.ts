// A sandbox's settings as its form shows them, and back.
import assert from "node:assert/strict";
import { it } from "node:test";
import { DEFAULT_SETTINGS } from "../contract.ts";
import { draftOf, mountOf, settingsOf } from "../form.ts";

it("reads folders as host:guest, read-only without :rw", () => {
	assert.deepEqual(mountOf("/home/me/a:/work/a"), { host: "/home/me/a", guest: "/work/a", writable: false });
	assert.deepEqual(mountOf("/home/me/a:/work/a:rw"), { host: "/home/me/a", guest: "/work/a", writable: true });
	assert.deepEqual(mountOf("/home/me/a:/work/a:ro"), { host: "/home/me/a", guest: "/work/a", writable: false });
	assert.equal(mountOf("relative:/work"), undefined);
	assert.equal(mountOf("/a:/b:/c"), undefined);
	assert.equal(mountOf("/a"), undefined);
});

it("round-trips the settings through the form", () => {
	const settings = {
		...DEFAULT_SETTINGS,
		mounts: [{ host: "/srv/x", guest: "/work/x", writable: true }],
		allowedHosts: ["registry.npmjs.org", "*.github.com"],
	};
	const read = settingsOf(draftOf(settings));
	assert.ok(read.ok);
	assert.deepEqual(read.settings, settings);
});

it("refuses a bad line, host or number with the person's words", () => {
	const draft = draftOf(DEFAULT_SETTINGS);
	const folder = settingsOf({ ...draft, folders: "nope" });
	assert.ok(!folder.ok && folder.message.key === "badFolder");
	const host = settingsOf({ ...draft, hosts: "ok.com bad/host" });
	assert.ok(!host.ok && host.message.key === "badHost");
	const memory = settingsOf({ ...draft, memory: "12" });
	assert.ok(!memory.ok && memory.message.key === "badNumber");
	const hosts = settingsOf({ ...draft, hosts: "a.com, b.com\nc.com" });
	assert.ok(hosts.ok);
	assert.deepEqual(hosts.settings.allowedHosts, ["a.com", "b.com", "c.com"]);
});
