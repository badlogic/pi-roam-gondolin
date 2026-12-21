// `npm run dev:pi-roam -- <local release folder>`: adds Pi Roam as a development dependency from a local release
// (`npm run release:roam:local -- --out <folder>` in a Pi Roam checkout), until Pi Roam is on npm. Its tarballs are
// installed without saving them (`npm install --no-save`), so package.json names no path of one machine and Pi Roam's
// own install of this plugin (`npm install --omit=dev`) needs nothing but npm. A later plain `npm install` drops them
// again: run this after it.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const folder = process.argv[2];
if (folder === undefined) {
	console.error("usage: npm run dev:pi-roam -- <local release folder (with tarballs/)>");
	process.exit(2);
}
const tarballs = join(resolve(folder), "tarballs");
if (!existsSync(tarballs)) {
	console.error(`no tarballs/ in ${folder}`);
	process.exit(2);
}
// Pi Roam and every workspace package it was released with (chord, pi-env, ...): unpublished, or newer than npm's.
const files = readdirSync(tarballs)
	.filter((file) => file.startsWith("earendil-works-") && file.endsWith(".tgz"))
	.map((file) => join(tarballs, file));
execFileSync("npm", ["install", "--no-save", "--ignore-scripts", "--legacy-peer-deps", ...files], { stdio: "inherit" });
