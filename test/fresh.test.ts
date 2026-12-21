// A sandbox made with the default settings, started through the machine's keeper as the server reaches it (what a
// Settings face's terminals list or a session does first), then a command in it.
import assert from "node:assert/strict";
import { accessSync, constants } from "node:fs";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { owner as machineOwner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { DEFAULT_SETTINGS, Sandbox } from "../contract.ts";
import { mirrored } from "./mirror.ts";

function runsVms(): boolean {
	if (process.env.GONDOLIN_TESTS === "0" || process.platform !== "linux") return false;
	try {
		accessSync("/dev/kvm", constants.R_OK | constants.W_OK);
		return true;
	} catch {
		return false;
	}
}

let t: TestServer;
let mirror: Awaited<ReturnType<typeof mirrored>>;
let pi: WorkspaceId;
before(async () => {
	mirror = await mirrored(fileURLToPath(new URL("../", import.meta.url)));
	t = await testServer({ plugins: [mirror.dir] }, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
});
after(async () => {
	try {
		await t?.close(context);
	} finally {
		await mirror?.remove();
	}
});

it("starts a sandbox made with the default settings", { skip: runsVms() ? false : "no /dev/kvm" }, async () => {
	const owner = await machineOwner(t, context);
	const sandbox = await (await t.client(owner, context)).root(async (ctx) => {
		const workspace = withTicks(await ctx.get(Workspace, { workspace: pi }), "make")!;
		const input = { settings: { ...DEFAULT_SETTINGS, secrets: [] } };
		return (await workspace.makeThing({ kind: Sandbox.name, name: "Fresh", input }, ctx)).thing;
	}, context);
	const output = await t.host.root(async (ctx) => {
		const keep = await t.host.registry(MachineConnections, ctx);
		const host = await reachMachine(await ctx.get(Things, {}), keep.value, pi, sandbox, ctx);
		assert.ok(host !== undefined);
		const seen: string[] = [];
		const ran = await host.env.exec(
			["sh", "-c", "uname -m"],
			{ cwd: "/root", onOutput: (s) => void seen.push(s) },
			ctx,
		);
		assert.ok(ran.ok, JSON.stringify(ran));
		return seen.join("").trim();
	}, context);
	assert.match(output, /x86_64|aarch64/);
});

it(
	"starts, tries and stops a fresh sandbox through its Settings' methods",
	{ skip: runsVms() ? false : "no /dev/kvm" },
	async () => {
		const owner = await machineOwner(t, context);
		await (await t.client(owner, context)).root(async (ctx) => {
			const workspace = withTicks(await ctx.get(Workspace, { workspace: pi }), "make")!;
			const input = { settings: { ...DEFAULT_SETTINGS, secrets: [] } };
			const { thing } = await workspace.makeThing({ kind: Sandbox.name, name: "Tried", input }, ctx);
			const edit = withTicks(await ctx.get(Sandbox.contract, { workspace: pi, thing }), "edit")!;
			await edit.start(ctx);
			await until(edit.vm, (vm) => vm.phase === "running", within("running", ctx));
			const tried = await edit.tryIt(ctx);
			assert.equal(tried.exitCode, 0);
			assert.match(tried.output, /Linux/);
			assert.match(tried.output, /git version/);
			await edit.stop(ctx);
			await until(edit.vm, (vm) => vm.phase === "stopped" && vm.problem === null, within("stopped", ctx));
		}, context);
	},
);
