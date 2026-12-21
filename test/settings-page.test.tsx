// The sandbox's Settings part on page stand-ins: its VM's state, Save sending the settings the fields say (a folder's
// line read into a mount), a line the server would refuse held with its words, and Stop. Run with `npm run test:page`.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { DEFAULT_SETTINGS, Sandbox, type SandboxSettings, type SettingsChange, type VmState } from "../contract.ts";
import { SecretDrafts } from "../own.ts";
import { SandboxSettingsPart, SETTINGS_READ } from "../sandbox-settings.tsx";
import gondolinWeb from "../web.tsx";

const pi = ids.workspace("pi");
const sandbox = ids.thing("s1", Sandbox);

let page: PageStandIns | undefined;
/** The values the page staged, in order. */
let staged: string[] = [];
afterEach(() => page?.close(context));

/** The page with the sandbox in Pi, the reader holding Edit, its settings and VM as given. */
async function opened(settings: SandboxSettings, vm: VmState): Promise<PageStandIns> {
	const kept = standInValue(settings);
	const vmState = standInValue(vm);
	staged = [];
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
					vm: () => vmState.watch(self),
					configure: async ({ settings: next }) => {
						kept.set({ ...next, secrets: next.secrets.map(({ name, hosts }) => ({ name, hosts })) });
						return null;
					},
					start: async () => {
						vmState.set({ phase: "running", since: 2, problem: null });
						return null;
					},
					restart: async () => null,
					tryIt: async () => ({ command: "uname -a", exitCode: 0, output: "Linux sandbox\nv24.24.0\n" }),
					stop: async () => null,
					reset: async () => null,
				})),
				// The server's staging, as the test plays it: each value kept under a handle of its own.
				{
					serve: (host) =>
						host.serve(
							SecretDrafts,
							() => ({
								stage: async ({ value }) => {
									staged.push(value);
									return { handle: `handle-${staged.length}` };
								},
							}),
							{ admit: () => constant(allow({})) },
						),
				},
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

/** The fields' element for `selector` within the `index`th row of `rows`. */
function field<E extends Element>(rows: string, index: number, selector: string): E {
	const row = document.querySelectorAll(`[${rows}]`)[index];
	const found = row?.querySelector<E>(selector);
	assert.ok(found !== null && found !== undefined, `${rows}[${index}] ${selector}`);
	return found;
}

it("saves a folder row with its access, its sandbox folder following the host folder's name", async () => {
	const on = await opened(DEFAULT_SETTINGS, RUNNING);
	await on.screen.findByText("Running");
	assert.match(document.querySelector("[data-gondolin-where]")?.textContent ?? "", /This device/);
	await on.user.click(await on.screen.findByRole("button", { name: "Add folder" }));
	const host = await waitFor(() => field<HTMLInputElement>("data-gondolin-folder", 0, "[data-gondolin-folder-host]"));
	await on.user.type(host, "/srv/my-app");
	await waitFor(() =>
		assert.equal(
			field<HTMLInputElement>("data-gondolin-folder", 0, "[data-gondolin-folder-guest]").value,
			"/workspace/my-app",
		),
	);
	await on.user.click(field<HTMLElement>("data-gondolin-folder", 0, "[data-gondolin-rw]"));
	const save = () => document.querySelector<HTMLButtonElement>("[data-gondolin-save]")!;
	await waitFor(() => assert.equal(save().disabled, false));
	await on.user.click(save());
	await waitFor(() => assert.ok(document.querySelector("[data-gondolin-saved]") !== null));
	const sent = on.log.calls.find(({ method }) => method === "configure")?.args as { settings: SettingsChange };
	assert.deepEqual(sent.settings.mounts, [{ host: "/srv/my-app", guest: "/workspace/my-app", writable: true }]);
	assert.deepEqual(sent.settings.allowedHosts, DEFAULT_SETTINGS.allowedHosts);
	assert.deepEqual(on.errors, []);
});

it("hands a secret's value to the server when its field is left, and saves only its handle", async () => {
	const on = await opened(DEFAULT_SETTINGS, RUNNING);
	await on.user.click(await on.screen.findByRole("button", { name: "Add secret" }));
	const name = await waitFor(() => field<HTMLInputElement>("data-gondolin-secret", 0, "[data-gondolin-secret-name]"));
	await on.user.type(name, "GITHUB_TOKEN");
	await on.user.type(
		field<HTMLInputElement>("data-gondolin-secret", 0, "[data-gondolin-secret-hosts]"),
		"api.github.com",
	);
	const value = field<HTMLInputElement>("data-gondolin-secret", 0, "[data-gondolin-secret-value]");
	assert.equal(value.type, "password");
	await on.user.type(value, "ghp_secret");
	const save = () => document.querySelector<HTMLButtonElement>("[data-gondolin-save]")!;
	// Not yet handed over: nothing to save.
	assert.equal(save().disabled, true);
	await on.user.tab();
	await waitFor(() => assert.deepEqual(staged, ["ghp_secret"]));
	await waitFor(() => assert.equal(value.value, "", "the value leaves the page's field"));
	await waitFor(() => assert.equal(save().disabled, false));
	await on.user.click(save());
	await waitFor(() => assert.ok(on.log.calls.some(({ method }) => method === "configure")));
	const sent = on.log.calls.find(({ method }) => method === "configure")?.args as { settings: SettingsChange };
	assert.deepEqual(sent.settings.secrets, [
		{ name: "GITHUB_TOKEN", hosts: ["api.github.com"], value: { kind: "staged", handle: "handle-1" } },
	]);
	assert.ok(!JSON.stringify(sent).includes("ghp_secret"), "the value is not in the change");
});

it("stops the VM", async () => {
	const on = await opened(DEFAULT_SETTINGS, RUNNING);
	await on.user.click(await on.screen.findByRole("button", { name: "Stop now" }));
	await waitFor(() => assert.ok(on.log.calls.some(({ method }) => method === "stop")));
});

it("starts the VM, says how to use it, and shows what Try it printed", async () => {
	const stopped: VmState = {
		phase: "stopped",
		since: 1,
		problem: {
			message: { namespace: "badlogic.gondolin", key: "startFailed", params: [] },
			details: "gondolin: raw words",
		},
	};
	const on = await opened(DEFAULT_SETTINGS, stopped);
	await on.screen.findByText(/couldn't start: press Start/);
	// The raw words are under Details only.
	assert.equal(document.querySelector("[data-gondolin-problem] details")?.hasAttribute("open"), false);
	await on.user.click(await on.screen.findByRole("button", { name: "Start" }));
	await on.screen.findByText("Running");
	await on.screen.findByText(/pick Box among the machines/);
	await on.user.click(await on.screen.findByRole("button", { name: "Try it" }));
	await waitFor(() => assert.match(document.querySelector("[data-gondolin-output]")?.textContent ?? "", /v24\.24\.0/));
	await on.screen.findByText("Exit code 0");
	assert.deepEqual(on.errors, []);
});
