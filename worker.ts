// The plugin on a session's worker: the sandbox kind, its agent tools (`agent-tools.ts`) and its `MachineEnvs` entry,
// for the agents' tools in a sandbox.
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
import { thingHarness, thingTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { AGENT_TOOLS } from "./agent-tools.ts";
import { SandboxConnections } from "./connections.ts";
import { Sandbox, type SandboxId } from "./contract.ts";
import { GondolinTargets } from "./own.ts";
import { gondolinPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	thingHarness(self, Sandbox);
	thingTools(self, Sandbox, AGENT_TOOLS);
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
