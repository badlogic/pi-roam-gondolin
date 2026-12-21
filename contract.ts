// The Gondolin sandbox (`badlogic.gondolin.sandbox`): a machine (`pi.environments.machine`) that is a Linux micro-VM
// on the machine Pi's server runs on, with the host folders it links in and the network hosts it may reach. Its
// settings are Edit's (people, Editor); making one and changing its settings is an owner's, since its folders are the
// owner's machine's (the server checks). Data only: every facet imports it.

import {
	arr,
	bool,
	editor,
	type IdOf,
	int,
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

/** A Gondolin image selector: `name:tag` of Gondolin's registry or its local store, or a build id. */
export const ImageName = str({ min: 1, max: 200, pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]*$" });

/**
 * A sandbox's settings: its image, the host folders it links in, the hosts its HTTP(S) requests may reach (none: no
 * network; `*`: every public host), its memory (MiB), processors, system disk (GiB), and the minutes it stays up
 * unused (0: until Pi stops).
 */
export const SandboxSettings = obj({
	image: ImageName,
	mounts: arr(Mount, { max: 32 }),
	allowedHosts: arr(HostPattern, { max: 200 }),
	memory: int({ min: 256, max: 65_536 }),
	cpus: int({ min: 1, max: 64 }),
	disk: int({ min: 1, max: 1024 }),
	idleMinutes: int({ min: 0, max: 10_080 }),
});

/** A sandbox's settings (see `SandboxSettings`). */
export type SandboxSettings = Static<typeof SandboxSettings>;

/**
 * A new sandbox's settings: Gondolin's Alpine image pinned to a release (a moving `latest` stays at whatever a machine
 * downloaded first), no folders, no network, 2 GiB of memory, 2 processors, an 8 GiB system disk, stopped after 15
 * minutes unused.
 */
export const DEFAULT_SETTINGS: SandboxSettings = {
	image: "alpine-base:0.5.0",
	mounts: [],
	allowedHosts: [],
	memory: 2048,
	cpus: 2,
	disk: 8,
	idleMinutes: 15,
};

/** Whether a sandbox's VM is stopped, starting or running. */
export const VmPhase = oneOf("stopped", "starting", "running");

/**
 * A sandbox's VM as the server last saw it: its phase, since when (ms since the epoch), and the problem that stopped or
 * failed it last (`null`: none).
 */
export const VmState = obj({ phase: VmPhase, since: int({ min: 0 }), problem: union([Problem, nul()]) });

/** A sandbox's VM as the server last saw it (see `VmState`). */
export type VmState = Static<typeof VmState>;

/** What a make hands over: the new sandbox's settings. */
export const SandboxInput = obj({ settings: SandboxSettings });

/**
 * A Gondolin sandbox: a machine (See, Use, Work here: the interface's), and Edit (people, Editor): its settings, its
 * VM's state, `configure` (an owner's: the new settings; the VM restarts when they change it), `stop` (the VM stops
 * now; the next use starts it again) and `reset` (an owner's: the VM stops and its system disk is made anew from the
 * image).
 */
export const Sandbox = gondolinPlugin.thing("sandbox", {
	implements: Machine,
	version: 1,
	make: { atLeast: editor, for: "people" },
	state: { settings: SandboxSettings, vm: VmState },
	methods: {
		configure: method(obj({ settings: SandboxSettings }), nul()),
		stop: method(undefined, nul()),
		reset: method(undefined, nul()),
	},
	ticks: {
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["settings", "vm", "configure", "stop", "reset"],
			atLeast: editor,
		},
	},
	input: SandboxInput,
});

/** A sandbox's id. */
export type SandboxId = IdOf<typeof Sandbox>;

/** A sandbox's id as a schema. */
export const SandboxId = str<SandboxId>({ min: 1, max: 200 });
