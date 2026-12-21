// The plugin on the server: the sandbox kind over its store, the runtime (the VMs and the relay into them), the
// workers' targets, and the sandboxes' connector.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { MachineHosts } from "@earendil-works/pi-roam/v1/server/environments";
import { sandboxConnector } from "./connector.ts";
import { serveDrafts } from "./drafts.ts";
import { gondolinPlugin } from "./plugin.ts";
import { GondolinRuntime, serveRuntime } from "./runtime.ts";
import { serveSandbox } from "./sandbox.ts";
import { serveStore } from "./store.ts";
import { serveTargets } from "./targets.ts";

export default defineFacet((host) => {
	serveStore(host);
	serveRuntime(host);
	serveSandbox(host);
	serveTargets(host);
	serveDrafts(host);
	// Held for the host's life: the runtime (its VMs, its relay) lives as long as the connector.
	contribute(host, gondolinPlugin.id("connector"), (self) => {
		self.contribute(MachineHosts, sandboxConnector(self.get(GondolinRuntime, {})));
	});
});
