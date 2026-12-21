// The plugin's one guest image: Gondolin's Alpine Linux with what a coding agent needs preinstalled (`IMAGE_PACKAGES`),
// one build per architecture (x86_64 for Linux PCs, aarch64 for Apple silicon and Linux arm64), kept in Gondolin's
// image store (`~/.cache/gondolin/images`) under `pi-roam-sandbox:<IMAGE_VERSION>`. A sandbox's first start finds it
// there, else downloads the pinned release (`IMAGE_RELEASES`: its file, size, SHA-256 and Gondolin build id, each
// checked before it is imported), else, on Linux only, builds it with Gondolin's builder (natively where `lz4`, `cpio`
// and `mke2fs` are installed, else in a Docker or Podman container). A Mac never builds: that needs e2fsprogs and a
// container there. `npm run build:image` builds the release tarballs (`scripts/build-image.ts`).

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants, createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, rm, stat } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import type { BuildConfig } from "@earendil-works/gondolin";

/** The image's version: its packages and Alpine release. A new one is a new release with new pins. */
export const IMAGE_VERSION = "0.1.0";

/**
 * Where the releases are downloaded from: `<base>/pi-roam-sandbox-<version>-<arch>.tar.gz`, the assets of the
 * plugin's GitHub release of the image's version (with `SHA256SUMS`). Empty: none, so only a local build gives the
 * image (Linux).
 */
export const IMAGE_BASE_URL = "https://github.com/badlogic/pi-roam-gondolin/releases/download/v0.1.0/";

/** A release of the image for one architecture: its tarball's size and SHA-256, and the build id inside. */
export type ImageRelease = { readonly bytes: number; readonly sha256: string; readonly buildId: string };

/** The pinned releases of `IMAGE_VERSION`, by architecture (`gondolin build`'s, from `npm run build:image`). */
export const IMAGE_RELEASES: Readonly<Record<GuestArch, ImageRelease>> = {
	x86_64: {
		bytes: 307_177_308,
		sha256: "7ded5f6e10ddd9a62555ea288a6498cee632a26ec8c612866d14053f64f0e0b8",
		buildId: "8b4c0797-b265-59c4-aade-f63a3097e792",
	},
	aarch64: {
		bytes: 286_734_102,
		sha256: "aedc47d7e2d199ab6710a943924267bcba38aef1a70d99d18a39252e80848daf",
		buildId: "551873f1-1c7c-5f50-8ccb-923090466ee7",
	},
};

/** A guest architecture as Gondolin names it. */
export type GuestArch = "x86_64" | "aarch64";

/** The packages the image adds to Alpine's base, besides the kernel and what grows the system disk. */
export const IMAGE_PACKAGES: readonly string[] = [
	// The shell and the usual command line.
	"bash",
	"bash-completion",
	"coreutils",
	"findutils",
	"grep",
	"sed",
	"gawk",
	"diffutils",
	"patch",
	"file",
	"tree",
	"less",
	"procps",
	"psmisc",
	"util-linux",
	"shadow",
	"ncurses",
	"tzdata",
	"vim",
	// Network and source control.
	"ca-certificates",
	"ca-certificates-bundle",
	"curl",
	"wget",
	"openssh-client",
	"rsync",
	"git",
	"git-lfs",
	"github-cli",
	// Searching and data.
	"jq",
	"yq",
	"ripgrep",
	"fd",
	"sqlite",
	// Archives.
	"unzip",
	"zip",
	"tar",
	"gzip",
	"xz",
	"zstd",
	"bzip2",
	// Building.
	"build-base",
	"pkgconf",
	"cmake",
	"linux-headers",
	// Languages: Node.js (Alpine's, the current LTS) with npm, Python with pip, venv, uv and its headers.
	"nodejs",
	"npm",
	"python3",
	"py3-pip",
	"py3-virtualenv",
	"python3-dev",
	"uv",
];

/** The image's build config for `arch`, as Gondolin's builder takes it (its Alpine release pinned). */
export function imageConfig(arch: GuestArch): BuildConfig {
	return {
		arch,
		distro: "alpine",
		env: { LANG: "C.UTF-8", PAGER: "less", EDITOR: "vim", PIP_DISABLE_PIP_VERSION_CHECK: "1" },
		alpine: {
			version: "3.23.7",
			kernelPackage: "linux-virt",
			kernelImage: "vmlinuz-virt",
			// The kernel, and e2fsprogs to grow the system disk at a start (`rootfs.size`).
			rootfsPackages: ["linux-virt", "e2fsprogs", "e2fsprogs-extra", ...IMAGE_PACKAGES],
			initramfsPackages: [],
			krunfwVersion: "v5.2.1",
		},
		rootfs: { label: "gondolin-root" },
	};
}

/** The guest architecture for host architecture `arch`: the host's (a VM runs guests of its own architecture). */
export function guestArchOf(arch: NodeJS.Architecture): GuestArch {
	if (arch === "x64") return "x86_64";
	if (arch === "arm64") return "aarch64";
	throw new Error(`gondolin: sandboxes don't run on ${arch}`);
}

/** The tag the image is kept under in Gondolin's store. */
export const IMAGE_TAG = `pi-roam-sandbox:${IMAGE_VERSION}`;

/** The release tarball's file name for `arch`. */
export function releaseFile(arch: GuestArch): string {
	return `pi-roam-sandbox-${IMAGE_VERSION}-${arch}.tar.gz`;
}

/** The parts of Gondolin's SDK the image needs. */
export type ImageBuilder = Pick<
	typeof import("@earendil-works/gondolin"),
	"buildAssets" | "importImageFromDirectory" | "resolveImageSelector" | "setImageRef"
>;

/** Where the image comes from: the store, a release, a build (see the file's head). */
export type ImageSources = {
	readonly builder: ImageBuilder;
	/** A folder of the plugin's for downloads and builds. */
	readonly work: string;
	readonly platform: NodeJS.Platform;
	readonly arch: GuestArch;
	/** The releases' base URL (`IMAGE_BASE_URL`; empty: none). */
	readonly baseUrl: string;
	readonly releases: Readonly<Record<GuestArch, ImageRelease>>;
	readonly fetch?: typeof fetch;
};

/** The image for this host: its build id, fetched or built once when missing (one at a time). */
export class SandboxImage {
	readonly #sources: ImageSources;
	#getting: Promise<string> | undefined;

	constructor(sources: ImageSources) {
		this.#sources = sources;
	}

	/**
	 * The image's build id when the store has it for this architecture now (a ref of one architecture answers for any
	 * other in Gondolin's lookup: its answer's own architecture is checked).
	 */
	ready(): string | undefined {
		try {
			const found = this.#sources.builder.resolveImageSelector(IMAGE_TAG, this.#sources.arch);
			return found.arch === this.#sources.arch ? found.buildId : undefined;
		} catch {
			return undefined;
		}
	}

	/**
	 * The image's build id, downloaded or built first when it isn't in the store (`onFetch` told which, before; also a
	 * caller joining a fetch under way).
	 */
	async ensure(onFetch?: (how: "downloading" | "building") => void): Promise<string> {
		const there = this.ready();
		if (there !== undefined) return there;
		onFetch?.(this.#how());
		this.#getting ??= this.#get().finally(() => {
			this.#getting = undefined;
		});
		return this.#getting;
	}

	/** How a missing image is got here: downloaded where a release is published, else built. */
	#how(): "downloading" | "building" {
		return this.#sources.baseUrl === "" ? "building" : "downloading";
	}

	async #get(): Promise<string> {
		const { baseUrl, platform, arch } = this.#sources;
		const folder = join(this.#sources.work, `image-${process.pid}-${Date.now()}`);
		// Made here, so a container's root-owned files lie in a folder of ours (removable).
		await mkdir(folder, { recursive: true, mode: 0o700 });
		try {
			let output: string;
			if (baseUrl !== "") output = await this.#download(folder);
			else if (platform === "linux") output = await this.#build(folder);
			else
				throw new Error(
					`gondolin: the sandbox image for ${arch} isn't published yet and is built only on Linux: build it there (npm run build:image) and import it here (gondolin image import <folder> --tag ${IMAGE_TAG})`,
				);
			const image = this.#sources.builder.importImageFromDirectory(output);
			this.#sources.builder.setImageRef(IMAGE_TAG, image.buildId, image.arch);
			return image.buildId;
		} finally {
			await rm(folder, { recursive: true, force: true }).catch(() => {});
		}
	}

	/** The pinned release for this architecture, downloaded into `folder`, checked and unpacked: its folder. */
	async #download(folder: string): Promise<string> {
		const { arch, baseUrl, releases } = this.#sources;
		const release = releases[arch];
		const url = `${baseUrl.replace(/\/$/, "")}/${releaseFile(arch)}`;
		const tarball = join(folder, releaseFile(arch));
		await downloadChecked(this.#sources.fetch ?? fetch, url, tarball, release);
		const output = join(folder, "image");
		await mkdir(output);
		await promisify(execFile)("tar", ["-xzf", tarball, "-C", output]);
		await rm(tarball, { force: true });
		const manifest = JSON.parse(await readFile(join(output, "manifest.json"), "utf8")) as {
			readonly buildId?: unknown;
		};
		if (manifest.buildId !== release.buildId) {
			throw new Error(`gondolin: ${url} holds image ${String(manifest.buildId)}, not the pinned ${release.buildId}`);
		}
		return output;
	}

	/** The image built with Gondolin's builder into `folder`: its output folder. */
	async #build(folder: string): Promise<string> {
		const config = imageConfig(this.#sources.arch);
		const runtime = buildRuntime();
		if (runtime === "missing") {
			throw new Error(
				"gondolin: building the sandbox image needs lz4, cpio and mke2fs (sudo apt install lz4 cpio e2fsprogs), or Docker or Podman",
			);
		}
		if (runtime !== "native") config.container = { force: true, runtime };
		const output = join(folder, "image");
		await mkdir(output);
		try {
			await this.#sources.builder.buildAssets(config, { outputDir: output, verbose: false });
		} catch (error) {
			const said = error instanceof Error ? error.message : String(error);
			throw new Error(`gondolin: the sandbox image's build failed: ${said}`);
		}
		return output;
	}
}

/**
 * Downloads `url` to `file`, refusing it unless it is exactly `release`'s size and SHA-256 (checked as it streams:
 * a longer answer is cut off at once).
 */
export async function downloadChecked(
	fetcher: typeof fetch,
	url: string,
	file: string,
	release: Pick<ImageRelease, "bytes" | "sha256">,
): Promise<void> {
	const response = await fetcher(url);
	if (!response.ok || response.body === null) throw new Error(`gondolin: ${url} answered ${response.status}`);
	const hash = createHash("sha256");
	let seen = 0;
	const check = new Transform({
		transform(chunk: Buffer, _encoding, done) {
			seen += chunk.length;
			if (seen > release.bytes) return done(new Error(`gondolin: ${url} is larger than the pinned release`));
			hash.update(chunk);
			done(null, chunk);
		},
	});
	try {
		await pipeline(
			Readable.fromWeb(response.body as import("node:stream/web").ReadableStream),
			check,
			createWriteStream(file),
		);
		if (seen !== release.bytes)
			throw new Error(`gondolin: ${url} has ${seen} bytes, not the pinned ${release.bytes}`);
		const sha256 = hash.digest("hex");
		if (sha256 !== release.sha256) throw new Error(`gondolin: ${url} has SHA-256 ${sha256}, not the pinned one`);
	} catch (error) {
		await rm(file, { force: true });
		throw error;
	}
}

/** A file's SHA-256 and size, as `IMAGE_RELEASES` pins them. */
export async function releaseOf(file: string): Promise<Pick<ImageRelease, "bytes" | "sha256">> {
	const hash = createHash("sha256");
	await pipeline(createReadStream(file), hash);
	return { bytes: (await stat(file)).size, sha256: hash.digest("hex") };
}

/** How the image is built here: natively with the host's tools, in a container, or not at all. */
function buildRuntime(): "native" | "docker" | "podman" | "missing" {
	if (["lz4", "cpio", "mke2fs"].every(onPath)) return "native";
	if (onPath("docker")) return "docker";
	if (onPath("podman")) return "podman";
	return "missing";
}

/** Whether program `name` is on `PATH` (or in the system folders mke2fs lives in). */
export function onPath(name: string): boolean {
	const dirs = [...(process.env.PATH ?? "").split(delimiter), "/usr/sbin", "/sbin"];
	return dirs.some((dir) => {
		try {
			accessSync(join(dir, name), constants.X_OK);
			return true;
		} catch {
			return false;
		}
	});
}
