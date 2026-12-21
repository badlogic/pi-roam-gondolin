// The sandbox kind on the server (`thingServer`): its object over the store, and its hooks. A make and a change of
// the settings are an owner's (the folders it links in are This device's): checked here, with the settings checked
// beyond their schema (`settings.ts`). A change that runs another VM stops the running one, and the machine's kept
// connection starts over; the next use starts the VM with the new settings.

import { type Ctx, type FacetHost, forbidden, type PersonId, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { callerKey, OwnerAccess, thingServer } from "@earendil-works/pi-roam/v1/server";
import { machineGone, machineStatus, reconnectMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { Sandbox } from "./contract.ts";
import { messages } from "./messages.ts";
import { GondolinRuntime } from "./runtime.ts";
import { sameVm } from "./settings.ts";
import { GondolinStore } from "./store.ts";

/** Serves the sandbox kind on `host`. */
export function serveSandbox(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, Sandbox, {
		// Device policy may restrict making machines (`make`, by the kind's entry or the machines' interface).
		policy: { restrict: {} },
		implement: ({ thing, caller, self }) => {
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
					await ownerOnly(caller, ctx);
					const next = await runtime.check({ settings: wanted }, ctx);
					const before = await store.settings.get(thing, ctx);
					await store.set({ sandbox: thing, settings: next }, ctx);
					if (before === undefined || !sameVm(before, next)) {
						await runtime.stop({ sandbox: thing }, ctx);
						await reconnectMachine(thing, ctx);
					}
					return null;
				},
				stop: async (ctx) => {
					await runtime.stop({ sandbox: thing }, ctx);
					return null;
				},
				reset: async (ctx) => {
					await ownerOnly(caller, ctx);
					await runtime.reset({ sandbox: thing }, ctx);
					await reconnectMachine(thing, ctx);
					return null;
				},
			};
		},
		making: async ({ thing, input, by }, ctx) => {
			await ownerOnly(by, ctx);
			const settings = await (await ctx.get(GondolinRuntime, {})).check({ settings: input.settings }, ctx);
			await (await ctx.get(GondolinStore, {})).set({ sandbox: thing, settings }, ctx);
		},
		deleted: async (thing, ctx) => {
			await machineGone(thing, ctx);
			await (await ctx.get(GondolinRuntime, {})).forget({ sandbox: thing }, ctx);
			await (await ctx.get(GondolinStore, {})).clear({ sandbox: thing }, ctx);
		},
	});
}

/**
 * Refuses `by` unless it is an owner or server code (the server, a plugin, a thing's keeper): the folders a sandbox
 * links in are This device's. An agent is refused.
 */
async function ownerOnly(
	by: { readonly kind: string; readonly person?: PersonId },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	if (by.kind !== "person" && by.kind !== "agent") return;
	if (by.kind === "person" && by.person !== undefined) {
		const access = await ctx.get(OwnerAccess, {
			callerKey: callerKey({ kind: "person", person: by.person, name: "" }),
		});
		if (access.owner.value) return;
	}
	throw forbidden("gondolin: only an owner may set up a sandbox", { message: messages.message("ownerOnly") });
}
