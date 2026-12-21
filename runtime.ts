// The server's sandboxes (`GondolinRuntime`): the VMs (`Sandboxes`) and the relay every channel into them opens
// through, the server's own (its connector) and each worker's. A channel opens only while its holder may still use
// the sandbox: an agent's Work is followed live, and the moment it goes its channels close, those still opening
// included, and its next ones are refused. A VM starts with the sandbox's settings as kept when it starts, its folders
// checked again then (a folder removed since makes the start fail with the person's words).

import { randomBytes } from "node:crypto";
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { pluginFile } from "@earendil-works/chord/plugins";
import * as gondolin from "@earendil-works/gondolin";
import {
	bool,
	type Context,
	type Ctx,
	type FacetHost,
	invalid,
	isChordError,
	lit,
	type MessageData,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	type Problem,
	type Reference,
	SessionId,
	str,
	union,
	until,
	untilAborted,
	WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { givesTo, piEnvDaemons, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { machineAvailable } from "@earendil-works/pi-roam/v1/server/environments";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { backendOf, THIS_HOST } from "./backend.ts";
import { Sandbox, SandboxId, SettingsChange, TRY_IT, TryItResult } from "./contract.ts";
import { findDaemon, type GuestArch, stagedDaemon } from "./daemon.ts";
import { guestArchOf, IMAGE_BASE_URL, IMAGE_RELEASES, SandboxImage } from "./image.ts";
import { messages } from "./messages.ts";
import { Target } from "./own.ts";
import { gondolinPlugin } from "./plugin.ts";
import { type OpenChannel, Relay, type Ticketed } from "./relay.ts";
import { Sandboxes, type StartSpec } from "./sandboxes.ts";
import { checkedMounts, normalSettings } from "./settings.ts";
import { GondolinStore, settingsOf } from "./store.ts";

/** Who holds a sandbox's target: the server itself (its connector), or a session's agent working in a workspace. */
const Holder = union([
	obj({ kind: lit("server") }),
	obj({ kind: lit("agent"), workspace: WorkspaceId, session: SessionId }),
]);

/** The server's sandboxes: a holder's target, and stopping, resetting and forgetting a sandbox. */
export const GondolinRuntime = gondolinPlugin.local("runtime", {
	version: 1,
	params: {},
	members: {
		/** Sandbox `sandbox`'s target for `holder`. */
		target: method(obj({ sandbox: SandboxId, holder: Holder }), Target),
		/**
		 * Sandbox settings checked beyond their schema (`settings.ts`), against This device's folders now: answered
		 * normal; refused with the person's words.
		 */
		check: method(obj({ settings: SettingsChange }), SettingsChange),
		/** Keeps secret value `value` for person `person` under a new one-time handle (see `SecretDrafts`). */
		stage: method(obj({ person: str(), value: str({ min: 1, max: 65_536 }) }), obj({ handle: str() })),
		/** Takes person `person`'s staged value `handle` (once): `null` when it is gone or another's. */
		take: method(obj({ person: str(), handle: str() }), union([str(), nul()])),
		/** Gets the image ready in the background (a new sandbox's first start then needn't wait for it). */
		prepare: method(),
		/** Starts sandbox `sandbox`'s VM unless it runs; answers once it runs (refused, in words, when it can't). */
		start: method(obj({ sandbox: SandboxId })),
		/** Runs Try it's command (`TRY_IT`) in sandbox `sandbox`'s VM, started first when it isn't running. */
		tryIt: method(obj({ sandbox: SandboxId }), TryItResult),
		/** Stops sandbox `sandbox`'s VM (its next use starts it again). */
		stop: method(obj({ sandbox: SandboxId })),
		/** Stops sandbox `sandbox`'s VM and removes its system disk. */
		reset: method(obj({ sandbox: SandboxId })),
		/** Forgets sandbox `sandbox` (it is gone): its tickets revoked, its VM stopped, its folder removed. */
		forget: method(obj({ sandbox: SandboxId })),
	},
});

/** Whether session `session`'s agents may work on sandbox `machine` in `workspace` now, live. */
const SandboxHolder = gondolinPlugin.local("holder", {
	version: 1,
	params: { workspace: WorkspaceId, machine: SandboxId, session: SessionId },
	members: { works: bool() },
});

/** Whether `answers` (a caller's, by thing) make `machine` a sandbox `caller` may work on. */
export function works(
	answers: ReturnType<typeof givesTo>["value"],
	machine: string,
	caller: Parameters<typeof machineAvailable>[0],
): boolean {
	// `machine` may be a caller's text: an inherited property of the answers object is no answer.
	const answer = Object.hasOwn(answers, machine) ? answers[machine] : undefined;
	return answer?.kind === Sandbox.name && machineAvailable(caller, answer);
}

/** A ticket's holder: what the relay keeps for it, and an agent's live Work. */
type Ticket = Ticketed & { readonly work: Reference<typeof SandboxHolder> | undefined };

/** Serves `GondolinRuntime` and `SandboxHolder` on `host`. */
export function serveRuntime(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SandboxHolder, ({ workspace, machine, session }, self) => {
		const caller = { kind: "agent", session } as const;
		const answers = givesTo(self, workspace, caller);
		return { works: self.derive([answers], ([now]) => works(now, machine, caller)) };
	});
	host.serve(GondolinRuntime, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const store = self.get(GondolinStore, {});
		// The object's own context while it is live: what VM states are written and agents' Work is followed under.
		const live = Promise.withResolvers<Ctx<PiRoamPrincipal>>();
		const tickets = new Map<string, Ticket>();
		// Each agent ticket's follow of its Work, ended when the ticket goes.
		const stops = new Map<string, AbortController>();
		const root = () => join(runtime.value.dataDir, gondolinPlugin.name);
		const report = (sandbox: string, state: Parameters<typeof store.report>[0]["state"]) => {
			void live.promise.then((ctx) => store.report({ sandbox: sandbox as SandboxId, state }, ctx)).catch(() => {});
		};
		const vault = self.get(Secrets, {});
		const spec = async (sandbox: SandboxId): Promise<StartSpec> => {
			const ctx = await live.promise;
			// The defaults while no setting differs from them (a document holds no value then).
			const settings = await settingsOf(store, sandbox, ctx);
			const mounts = await checkedMounts(settings, await hidden());
			// The values, for this start only: read from the vault, handed to Gondolin's policy, never kept here.
			const kept = (await store.tokens.get(sandbox, ctx))?.tokens ?? [];
			const secrets: Record<string, string> = {};
			for (const { name, token } of kept) {
				secrets[name] = await withSecret(
					vault,
					{ thing: sandbox, token },
					(bytes) => new TextDecoder().decode(bytes),
					ctx,
				);
			}
			return { settings, mounts, secrets, label: `pi-roam sandbox ${sandbox}` };
		};
		const image = new SandboxImage({
			builder: gondolin,
			work: join(root(), "work"),
			platform: process.platform,
			arch: guestArchOf(process.arch),
			baseUrl: IMAGE_BASE_URL,
			releases: IMAGE_RELEASES,
		});
		// Staged secret values, by handle: in memory, for 15 minutes, 10 per person.
		const staged = new Map<string, { readonly person: string; readonly value: string; readonly at: number }>();
		const sweep = () => {
			const now = Date.now();
			for (const [handle, entry] of staged) if (now - entry.at > STAGED_MS) staged.delete(handle);
		};
		// Pi's own folders on This device (its data and state), placed: no sandbox links in one or what holds one.
		const hidden = () => {
			const { dataDir, stateDir } = runtime.value;
			return Promise.all([dataDir, stateDir].map((folder) => realpath(folder).catch(() => folder)));
		};
		const sandboxes = self.open(
			async () =>
				new Sandboxes({
					gondolin,
					root: root(),
					backend: () => backendOf(THIS_HOST),
					image,
					daemonFolder: () =>
						stagedDaemon(
							findDaemon(
								{
									pi: (arch) => piEnvDaemons().for({ platform: "linux", arch }),
									pluginFolder: pluginFolder(),
								},
								guestArch(),
							),
							join(root(), "daemon"),
						),
					onState: report,
					problemOf,
				}),
			(opened) => opened.close(),
		);
		const open: OpenChannel<Ticket> = async (ticket, token, events, signal) => {
			if (ticket.work !== undefined && !ticket.work.works.value) throw new Error("not an agent working here");
			const sandbox = ticket.sandbox as SandboxId;
			return sandboxes.value.open(sandbox, () => spec(sandbox), token, events, signal);
		};
		const relay = self.open(
			() => Relay.start(runtime.value.dataDir, open),
			(opened) => opened.end(),
		);
		/** Follows agent ticket `ticket`'s Work: its channels close each time it goes. */
		const follow = async (ticket: Ticket, work: Reference<typeof SandboxHolder>, context: Context) => {
			try {
				for (;;) {
					await until(work.works, (now) => !now, context);
					relay.value.close(ticket.key);
					await until(work.works, (now) => now, context);
				}
			} catch {
				// The ticket was revoked, or the object ended.
			}
		};
		// The context lives while this call runs: held until the object ends.
		self.onLive(async (ctx) => {
			live.resolve(ctx);
			await untilAborted(ctx);
		});
		const forgetTickets = (sandbox: string) => {
			relay.value.revokeSandbox(sandbox);
			for (const [key, ticket] of [...tickets]) {
				if (ticket.sandbox !== sandbox) continue;
				tickets.delete(key);
				stops.get(key)?.abort();
				stops.delete(key);
				ticket.work?.release();
			}
		};
		return {
			target: async ({ sandbox, holder }) => {
				const key =
					holder.kind === "server" ? `${sandbox} server` : `${sandbox} ${holder.workspace} ${holder.session}`;
				let ticket = tickets.get(key);
				if (ticket === undefined) {
					const own = await live.promise;
					// Held for the ticket's life, under the object's own context (released when it is revoked).
					const work =
						holder.kind === "server"
							? undefined
							: await own.get(SandboxHolder, {
									workspace: holder.workspace,
									machine: sandbox,
									session: holder.session,
								});
					ticket = tickets.get(key) ?? { key, sandbox, work };
					if (!tickets.has(key)) {
						tickets.set(key, ticket);
						if (work !== undefined) {
							const stop = new AbortController();
							stops.set(key, stop);
							void follow(ticket, work, withAbortSignal(stop.signal, own));
						}
					} else work?.release();
				}
				return relay.value.issue(ticket);
			},
			check: async ({ settings }) => {
				const normal = normalSettings(settings);
				await checkedMounts(normal, await hidden());
				return normal;
			},
			stage: async ({ person, value }) => {
				sweep();
				const mine = [...staged.entries()].filter(([, entry]) => entry.person === person);
				// The oldest goes first past 10: a person's form only ever needs a few at once.
				for (const [handle] of mine.slice(0, Math.max(0, mine.length - 9))) staged.delete(handle);
				const handle = randomBytes(24).toString("hex");
				staged.set(handle, { person, value, at: Date.now() });
				return { handle };
			},
			take: async ({ person, handle }) => {
				sweep();
				const entry = staged.get(handle);
				if (entry === undefined || entry.person !== person) return null;
				staged.delete(handle);
				return entry.value;
			},
			prepare: async () => {
				void image.ensure().catch(() => {});
				return null;
			},
			start: async ({ sandbox }) => {
				try {
					await sandboxes.value.start(sandbox, () => spec(sandbox));
				} catch (error) {
					throw refusal(error);
				}
				return null;
			},
			tryIt: async ({ sandbox }) => {
				try {
					return { command: TRY_IT, ...(await sandboxes.value.run(sandbox, () => spec(sandbox), TRY_IT)) };
				} catch (error) {
					throw refusal(error);
				}
			},
			stop: async ({ sandbox }) => {
				await sandboxes.value.stop(sandbox);
				return null;
			},
			reset: async ({ sandbox }) => {
				await sandboxes.value.reset(sandbox);
				return null;
			},
			forget: async ({ sandbox }) => {
				forgetTickets(sandbox);
				await sandboxes.value.forget(sandbox);
				return null;
			},
		};
	});
}

/** How long a staged secret value waits for its make or change, ms. */
const STAGED_MS = 15 * 60_000;

/** The guest's architecture: the host's (a VM runs guests of its own architecture). */
function guestArch(): GuestArch {
	if (process.arch === "x64" || process.arch === "arm64") return process.arch;
	throw new Error(`gondolin: sandboxes don't run on ${process.arch}`);
}

/** The plugin's own folder, where its `node_modules` is. */
function pluginFolder(): string | undefined {
	try {
		return join(pluginFile("plugin.json"), "..");
	} catch {
		return undefined;
	}
}

/** `error` as a refusal its caller reads in words (`problemOf`'s), its own words as the details. */
function refusal(error: unknown): Error {
	if (isChordError(error)) return error;
	const problem = problemOf(error);
	return invalid("args", problem.details, { message: problem.message });
}

/** The problem `error` is, for a sandbox's VM state: its own message where it has one, its words as the details. */
export function problemOf(error: unknown): Problem {
	const text = error instanceof Error ? error.message : String(error);
	const own = isChordError(error)
		? (error.details as { readonly message?: MessageData } | undefined)?.message
		: undefined;
	return { message: own ?? messageOf(text), details: text.trim() };
}

/** The plain words for a failure whose own words are `text`. */
function messageOf(text: string): MessageData {
	if (/dev\/kvm|kvm group/i.test(text)) return messages.message("noKvm");
	if (/brew install qemu|qemu-system|QEMU binary/i.test(text)) return messages.message("noQemu");
	if (/Hypervisor|entitlement|krun runner/i.test(text)) return messages.message("noBackend");
	if (/statically linked pi-env/.test(text)) return messages.message("noDaemon");
	if (/needs lz4, cpio and mke2fs/.test(text)) return messages.message("noBuildTools");
	if (/isn't published yet/.test(text)) return messages.message("noRelease");
	if (/answered \d+|SHA-256|pinned|fetch failed|ENOTFOUND|ECONNREFUSED/.test(text))
		return messages.message("noDownload");
	if (/image's build failed/.test(text)) return messages.message("buildFailed");
	if (/vault|secret/i.test(text)) return messages.message("secretUnreadable");
	return messages.message("startFailed");
}
