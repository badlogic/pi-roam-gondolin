// The plugin mirrored into a folder of its own for `testServer`: its files copied, its `node_modules` linked. Pi Roam's
// built-in plugins lie in the plugin's own `node_modules` (Pi Roam is its dev dependency), and a test server refuses a
// plugin folder holding another plugin ("plugins never lie inside one another"); the mirror holds none.

import { cp, mkdtemp, readdir, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** What is no part of the plugin's code: left out of the mirror. */
const LEFT_OUT = new Set(["node_modules", ".git", "test"]);

/** A mirror of the plugin at `root`, and its removal. */
export async function mirrored(root: string): Promise<{ readonly dir: string; readonly remove: () => Promise<void> }> {
	const base = await mkdtemp(join(tmpdir(), "gondolin-mirror-"));
	const dir = join(base, "pi-roam-gondolin");
	for (const entry of await readdir(root)) {
		if (LEFT_OUT.has(entry)) continue;
		await cp(join(root, entry), join(dir, entry), { recursive: true });
	}
	await symlink(join(root, "node_modules"), join(dir, "node_modules"));
	return { dir, remove: () => rm(base, { recursive: true, force: true }) };
}
