// `SecretDrafts {}`: a signed-in person stages a secret's value for a make or a change of a sandbox's settings (see
// `own.ts`). The value goes to the runtime's memory under a one-time handle; only that person's make or change takes it.

import {
	type Admission,
	allow,
	constant,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal } from "@earendil-works/pi-roam/v1/server";
import { messages } from "./messages.ts";
import { SecretDrafts } from "./own.ts";
import { GondolinRuntime } from "./runtime.ts";

/** A person's admission: one value. */
const PERSON: Admission<Record<string, never>> = allow({});

/** Anyone else's. */
const NOT_A_PERSON: Admission<never> = deny("gondolin: only a person stages a secret", messages.message("personOnly"));

/** Serves `SecretDrafts` on `host`. */
export function serveDrafts(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		SecretDrafts,
		(_params, principal, _admitted, self) => {
			const runtime = self.get(GondolinRuntime, {});
			const caller = callerOfPrincipal(principal);
			return {
				stage: async ({ value }, ctx) => {
					if (caller.kind !== "person") throw new Error("gondolin: only a person stages a secret");
					return runtime.stage({ person: caller.person, value }, ctx);
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(callerOfPrincipal(principal).kind === "person" ? PERSON : NOT_A_PERSON),
		},
	);
}
