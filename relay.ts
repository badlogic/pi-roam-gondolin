// The server's relay for every pi-env channel into a sandbox: the VMs run in the server's process (Gondolin's
// controller), so each connection (the server's own, through its connector, and each session worker's) runs through one
// local socket of the server's, in a short private folder (Unix socket paths take about 100 bytes). A connection sends
// one line, `<ticket> <token>\n`, and gets `ok\n` and then the daemon's bytes, or `error <reason>\n`. A ticket is random,
// one per holder of a sandbox; revoking it, or closing a holder's or a sandbox's channels, ends its connections at
// once, those still opening included. The socket is no boundary between processes of the server's OS user (as with
// the SSH hosts' and Radius machines' sockets): the tickets are what a holder is admitted for.

import { createHash, randomBytes } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Transport, TransportEvents } from "@earendil-works/pi-roam/v1/server";
import type { Target } from "./own.ts";

/** What a ticket stands for: its holder's key and sandbox. */
export type Ticketed = { readonly key: string; readonly sandbox: string };

/** Opens `ticketed`'s channel for the pi-env session `token`; `signal` aborts an opening its connection left. */
export type OpenChannel<T extends Ticketed> = (
	ticketed: T,
	token: string,
	events: TransportEvents,
	signal: AbortSignal,
) => Promise<Transport>;

/** The longest line a connection sends: a ticket (64), a space and a token (64). */
const LINE_MAX = 200;

/** The relay: see the file's head. */
export class Relay<T extends Ticketed> {
	readonly socket: string;
	readonly #server: Server;
	readonly #dir: string;
	readonly #tickets = new Map<string, T>();
	readonly #byKey = new Map<string, string>();
	// Each holder's connections, opening or open, by its key.
	readonly #open = new Map<string, Set<Socket>>();

	private constructor(socket: string, server: Server, dir: string) {
		this.socket = socket;
		this.#server = server;
		this.#dir = dir;
	}

	/** Starts the relay of the Pi whose data directory is `dataDir`, opening channels with `open`. */
	static async start<T extends Ticketed>(dataDir: string, open: OpenChannel<T>): Promise<Relay<T>> {
		const name = `pi-gondolin-${createHash("sha256").update(dataDir).digest("hex").slice(0, 8)}`;
		const dir = join(tmpdir(), name);
		// Made new, private, by this process: what a crashed server left there goes first.
		await rm(dir, { recursive: true, force: true });
		await mkdir(dir, { mode: 0o700 });
		const socket = join(dir, "relay.sock");
		const relay: Relay<T> = new Relay(
			socket,
			createServer((client) => relay.#serve(client, open)),
			dir,
		);
		await new Promise<void>((resolve, reject) => {
			relay.#server.once("error", reject);
			relay.#server.listen(socket, () => resolve());
		});
		return relay;
	}

	/** The target of `ticketed`'s holder: the socket and its ticket, the same while it isn't revoked. */
	issue(ticketed: T): Target {
		let ticket = this.#byKey.get(ticketed.key);
		if (ticket === undefined) {
			ticket = randomBytes(32).toString("hex");
			this.#byKey.set(ticketed.key, ticket);
			this.#tickets.set(ticket, ticketed);
		}
		return { socket: this.socket, ticket };
	}

	/** Revokes holder `key`'s ticket and closes its connections. */
	revoke(key: string): void {
		const ticket = this.#byKey.get(key);
		if (ticket !== undefined) this.#tickets.delete(ticket);
		this.#byKey.delete(key);
		this.close(key);
	}

	/** Revokes every ticket of sandbox `sandbox`, closing their connections. */
	revokeSandbox(sandbox: string): void {
		for (const ticketed of [...this.#tickets.values()]) if (ticketed.sandbox === sandbox) this.revoke(ticketed.key);
	}

	/** Closes holder `key`'s connections, opening or open; its ticket stays. */
	close(key: string): void {
		for (const client of this.#open.get(key) ?? []) client.destroy();
	}

	/** Closes the socket and every connection through it, and removes its folder. */
	async end(): Promise<void> {
		for (const key of this.#open.keys()) this.close(key);
		await new Promise<void>((resolve) => this.#server.close(() => resolve()));
		await rm(this.#dir, { recursive: true, force: true });
	}

	/** Serves one connection: its line, then the sandbox's channel. */
	#serve(client: Socket, open: OpenChannel<T>): void {
		let transport: Transport | undefined;
		const opening = new AbortController();
		let head = Buffer.alloc(0);
		const onHead = (chunk: Buffer) => {
			head = Buffer.concat([head, chunk]);
			const end = head.indexOf("\n");
			// A line longer than any ticket and token is no relay connection's.
			if (end < 0 && head.length > LINE_MAX) client.destroy();
			if (end < 0) return;
			client.off("data", onHead);
			client.pause();
			const [ticket = "", token = ""] = head.subarray(0, end).toString("utf8").split(" ");
			const rest = head.subarray(end + 1);
			void this.#connect(client, open, ticket, token, opening.signal).then((opened) => {
				transport = opened;
				if (opened === undefined) return;
				if (rest.length > 0) opened.write(rest);
				client.on("data", (data: Buffer) => opened.write(data));
				client.resume();
			});
		};
		client.on("data", onHead);
		client.on("error", () => client.destroy());
		client.on("close", () => {
			opening.abort();
			void transport?.close();
		});
	}

	/** Opens ticket `ticket`'s channel for `token` with its bytes to `client`, answering the connection's line. */
	async #connect(
		client: Socket,
		open: OpenChannel<T>,
		ticket: string,
		token: string,
		signal: AbortSignal,
	): Promise<Transport | undefined> {
		const ticketed = this.#tickets.get(ticket);
		if (ticketed === undefined || !/^[0-9a-f]{1,64}$/.test(token)) {
			client.end("error stale\n");
			return undefined;
		}
		const held = this.#open.get(ticketed.key) ?? new Set();
		this.#open.set(ticketed.key, held.add(client));
		client.on("close", () => {
			held.delete(client);
			if (held.size === 0 && this.#open.get(ticketed.key) === held) this.#open.delete(ticketed.key);
		});
		// The daemon's bytes go after the `ok` line: what comes before it waits.
		let early: Uint8Array[] | undefined = [];
		const events: TransportEvents = {
			data: (chunk) => {
				if (early !== undefined) early.push(chunk);
				else if (!client.destroyed) client.write(chunk);
			},
			log: () => {},
			end: () => client.end(),
		};
		try {
			const transport = await open(ticketed, token, events, signal);
			// Closed while the channel opened (its holder left, or was revoked).
			if (client.destroyed) {
				void transport.close();
				return undefined;
			}
			client.write("ok\n");
			for (const chunk of early) client.write(chunk);
			early = undefined;
			return transport;
		} catch (error) {
			// One line: the reason's words, which the holder's connection reports (the sandbox's own words, no secret).
			const words = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").slice(0, 500);
			if (!client.destroyed) client.end(`error ${words}\n`);
			return undefined;
		}
	}
}
