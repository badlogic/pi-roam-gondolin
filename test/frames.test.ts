// What runs on a pi-env connection, read from its frames: busy while a command, a terminal or a program is in flight,
// not for a watch or pi-env's own HTTP program; the payloads skipped whatever the chunks.
import assert from "node:assert/strict";
import { it } from "node:test";
import { ConnectionActivity, FrameReader } from "../frames.ts";

/** A frame as pi-env writes it. */
function frame(type: number, id: number, json: object, payload = Buffer.alloc(0)): Buffer {
	const body = Buffer.from(JSON.stringify(json));
	const head = Buffer.alloc(13);
	head.writeUInt32BE(9 + body.length + payload.length, 0);
	head.writeUInt8(type, 4);
	head.writeUInt32BE(id, 5);
	head.writeUInt32BE(body.length, 9);
	return Buffer.concat([head, body, payload]);
}

/** `bytes` pushed one byte at a time. */
function byteByByte(reader: FrameReader, bytes: Buffer): void {
	for (let i = 0; i < bytes.length; i++) reader.push(bytes.subarray(i, i + 1));
}

it("reads frames across chunks, skipping payloads", () => {
	const seen: [number, number, unknown][] = [];
	const reader = new FrameReader((type, id, json) => void seen.push([type, id, json]));
	const bytes = Buffer.concat([
		frame(1, 1, { op: "writeFile", path: "/a" }, Buffer.alloc(100_000, 7)),
		frame(6, 0, {}),
		frame(1, 2, { op: "exec", command: "ls" }),
	]);
	byteByByte(reader, bytes.subarray(0, 50));
	reader.push(bytes.subarray(50));
	assert.deepEqual(seen, [
		[1, 1, { op: "writeFile", path: "/a" }],
		[6, 0, {}],
		[1, 2, { op: "exec", command: "ls" }],
	]);
});

it("skips the daemon's noise before its sync line", () => {
	const seen: number[] = [];
	const reader = new FrameReader((_type, id) => void seen.push(id), "PI-ENV abc\n");
	reader.push(Buffer.from("motd: hello\nPI-E"));
	reader.push(Buffer.concat([Buffer.from("NV abc\n"), frame(2, 5, {})]));
	assert.deepEqual(seen, [5]);
});

it("is busy while a command runs, not for a watch or pi-env's HTTP program", () => {
	let now = 1000;
	const activity = new ConnectionActivity("/opt/pi-roam/pi-env", "t0", () => now);
	activity.daemon.push(Buffer.from("PI-ENV t0\n"));
	now = 2000;
	activity.client.push(frame(1, 1, { op: "watch", path: "/" }));
	activity.client.push(frame(1, 2, { op: "process", argv: ["/opt/pi-roam/pi-env", "http", "--token", "x"] }));
	assert.equal(activity.busy, false);
	assert.equal(activity.lastRequest, 2000);
	activity.client.push(frame(1, 3, { op: "exec", command: "sleep 100" }));
	assert.equal(activity.busy, true);
	activity.daemon.push(frame(4, 3, { kind: "output" }, Buffer.from("x")));
	assert.equal(activity.busy, true);
	activity.daemon.push(frame(2, 3, { exitCode: 0 }));
	assert.equal(activity.busy, false);
	activity.client.push(frame(1, 4, { op: "pty", cwd: "/root", cols: 80, rows: 24 }));
	assert.equal(activity.busy, true);
	activity.daemon.push(frame(3, 4, { code: "aborted" }));
	assert.equal(activity.busy, false);
});
