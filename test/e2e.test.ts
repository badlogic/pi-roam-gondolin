// A sandbox in a real Pi Roam server: an owner makes one and others may not; settings the server would refuse are
// refused with the person's words; a session's agent works in it (its bash tool runs in the guest, its file lands in
// the host folder the sandbox links in). Needs Gondolin's VM backend, as `vm.test.ts`.

import assert from "node:assert/strict";
import { accessSync, constants } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	type PiRoamPrincipal,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { Things } from "@earendil-works/pi-roam/v1/server";
import {
	builtInPlugin,
	owner as machineOwner,
	type PagePerson,
	person,
	refused,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { DEFAULT_SETTINGS, Sandbox, type SandboxId, type SettingsChange } from "../contract.ts";
import { SecretDrafts } from "../own.ts";
import { mirrored } from "./mirror.ts";

const PLUGIN = fileURLToPath(new URL("../", import.meta.url));

/** Whether this machine runs VMs (krun needs /dev/kvm read and write). */
function runsVms(): boolean {
	if (process.env.GONDOLIN_TESTS === "0" || process.platform !== "linux") return false;
	try {
		accessSync("/dev/kvm", constants.R_OK | constants.W_OK);
		return true;
	} catch {
		return false;
	}
}

describe("a sandbox in Pi", { skip: runsVms() ? false : "no VM backend here (/dev/kvm)", timeout: 600_000 }, () => {
	let t: TestServer;
	let owner: PagePerson;
	let pi: WorkspaceId;
	let shared: string;
	let mirror: Awaited<ReturnType<typeof mirrored>>;
	before(async () => {
		shared = await mkdtemp(join(tmpdir(), "gondolin-e2e-"));
		mirror = await mirrored(PLUGIN);
		t = await testServer({ plugins: [mirror.dir, TEST_MODEL_PROVIDER] }, context);
		owner = await machineOwner(t, context);
		pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	});
	after(async () => {
		try {
			await t?.close(context);
		} finally {
			await rm(shared, { recursive: true, force: true });
			await mirror?.remove();
		}
	});

	/** Runs `fn` as `who`, over a link signed in as them. */
	async function as<T>(who: PagePerson, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
		return (await t.client(who, context)).root(fn, context);
	}

	/** A change of the default settings with `more`. */
	const change = (more: Partial<SettingsChange> = {}): SettingsChange => ({
		...DEFAULT_SETTINGS,
		...more,
		secrets: more.secrets ?? [],
	});

	/** Stages `value` as `who`, as their form does when a secret's field is left: its handle. */
	function stage(who: PagePerson, value: string): Promise<string> {
		return as(who, async (ctx) => (await (await ctx.get(SecretDrafts, {})).stage({ value }, ctx)).handle);
	}

	/** Makes a sandbox named `name` in Pi as `who`, with `settings`. */
	function make(who: PagePerson, name: string, settings: SettingsChange): Promise<SandboxId> {
		return as(who, async (ctx) => {
			const workspace = withTicks(await ctx.get(Workspace, { workspace: pi }), "make")!;
			const made = await workspace.makeThing({ kind: Sandbox.name, name, input: { settings } }, ctx);
			return made.thing as SandboxId;
		});
	}

	it("is made by a person who uses This device there, and refuses settings with the person's words", async () => {
		const vic = await person(t, { name: "Vic", in: [pi], role: "viewer" }, context);
		await assert.rejects(make(vic, "Vic's", change()));
		const ann = await person(t, { name: "Ann", in: [pi] }, context);
		const sandbox = await make(ann, "Checked", change());
		await as(ann, async (ctx) => {
			const held = withTicks(await ctx.get(Sandbox.contract, { workspace: pi, thing: sandbox }), "edit")!;
			const reserved = change({ mounts: [{ host: shared, guest: "/proc/x", writable: false }] });
			await refused(held.configure({ settings: reserved }, ctx), "invalid", "guestReserved");
			const missing = change({ mounts: [{ host: "/no/such/folder", guest: "/w", writable: false }] });
			await refused(held.configure({ settings: missing }, ctx), "invalid", "hostMissing");
			const data = change({ mounts: [{ host: t.dataDir, guest: "/w", writable: false }] });
			await refused(held.configure({ settings: data }, ctx), "invalid", "hostHidden");
			const unstaged = change({
				secrets: [{ name: "TOKEN", hosts: ["a.com"], value: { kind: "staged", handle: "nope" } }],
			});
			await refused(held.configure({ settings: unstaged }, ctx), "invalid", "secretStale");
			const never = change({ secrets: [{ name: "TOKEN", hosts: ["a.com"], value: { kind: "kept" } }] });
			await refused(held.configure({ settings: never }, ctx), "invalid", "secretNoValue");
			await held.configure({ settings: change({ idleMinutes: 5 }) }, ctx);
			assert.equal(held.settings.value.idleMinutes, 5);
			assert.deepEqual(held.settings.value.allowedHosts, DEFAULT_SETTINGS.allowedHosts);
		});
		// Another person's staged value is no value of Ann's.
		const owners = await stage(owner, "the owner's");
		await as(ann, async (ctx) => {
			const held = withTicks(await ctx.get(Sandbox.contract, { workspace: pi, thing: sandbox }), "edit")!;
			const theirs = change({
				secrets: [{ name: "T", hosts: ["a.com"], value: { kind: "staged", handle: owners } }],
			});
			await refused(held.configure({ settings: theirs }, ctx), "invalid", "secretStale");
		});
	});

	describe("a session's agent", () => {
		let sandbox: SandboxId;
		let h: TestHarness;
		before(async () => {
			const handle = await stage(owner, "s3cret-value");
			sandbox = await make(
				owner,
				"Box",
				change({
					mounts: [{ host: shared, guest: "/work", writable: true }],
					secrets: [{ name: "API_TOKEN", hosts: ["httpbin.org"], value: { kind: "staged", handle } }],
				}),
			);
			h = await testHarness(
				t,
				{
					plugins: [mirror.dir, builtInPlugin("environments"), builtInPlugin("tools")],
					location: { machine: sandbox as MachineId, folder: "/work" as FolderPath },
				},
				context,
			);
		});
		after(() => h?.close(context));

		it("runs its bash tool in the sandbox, its files in the linked folder", async () => {
			// The worker holds the sandbox with Work a moment after the harness starts.
			await h.held(sandbox, (held) => held.granted.has("work"), context);
			h.respond([
				fauxAssistantMessage(
					[
						fauxToolCall("bash", {
							command: "cat /etc/os-release | head -1 > os.txt; pwd; id -un; echo token=$API_TOKEN",
						}),
					],
					{ stopReason: "toolUse" },
				),
				fauxAssistantMessage([fauxText("Done.")]),
			]);
			assert.equal((await h.ask("Look around.", context)).status, "done");
			const [result] = h.results();
			assert.ok(result !== undefined && !result.isError, JSON.stringify([h.results(), h.errors]));
			assert.match(result.text, /\/work/);
			assert.match(result.text, /root/);
			// The agent sees the secret as a placeholder only.
			assert.match(result.text, /token=\S+/);
			assert.ok(!result.text.includes("s3cret-value"));
			assert.match(await readFile(join(shared, "os.txt"), "utf8"), /Alpine Linux/);
			// The prompt names the machine the tools run on.
			assert.match(h.sections().get("machine") ?? "", /Box/);
		});
	});
});
