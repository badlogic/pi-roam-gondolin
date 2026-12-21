// The VM backend per system, chosen explicitly: krun on Linux x86_64 (with /dev/kvm) and on Apple silicon, QEMU on
// Linux arm64 and Intel Macs, each saying what is missing; nothing on other systems.
import assert from "node:assert/strict";
import { it } from "node:test";
import { backendOf, type Host } from "../backend.ts";

/** A host of `platform` and `arch` with /dev/kvm when `kvm`, and the programs in `programs`. */
function host(platform: NodeJS.Platform, arch: NodeJS.Architecture, kvm: boolean, programs: string[] = []): Host {
	return { platform, arch, kvm: () => kvm, program: (name) => programs.includes(name) };
}

it("runs krun on KVM on Linux x86_64, and says how to get /dev/kvm", () => {
	assert.deepEqual(backendOf(host("linux", "x64", true)), { vmm: "krun", problem: undefined });
	const without = backendOf(host("linux", "x64", false));
	assert.equal(without.vmm, "krun");
	assert.match(without.problem ?? "", /\/dev\/kvm.*kvm group/);
});

it("runs krun on Apple silicon, whatever QEMU there is", () => {
	assert.deepEqual(backendOf(host("darwin", "arm64", false)), { vmm: "krun", problem: undefined });
	assert.deepEqual(backendOf(host("darwin", "arm64", false, ["qemu-system-aarch64"])), {
		vmm: "krun",
		problem: undefined,
	});
});

it("runs QEMU on Linux arm64 and Intel Macs, saying what to install", () => {
	assert.match(backendOf(host("linux", "arm64", true)).problem ?? "", /apt install qemu-system-arm/);
	assert.deepEqual(backendOf(host("linux", "arm64", true, ["qemu-system-aarch64"])), {
		vmm: "qemu",
		problem: undefined,
	});
	assert.match(backendOf(host("darwin", "x64", false)).problem ?? "", /brew install qemu/);
	assert.deepEqual(backendOf(host("darwin", "x64", false, ["qemu-system-x86_64"])), {
		vmm: "qemu",
		problem: undefined,
	});
});

it("runs nowhere else", () => {
	assert.throws(() => backendOf(host("win32", "x64", false)), /don't run on win32/);
});
