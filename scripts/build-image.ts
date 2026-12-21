// `npm run build:image [-- <out folder> [x86_64|aarch64 ...]]`: builds the plugin's image for each architecture with
// Gondolin's builder (in a Docker or Podman container where lz4, cpio and mke2fs are missing; aarch64 builds on
// x86_64 too), packs each as `pi-roam-sandbox-<version>-<arch>.tar.gz` in the out folder (`./image-releases` by
// default), imports the host's into Gondolin's store under `pi-roam-sandbox:<version>`, and prints the pins for
// `IMAGE_RELEASES` in `image.ts`. Upload the tarballs to `IMAGE_BASE_URL`.

import { execFile } from "node:child_process";
import { mkdir, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { buildAssets, importImageFromDirectory, setImageRef } from "@earendil-works/gondolin";
import {
	type GuestArch,
	guestArchOf,
	IMAGE_TAG,
	IMAGE_VERSION,
	imageConfig,
	onPath,
	releaseFile,
	releaseOf,
} from "../image.ts";

const [out = "image-releases", ...wanted] = process.argv.slice(2);
const arches = (wanted.length === 0 ? ["x86_64", "aarch64"] : wanted) as GuestArch[];
const folder = resolve(out);
await mkdir(folder, { recursive: true });
const native = ["lz4", "cpio", "mke2fs"].every(onPath);
const pins: Record<string, object> = {};
for (const arch of arches) {
	const assets = join(folder, `image-${arch}`);
	await rm(assets, { recursive: true, force: true });
	await mkdir(assets);
	const config = imageConfig(arch);
	// A foreign architecture's packages are unpacked, never run: the container needs no emulation.
	if (!native || arch !== guestArchOf(process.arch))
		config.container = { force: true, runtime: onPath("docker") ? "docker" : "podman" };
	console.log(`building ${arch} …`);
	await buildAssets(config, { outputDir: assets, verbose: false });
	const tarball = join(folder, releaseFile(arch));
	await promisify(execFile)("tar", ["--owner=0", "--group=0", "-C", assets, "-czf", tarball, "."]);
	const { buildId } = JSON.parse(await readFile(join(assets, "manifest.json"), "utf8")) as { buildId: string };
	if (arch === guestArchOf(process.arch)) {
		const image = importImageFromDirectory(assets);
		setImageRef(IMAGE_TAG, image.buildId, image.arch);
		console.log(`imported as ${IMAGE_TAG}`);
	}
	pins[arch] = { ...(await releaseOf(tarball)), buildId };
}
console.log(`IMAGE_VERSION ${IMAGE_VERSION}; IMAGE_RELEASES:\n${JSON.stringify(pins, null, "\t")}`);
