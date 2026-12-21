// Which of Gondolin's VM backends a sandbox runs on, per system, chosen here rather than left to Gondolin's guess so
// each system's needs are plain and checked before a start:
//
// - Linux x86_64: krun on KVM (read and write access to /dev/kvm; the runner comes with Gondolin's npm package).
// - macOS on Apple silicon: krun on Hypervisor.framework (the runner comes with Gondolin's npm package, signed with
//   the hypervisor entitlement, which Gondolin checks before it boots).
// - Linux arm64: QEMU with KVM (Gondolin publishes no krun runner for it): `qemu-system-aarch64`.
// - macOS on Intel: QEMU with HVF: `qemu-system-x86_64` (Homebrew's).
// - Anything else (Windows): none.

import { accessSync, constants } from "node:fs";
import { onPath } from "./image.ts";

/** A VM backend as Gondolin names it (`sandbox.vmm`). */
export type Vmm = "krun" | "qemu";

/** The backend for a host, and what it needs that may be missing (`problem`: a sentence to act on, or none). */
export type Backend = { readonly vmm: Vmm; readonly problem: string | undefined };

/** What a backend check reads of the host: its system, architecture, `/dev/kvm` and programs on `PATH`. */
export type Host = {
	readonly platform: NodeJS.Platform;
	readonly arch: NodeJS.Architecture;
	readonly kvm: () => boolean;
	readonly program: (name: string) => boolean;
};

/** This machine, as a backend check reads it. */
export const THIS_HOST: Host = {
	platform: process.platform,
	arch: process.arch,
	kvm: () => {
		try {
			accessSync("/dev/kvm", constants.R_OK | constants.W_OK);
			return true;
		} catch {
			return false;
		}
	},
	program: onPath,
};

/** The backend for `host` (see the file's head); throws for a system Gondolin doesn't run on. */
export function backendOf(host: Host): Backend {
	const { platform, arch } = host;
	if (platform === "linux" && arch === "x64") {
		const problem = host.kvm()
			? undefined
			: "Sandboxes need read and write access to /dev/kvm: add Pi's user to the kvm group (sudo usermod -aG kvm <user>) and restart Pi.";
		return { vmm: "krun", problem };
	}
	if (platform === "darwin" && arch === "arm64") return { vmm: "krun", problem: undefined };
	if (platform === "linux" && arch === "arm64") {
		if (!host.program("qemu-system-aarch64"))
			return { vmm: "qemu", problem: "Sandboxes here need QEMU: sudo apt install qemu-system-arm." };
		const problem = host.kvm() ? undefined : "Sandboxes need read and write access to /dev/kvm (the kvm group).";
		return { vmm: "qemu", problem };
	}
	if (platform === "darwin" && arch === "x64") {
		const problem = host.program("qemu-system-x86_64") ? undefined : "Sandboxes here need QEMU: brew install qemu.";
		return { vmm: "qemu", problem };
	}
	throw new Error(`gondolin: sandboxes don't run on ${platform} ${arch}`);
}
