// `npm run dev:pi-roam -- <local release folder>`: adds Pi Roam as a development dependency from a local release
// (`npm run release:roam:local -- --out <folder>` in a Pi Roam checkout), until Pi Roam is on npm. It writes the
// release's tarballs into package.json (Pi Roam as a dev dependency, its workspace packages as overrides), installs,
// and puts package.json back as it was: the file never names a path of one machine, so Pi Roam's own install of this
// plugin (`npm install --omit=dev`) needs nothing but npm. A later plain `npm install` drops Pi Roam again: run this
// after it.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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
const original = readFileSync("package.json", "utf8");
const pkg = JSON.parse(original);
const overrides = {};
for (const file of readdirSync(tarballs)) {
	const match = /^earendil-works-(.+)-\d+\.\d+\.\d+.*\.tgz$/.exec(file);
	if (match === null) continue;
	const name = `@earendil-works/${match[1]}`;
	const spec = `file:${join(tarballs, file)}`;
	if (name === "@earendil-works/pi-roam") pkg.devDependencies = { ...pkg.devDependencies, [name]: spec };
	else if (pkg.dependencies?.[name] !== undefined) pkg.dependencies[name] = spec;
	else overrides[name] = spec;
}
pkg.overrides = { ...pkg.overrides, ...overrides };
try {
	writeFileSync("package.json", `${JSON.stringify(pkg, null, "\t")}\n`);
	execFileSync("npm", ["install", "--ignore-scripts"], { stdio: "inherit" });
} finally {
	writeFileSync("package.json", original);
}
