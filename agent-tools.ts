// The agents' tools over sandboxes, given through the sandbox tools in effect, each while its switch is on
// (`switchedTools`), named under the sandbox kind: read one (`config`: Inspect), make one, change its settings, start,
// stop, restart, reset it and run Try it (Manage); both ticks at Admin, an elevation, so agents that only work in a
// sandbox may do nothing with these. Making one, changing its settings and resetting it also need Work on This device
// where the agents are, checked on the server (the machine rule, as Use is for people): a sandbox links This device's
// folders. Agents never hand Pi a secret's value: they keep a sandbox's secrets (their hosts may change) or drop them; a
// person adds one in Settings. Nothing is held for these tools: each opens the sandbox for its call.

import {
	agentKind,
	agentTool,
	arr,
	bool,
	type Ctx,
	described,
	int,
	invalid,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	str,
	union,
	Workspace,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	type CodeModeTool,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	makeAsAgents,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	DEFAULT_SETTINGS,
	HostPattern,
	Mount,
	Sandbox,
	SandboxId,
	SandboxSecret,
	type SandboxSettings,
	type SettingsChange,
	TRY_IT,
	TryItResult,
	VmPhase,
	type VmState,
} from "./contract.ts";
import { messages } from "./messages.ts";

/** Where a sandbox's id comes from, as the tools' descriptions say it. */
const SANDBOX_FROM =
	`\`sandbox\` from ${agentTool(Workspace.name, "things")}({ kind: "${agentKind(Sandbox.name)}" }) ` +
	"or a make's answer";

/** The sandbox's id, described for the model. */
const SandboxParam = described(SandboxId, `The sandbox: ${SANDBOX_FROM}.`);

/** What Manage needs, as the descriptions say it. */
const MANAGE_NOTE = "Needs Admin where the sandbox is (ask for an elevation)";

/** What a change of what the sandbox links in needs, as the descriptions say it. */
const DEVICE_NOTE = "and Work on This device where you are: its folders are This device's";

/** The settings' fields a make or `configure` takes, each optional. */
const SettingsFields = {
	mounts: opt(
		described(
			arr(Mount, { max: 32 }),
			"Folders of This device linked in: `host` its full path there, `guest` its full path in the sandbox " +
				"(`/workspace/app`; never `/`, `/proc`, `/sys`, `/dev`, `/run`, `/data`, `/etc/gondolin`, `/opt/pi-roam`, " +
				"`/tmp`, `/var/tmp`, `/var/cache`, `/var/log` or below), `writable` whether the sandbox may change it. " +
				"Nothing else of This device is visible in the sandbox.",
		),
	),
	allowedHosts: opt(
		described(
			arr(HostPattern, { max: 200 }),
			"The hosts its HTTP(S) requests may reach (`*` matches any text, `*` alone every public host); `[]`: no " +
				"network. Only HTTP and HTTPS leave the sandbox.",
		),
	),
	memory: opt(described(int({ min: 256, max: 65_536 }), "Memory in MiB.")),
	cpus: opt(described(int({ min: 1, max: 64 }), "Processors.")),
	disk: opt(described(int({ min: 1, max: 1024 }), "System disk in GiB.")),
	idleMinutes: opt(described(int({ min: 0, max: 10_080 }), "Minutes unused until it stops; 0: until Pi stops.")),
};

/** What `config` answers of a sandbox. */
const SandboxInfo = obj({
	name: described(str(), "The sandbox's name."),
	settings: described(
		union([
			obj({
				mounts: arr(Mount),
				secrets: described(
					arr(SandboxSecret),
					"Its secrets: each an environment variable holding a placeholder, its value put into requests to its " +
						"hosts. The values are in Pi's vault, never shown.",
				),
				allowedHosts: arr(HostPattern),
				memory: int(),
				cpus: int(),
				disk: int(),
				idleMinutes: int(),
			}),
			nul(),
		]),
		"Its settings; `null`: you may not read them.",
	),
	vm: described(
		union([
			obj({
				phase: VmPhase,
				since: described(int(), "Since when, ms since the epoch."),
				problem: described(union([str(), nul()]), "What stopped or failed it last, in words; `null`: nothing."),
			}),
			nul(),
		]),
		"Its VM's state; `null`: you may not read it.",
	),
	manage: described(bool(), "Whether you may manage it now (`configure`, `start`, `stop`, ...: Admin)."),
});

/**
 * The tools' namespace: the sandbox kind's agent form, with its one line in every request. Its instructions hold only
 * what every tool of it needs, a tool's own rules being in its description, gone with it while its switch is off.
 */
export const SANDBOXES = {
	name: agentKind(Sandbox.name),
	description:
		"Gondolin sandboxes: Linux VMs on This device that sessions work in, with the folders, secrets and hosts allowed.",
	instructions:
		"A sandbox is a machine: a session works in it once its location is the sandbox and a folder in it. These tools " +
		"read and set one up. Secrets' values come from people only: you keep or drop a secret, a person adds one in the " +
		"sandbox's Settings.",
};

/** The agents' tools over sandboxes. */
export function sandboxTools(): readonly CodeModeTool[] {
	return [start(), stop(), restart(), reset(), tryIt(), config(), configure(), make()];
}

/** `make`: a sandbox at a place, with the settings given and the defaults for the rest, without secrets. */
function make() {
	return defineTool({
		name: agentTool(Sandbox.name, "make"),
		description:
			`Makes a Gondolin sandbox in your session, or in a place (${WORKSPACE_FROM}), ${MANAGE_NOTE.toLowerCase()} ` +
			`${DEVICE_NOTE}. Settings left out are the defaults: no folders, the default hosts (package registries, ` +
			"GitHub, GitLab), 2048 MiB, 2 processors, 8 GiB, 15 idle minutes. No secrets: a person adds those in its " +
			`Settings. Answers \`{ sandbox }\`. ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), name: str({ min: 1, max: 200 }), ...SettingsFields }),
		structuredOutputSchema: obj({ sandbox: SandboxId }),
		execute: async ({ workspace, name, ...given }, _api, context) => {
			const settings: SettingsChange = { ...DEFAULT_SETTINGS, ...given, secrets: [] };
			return answered({
				sandbox: await chord(async (ctx) => {
					const here = await ctx.get(Workspace, { workspace: sessionOfCall(ctx) });
					return makeAsAgents(here, workspace, Sandbox, { name, input: { settings } }, ctx);
				}, context),
			});
		},
	});
}

/** The session a tool's call comes from, its worker's. (Up to Pi Roam 1.12 a set's tools are given no session.) */
function sessionOfCall({ principal }: Ctx<PiRoamPrincipal>): WorkspaceId {
	if (principal?.kind !== "worker") throw new Error("gondolin: only a session's agents make a sandbox with this tool");
	return principal.session as string as WorkspaceId;
}

/** `config`: a sandbox's settings and its VM's state. */
function config() {
	return defineTool({
		name: agentTool(Sandbox.name, "config"),
		description:
			`Reads a Gondolin sandbox (${SANDBOX_FROM}): its settings (folders linked in, secrets' names and hosts, ` +
			"allowed hosts, size, idle minutes) and its VM's state (stopped, downloading, building, starting, running; " +
			`its last problem), and whether you may manage it. ${MANAGE_NOTE}.`,
		parameters: obj({ sandbox: SandboxParam }),
		structuredOutputSchema: SandboxInfo,
		replay: "safe",
		execute: async ({ sandbox }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const ref = await getThingWith(Sandbox, sandbox, "inspect", ctx);
					return {
						name: ref.name.value,
						settings: ref.settings.value,
						vm: vmInfo(ref.vm.value),
						manage: ref.granted.has("manage"),
					};
				}, context),
			),
	});
}

/** `configure`: a sandbox's settings, each only when given; its secrets kept, re-hosted or dropped. */
function configure() {
	return defineTool({
		name: agentTool(Sandbox.name, "configure"),
		description:
			`Changes a Gondolin sandbox's settings (${SANDBOX_FROM}; ${MANAGE_NOTE} ${DEVICE_NOTE}), each only when ` +
			"given; the others stay. `mounts` and `allowedHosts` replace the whole list. `secrets` lists the secrets to " +
			"keep, by name, each with its hosts (a name it lacks is refused: a person adds a secret in its Settings); left " +
			"out, they all stay. A change of what the VM runs (anything but `idleMinutes`) stops it; the next use starts " +
			"it with the new settings. Answers `{}`.",
		parameters: obj({
			sandbox: SandboxParam,
			...SettingsFields,
			secrets: opt(described(arr(SandboxSecret, { max: 32 }), "The secrets to keep, with their hosts.")),
		}),
		structuredOutputSchema: obj({}),
		execute: async ({ sandbox, secrets, ...given }, _api, context) => {
			await chord(async (ctx) => {
				const ref = await getThingWith(Sandbox, sandbox, "manage", ctx);
				await ref.configure({ settings: changed(ref.settings.value, given, secrets) }, ctx);
			}, context);
			return answered({});
		},
	});
}

/** `start`: a sandbox's VM started now rather than at its first use. */
function start() {
	return lifecycle(
		"start",
		"Starts a Gondolin sandbox's VM now rather than at its first use (the first time on this machine, its image is " +
			"fetched or built first: up to a minute or two).",
		(ref, ctx) => ref.start(ctx),
	);
}

/** `stop`: a sandbox's VM stopped; the next use starts it again. */
function stop() {
	return lifecycle(
		"stop",
		"Stops a Gondolin sandbox's VM (its disk flushed first; programs in it end); the next use starts it again.",
		(ref, ctx) => ref.stop(ctx),
	);
}

/** `restart`: a sandbox's VM stopped and started again. */
function restart() {
	return lifecycle("restart", "Stops a Gondolin sandbox's VM and starts it again (programs in it end).", (ref, ctx) =>
		ref.restart(ctx),
	);
}

/** `reset`: a sandbox's system disk made anew. */
function reset() {
	return lifecycle(
		"reset",
		"Stops a Gondolin sandbox's VM and makes its system disk anew from the image: what was installed and `/root` " +
			`go; linked folders stay as they are. Also needs Work on This device where you are.`,
		(ref, ctx) => ref.reset(ctx),
	);
}

/** One of the sandbox's VM methods as a tool: Manage, answering `{}`. */
function lifecycle(
	verb: string,
	what: string,
	act: (
		ref: Awaited<ReturnType<typeof getThingWith<typeof Sandbox, "manage">>>,
		ctx: Parameters<typeof getThingWith>[3],
	) => Promise<null>,
) {
	return defineTool({
		name: agentTool(Sandbox.name, verb),
		description: `${what} ${SANDBOX_FROM}; ${MANAGE_NOTE}. Answers \`{}\`.`,
		parameters: obj({ sandbox: SandboxParam }),
		structuredOutputSchema: obj({}),
		execute: async ({ sandbox }, _api, context) => {
			await chord(async (ctx) => act(await getThingWith(Sandbox, sandbox, "manage", ctx), ctx), context);
			return answered({});
		},
	});
}

/** `try-it`: Try it's fixed command run in the sandbox, starting it if need be. */
function tryIt() {
	return defineTool({
		name: agentTool(Sandbox.name, "try-it"),
		description:
			`Runs \`${TRY_IT}\` in a Gondolin sandbox (${SANDBOX_FROM}; ${MANAGE_NOTE}), starting it if need be. ` +
			"Answers `{ command, exitCode, output }` (output cut at 8 KiB).",
		parameters: obj({ sandbox: SandboxParam }),
		structuredOutputSchema: TryItResult,
		execute: async ({ sandbox }, _api, context) =>
			answered(
				await chord(async (ctx) => (await getThingWith(Sandbox, sandbox, "manage", ctx)).tryIt(ctx), context),
			),
	});
}

/** A VM's state for the model: its last problem in English words, its details after them. */
function vmInfo(vm: VmState): { phase: VmState["phase"]; since: number; problem: string | null } {
	if (vm.problem === null) return { phase: vm.phase, since: vm.since, problem: null };
	const { message, details } = vm.problem;
	// A problem's message is the plugin's own; another's shows its key.
	const words = message.namespace === messages.namespace ? messages.in(undefined).render(message) : message.key;
	return { phase: vm.phase, since: vm.since, problem: details === "" ? words : `${words} (${details})` };
}

/**
 * The change of settings `now` the tool asks: the fields `given` replace theirs; `secrets` (given) the secrets kept,
 * each a name `now` has, its value kept; else every secret kept as it is.
 */
export function changed(
	now: SandboxSettings,
	given: Partial<Omit<SandboxSettings, "secrets">>,
	secrets: readonly SandboxSecret[] | undefined,
): SettingsChange {
	const have = new Set(now.secrets.map(({ name }) => name));
	const kept = secrets ?? now.secrets;
	for (const { name } of kept) {
		if (!have.has(name)) {
			throw invalid(
				"args",
				`gondolin: the sandbox has no secret ${name}; a person adds a secret and its value in the sandbox's Settings`,
			);
		}
	}
	const defined = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined));
	return {
		...now,
		...defined,
		secrets: kept.map(({ name, hosts }) => ({ name, hosts: [...hosts], value: { kind: "kept" as const } })),
	};
}
