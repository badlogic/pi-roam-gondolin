// The sandbox's Settings part on page stand-ins: its VM's state, Save sending the settings the fields say (a folder's
// line read into a mount), a line the server would refuse held with its words, and Stop. Run with `npm run test:page`.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { DEFAULT_SETTINGS, Sandbox, type SandboxSettings, type VmState } from "../contract.ts";
import { SandboxSettingsPart, SETTINGS_READ } from "../sandbox-settings.tsx";
import gondolinWeb from "../web.tsx";

const pi = ids.workspace("pi");
const sandbox = ids.thing("s1", Sandbox);

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The page with the sandbox in Pi, the reader holding Edit, its settings and VM as given. */
async function opened(settings: SandboxSettings, vm: VmState): Promise<PageStandIns> {
	const kept = standInValue(settings);
	page = await pageStandIns(
		{
			builtIns: ["things", "transcript", "mentions", "preferences", "environments"],
			// The plugin's page facet: its texts (and the kind's look).
			facets: [{ name: "pi-roam-gondolin", facet: gondolinWeb }],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing: sandbox, kind: Sandbox.name, name: "Box", ticks: ["read", "edit"] }],
			},
			serve: [
				standIn(Sandbox, ({ self }) => ({
					status: standInValue<"ready" | "unavailable">("ready").watch(self),
					settings: () => kept.watch(self),
					vm: () => standInValue(vm).watch(self),
					configure: async ({ settings: next }) => {
						kept.set(next);
						return null;
					},
					stop: async () => null,
					reset: async () => null,
				})),
			],
		},
		context,
	);
	page.render(<Settings />);
	return page;
}

/** The Settings part, held as its host holds it. */
function Settings() {
	const hold = useThing(Sandbox, pi, sandbox, SETTINGS_READ);
	return hold.kind === "ready" ? (
		<SandboxSettingsPart
			held={hold.held}
			kept={null}
			readOnly={false}
			route={NO_ROUTE}
			thing={sandbox}
			workspace={pi}
		/>
	) : null;
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

const RUNNING: VmState = { phase: "running", since: 1, problem: null };

it("saves the folders typed as mounts, and holds a line it can't read with its words", async () => {
	const on = await opened(DEFAULT_SETTINGS, RUNNING);
	await on.screen.findByText("Running");
	const folders = await waitFor(() => {
		const field = document.querySelector<HTMLTextAreaElement>("[data-gondolin-folders]");
		assert.ok(field !== null);
		return field;
	});
	await on.user.type(folders, "nonsense");
	await on.screen.findByText(/Write the folder as host folder/);
	const save = () => document.querySelector<HTMLButtonElement>("[data-gondolin-save]")!;
	assert.equal(save().disabled, true);
	await on.user.clear(folders);
	await on.user.type(folders, "/srv/app:/work/app:rw");
	await waitFor(() => assert.equal(save().disabled, false));
	await on.user.click(save());
	await waitFor(() => assert.ok(document.querySelector("[data-gondolin-saved]") !== null));
	const sent = on.log.calls.find(({ method }) => method === "configure")?.args as { settings: SandboxSettings };
	assert.deepEqual(sent.settings.mounts, [{ host: "/srv/app", guest: "/work/app", writable: true }]);
	assert.deepEqual(on.errors, []);
});

it("stops the VM", async () => {
	const on = await opened(DEFAULT_SETTINGS, RUNNING);
	await on.user.click(await on.screen.findByRole("button", { name: "Stop now" }));
	await waitFor(() => assert.ok(on.log.calls.some(({ method }) => method === "stop")));
});
