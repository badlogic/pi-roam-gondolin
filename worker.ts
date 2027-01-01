// The plugin on a session's worker: the sandbox kind, the agents' tools over sandboxes (`agent-tools.ts`), given through
// the sandbox tools in effect, and the kind's `MachineEnvs` entry, for the agents' tools in a sandbox.
// Each environment, program and request asks the server for the sandbox's target first (`GondolinTargets`, admitted
// while the session's agent has Work there), then runs on the worker's own connection through the server's relay,
// which the entry's object owns and closes at its end. The worker never touches Gondolin: the VMs are the server's.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import {
	Connection,
	chord,
	connectionFetch,
	openProcess,
	RemoteExecutionEnv,
	remoteUploadsDir,
} from "@earendil-works/pi-roam/v1/worker";
import { MachineEnvs } from "@earendil-works/pi-roam/v1/worker/environments";
import { switchedTools, switchesTools, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { SANDBOXES, sandboxTools } from "./agent-tools.ts";
import { SandboxConnections } from "./connections.ts";
import { SANDBOX_SWITCHES, Sandbox, type SandboxId, SandboxToolsKind } from "./contract.ts";
import { GondolinTargets } from "./own.ts";
import { gondolinPlugin } from "./plugin.ts";

/**
 * The set's own make, config and switch. Pi Roam up to 1.12 lists them in the set's own namespace, by `description`;
 * later ones in `namespace`, the sandbox tools' (no line more in every request), and take `makes` too. Each reads its
 * own fields; the later one's types refuse them together, hence the cast.
 */
const SANDBOX_SET = {
	description: "Sandbox tools: which of the tools over sandboxes the agents at and below their place get.",
	namespace: SANDBOXES,
	makes: "a sandbox",
	names: SANDBOX_SWITCHES,
	seed: "Sandbox tools",
} as unknown as Parameters<typeof switchesTools>[2];

export default defineFacet((host, self) => {
	thingHarness(self, Sandbox);
	// The tools as a list: Pi Roam up to 1.12 takes no function making them of the session's objects.
	switchedTools(self, SandboxToolsKind, sandboxTools(), SANDBOXES);
	switchesTools(self, SandboxToolsKind, SANDBOX_SET);
	contribute(host, gondolinPlugin.id("envs"), (part) => {
		const connections = part.open(
			async () =>
				new SandboxConnections({
					lookup: (sandbox, workspace, context) =>
						chord(
							async (ctx) => (await ctx.get(GondolinTargets, { workspace, machine: sandbox })).target(ctx),
							context,
						),
					Connection,
					RemoteExecutionEnv,
					openProcess,
					connectionFetch,
				}),
			(opened) => opened.close(),
		);
		part.contribute(MachineEnvs, [
			{
				kind: Sandbox.name,
				// The machine part asks a kind's entry only for machines of its kind.
				env: (machine, workspace, location, context) =>
					connections.value.env(machine as SandboxId, workspace, location, context),
				process: (machine, workspace, location, options, context) =>
					connections.value.process(machine as SandboxId, workspace, location, options, context),
				fetch: (machine, workspace, input, init, context) =>
					connections.value.fetch(machine as SandboxId, workspace, input, init, context),
				uploads: async (machine, workspace, context) =>
					remoteUploadsDir(await connections.value.info(machine as SandboxId, workspace, context)),
			},
		]);
	});
});
