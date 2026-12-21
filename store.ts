// The sandboxes' data on the server: each sandbox's settings (kept) and its VM's state as the server last saw it (in
// memory: a server that starts has every VM stopped). Keyed by the sandbox's id.

import { type FacetHost, keyed, method, obj, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { DEFAULT_SETTINGS, SandboxId, SandboxSettings, VmState } from "./contract.ts";
import { gondolinPlugin } from "./plugin.ts";

/** Each sandbox's settings; absent until made (`at` answers the defaults). */
const Settings = gondolinPlugin.document("settings", {
	schema: SandboxSettings,
	version: 1,
	keyed: true,
	persist: true,
	initial: () => structuredClone(DEFAULT_SETTINGS),
	checkpointWhen: () => true,
});

/** A VM before its first start. */
const STOPPED: VmState = { phase: "stopped", since: 0, problem: null };

/** Each sandbox's VM state, in memory. */
const Vms = gondolinPlugin.document("vms", {
	schema: VmState,
	version: 1,
	keyed: true,
	initial: () => structuredClone(STOPPED),
});

/** The sandboxes' data and its writes. */
export const GondolinStore = gondolinPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Sandbox `key`'s settings: `get` answers `undefined` until it is made, `at` the defaults. */
		settings: keyed(SandboxSettings),
		/** Sandbox `key`'s VM state. */
		vms: keyed(VmState),
		/** Writes sandbox `sandbox`'s settings. */
		set: method(obj({ sandbox: SandboxId, settings: SandboxSettings })),
		/** Records sandbox `sandbox`'s VM state. */
		report: method(obj({ sandbox: SandboxId, state: VmState })),
		/** Removes sandbox `sandbox`'s data. Safe to repeat. */
		clear: method(obj({ sandbox: SandboxId })),
	},
});

/** Serves `GondolinStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(GondolinStore, (_params, self) => {
		const settings = self.document(Settings);
		const vms = self.document(Vms);
		return {
			settings,
			vms,
			set: async ({ sandbox, settings: next }, ctx) => {
				await settings.change(sandbox, (draft) => Object.assign(draft, structuredClone(next)), ctx);
				return null;
			},
			report: async ({ sandbox, state }, ctx) => {
				await vms.change(sandbox, (draft) => Object.assign(draft, state), ctx);
				return null;
			},
			clear: async ({ sandbox }, ctx) => {
				await settings.retire(sandbox, ctx);
				await vms.retire(sandbox, ctx);
				return null;
			},
		};
	});
}
