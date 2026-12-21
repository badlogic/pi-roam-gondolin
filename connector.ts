// The sandbox's connector on the server (`MachineHosts`, target §7), for a sandbox's first reach and each drop. Its
// byte stream goes through the server's relay like a worker's, so every channel opens in one place (`runtime.ts`).
// The relay's ticket is asked anew at each start: a relay that restarted gives another. The connect waits for the
// daemon's `hello`, which starts the VM: a sandbox that can't start makes it unavailable. Its HTTP requests go through
// `pi-env http` in the guest (`connectionFetch`), so they reach the guest's own servers and obey its network policy.
// The keeper closes what a connect opened.

import { BACKGROUND_CONTEXT, type Context, type FolderPath, type Reference } from "@earendil-works/pi-roam/v1";
import {
	Connection,
	connectionFetch,
	placedFolder,
	RemoteExecutionEnv,
	remoteUploadsDir,
} from "@earendil-works/pi-roam/v1/server";
import {
	keptTerminals,
	type MachineConnection,
	type MachineConnector,
} from "@earendil-works/pi-roam/v1/server/environments";
import { Sandbox, type SandboxId } from "./contract.ts";
import { filesOf } from "./own.ts";
import { relayed } from "./relayed.ts";
import type { GondolinRuntime } from "./runtime.ts";

/** The sandbox kind's connector, its channels opened through `runtime`. */
export function sandboxConnector(runtime: Reference<typeof GondolinRuntime>): MachineConnector {
	return {
		kind: Sandbox.name,
		// The keeper calls a kind's connector only for things of its kind.
		connect: (machine, context) => connectSandbox(runtime, machine as SandboxId, context),
	};
}

/** Where a sandbox's host starts: the whole guest (Files places every path itself). */
const ROOT = "/";

/** Sandbox `sandbox`'s connection: its host, ready to use, and its end. */
async function connectSandbox(
	runtime: Reference<typeof GondolinRuntime>,
	sandbox: SandboxId,
	context: Context,
): Promise<MachineConnection> {
	const holder = { kind: "server" } as const;
	const connection = new Connection({
		// A later start (after a drop, an idle stop) opens its channel long after this call: under no caller's context.
		transport: async (token, events) =>
			relayed(await runtime.target({ sandbox, holder }, BACKGROUND_CONTEXT), token, events),
	});
	const env = new RemoteExecutionEnv({ connection, id: filesOf(sandbox), cwd: ROOT });
	let home: FolderPath;
	let uploads: string;
	try {
		const info = await connection.info(context.abortSignal);
		uploads = remoteUploadsDir(info);
		const placed = await placedFolder(env, info.home, context);
		if (!placed.ok) throw placed.error;
		home = placed.value;
	} catch (error) {
		void connection.close();
		throw error;
	}
	const http = connectionFetch(connection);
	return {
		host: {
			env,
			hidden: [],
			platform: "posix",
			home,
			uploads,
			terminals: keptTerminals(connection),
			fetch: http.fetch,
		},
		close: () => {
			http.close();
			void connection.close();
		},
	};
}
