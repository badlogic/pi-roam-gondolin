// The sandbox kind's tools for the agents (`agent-tools.ts`), run by a real session's agents on a faux model
// (`testHarness`, the plugin's worker facet). A session's own agents (Editor of their session, the sandbox coming down
// from Pi) may neither read nor change a sandbox, refused with the fix; elevated to Admin at Pi they read it and change
// its settings (secrets kept, re-hosted or dropped, never added) and make one; where This device is hidden
// from them they may not change or make one. Making one fetches or builds the image: needs Gondolin's VM backend, as
// `e2e.test.ts`.

import assert from "node:assert/strict";
import { accessSync, constants } from "node:fs";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { Ctx } from "@earendil-works/pi-roam/v1";
import {
	BACKGROUND_CONTEXT as context,
	type KindName,
	NO_TIME,
	type Party,
	type PiRoamPrincipal,
	sessionOf,
	type ThingId,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	builtInPlugin,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	type TestThings,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { DEFAULT_SETTINGS, Sandbox, type SandboxId, SandboxToolsKind } from "../contract.ts";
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

describe(
	"the agents' sandbox tools",
	{ skip: runsVms() ? false : "no VM backend here (/dev/kvm)", timeout: 600_000 },
	() => {
		let t: TestServer;
		let h: TestHarness;
		let store: TestThings;
		let owner: PagePerson;
		let pi: WorkspaceId;
		let sandbox: SandboxId;
		let mirror: Awaited<ReturnType<typeof mirrored>>;
		before(async () => {
			mirror = await mirrored(PLUGIN);
			t = await testServer({ plugins: [mirror.dir, TEST_MODEL_PROVIDER] }, context);
			owner = await machineOwner(t, context);
			pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
			store = await thingsStore(t.host, context);
			// The secret goes into Pi's vault, which is seeded a moment after the start.
			await seeded("pi.secrets.file" as KindName);
			const handle = await as(
				owner,
				async (ctx) => (await (await ctx.get(SecretDrafts, {})).stage({ value: "s3cret-value" }, ctx)).handle,
			);
			sandbox = await as(owner, async (ctx) => {
				const workspace = withTicks(await ctx.get(Workspace, { workspace: pi }), "make")!;
				const settings = {
					...DEFAULT_SETTINGS,
					secrets: [{ name: "API_TOKEN", hosts: ["httpbin.org"], value: { kind: "staged" as const, handle } }],
				};
				const made = await workspace.makeThing({ kind: Sandbox.name, name: "Box", input: { settings } }, ctx);
				return made.thing as SandboxId;
			});
			h = await testHarness(t, { plugins: [mirror.dir, builtInPlugin("environments")] }, context);
			// The tools come from the sandbox tools seeded in Pi, which the session's worker holds a moment later.
			await h.held(
				await seeded(SandboxToolsKind.name),
				({ granted }) => granted.has("use"),
				within("the sandbox tools held", context),
			);
		});
		after(async () => {
			try {
				await h?.close(context);
			} finally {
				try {
					await t?.close(context);
				} finally {
					await mirror?.remove();
				}
			}
		});

		/** The thing of `kind` seeded in Pi, once it is there. */
		async function seeded(kind: KindName): Promise<ThingId> {
			const { thing } = await t.host.get(OneThing, { kind }, context);
			return (await until(thing, (id) => id !== "", within(kind, context))) as ThingId;
		}

		/** Runs `fn` as `who`, over a link signed in as them. */
		async function as<T>(who: PagePerson, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
			return (await t.client(who, context)).root(fn, context);
		}

		/** The session's agents, as a party. */
		const agents = (): Party => ({ kind: "agent", session: sessionOf(h.workspace) });

		/** The owner, as the store's `by`. */
		const by = () => ({ kind: "person" as const, person: owner.person });

		/** Runs `code` as a script of the agents' next turn: its value parsed, or `{ error }` with its error's text. */
		async function script(code: string): Promise<Record<string, unknown>> {
			h.respond([
				fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
				fauxAssistantMessage([fauxText("ok")]),
			]);
			assert.equal((await h.ask("go", context)).status, "done");
			const { isError, text } = h
				.results()
				.filter(({ tool }) => tool === "codemode")
				.at(-1)!;
			return isError ? { error: text } : JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
		}

		/** The agents' `config` of `thing`. */
		const config = (thing: string = sandbox) =>
			script(`return await tools.badlogic__gondolin__sandbox__config({ sandbox: ${JSON.stringify(thing)} });`);

		/** The agents' `configure` of the sandbox with `args`. */
		const configure = (args: object) =>
			script(`return await tools.badlogic__gondolin__sandbox__configure(${JSON.stringify({ sandbox, ...args })});`);

		it("refuses a session's own agents reading or changing a sandbox from above, with the fix", async () => {
			const read = await config();
			assert.match(String(read.error), /may not inspect .*ask_elevation/);
			const refused = await configure({ idleMinutes: 7 });
			assert.match(String(refused.error), /may not manage .*ask_elevation/);
		});

		describe("elevated to Admin at Pi", () => {
			before(() => store.elevate({ workspace: pi, party: agents(), until: NO_TIME, by: by() }, context));
			after(() => store.takeBack({ workspace: pi, party: agents() }, context));

			it("read it and change its settings, keeping, re-hosting and dropping secrets but never adding one", async () => {
				let read = await config();
				assert.equal(read.name, "Box");
				assert.deepEqual((read.settings as typeof DEFAULT_SETTINGS).secrets, [
					{ name: "API_TOKEN", hosts: ["httpbin.org"] },
				]);
				assert.ok(!JSON.stringify(read).includes("s3cret-value"));
				assert.equal((read.vm as { phase: string }).phase, "stopped");
				assert.deepEqual(await configure({ idleMinutes: 7, allowedHosts: ["github.com"] }), {});
				read = await config();
				assert.equal(read.manage, true);
				let settings = read.settings as typeof DEFAULT_SETTINGS;
				assert.equal(settings.idleMinutes, 7);
				assert.deepEqual(settings.allowedHosts, ["github.com"]);
				assert.deepEqual(settings.secrets, [{ name: "API_TOKEN", hosts: ["httpbin.org"] }]);
				assert.deepEqual(await configure({ secrets: [{ name: "API_TOKEN", hosts: ["api.github.com"] }] }), {});
				settings = (await config()).settings as typeof DEFAULT_SETTINGS;
				assert.deepEqual(settings.secrets, [{ name: "API_TOKEN", hosts: ["api.github.com"] }]);
				const added = await configure({ secrets: [{ name: "OTHER", hosts: ["a.com"] }] });
				assert.match(String(added.error), /no secret OTHER/);
				assert.deepEqual(await configure({ secrets: [] }), {});
				read = await config();
				assert.deepEqual((read.settings as typeof DEFAULT_SETTINGS).secrets, []);
			});

			it("make one with the defaults for what they leave out", async () => {
				const made = await script(
					'return await tools.badlogic__gondolin__sandbox__make({ name: "Made", memory: 1024, mounts: [] });',
				);
				assert.equal(typeof made.sandbox, "string", JSON.stringify(made));
				const settings = (await config(made.sandbox as string)).settings as typeof DEFAULT_SETTINGS;
				assert.equal(settings.memory, 1024);
				assert.deepEqual(settings.allowedHosts, DEFAULT_SETTINGS.allowedHosts);
			});

			it("may not change or make one where This device is hidden from them", async () => {
				const device = await t.host.root(
					async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value,
					context,
				);
				const item = { kind: "thing" as const, thing: device };
				await store.setSwitch({ workspace: h.workspace, item, shown: false }, context);
				try {
					const refused = await configure({ idleMinutes: 9 });
					assert.match(String(refused.error), /only where they may work on This device/);
					const made = await script('return await tools.badlogic__gondolin__sandbox__make({ name: "Nope" });');
					assert.match(String(made.error), /only where they may work on This device/);
					// Reading stays theirs.
					assert.equal((await config()).name, "Box");
				} finally {
					await store.setSwitch({ workspace: h.workspace, item, shown: true }, context);
				}
			});
		});
	},
);
