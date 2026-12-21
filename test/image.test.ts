// The image: taken from Gondolin's store when there; else the pinned release downloaded, refused unless its size,
// SHA-256 and build id are the pinned ones; a Mac without a release builds nothing and says so.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { promisify } from "node:util";
import {
	downloadChecked,
	IMAGE_RELEASES,
	IMAGE_TAG,
	type ImageBuilder,
	type ImageRelease,
	releaseFile,
	SandboxImage,
} from "../image.ts";

let work: string;
let server: Server;
let base: string;
let release: ImageRelease;

before(async () => {
	work = await mkdtemp(join(tmpdir(), "gondolin-image-test-"));
	// A release tarball as `npm run build:image` makes it: a folder with its manifest, packed.
	const image = join(work, "image");
	await mkdir(image);
	await writeFile(join(image, "manifest.json"), JSON.stringify({ buildId: "test-build" }));
	const tarball = join(work, releaseFile("aarch64"));
	await promisify(execFile)("tar", ["-czf", tarball, "-C", image, "."]);
	const bytes = await readFile(tarball);
	release = { bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), buildId: "test-build" };
	server = createServer((request, response) => {
		if (request.url === `/${releaseFile("aarch64")}`) return response.end(bytes);
		response.statusCode = 404;
		response.end();
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
	const address = server.address();
	base = `http://127.0.0.1:${typeof address === "object" && address !== null ? address.port : 0}`;
});
after(async () => {
	await new Promise<void>((resolve) => server.close(() => resolve()));
	await rm(work, { recursive: true, force: true });
});

/** A store with `there` (tag → build id), recording what is imported and tagged. */
function store(there: Record<string, string> = {}, arches: Record<string, string> = {}) {
	const imported: string[] = [];
	const builder: ImageBuilder = {
		// As Gondolin's: a ref of one architecture answers for any other.
		resolveImageSelector: ((selector: string) => {
			const buildId = there[selector];
			if (buildId === undefined) throw new Error(`image ref not found: ${selector}`);
			return { buildId, arch: arches[selector] ?? "aarch64" };
		}) as unknown as ImageBuilder["resolveImageSelector"],
		importImageFromDirectory: ((dir: string) => {
			imported.push(dir);
			return { buildId: "test-build", arch: "aarch64" };
		}) as unknown as ImageBuilder["importImageFromDirectory"],
		setImageRef: ((tag: string, buildId: string, arch: string) => {
			there[tag] = buildId;
			arches[tag] = arch;
		}) as unknown as ImageBuilder["setImageRef"],
		buildAssets: (() => {
			throw new Error("no build in this test");
		}) as unknown as ImageBuilder["buildAssets"],
	};
	return { builder, imported, there };
}

it("takes the image from the store when it is there", async () => {
	const { builder, imported } = store({ [IMAGE_TAG]: "kept" });
	const image = new SandboxImage({
		builder,
		work,
		platform: "darwin",
		arch: "aarch64",
		baseUrl: "",
		releases: IMAGE_RELEASES,
	});
	assert.equal(await image.ensure(), "kept");
	assert.deepEqual(imported, []);
});

it("takes no image of another architecture for its own", async () => {
	const { builder } = store({ [IMAGE_TAG]: "arm" }, { [IMAGE_TAG]: "aarch64" });
	const image = new SandboxImage({
		builder,
		work,
		platform: "darwin",
		arch: "x86_64",
		baseUrl: "",
		releases: IMAGE_RELEASES,
	});
	assert.equal(image.ready(), undefined);
});

it("downloads, checks and imports the pinned release, and tags it", async () => {
	const { builder, imported, there } = store();
	let told: string | undefined;
	const image = new SandboxImage({
		builder,
		work,
		platform: "darwin",
		arch: "aarch64",
		baseUrl: base,
		releases: { ...IMAGE_RELEASES, aarch64: release },
	});
	assert.equal(
		await image.ensure((how) => {
			told = how;
		}),
		"test-build",
	);
	assert.equal(told, "downloading");
	assert.equal(imported.length, 1);
	assert.equal(there[IMAGE_TAG], "test-build");
});

it("refuses a release whose size, SHA-256 or build id isn't the pinned one", async () => {
	const file = join(work, "check.tar.gz");
	const url = `${base}/${releaseFile("aarch64")}`;
	await assert.rejects(downloadChecked(fetch, url, file, { ...release, sha256: "0".repeat(64) }), /SHA-256/);
	await assert.rejects(downloadChecked(fetch, url, file, { ...release, bytes: release.bytes - 1 }), /larger/);
	await assert.rejects(downloadChecked(fetch, url, file, { ...release, bytes: release.bytes + 1 }), /bytes/);
	const { builder } = store();
	const image = new SandboxImage({
		builder,
		work,
		platform: "darwin",
		arch: "aarch64",
		baseUrl: base,
		releases: { ...IMAGE_RELEASES, aarch64: { ...release, buildId: "another" } },
	});
	await assert.rejects(image.ensure(), /not the pinned another/);
});

it("builds nothing on a Mac without a release, and says what to do", async () => {
	const { builder } = store();
	const image = new SandboxImage({
		builder,
		work,
		platform: "darwin",
		arch: "aarch64",
		baseUrl: "",
		releases: IMAGE_RELEASES,
	});
	await assert.rejects(image.ensure(), /built only on Linux/);
});
