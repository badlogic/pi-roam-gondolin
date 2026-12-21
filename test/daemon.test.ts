// pi-env's daemon for the guest: only a statically linked one is taken, Pi Roam's first, else the one installed with
// the plugin's dependencies.
import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { findDaemon, isStaticElf } from "../daemon.ts";

const PLUGIN = fileURLToPath(new URL("../", import.meta.url));
const ARCH = process.arch === "arm64" ? "arm64" : "x64";

it("tells a static ELF from a dynamically linked one", () => {
	const own = findDaemon({ pi: () => undefined, pluginFolder: PLUGIN }, ARCH);
	assert.ok(isStaticElf(own), own);
	// Node itself links the C library dynamically.
	assert.equal(isStaticElf(process.execPath), false);
	assert.equal(isStaticElf(fileURLToPath(import.meta.url)), false);
});

it("passes over Pi Roam's daemon when it is linked dynamically, and says what is missing", () => {
	const own = findDaemon({ pi: () => process.execPath, pluginFolder: PLUGIN }, ARCH);
	assert.notEqual(own, process.execPath);
	assert.throws(
		() => findDaemon({ pi: () => process.execPath, pluginFolder: "/" }, "x64"),
		new RegExp(`no statically linked pi-env daemon for linux-${ARCH} \\(Pi Roam's, .* is linked dynamically\\)`),
	);
});
