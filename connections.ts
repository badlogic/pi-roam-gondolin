// A session's worker's sandbox connections (its `MachineEnvs` entry): one pi-env connection per sandbox, through the
// server's relay, for its environments, its programs and the requests sent from it (`pi-env http`,
// `connectionFetch`), kept while the target the server answers stays the same and replaced when it changes (a new
// server life, a ticket issued anew). The relay checks the worker's Work at each start, so a kept connection whose Work
// went fails its next start. Closing latches first: a lookup still waiting when the entry's object ends opens nothing.

import type { Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type {
	Connection,
	ConnectionFetch,
	connectionFetch,
	ExecutionEnv,
	openProcess,
	RemoteExecutionEnv,
	RemoteInfo,
} from "@earendil-works/pi-roam/v1/worker";
import type { MachineProcess, MachineProcessOptions } from "@earendil-works/pi-roam/v1/worker/environments";
import type { HarnessLocation } from "@earendil-works/pi-roam/v1/worker/harness";
import type { SandboxId } from "./contract.ts";
import { filesOf, type Target } from "./own.ts";
import { relayed } from "./relayed.ts";

/** How a sandbox's target is found (the server's `GondolinTargets`), and what connections are made with. */
export type SandboxConnecting = {
	readonly lookup: (sandbox: SandboxId, workspace: WorkspaceId, context: Context) => Promise<Target>;
	readonly Connection: typeof Connection;
	readonly RemoteExecutionEnv: typeof RemoteExecutionEnv;
	readonly openProcess: typeof openProcess;
	readonly connectionFetch: typeof connectionFetch;
};

/** A sandbox's connection on this worker, the target it was made for, and its fetch. */
type Kept = { readonly target: Target; readonly connection: Connection; readonly http: ConnectionFetch };

/** The worker's sandbox connections, one per sandbox, for the entry's object's life. */
export class SandboxConnections {
	readonly #connecting: SandboxConnecting;
	readonly #kept = new Map<SandboxId, Kept>();
	#closed = false;

	constructor(connecting: SandboxConnecting) {
		this.#connecting = connecting;
	}

	/** The environment at `location` in sandbox `sandbox`, held in `workspace`, on its current connection. */
	async env(
		sandbox: SandboxId,
		workspace: WorkspaceId,
		location: HarnessLocation,
		context: Context,
	): Promise<ExecutionEnv> {
		const { connection } = await this.#connected(sandbox, workspace, context);
		return new this.#connecting.RemoteExecutionEnv({ connection, id: filesOf(sandbox), cwd: location.folder });
	}

	/** A program started at `location` in sandbox `sandbox`, held in `workspace`, on its current connection. */
	async process(
		sandbox: SandboxId,
		workspace: WorkspaceId,
		location: HarnessLocation,
		options: MachineProcessOptions,
		context: Context,
	): Promise<MachineProcess> {
		const { connection } = await this.#connected(sandbox, workspace, context);
		return this.#connecting.openProcess(connection, { ...options, cwd: location.folder });
	}

	/** An HTTP request sent from sandbox `sandbox`, held in `workspace`, over its current connection. */
	async fetch(
		sandbox: SandboxId,
		workspace: WorkspaceId,
		input: string | URL | Request,
		init: RequestInit | undefined,
		context: Context,
	): Promise<Response> {
		const { http } = await this.#connected(sandbox, workspace, context);
		return http.fetch(input, init);
	}

	/** What sandbox `sandbox`'s daemon, held in `workspace`, said in its `hello`, on its current connection. */
	async info(sandbox: SandboxId, workspace: WorkspaceId, context: Context): Promise<RemoteInfo> {
		const { connection } = await this.#connected(sandbox, workspace, context);
		return connection.info(context.abortSignal);
	}

	/** Every connection closed, latched first: an environment on one fails from then on, and none is made after. */
	close(): void {
		this.#closed = true;
		for (const kept of this.#kept.values()) closeKept(kept);
		this.#kept.clear();
	}

	/** Sandbox `sandbox`'s connection for the target the server answers now. */
	async #connected(sandbox: SandboxId, workspace: WorkspaceId, context: Context): Promise<Kept> {
		const target = await this.#connecting.lookup(sandbox, workspace, context);
		// Closed while the lookup waited: a connection made now would outlive its owner.
		if (this.#closed) throw new Error("gondolin: the worker's sandbox connections closed");
		const kept = this.#kept.get(sandbox);
		if (kept !== undefined && kept.target.socket === target.socket && kept.target.ticket === target.ticket)
			return kept;
		if (kept !== undefined) closeKept(kept);
		const connection = new this.#connecting.Connection({
			transport: (token, events) => relayed(target, token, events),
		});
		const next = { target, connection, http: this.#connecting.connectionFetch(connection) };
		this.#kept.set(sandbox, next);
		return next;
	}
}

/** Closes a kept connection, its fetch's program first. */
function closeKept({ connection, http }: Kept): void {
	http.close();
	void connection.close();
}
