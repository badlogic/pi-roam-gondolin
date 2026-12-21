// The sandboxes' data on the server: each sandbox's settings and its secrets' tokens in Pi's vault (kept), and its VM's state as the server last saw it (in
// memory: a server that starts has every VM stopped). Keyed by the sandbox's id.

import { arr, type FacetHost, keyed, method, obj, type PiRoamPrincipal, str } from "@earendil-works/pi-roam/v1";
import { DEFAULT_SETTINGS, SandboxId, SandboxSettings, SecretName, VmState } from "./contract.ts";
import { gondolinPlugin } from "./plugin.ts";

/**
 * A sandbox's settings as version 1 kept them (0.1.0's first commit): an image of the person's choice, no secrets.
 * Version 2 drops the image (the plugin's own now) and adds the secrets (none), keeping the rest.
 */
export function settingsFromV1(old: unknown): SandboxSettings {
	const v1 = old as Omit<SandboxSettings, "secrets"> & { readonly image?: string };
	return {
		mounts: v1.mounts,
		secrets: [],
		allowedHosts: v1.allowedHosts,
		memory: v1.memory,
		cpus: v1.cpus,
		disk: v1.disk,
		idleMinutes: v1.idleMinutes,
	};
}

/** Each sandbox's settings; absent until made (`at` answers the defaults). */
const Settings = gondolinPlugin.document("settings", {
	schema: SandboxSettings,
	version: 2,
	migrate: (old) => settingsFromV1(old),
	keyed: true,
	persist: true,
	initial: () => structuredClone(DEFAULT_SETTINGS),
	checkpointWhen: () => true,
});

/** A sandbox's secrets' tokens in Pi's vault (`Secrets`), by the secret's name: never a value. */
export const SecretTokens = obj({ tokens: arr(obj({ name: SecretName, token: str() }), { max: 32 }) });

/** Each sandbox's secrets' tokens, kept. */
const Tokens = gondolinPlugin.document("tokens", {
	schema: SecretTokens,
	version: 1,
	keyed: true,
	persist: true,
	initial: () => ({ tokens: [] }),
	checkpointWhen: () => true,
});

/** A VM before its first start. */
const STOPPED: VmState = { phase: "stopped", since: 0, problem: null };

/** Each sandbox's VM state, in memory. */
const Vms = gondolinPlugin.document("vms", {
	schema: VmState,
	// Version 2 adds the phase `preparing`: every value version 1 held is one of version 2.
	version: 2,
	migrate: (old) => old as VmState,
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
		/** Sandbox `key`'s secrets' tokens. */
		tokens: keyed(SecretTokens),
		/** Writes sandbox `sandbox`'s settings and its secrets' tokens, in one commit. */
		setAll: method(obj({ sandbox: SandboxId, settings: SandboxSettings, tokens: SecretTokens })),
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
		const tokens = self.document(Tokens);
		return {
			settings,
			vms,
			tokens,
			setAll: async ({ sandbox, settings: next, tokens: kept }, ctx) => {
				await settings.change(sandbox, (draft) => Object.assign(draft, structuredClone(next)), ctx);
				await tokens.change(sandbox, (draft) => Object.assign(draft, structuredClone(kept)), ctx);
				return null;
			},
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
				await tokens.retire(sandbox, ctx);
				return null;
			},
		};
	});
}
