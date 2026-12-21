// Every VM the plugin starts carries an explicit allow-list in Gondolin's declarative policy, as the daemon receives
// it (Gondolin's own `compileNetConfig`): never no policy (Gondolin then allows every public host), never an empty list
// (the daemon's default for a missing one is every host), never a VM without its network device (krun's socket
// impersonation). Checked for the policy alone, for the guard at `VM.create`, and for every `VM.create` the sandboxes
// make (a stand-in VM records them).
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { VMOptions } from "@earendil-works/gondolin";
import * as gondolin from "@earendil-works/gondolin";
import { DEFAULT_SETTINGS, type SandboxSettings } from "../contract.ts";
import { DENY_ALL_HOST, policyOf, vmOptions } from "../network.ts";
import { type Gondolin, Sandboxes } from "../sandboxes.ts";

/** Gondolin's own compile of `VMOptions.httpHooks` into what the daemon gets (`configure.net`). */
const { compileNetConfig } = (await import(
	join(dirname(fileURLToPath(import.meta.resolve("@earendil-works/gondolin"))), "native", "net.js")
)) as {
	compileNetConfig: (options: { httpHooks?: VMOptions["httpHooks"] }) => {
		config: { policy: { rules?: { allowed_hosts: string[]; block_internal_ranges: boolean } } };
	};
};

/** The allow-list the daemon gets for `httpHooks` (`undefined`: no rules, Gondolin's "every public host"). */
function daemonList(httpHooks: VMOptions["httpHooks"]): string[] | undefined {
	return compileNetConfig({ httpHooks }).config.policy.rules?.allowed_hosts;
}

it("is what Gondolin's defaults are not: no hooks give the daemon no rules at all", () => {
	assert.equal(daemonList(undefined), undefined);
	assert.deepEqual(daemonList(gondolin.createHttpHooks({}).httpHooks), ["*"]);
});

it("sends the daemon a list that is never empty: none allowed is one host that never resolves", () => {
	const none = policyOf(gondolin.createHttpHooks, []);
	assert.deepEqual(none.allowedHosts, [DENY_ALL_HOST]);
	assert.deepEqual(daemonList(none.httpHooks), [DENY_ALL_HOST]);
	assert.equal(compileNetConfig({ httpHooks: none.httpHooks }).config.policy.rules?.block_internal_ranges, true);
	const some = policyOf(gondolin.createHttpHooks, ["registry.npmjs.org", "*.github.com"]);
	assert.deepEqual(daemonList(some.httpHooks), ["registry.npmjs.org", "*.github.com"]);
});

it("denies every host and address in the policy's own check when none is allowed", async () => {
	const { httpHooks } = policyOf(gondolin.createHttpHooks, []);
	const ask = (hostname: string, ip: string) =>
		httpHooks.isIpAllowed!({ hostname, ip, family: 4, port: 443, protocol: "https" });
	assert.equal(await ask("example.com", "93.184.215.14"), false);
	assert.equal(await ask("1.1.1.1", "1.1.1.1"), false);
	const { httpHooks: npm } = policyOf(gondolin.createHttpHooks, ["registry.npmjs.org"]);
	assert.equal(
		await npm.isIpAllowed!({
			hostname: "registry.npmjs.org",
			ip: "104.16.0.1",
			family: 4,
			port: 443,
			protocol: "https",
		}),
		true,
	);
	assert.equal(
		await npm.isIpAllowed!({ hostname: "1.1.1.1", ip: "1.1.1.1", family: 4, port: 80, protocol: "http" }),
		false,
	);
});

it("refuses a VM without the plugin's policy, or without its network device", () => {
	assert.throws(() => vmOptions({}), /network policy/);
	assert.throws(() => vmOptions({ httpHooks: gondolin.createHttpHooks({}).httpHooks }), /network policy/);
	const { httpHooks } = policyOf(gondolin.createHttpHooks, ["example.com"]);
	assert.throws(() => vmOptions({ httpHooks, sandbox: { netEnabled: false } }), /network device/);
	assert.doesNotThrow(() => vmOptions({ httpHooks }));
});

let root: string;
before(async () => {
	root = await mkdtemp(join(tmpdir(), "gondolin-network-test-"));
});
after(() => rm(root, { recursive: true, force: true }));

it("starts every VM of a sandbox (its system disk's, its own) with an explicit list", async () => {
	const created: VMOptions[] = [];
	// A stand-in VM: records its options; its checkpoint writes the disk file a start then uses.
	const fakeVm = (options: VMOptions) => ({
		start: async () => {},
		close: async () => {},
		exec: () => ({ result: new Promise(() => {}) }),
		checkpoint: async (path: string) => {
			await mkdir(dirname(path), { recursive: true });
			await writeFile(path, "");
			void options;
		},
	});
	const stand = {
		...gondolin,
		VM: {
			create: async (options: VMOptions) => {
				created.push(options);
				return fakeVm(options);
			},
		},
		resolveImageSelector: () => ({ buildId: "image" }),
	} as unknown as Gondolin;
	const sandboxes = new Sandboxes({
		gondolin: stand,
		root,
		backend: () => ({ vmm: "krun", problem: undefined }),
		image: { ensure: async () => "image" },
		daemonFolder: async () => root,
		onState: () => {},
		problemOf: (error) => ({ message: { namespace: "test", key: "failed", params: [] }, details: String(error) }),
	});
	const start = (sandbox: string, settings: SandboxSettings) =>
		sandboxes.start(sandbox, async () => ({ settings, mounts: [], secrets: {}, label: "test" }));
	await start("none", { ...DEFAULT_SETTINGS, allowedHosts: [] });
	await start("some", { ...DEFAULT_SETTINGS, allowedHosts: ["example.com"] });
	await sandboxes.close();
	// Each sandbox: its system disk's VM, then its own.
	assert.equal(created.length, 4);
	for (const options of created) {
		assert.notEqual(options.sandbox?.netEnabled, false, "never without a network device");
		const list = daemonList(options.httpHooks);
		assert.ok(list !== undefined && list.length > 0 && !list.includes("*"), JSON.stringify(list));
	}
	assert.deepEqual(daemonList(created[1]!.httpHooks), [DENY_ALL_HOST]);
	assert.deepEqual(daemonList(created[3]!.httpHooks), ["example.com"]);
});
