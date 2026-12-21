// Names only the plugin's own facets share: how a session's worker reaches a sandbox through the server's relay.

import { method, obj, Server, type Static, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SandboxId } from "./contract.ts";
import { gondolinPlugin } from "./plugin.ts";

/** Where a holder reaches a sandbox: the server's relay socket and the holder's ticket there. */
export const Target = obj({ socket: str(), ticket: str() });

/** Where a holder reaches a sandbox (see `Target`). */
export type Target = Static<typeof Target>;

/**
 * A session's worker's way to a sandbox it works on: for the session's agent with Work on `machine` in `workspace`
 * (the machine rule), `target` answers the server's relay and the agent's ticket.
 */
export const GondolinTargets = gondolinPlugin.remote("targets", {
	version: 1,
	params: { workspace: WorkspaceId, machine: SandboxId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { target: method(undefined, Target) },
});

/**
 * A person's way to hand the server a secret's value before a make or a change of the settings: `stage` keeps it in
 * the server's memory under a one-time handle (gone after 15 minutes, 10 at most per person), which the make's or
 * `configure`'s settings name instead of the value; the server then puts it into Pi's vault. For any signed-in person.
 */
export const SecretDrafts = gondolinPlugin.remote("secret-drafts", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { stage: method(obj({ value: str({ min: 1, max: 65_536 }) }), obj({ handle: str() })) },
});

/** The file namespace of sandbox `sandbox`'s environments (`FileSystem.id`): the same on the server and workers. */
export function filesOf(sandbox: string): string {
	return `badlogic.gondolin:${sandbox}`;
}
