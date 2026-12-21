// The sandbox kind on the server (`thingServer`): its object over the store, and its hooks. A make, a change of the
// settings and a reset need Use of This device at the place (the machine rule: its folders are This device's, and the
// VM runs there), checked here, with the settings checked beyond their schema (`settings.ts`). A secret's value comes
// staged (`SecretDrafts`) and goes into Pi's vault; the store keeps only its token. A change that runs another VM (a
// setting of the VM's, a new secret value) stops the running one, and the machine's kept connection starts over; the
// next use starts the VM with the new settings.

import {
	type Caller,
	type Ctx,
	type FacetHost,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	machineAnswer,
	machineAvailable,
	machineGone,
	machineStatus,
	reconnectMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { Sandbox, type SandboxId, type SettingsChange } from "./contract.ts";
import { messages } from "./messages.ts";
import { GondolinRuntime } from "./runtime.ts";
import { keptSettings, sameVm } from "./settings.ts";
import { GondolinStore, settingsOf } from "./store.ts";

/** Serves the sandbox kind on `host`. */
export function serveSandbox(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, Sandbox, {
		// Device policy may restrict making machines (`make`, by the kind's entry or the machines' interface).
		policy: { restrict: {} },
		implement: ({ thing, workspace, caller, self }) => {
			const store = self.get(GondolinStore, {});
			const runtime = self.get(GondolinRuntime, {});
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const settings = store.settings.at(thing);
			const vm = store.vms.at(thing);
			return {
				status: machineStatus(self, thing),
				settings: () => self.derive([settings], ([value]) => value),
				vm: () => self.derive([vm], ([value]) => value),
				configure: async ({ settings: wanted }, ctx) => {
					await usesThisDevice(caller, workspace, ctx);
					const before = await settingsOf(store, thing, ctx);
					const { changed } = await keep(thing, wanted, caller, ctx);
					const after = await settingsOf(store, thing, ctx);
					if (changed || !sameVm(before, after)) {
						await runtime.stop({ sandbox: thing }, ctx);
						await reconnectMachine(thing, ctx);
					}
					return null;
				},
				start: async (ctx) => {
					await runtime.start({ sandbox: thing }, ctx);
					return null;
				},
				restart: async (ctx) => {
					await runtime.stop({ sandbox: thing }, ctx);
					await reconnectMachine(thing, ctx);
					await runtime.start({ sandbox: thing }, ctx);
					return null;
				},
				stop: async (ctx) => {
					await runtime.stop({ sandbox: thing }, ctx);
					return null;
				},
				tryIt: (ctx) => runtime.tryIt({ sandbox: thing }, ctx),
				reset: async (ctx) => {
					await usesThisDevice(caller, workspace, ctx);
					await runtime.reset({ sandbox: thing }, ctx);
					await reconnectMachine(thing, ctx);
					return null;
				},
			};
		},
		making: async ({ thing, workspace, input, by }, ctx) => {
			const caller = callerOf(by);
			await usesThisDevice(caller, workspace, ctx);
			await keep(thing, input.settings, caller, ctx);
			// The image, fetched or built once, is ready by the first use more often than not.
			await (await ctx.get(GondolinRuntime, {})).prepare(ctx);
		},
		deleted: async (thing, ctx) => {
			await machineGone(thing, ctx);
			await (await ctx.get(GondolinRuntime, {})).forget({ sandbox: thing }, ctx);
			const store = await ctx.get(GondolinStore, {});
			const vault = await ctx.get(Secrets, {});
			for (const { token } of (await store.tokens.get(thing, ctx))?.tokens ?? []) {
				await vault.remove({ thing, token }, ctx).catch(() => {});
			}
			await store.clear({ sandbox: thing }, ctx);
		},
	});
}

/**
 * Keeps change `wanted` for sandbox `thing`: checked, its new secret values (staged by `caller`) put into the vault and
 * the replaced or dropped ones removed, then the settings and tokens written. `changed`: a secret's value changed.
 */
async function keep(
	thing: SandboxId,
	wanted: SettingsChange,
	caller: Caller,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ readonly changed: boolean }> {
	const runtime = await ctx.get(GondolinRuntime, {});
	const store = await ctx.get(GondolinStore, {});
	const vault = await ctx.get(Secrets, {});
	const change = await runtime.check({ settings: wanted }, ctx);
	const before = new Map(((await store.tokens.get(thing, ctx))?.tokens ?? []).map(({ name, token }) => [name, token]));
	const tokens: { name: string; token: string }[] = [];
	const made: string[] = [];
	let changed = false;
	try {
		for (const secret of change.secrets) {
			if (secret.value.kind === "kept") {
				const token = before.get(secret.name);
				if (token === undefined) {
					throw invalid("args", `gondolin: ${secret.name} has no value`, {
						message: messages.message("secretNoValue", secret.name),
					});
				}
				tokens.push({ name: secret.name, token });
				continue;
			}
			// A secret's value comes from a person only: agents keep or drop the ones there.
			if (caller.kind !== "person") {
				throw invalid("args", `gondolin: only a person hands Pi ${secret.name}'s value`, {
					message: messages.message("personOnly"),
				});
			}
			const value = await runtime.take({ person: caller.person, handle: secret.value.handle }, ctx);
			if (value === null) {
				throw invalid("args", `gondolin: ${secret.name}'s value is no longer staged`, {
					message: messages.message("secretStale", secret.name),
				});
			}
			const token = await vault.put({ thing, value: new TextEncoder().encode(value) }, ctx);
			made.push(token);
			tokens.push({ name: secret.name, token });
			changed = true;
		}
	} catch (error) {
		// Nothing of this change stays in the vault.
		for (const token of made) await vault.remove({ thing, token }, ctx).catch(() => {});
		throw error;
	}
	await store.setAll({ sandbox: thing, settings: keptSettings(change), tokens: { tokens } }, ctx);
	const kept = new Set(tokens.map(({ token }) => token));
	for (const [, token] of before) {
		if (kept.has(token)) continue;
		changed = true;
		await vault.remove({ thing, token }, ctx).catch(() => {});
	}
	return { changed };
}

/** A make's maker as the machine rule reads it: a person, an agent, else server code. */
function callerOf(by: { readonly kind: string; readonly person?: unknown; readonly session?: unknown }): Caller {
	if (by.kind === "person") return { kind: "person", person: by.person } as Caller;
	if (by.kind === "agent") return { kind: "agent", session: by.session } as Caller;
	return { kind: "server" };
}

/**
 * Refuses `caller` unless the machine rule lets it use This device in `workspace` (a person needs Use there, a
 * session's agents Work; server code always may): a sandbox links This device's folders and runs there.
 */
async function usesThisDevice(caller: Caller, workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	if (caller.kind === "server") return;
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	const answer =
		device === "" ? undefined : await machineAnswer(await ctx.get(Things, {}), workspace, device, caller, ctx);
	if (machineAvailable(caller, answer)) return;
	if (caller.kind === "agent") {
		throw forbidden("gondolin: agents set up a sandbox only where they may work on This device", {
			message: messages.message("noWork"),
		});
	}
	throw forbidden("gondolin: setting up a sandbox needs Use of This device here", {
		message: messages.message("noUse"),
	});
}
