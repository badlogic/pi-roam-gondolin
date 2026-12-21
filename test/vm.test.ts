// The sandboxes with real VMs: the connector's contract (Pi Roam's machine kit), a folder linked read-only and one
// writable, no network by default, the system disk kept across a stop, the idle stop and the start at the next use, a
// kept terminal. Needs Gondolin's VM backend (read and write access to /dev/kvm for krun); skipped without it, and
// with GONDOLIN_TESTS=0. The first run downloads Gondolin's image (about 200 MB).

import assert from "node:assert/strict";
import { accessSync, constants } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import * as gondolin from "@earendil-works/gondolin";
import { BACKGROUND_CONTEXT as context, type Reference } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { machineConnectorCases } from "@earendil-works/pi-roam/v1/testing";
import { backendOf, THIS_HOST } from "../backend.ts";
import { sandboxConnector } from "../connector.ts";
import { DEFAULT_SETTINGS, type SandboxSettings } from "../contract.ts";
import { findDaemon, stagedDaemon } from "../daemon.ts";
import { guestArchOf, IMAGE_BASE_URL, IMAGE_RELEASES, SandboxImage } from "../image.ts";
import { Relay, type Ticketed } from "../relay.ts";
import type { GondolinRuntime } from "../runtime.ts";
import { Sandboxes } from "../sandboxes.ts";
import { checkedMounts } from "../settings.ts";

const PLUGIN = fileURLToPath(new URL("../", import.meta.url));

/** Whether this machine runs VMs (krun needs /dev/kvm read and write). */
function runsVms(): boolean {
	if (process.env.GONDOLIN_TESTS === "0" || process.platform !== "linux") return false;
	try {
		accessSync("/dev/kvm", constants.R_OK | constants.W_OK);
		return true;
	} catch {
		return false;
	}
}

const skip = runsVms() ? false : "no VM backend here (/dev/kvm)";

/** Sandboxes and a relay over them in a folder of their own, with a clock the test moves; each sandbox's settings. */
async function world() {
	const root = await mkdtemp(join(tmpdir(), "gondolin-test-"));
	const settings = new Map<string, SandboxSettings>();
	const secrets = new Map<string, Record<string, string>>();
	let clock = Date.now();
	const states: { sandbox: string; phase: string }[] = [];
	const sandboxes = new Sandboxes({
		gondolin,
		root,
		backend: () => backendOf(THIS_HOST),
		// The plugin's image: from Gondolin's store, else downloaded or built (once per machine).
		image: new SandboxImage({
			builder: gondolin,
			work: join(root, "work"),
			platform: process.platform,
			arch: guestArchOf(process.arch),
			baseUrl: IMAGE_BASE_URL,
			releases: IMAGE_RELEASES,
		}),
		daemonFolder: () =>
			stagedDaemon(
				findDaemon({ pi: () => undefined, pluginFolder: PLUGIN }, process.arch === "arm64" ? "arm64" : "x64"),
				join(root, "daemon"),
			),
		onState: (sandbox, state) => void states.push({ sandbox, phase: state.phase }),
		problemOf: (error) => ({
			message: { namespace: "test", key: "failed", params: [] },
			details: String(error),
		}),
		now: () => clock,
		idleCheckMs: 200,
	});
	const relay = await Relay.start<Ticketed>(root, async (ticket, token, events, signal) => {
		const wanted = settings.get(ticket.sandbox) ?? DEFAULT_SETTINGS;
		return sandboxes.open(
			ticket.sandbox,
			async () => ({
				settings: wanted,
				mounts: await checkedMounts(wanted, []),
				secrets: secrets.get(ticket.sandbox) ?? {},
				label: "pi-roam test",
			}),
			token,
			events,
			signal,
		);
	});
	// The runtime's one member the connector calls.
	const runtime = {
		target: async ({ sandbox }: { sandbox: string }) => relay.issue({ key: `${sandbox} server`, sandbox }),
	} as unknown as Reference<typeof GondolinRuntime>;
	return {
		root,
		settings,
		secrets,
		states,
		sandboxes,
		connector: sandboxConnector(runtime),
		advance: (ms: number) => {
			clock += ms;
		},
		close: async () => {
			await relay.end();
			await sandboxes.close();
			await rm(root, { recursive: true, force: true });
		},
	};
}

describe("a sandbox's VM", { skip, timeout: 600_000 }, () => {
	let w: Awaited<ReturnType<typeof world>>;
	before(async () => {
		w = await world();
	});
	after(() => w.close());

	machineConnectorCases("a Gondolin sandbox", async () => ({
		connector: w.connector,
		machine: "sandbox-kit" as MachineId,
	}));

	it("links a folder read-only and one writable, and has no network without allowed hosts", async (t) => {
		const ro = join(w.root, "ro");
		const rw = join(w.root, "rw");
		await mkdir(ro);
		await mkdir(rw);
		await writeFile(join(ro, "in.txt"), "from the host\n");
		w.settings.set("sandbox-mounts", {
			...DEFAULT_SETTINGS,
			allowedHosts: [],
			mounts: [
				{ host: ro, guest: "/work/ro", writable: false },
				{ host: rw, guest: "/work/rw", writable: true },
			],
		});
		const connection = await w.connector.connect("sandbox-mounts" as MachineId, context);
		t.after(() => connection.close());
		const { env } = connection.host;
		const read = await env.readTextFile("/work/ro/in.txt", context);
		assert.ok(read.ok && read.value === "from the host\n");
		const refused = await env.writeFile("/work/ro/out.txt", "no", context);
		assert.ok(!refused.ok, "the read-only folder refuses a write");
		assert.ok((await env.writeFile("/work/rw/out.txt", "from the guest\n", context)).ok);
		assert.equal(await readFile(join(rw, "out.txt"), "utf8"), "from the guest\n");
		const output: string[] = [];
		const ran = await env.exec(
			[
				"sh",
				"-c",
				// A name and a bare address alike: no request leaves (krun's socket impersonation stays off).
				"for u in https://example.com/ http://1.1.1.1/; do curl -s -m 5 -o /dev/null -w '%{http_code} ' $u; done",
			],
			{ cwd: "/root", onOutput: (text) => void output.push(text) },
			context,
		);
		assert.ok(ran.ok);
		const codes = output.join("").trim().split(/\s+/);
		assert.ok(
			codes.every((code) => code === "000" || code === "403"),
			`nothing leaves: ${codes.join(" ")}`,
		);
	});

	it("refuses every request with an empty host list: a bare address and a public host alike", async (t) => {
		w.settings.set("sandbox-deny", { ...DEFAULT_SETTINGS, allowedHosts: [] });
		const connection = await w.connector.connect("sandbox-deny" as MachineId, context);
		t.after(() => connection.close());
		for (const url of ["http://1.1.1.1/", "https://example.com/"]) {
			const output: string[] = [];
			const ran = await connection.host.env.exec(
				["sh", "-c", `curl -s -m 10 -o /dev/null -w '%{http_code}' ${url}; echo " $?"`],
				{ cwd: "/root", onOutput: (text) => void output.push(text) },
				context,
			);
			assert.ok(ran.ok);
			const [code = "", exit = ""] = output.join("").trim().split(/\s+/);
			// Refused by the policy (403), or the request never completed (curl's 000 and an error exit): no answer.
			assert.ok(code === "403" || (code === "000" && exit !== "0"), `${url} answered ${code} (exit ${exit})`);
		}
	});

	it("reaches only its allowed hosts over HTTPS", async (t) => {
		w.settings.set("sandbox-net", { ...DEFAULT_SETTINGS, allowedHosts: ["example.com"] });
		const connection = await w.connector.connect("sandbox-net" as MachineId, context);
		t.after(() => connection.close());
		const status = async (url: string) => {
			const output: string[] = [];
			const ran = await connection.host.env.exec(
				["curl", "-s", "-o", "/dev/null", "-m", "20", "-w", "%{http_code}", url],
				{ cwd: "/root", onOutput: (text) => void output.push(text) },
				context,
			);
			assert.ok(ran.ok);
			return output.join("").trim();
		};
		assert.equal(await status("https://example.com/"), "200");
		assert.equal(await status("https://www.google.com/"), "403");
	});

	it("sees a secret as a placeholder, its value put into requests to its hosts only", async (t) => {
		w.settings.set("sandbox-secret", {
			...DEFAULT_SETTINGS,
			allowedHosts: ["httpbin.org", "postman-echo.com"],
			secrets: [{ name: "API_TOKEN", hosts: ["httpbin.org"] }],
		});
		w.secrets.set("sandbox-secret", { API_TOKEN: "s3cret-value" });
		const connection = await w.connector.connect("sandbox-secret" as MachineId, context);
		t.after(() => connection.close());
		const run = async (command: string) => {
			const output: string[] = [];
			const ran = await connection.host.env.exec(
				["sh", "-c", command],
				{ cwd: "/root", onOutput: (text) => void output.push(text) },
				context,
			);
			assert.ok(ran.ok);
			return output.join("");
		};
		const seen = await run("echo $API_TOKEN");
		assert.ok(seen.trim() !== "" && !seen.includes("s3cret-value"), `the guest sees a placeholder: ${seen}`);
		const sent = await run('curl -s -m 20 -H "Authorization: Bearer $API_TOKEN" https://httpbin.org/headers');
		assert.match(sent, /Bearer s3cret-value/);
		const other = await run('curl -s -m 20 -H "Authorization: Bearer $API_TOKEN" https://postman-echo.com/headers');
		assert.ok(!other.includes("s3cret-value"), "another host gets the placeholder");
	});

	it("has the plugin's tools", async (t) => {
		const connection = await w.connector.connect("sandbox-tools" as MachineId, context);
		t.after(() => connection.close());
		const output: string[] = [];
		const ran = await connection.host.env.exec(
			[
				"sh",
				"-c",
				"for c in git rg fd jq gcc make node npm python3 pip3 uv curl ssh unzip xz less ps gh; do command -v $c >/dev/null || echo missing $c; done; python3 -m venv /tmp/v && echo venv",
			],
			{ cwd: "/root", onOutput: (text) => void output.push(text) },
			context,
		);
		assert.ok(ran.ok);
		assert.equal(output.join("").trim(), "venv");
	});

	it("keeps its system disk across a stop, stops when idle, and starts again at the next use", async (t) => {
		w.settings.set("sandbox-life", { ...DEFAULT_SETTINGS, idleMinutes: 1 });
		const connection = await w.connector.connect("sandbox-life" as MachineId, context);
		t.after(() => connection.close());
		const { env } = connection.host;
		assert.ok((await env.writeFile("/root/kept.txt", "kept\n", context)).ok);
		assert.ok((await env.writeFile("/etc/kept.txt", "kept too\n", context)).ok);
		assert.ok((await env.writeFile("/tmp/gone.txt", "gone\n", context)).ok);
		assert.ok(w.sandboxes.running("sandbox-life"));
		// A minute and more with nothing in flight: the next check stops it.
		w.advance(61_000);
		await waitFor(() => !w.sandboxes.running("sandbox-life"));
		// The next request starts it again, on the same system disk.
		const kept = await env.readTextFile("/root/kept.txt", context);
		assert.ok(kept.ok && kept.value === "kept\n", JSON.stringify(kept));
		const etc = await env.readTextFile("/etc/kept.txt", context);
		assert.ok(etc.ok && etc.value === "kept too\n");
		const gone = await env.exists("/tmp/gone.txt", context);
		assert.ok(gone.ok && !gone.value, "/tmp is in memory, per start");
		assert.ok(w.sandboxes.running("sandbox-life"));
	});

	it("is not idle while a command runs", async (t) => {
		w.settings.set("sandbox-busy", { ...DEFAULT_SETTINGS, idleMinutes: 1 });
		const connection = await w.connector.connect("sandbox-busy" as MachineId, context);
		t.after(() => connection.close());
		const running = connection.host.env.exec(["sh", "-c", "sleep 2; echo done"], { cwd: "/root" }, context);
		await new Promise((resolve) => setTimeout(resolve, 300));
		w.advance(61_000);
		await new Promise((resolve) => setTimeout(resolve, 600));
		assert.ok(w.sandboxes.running("sandbox-busy"), "a running command keeps it up");
		const ran = await running;
		assert.ok(ran.ok && ran.value.exitCode === 0);
		await waitFor(() => !w.sandboxes.running("sandbox-busy"));
	});

	it("keeps a terminal across connections while it runs", async (t) => {
		const first = await w.connector.connect("sandbox-pty" as MachineId, context);
		const terminals = first.host.terminals!;
		const output: string[] = [];
		const terminal = await terminals.open({
			cwd: "/root",
			cols: 80,
			rows: 24,
			keep: { scope: "test" },
			onData: (data) => void output.push(Buffer.from(data).toString("utf8")),
		});
		terminal.write("echo pty-$((6*7))\n");
		await waitFor(() => output.join("").includes("pty-42"));
		first.close();
		const second = await w.connector.connect("sandbox-pty" as MachineId, context);
		t.after(() => second.close());
		const listed = await second.host.terminals!.list("test");
		assert.equal(listed.length, 1);
		assert.equal(listed[0]!.exitCode, null);
		await second.host.terminals!.close("test", listed[0]!.id);
	});
});

/** Waits until `done()` holds, checking every 100 ms, for at most 30 s. */
async function waitFor(done: () => boolean): Promise<void> {
	for (let i = 0; i < 300; i++) {
		if (done()) return;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	assert.fail("waited 30 s");
}
