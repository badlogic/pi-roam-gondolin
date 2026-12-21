// What runs on a pi-env connection, read from its frames as they pass (pi-env's `docs/protocol.md`, "Frames"): the
// requests in flight and when the last one was sent, so a sandbox knows when it is idle. Only the frames' heads and
// JSON are read; payloads (file contents, output) are skipped by length, never buffered.
//
// Busy: a command (`exec`), a terminal (`pty`, attached with `ptyAttach`) or a program (`process`) in flight. Not busy:
// a `watch` (a pane left open keeps nothing running) and pi-env's own HTTP program (`process` of `<daemon> http`,
// which `connectionFetch` keeps running between requests). Pings say nothing.

/** A frame's head: `u32 length`, `u8 type`, `u32 id`, `u32 jsonLength`. */
const HEAD = 13;

/** Frame types (pi-env's protocol). */
const REQUEST = 1;
const RESULT = 2;
const ERROR = 3;

/** The operations that keep a sandbox busy while in flight. */
const BUSY = new Set(["exec", "pty", "ptyAttach", "process"]);

/** The longest JSON read from a frame: a request's JSON is small; a longer one is skipped, its request not busy. */
const JSON_MAX = 1 << 20;

/** One direction's frames, read as they pass: each whole frame's type, id and JSON (`undefined`: not read). */
export class FrameReader {
	readonly #onFrame: (type: number, id: number, json: Record<string, unknown> | undefined) => void;
	// The head (and JSON) of the frame being read.
	#head = Buffer.alloc(0);
	// Bytes of the current frame still to skip (its payload), once its head and JSON are read.
	#skip = 0;
	// The sync line is still to come (the daemon's direction): everything up to it is noise.
	#sync: Buffer | undefined;
	#pending = Buffer.alloc(0);

	/** A reader; `sync` is the line that comes before the frames (the daemon's `PI-ENV <token>\n`), if any. */
	constructor(onFrame: (type: number, id: number, json: Record<string, unknown> | undefined) => void, sync?: string) {
		this.#onFrame = onFrame;
		this.#sync = sync === undefined ? undefined : Buffer.from(sync);
	}

	/** Reads `chunk`, the next bytes of the stream. */
	push(chunk: Uint8Array): void {
		let data = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
		if (this.#sync !== undefined) {
			this.#pending = Buffer.concat([this.#pending, data]);
			const at = this.#pending.indexOf(this.#sync);
			if (at < 0) {
				// Keep only what may still start the line.
				this.#pending = this.#pending.subarray(Math.max(0, this.#pending.length - this.#sync.length));
				return;
			}
			data = this.#pending.subarray(at + this.#sync.length);
			this.#sync = undefined;
			this.#pending = Buffer.alloc(0);
		}
		while (data.length > 0) {
			if (this.#skip > 0) {
				const n = Math.min(this.#skip, data.length);
				this.#skip -= n;
				data = data.subarray(n);
				continue;
			}
			const need = this.#need();
			const take = Math.min(need - this.#head.length, data.length);
			this.#head = Buffer.concat([this.#head, data.subarray(0, take)]);
			data = data.subarray(take);
			if (this.#head.length < need) continue;
			if (need === HEAD && this.#jsonLength() > 0 && this.#jsonLength() <= JSON_MAX) continue;
			this.#frame();
		}
	}

	/** How many bytes of the current frame are read before it is told: its head, then its JSON when small. */
	#need(): number {
		if (this.#head.length < HEAD) return HEAD;
		const json = this.#jsonLength();
		return json <= JSON_MAX ? HEAD + json : HEAD;
	}

	/** The current frame's JSON length (its head read). */
	#jsonLength(): number {
		return this.#head.readUInt32BE(9);
	}

	/** Tells the frame whose head (and JSON) are read, and skips the rest of it. */
	#frame(): void {
		const length = this.#head.readUInt32BE(0);
		const type = this.#head.readUInt8(4);
		const id = this.#head.readUInt32BE(5);
		const jsonLength = this.#jsonLength();
		let json: Record<string, unknown> | undefined;
		let read = 9;
		if (this.#head.length > HEAD) {
			read += jsonLength;
			try {
				const parsed: unknown = JSON.parse(this.#head.subarray(HEAD).toString("utf8"));
				if (typeof parsed === "object" && parsed !== null) json = parsed as Record<string, unknown>;
			} catch {
				// Not ours to judge: the daemon answers it.
			}
		}
		this.#skip = Math.max(0, length - read);
		this.#head = Buffer.alloc(0);
		this.#onFrame(type, id, json);
	}
}

/** What runs on one connection: its requests in flight that keep the sandbox busy, and its last request's time. */
export class ConnectionActivity {
	/** The busy requests in flight, by id. */
	readonly #busy = new Set<number>();
	readonly #now: () => number;
	/** When the client last sent a request (any operation). */
	lastRequest: number;
	readonly client: FrameReader;
	readonly daemon: FrameReader;

	/** The activity of a connection to the daemon `daemon` (its path, to tell its own HTTP program), with clock `now`. */
	constructor(daemon: string, token: string, now: () => number = Date.now) {
		this.#now = now;
		this.lastRequest = now();
		this.client = new FrameReader((type, id, json) => {
			if (type !== REQUEST) return;
			this.lastRequest = this.#now();
			if (json !== undefined && isBusy(json, daemon)) this.#busy.add(id);
		});
		this.daemon = new FrameReader((type, id) => {
			if (type === RESULT || type === ERROR) this.#busy.delete(id);
		}, `PI-ENV ${token}\n`);
	}

	/** Whether a busy request is in flight. */
	get busy(): boolean {
		return this.#busy.size > 0;
	}
}

/** Whether request `json` keeps the sandbox busy while in flight: see the file's head. */
function isBusy(json: Record<string, unknown>, daemon: string): boolean {
	const op = json.op;
	if (typeof op !== "string" || !BUSY.has(op)) return false;
	if (op !== "process") return true;
	const argv = json.argv;
	return !(Array.isArray(argv) && argv[0] === daemon && argv[1] === "http");
}
