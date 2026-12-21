// `GondolinTargets { workspace, machine }`: a session's worker's way to a sandbox it works on. Admitted for the
// session's agent only, while the machine rule gives it Work there. It answers the relay socket and the agent's
// ticket; the relay checks the same Work again at each channel it opens.

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo } from "@earendil-works/pi-roam/v1/server";
import type { SandboxId } from "./contract.ts";
import { messages } from "./messages.ts";
import { GondolinTargets } from "./own.ts";
import { GondolinRuntime, works } from "./runtime.ts";

/** Serves `GondolinTargets` on `host`. */
export function serveTargets(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		GondolinTargets,
		({ workspace, machine }, principal, _admitted, self) => {
			const runtime = self.get(GondolinRuntime, {});
			// Admitted only for a session's agent (`admitWorking`): the principal is a worker's.
			const session = principal.kind === "worker" ? principal.session : undefined;
			return {
				target: async (ctx) => {
					if (session === undefined) throw new Error("gondolin: no session's agent");
					return runtime.target({ sandbox: machine, holder: { kind: "agent", workspace, session } }, ctx);
				},
			};
		},
		{ admit: admitWorking },
	);
}

/** The denial of a caller that is no agent with Work on the sandbox there. */
const NOT_WORKING: Admission<never> = deny(
	"gondolin: not an agent working on this sandbox here",
	messages.message("notAgent"),
);

/** An admitted agent's admission: one value, so an unchanged one re-admits nobody. */
const WORKING: Admission<Record<string, never>> = allow({});

/** `GondolinTargets`' admission: an agent whose answer on `machine` in `workspace` is a sandbox's with Work, live. */
function admitWorking(
	{ workspace, machine }: { readonly workspace: WorkspaceId; readonly machine: SandboxId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "agent") return constant(NOT_WORKING);
	const answers = givesTo(self, workspace, caller);
	return self.derive([answers], ([answers]) => (works(answers, machine, caller) ? WORKING : NOT_WORKING));
}
