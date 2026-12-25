// The Gondolin sandbox (`badlogic.gondolin.sandbox`): a machine (`pi.environments.machine`) that is a Linux micro-VM
// on the machine Pi's server runs on (This device), with the host folders it links in, its secrets and the network
// hosts it may reach. Its settings are Edit's (people, Editor); making one, changing its settings and resetting it also
// need Use of This device at the place, since its folders are This device's (the server checks: the machine rule).
// And the sandbox tools (`badlogic.gondolin.tools`): the set a place's agents get the tools over sandboxes from.
// Data only: every facet imports it.

import {
	admin,
	arr,
	bool,
	editor,
	type IdOf,
	int,
	lit,
	method,
	nul,
	obj,
	oneOf,
	Problem,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { gondolinPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations.
export { messages } from "./messages.ts";

/** A full path: starts with `/`, no control characters. */
export const FullPath = str({ min: 1, max: 4096, pattern: "^/[^\\x00-\\x1f\\x7f]*$" });

/** A host folder linked into the sandbox: its path on This device, its path in the guest, and whether it is writable. */
export const Mount = obj({ host: FullPath, guest: FullPath, writable: bool() });

/** A host folder linked into the sandbox (see `Mount`). */
export type Mount = Static<typeof Mount>;

/** A host name pattern the guest's HTTP(S) requests may go to: `*` matches any text (`*.npmjs.org`, `*`: every host). */
export const HostPattern = str({ min: 1, max: 253, pattern: "^[A-Za-z0-9*._:\\[\\]-]+$" });

/** An environment variable's name, as a secret's placeholder is named in the guest. */
export const SecretName = str({ min: 1, max: 100, pattern: "^[A-Za-z_][A-Za-z0-9_]*$" });

/**
 * A secret as the sandbox keeps it: its name (the guest's environment variable, holding only a placeholder) and the
 * hosts its value is put into requests for (Gondolin swaps the placeholder in the request's headers on the way out).
 * The value itself is in Pi's vault (`pi.secrets`), never in the settings.
 */
export const SandboxSecret = obj({ name: SecretName, hosts: arr(HostPattern, { min: 1, max: 50 }) });

/** A secret as the sandbox keeps it (see `SandboxSecret`). */
export type SandboxSecret = Static<typeof SandboxSecret>;

/**
 * The hosts a new sandbox's HTTP(S) requests may reach: the package registries of the image's languages and of
 * Alpine, Rust's and Go's, GitHub (its site, API, archives and files), GitLab, and Deno's and JSR's. A person extends or
 * trims the list; `*` alone allows every public host.
 */
export const DEFAULT_ALLOWED_HOSTS: readonly string[] = [
	"registry.npmjs.org",
	"registry.yarnpkg.com",
	"repo.yarnpkg.com",
	"nodejs.org",
	"jsr.io",
	"deno.land",
	"pypi.org",
	"files.pythonhosted.org",
	"dl-cdn.alpinelinux.org",
	"crates.io",
	"index.crates.io",
	"static.crates.io",
	"static.rust-lang.org",
	"sh.rustup.rs",
	"proxy.golang.org",
	"sum.golang.org",
	"github.com",
	"api.github.com",
	"codeload.github.com",
	"objects.githubusercontent.com",
	"raw.githubusercontent.com",
	"release-assets.githubusercontent.com",
	"gist.githubusercontent.com",
	"gitlab.com",
];

/**
 * A sandbox's settings: the host folders it links in, its secrets (names and hosts; the values are in the vault), the
 * hosts its HTTP(S) requests may reach (none: no network; `*`: every public host), its memory (MiB), processors,
 * system disk (GiB), and the minutes it stays up unused (0: until Pi stops). The image is the plugin's own.
 */
export const SandboxSettings = obj({
	mounts: arr(Mount, { max: 32 }),
	secrets: arr(SandboxSecret, { max: 32 }),
	allowedHosts: arr(HostPattern, { max: 200 }),
	memory: int({ min: 256, max: 65_536 }),
	cpus: int({ min: 1, max: 64 }),
	disk: int({ min: 1, max: 1024 }),
	idleMinutes: int({ min: 0, max: 10_080 }),
});

/** A sandbox's settings (see `SandboxSettings`). */
export type SandboxSettings = Static<typeof SandboxSettings>;

/** A secret's value as a change hands it over: the one kept (unchanged), or a new one staged (`SecretDrafts`). */
export const SecretValue = union([
	obj({ kind: lit("kept") }),
	obj({ kind: lit("staged"), handle: str({ min: 1, max: 100 }) }),
]);

/** A secret as a change hands it over: its name, its hosts, and its value (see `SecretValue`). */
export const SecretChange = obj({ name: SecretName, hosts: arr(HostPattern, { min: 1, max: 50 }), value: SecretValue });

/** A secret as a change hands it over (see `SecretChange`). */
export type SecretChange = Static<typeof SecretChange>;

/** A make's or `configure`'s settings: the settings, each secret with its value as handed over. */
export const SettingsChange = obj({
	mounts: arr(Mount, { max: 32 }),
	secrets: arr(SecretChange, { max: 32 }),
	allowedHosts: arr(HostPattern, { max: 200 }),
	memory: int({ min: 256, max: 65_536 }),
	cpus: int({ min: 1, max: 64 }),
	disk: int({ min: 1, max: 1024 }),
	idleMinutes: int({ min: 0, max: 10_080 }),
});

/** A make's or `configure`'s settings (see `SettingsChange`). */
export type SettingsChange = Static<typeof SettingsChange>;

/**
 * A new sandbox's settings: no folders, no secrets, the default hosts (`DEFAULT_ALLOWED_HOSTS`), 2 GiB of memory, 2
 * processors, an 8 GiB system disk, stopped after 15 minutes unused.
 */
export const DEFAULT_SETTINGS: SandboxSettings = {
	mounts: [],
	secrets: [],
	allowedHosts: [...DEFAULT_ALLOWED_HOSTS],
	memory: 2048,
	cpus: 2,
	disk: 8,
	idleMinutes: 15,
};

/**
 * Whether a sandbox's VM is stopped, waiting for the image (downloading or building it: once per machine), starting
 * (its system disk made at a first start, then the VM booted) or running.
 */
export const VmPhase = oneOf("stopped", "downloading", "building", "starting", "running");

/**
 * A sandbox's VM as the server last saw it: its phase, since when (ms since the epoch), and the problem that stopped or
 * failed it last (`null`: none).
 */
export const VmState = obj({ phase: VmPhase, since: int({ min: 0 }), problem: union([Problem, nul()]) });

/** A sandbox's VM as the server last saw it (see `VmState`). */
export type VmState = Static<typeof VmState>;

/** What Try it ran and saw: the command, its exit code and its output (stdout and stderr, cut at 8 KiB). */
export const TryItResult = obj({ command: str(), exitCode: int(), output: str() });

/** What Try it ran and saw (see `TryItResult`). */
export type TryItResult = Static<typeof TryItResult>;

/** What a make hands over: the new sandbox's settings. */
export const SandboxInput = obj({ settings: SettingsChange });

/**
 * A Gondolin sandbox: a machine (See, Use, Work here: the interface's), and Edit (people, Editor): its settings, its
 * VM's state, `configure` (with Use of This device: the new settings; the VM restarts when they change what it runs),
 * `start` (now, rather than at the first use), `restart`, `stop` (the next use starts it again), `reset` (with Use of
 * This device: the VM stops and its system disk is made anew from the plugin's image as it is now) and `tryIt` (a
 * fixed command run in it: `TRY_IT`). Version 1: people only.
 */
const SandboxV1 = gondolinPlugin.thing("sandbox", {
	implements: Machine,
	version: 1,
	make: { atLeast: editor, for: "people" },
	state: { settings: SandboxSettings, vm: VmState },
	methods: {
		configure: method(obj({ settings: SettingsChange }), nul()),
		start: method(undefined, nul()),
		restart: method(undefined, nul()),
		stop: method(undefined, nul()),
		reset: method(undefined, nul()),
		tryIt: method(undefined, TryItResult),
	},
	ticks: {
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["settings", "vm", "configure", "start", "restart", "stop", "reset", "tryIt"],
			atLeast: editor,
		},
	},
	input: SandboxInput,
});

/**
 * A Gondolin sandbox, version 2: version 1's, and the agents' ticks, both at Admin (an elevation), so a session's agents
 * that only work in a sandbox neither read nor change it. Inspect (agents): its settings and its VM's state. Manage
 * (agents): what Edit gives people; `configure` and `reset` also need Work on This device where the agents are (the
 * machine rule, checked on the server, as Use is for people). Agents also make one at Admin of the place (with Work on
 * This device there), never with a secret's value: values come from people. Disabling, moving or deleting one
 * asks the same of them (`placeAtLeast`).
 */
export const Sandbox = SandboxV1.evolve(
	(e) =>
		e.addTick("inspect", { label: messages.message("tickInspect"), gives: ["settings", "vm"] }).addTick("manage", {
			label: messages.message("tickManage"),
			gives: ["settings", "vm", "configure", "start", "restart", "stop", "reset", "tryIt"],
		}),
	{
		for: { inspect: "agents", manage: "agents" },
		atLeast: { inspect: admin, manage: admin },
		make: { atLeast: { people: editor, agents: admin } },
		placeAtLeast: { people: editor, agents: admin },
	},
);

/**
 * The switches of the agents' tools over sandboxes, in the order Settings shows them: running one, then setting one up.
 * Each is the last part of its tool's name (`badlogic__gondolin__sandbox__try_it`).
 */
export const SANDBOX_SWITCHES = ["start", "stop", "restart", "reset", "try_it", "config", "configure", "make"] as const;

/**
 * The sandbox tools: which of the tools over sandboxes a place's agents have, a switch per tool, one set in Pi with every
 * tool on. What they may do with a sandbox stays the sandbox's: its Inspect and Manage.
 */
export const SandboxToolsKind = gondolinPlugin.thing("tools", toolSwitches(SANDBOX_SWITCHES, "Sandbox tools"));

/** A sandbox tools thing's id. */
export type SandboxToolsId = IdOf<typeof SandboxToolsKind>;

/** The command Try it runs in the VM: what the machine is, and the tools' versions. */
export const TRY_IT = "uname -a; node -v; npm -v; python3 --version; git --version";

/** A sandbox's id. */
export type SandboxId = IdOf<typeof Sandbox>;

/** A sandbox's id as a schema. */
export const SandboxId = str<SandboxId>({ min: 1, max: 200 });
