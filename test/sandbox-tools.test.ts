// The sandbox tools (`contract.ts`): the set a session's agents get the tools over sandboxes from, on a faux model
// (`testHarness`). The seeded one gives every tool under its old name; one switched off is gone; in a closed place none
// is there, and one put there brings them back. A sandbox itself is deleted, moved and
// disabled by agents only as Admin, as they make one.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type KindName,
	type Party,
	type PiRoamPrincipal,
	sessionOf,
	type ThingId,
	ThingsList,
	until,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	builtInPlugin,
	owner as machineOwner,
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
import { HeldThings } from "@earendil-works/pi-roam/v1/worker/harness";
import { SANDBOXES } from "../agent-tools.ts";
import { DEFAULT_SETTINGS, SANDBOX_SWITCHES, Sandbox, SandboxToolsKind } from "../contract.ts";
import { mirrored } from "./mirror.ts";

const PLUGIN = fileURLToPath(new URL("../", import.meta.url));

/** The tools as they were named before they came from a set, each its switch. */
const NAMES = ["config", "configure", "make", "reset", "restart", "start", "stop", "try_it"].map(
	(verb) => `badlogic__gondolin__sandbox__${verb}`,
);

/** The set's own tools. */
const OWN = ["config", "make", "switch"].map((verb) => `badlogic__gondolin__tools__${verb}`);

let t: TestServer;
let h: TestHarness;
let store: TestThings;
let mirror: Awaited<ReturnType<typeof mirrored>>;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };
/** The sandbox tools seeded in Pi. */
let seeded: ThingId;
before(async () => {
	mirror = await mirrored(PLUGIN);
	t = await testServer({ plugins: [mirror.dir, TEST_MODEL_PROVIDER] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	store = await thingsStore(t.host, context);
	h = await testHarness(t, { plugins: [mirror.dir, builtInPlugin("environments")] }, context);
	const { thing } = await t.host.get(OneThing, { kind: SandboxToolsKind.name }, context);
	seeded = (await until(thing, (id) => id !== "", within("the sandbox tools", context))) as ThingId;
	await h.held(seeded, (held) => held.granted.has("use"), within("the sandbox tools held", context));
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

/** Runs `code` as a script of the agents' next turn: what it answered, or `{ error }` with its error's text. */
async function script(code: string): Promise<Record<string, unknown>> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	const { isError, text } = h.results().at(-1)!;
	return isError ? { error: text } : JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}

/** The plugin's tools the agents' scripts can call now. */
async function toolsNow(): Promise<string[]> {
	return (
		await script(
			'return { names: Object.keys(tools).filter((name) => name.startsWith("badlogic__gondolin__")).sort() };',
		)
	).names as string[];
}

/** Runs `fn` as the machine's owner. */
async function asOwner<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(await machineOwner(t, context), context)).root(fn, context);
}

/** Waits until the session holds `count` sandbox tools things. */
async function holds(count: number): Promise<void> {
	await until(
		await h.host.registry(HeldThings, context),
		(holding) => (holding?.things.get(SandboxToolsKind.name) ?? []).length === count,
		within(`${count} sandbox tools held`, context),
	);
}

/** The session's agents, as a party. */
const agents = (): Party => ({ kind: "agent", session: sessionOf(h.workspace) });

describe("the sandbox tools", () => {
	it("give every tool under the name it had, the set's own make, config and switch too, in few lines of every request", async () => {
		assert.deepEqual(await toolsNow(), [...NAMES, ...OWN]);
		const lines = h
			.sections()
			.get("codemode")!
			.split("\n")
			.filter((line) => line.includes("badlogic__gondolin__"));
		// Pi Roam up to 1.12 gives the set's own tools a line, later ones none.
		assert.ok(lines.length === 1 || lines.length === 2, lines.join("\n"));
		assert.ok(
			lines.some((line) => line.includes(SANDBOXES.description)),
			lines.join("\n"),
		);
	});

	it("make no sandbox for a session's own agents, Editors of it: the refusal names their session and the fix", async () => {
		const { error } = await script('return await tools.badlogic__gondolin__sandbox__make({ name: "Nope" });');
		assert.match(String(error), new RegExp(`may not make badlogic__gondolin__sandbox in ${h.workspace}: .*Admin`));
	});

	it("lack a tool switched off, and only that one", async () => {
		const flip = (on: boolean) =>
			asOwner(async (ctx) => {
				const set = await ctx.get(SandboxToolsKind.contract, { workspace: h.workspace, thing: seeded as never });
				await set.switchTool!({ tool: "make", on }, ctx);
			});
		const off = (ref: object) => (ref as { disabled: { value: readonly string[] } }).disabled.value.includes("make");
		await flip(false);
		await h.held(seeded, ({ ref }) => off(ref), within("make off", context));
		assert.deepEqual(await toolsNow(), [...NAMES.filter((name) => !name.endsWith("__make")), ...OWN]);
		await flip(true);
		await h.held(seeded, ({ ref }) => !off(ref), within("make on", context));
	});

	it("are none in a closed place, until a set is put there", async () => {
		await asOwner(async (ctx) => {
			const here = await ctx.get(Workspace, { workspace: h.workspace });
			await here.setShowsThings!({ shown: false }, ctx);
			// What the agent runs on (its model, code mode, ...) is let in again, all but this plugin's.
			const things = await ctx.get(ThingsList, { workspace: h.workspace, kind: "" as KindName, from: "above" });
			const listed = await things.list.watch(ctx);
			await listed.stop();
			for (const { thing, kind } of listed.value.rows)
				if (!kind.startsWith("badlogic.")) await here.hideThing!({ thing, shown: true }, ctx);
		});
		await holds(0);
		const left = await toolsNow();
		// Pi Roam up to 1.12 still gives the set's own tools where no set is (what they may do stays the roles').
		assert.deepEqual(left, left.length === 0 ? [] : OWN);
		await store.make(
			{
				workspace: h.workspace,
				kind: SandboxToolsKind.name,
				name: "Sandbox tools",
				input: { disabled: [...SANDBOX_SWITCHES.filter((name) => name !== "start"), "manage"] },
				by,
			},
			context,
		);
		await holds(1);
		assert.deepEqual(await toolsNow(), ["badlogic__gondolin__sandbox__start"]);
	});
});

it("a sandbox is Admin's to delete for an agent, as it is to make", async () => {
	const box = (await store.make(
		{ workspace: h.workspace, kind: Sandbox.name, name: "Box", input: { settings: DEFAULT_SETTINGS }, by },
		context,
	)) as unknown as ThingId;
	const remove = () => script(`return await tools.pi__things__workspace__remove({ thing: ${JSON.stringify(box)} });`);
	// The second as Pi Roam up to 1.12 says it.
	assert.match(String((await remove()).error), /needs Admin of agents|asks admin in/);
	await store.setRole({ workspace: h.workspace, party: agents(), role: "admin", source: by, by }, context);
	assert.deepEqual(await remove(), { removed: true });
});
