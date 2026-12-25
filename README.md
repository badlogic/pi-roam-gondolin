# Gondolin sandboxes

A Pi Roam plugin: a **Gondolin sandbox** is a machine whose agents work inside a Linux micro-VM
([Gondolin](https://github.com/earendil-works/gondolin), Earendil's local sandbox) on the machine your Pi runs on
(This device). The VM sees only the folders you link in, reaches only the hosts you allow, and gets your secrets only
as placeholders. A session's coding tools, terminals and Files work in it as they do on This device or an SSH host.

## Install

Needs Pi Roam 1.13 or newer (`@earendil-works/pi-roam` on npm). On 1.12 sandboxes work, but agents get none of the tools
over them. Into a running Pi: **Add plugin** on the Plugins page with this repository's address
(`https://github.com/badlogic/pi-roam-gondolin`), or from a terminal on the Pi's machine:

```sh
pi-roam plugin install https://github.com/badlogic/pi-roam-gondolin
```

Pi Roam installs its dependencies (`npm install --omit=dev`): Gondolin (`@earendil-works/gondolin` 0.15.0, with its
platform packages: the daemon `gondolind` and, on Linux x86_64 and Apple silicon, the krun runner) and pi-env's
published daemons (`@earendil-works/pi-env` 1.11.0, for the static Linux daemon that runs in the guest). Gondolin is
loaded as it is installed (`chord.external`), not bundled. See "Requirements" for what the machine needs.

## Setting one up

1. **Settings → + New → Gondolin sandbox** (under "Machines"), at the place it should apply to (Global for every
   project). You need Use of This device there: the sandbox links This device's folders and runs there.
2. **Folders**: Add folder, then the folder on This device (`/home/me/code/app`), the folder in the sandbox (it
   follows the host folder's name, `/workspace/app`, until you edit it), and **Read only** (the default) or **Read and
   write**. Nothing else of This device exists in the sandbox.
3. **Secrets**: Add secret, then the environment variable's name (`GITHUB_TOKEN`), the hosts it is sent to
   (`api.github.com github.com`) and its value. The value goes to Pi when you leave its field and into Pi's vault when
   you make or save; it is never shown again: not on a page, not to an agent, not in a log. In the sandbox the
   variable holds only a placeholder; Gondolin puts the real value into the HTTPS requests to the secret's hosts on
   the way out (headers, Basic auth included), and every other host gets the placeholder.
4. **Network**: the allowed hosts, one per line, prefilled with the defaults below; trim or extend them, or **Use the
   default hosts** again. Empty: no network at all. Only HTTP and HTTPS leave the VM (each request's host is checked,
   internal addresses are blocked, TLS is intercepted with Gondolin's CA, which the guest trusts), so git works over
   HTTPS, not SSH.
5. **Size**: memory (2048 MiB), processors (2), system disk (8 GiB), and stop after idle minutes (15; 0 keeps it
   running while Pi runs).
6. **Start** in its Settings (or just use it: the first use starts it). The state says what happens: Downloading the
   sandbox image (the first time on a machine, a minute or two), Starting the VM, Running. A failure says what to do,
   with its own words under Details.
7. **Try it** runs `uname -a; node -v; npm -v; python3 --version; git --version` in the VM and shows the output.
8. **Use it in a session**: under **Where it works** when you start a session (or **Change location…** in one), pick
   the sandbox among the machines, then a folder in it (`/workspace/app`, `/root`).

Settings also has **Restart**, **Stop now** and **Reset system disk** (a new system disk from the image: what was
installed in it goes). Changing what the VM runs (folders, secrets, network, size) restarts it at its next use.

Default hosts: `registry.npmjs.org`, `registry.yarnpkg.com`, `repo.yarnpkg.com`, `nodejs.org`, `jsr.io`,
`deno.land`, `pypi.org`, `files.pythonhosted.org`, `dl-cdn.alpinelinux.org`, `crates.io`, `index.crates.io`,
`static.crates.io`, `static.rust-lang.org`, `sh.rustup.rs`, `proxy.golang.org`, `sum.golang.org`, `github.com`,
`api.github.com`, `codeload.github.com`, `objects.githubusercontent.com`, `raw.githubusercontent.com`,
`release-assets.githubusercontent.com`, `gist.githubusercontent.com`, `gitlab.com`.

Refused: guest folders `/`, `/proc`, `/sys`, `/dev`, `/run`, `/data`, `/etc/gondolin`, `/opt/pi-roam`, `/tmp`,
`/var/tmp`, `/var/cache`, `/var/log` and below them; a host folder that is missing, or is or holds Pi's own data; a
folder in the sandbox twice; a secret named like the guest's own variables (`HOME`, `PATH`, …, `GONDOLIN_*`) or twice.

## Lifecycle

- **Starts** with Start, or at its first use (a command, a terminal or a file a session's agent or a person reaches
  in it). A sandbox's first start makes its system disk from the image, in under a second.
- **Runs** while it is used: a command, an attached terminal or a running program keeps it up, and so does any
  request within its idle minutes.
- **Stops** after its idle minutes unused, with Stop now, when a change of its settings needs a new VM, on Reset,
  when it is deleted, and when the plugin stops (an Apply of it, Pi's shutdown). A stop flushes the guest's disk
  first; programs in kept terminals end with it; the next use starts it again.
- **Keeps** its system disk (`/`: `/root`, `/etc`, what `apk add` installed) across stops, in Pi's data folder
  (`<data>/badlogic.gondolin/sandboxes/<sandbox>/disk.qcow2`). `/tmp`, `/var/tmp`, `/var/cache` and `/var/log` live
  in memory. Deleting the sandbox removes its folder and its secrets.

## The image

One image, the plugin's own, so nobody picks one: Gondolin's Alpine Linux 3.23 build with

- the shell and command line: bash, coreutils, findutils, grep, sed, gawk, diffutils, patch, file, tree, less,
  procps, psmisc, util-linux, vim;
- source control and network: git with LFS, the GitHub CLI (`gh`), curl, wget, ca-certificates, OpenSSH's client,
  rsync;
- search and data: ripgrep, fd, jq, yq, sqlite; archives: zip, unzip, tar, gzip, xz, zstd, bzip2;
- building: gcc, g++, make, cmake, pkgconf, the kernel headers (`build-base`, `linux-headers`);
- languages: Node.js 24 (the current LTS) with npm 11, Python 3.12 with pip, venv, virtualenv, its headers and uv.

About 750 MB in a 1 GB root file system. Rust and Go are not in it: install them in the sandbox (rustup's and Go's
hosts are allowed by default).

- **Where it comes from**: release [v0.1.0](https://github.com/badlogic/pi-roam-gondolin/releases/tag/v0.1.0) of
  this repository, one tarball per architecture (`pi-roam-sandbox-0.1.0-x86_64.tar.gz`, 293 MB;
  `pi-roam-sandbox-0.1.0-aarch64.tar.gz`, 274 MB) and `SHA256SUMS`. A sandbox's first start on a machine downloads
  the one for the machine's architecture, refuses it unless its size, SHA-256 and Gondolin build id are the ones
  pinned in `image.ts` (`IMAGE_RELEASES`), and imports it.
- **Where it is kept**: Gondolin's image store (`~/.cache/gondolin/images`) as `pi-roam-sandbox:0.1.0`, once per
  machine. A system disk stays on the image it was made from while that image is in the store; Reset makes it anew
  from the current one.
- **How to rebuild it**: the packages and the Alpine release are `IMAGE_PACKAGES` and `imageConfig` in `image.ts`.
  `npm run build:image -- <out folder> [x86_64] [aarch64]` builds each with Gondolin's builder (in Docker or Podman
  where `lz4`, `cpio` and `e2fsprogs` are missing; aarch64 builds on x86_64 too, nothing of it runs), packs the
  tarballs, imports the host's into the store and prints the pins. For a new image: raise `IMAGE_VERSION`, paste the
  pins into `IMAGE_RELEASES`, set `IMAGE_BASE_URL` to the new release's download address, and upload the tarballs
  there. Builds are not byte-reproducible: the pins name the very tarballs uploaded. Without `IMAGE_BASE_URL`, Linux
  builds the image itself at the first start; a Mac never does (it would need e2fsprogs and a container).

## For agents

A sandbox is a machine, so with Work on it your coding tools and terminals run in it, as root in an Alpine Linux
guest, `~` being `/root`. Find sandboxes with `pi__things__workspace__things({ kind: "badlogic__gondolin__sandbox" })`
(or every machine with `"pi__environments__machine"`) and move with `pi__sessions__session__configure({ location: {
machine, folder } })`. That tool is one of the Session tools, which a place can leave out: without it, ask a person to
change the session's location. Only the folders the sandbox links in are This
device's; the network reaches only its allowed hosts, over HTTP(S). A secret is an environment variable holding a
placeholder: use it as the value (`curl -H "Authorization: Bearer $GITHUB_TOKEN" …`), and it works for its hosts.

The tools over sandboxes (code mode, `api("badlogic__gondolin__sandbox")`) come from a set, **Sandbox tools**
(`badlogic.gondolin.tools`): one at Global with every tool on. Settings → Things → Agent tools → Sandbox tools switches
single ones off for a place and everything below it (Override here), or takes them out (Disable here). A closed place
(Inherit things off) has none until somebody lets the set in or makes one there. Working in a sandbox never depends on it.

With the tools, what agents may do with a sandbox is its two ticks for them, both at Admin (an elevation): agents that
only work in a sandbox neither read nor change it, nor disable, move or delete it.

- `config` (Inspect): its settings (folders, secrets' names and
  hosts, never their values, allowed hosts, size, idle minutes), its VM's state and last problem, and whether you may
  manage it.
- `configure`, `make`, `start`, `stop`, `restart`, `reset`, `try_it` (Manage).
  `configure`, `make` and `reset` also need Work on This device where you are, checked on the server as Use is for
  people: a project that hides This device keeps its agents from linking in This device's folders. `configure` takes
  each field only when given (`mounts` and `allowedHosts` replace their lists); `secrets` lists those to keep, with
  their hosts. Agents never hand Pi a secret's value: a person adds one in Settings.

```ts
const boxes = await tools.pi__things__workspace__things({ kind: "badlogic__gondolin__sandbox" });
const box = boxes.find((b) => b.may.includes("work"));
if (box === undefined) return "no sandbox I may work in here";
// Without Session tools here there is no such tool: ask a person to change the session's location to this.
if (!("pi__sessions__session__configure" in tools)) return { machine: box.thing, folder: "/workspace/app" };
await tools.pi__sessions__session__configure({ location: { machine: box.thing, folder: "/workspace/app" } });
```

## Requirements: the VM backend, per system

Chosen per system in `backend.ts`, never left to a guess, and checked before a start:

| This device | Backend | Needs |
| --- | --- | --- |
| Linux x86_64 | krun on KVM | read and write access to `/dev/kvm` (the `kvm` group: `sudo usermod -aG kvm "$USER"`, then restart Pi); the runner comes with Gondolin's npm package |
| macOS, Apple silicon | krun on Hypervisor.framework | nothing more: the runner comes with Gondolin's npm package (`@earendil-works/gondolin-krun-runner-darwin-arm64`), signed with the hypervisor entitlement, which Gondolin checks before it boots |
| Linux arm64 | QEMU with KVM | `sudo apt install qemu-system-arm` and `/dev/kvm` (Gondolin publishes no krun runner for it) |
| macOS, Intel | QEMU with HVF | `brew install qemu` |
| Windows | none | Gondolin has no Windows host |

The guest runs pi-env's daemon for Linux, statically linked (Alpine has no glibc), linked in read-only at
`/opt/pi-roam`: Pi Roam's own where it is static (a release's), else the published one this plugin depends on.

## Security notes

- **Every VM has an explicit allow-list.** Gondolin's own default is open egress: without HTTP hooks (the SDK without
  `allowedHosts`, the CLI without `--allow-host`) a guest reaches every public host. And on Gondolin 0.15.0's krun
  runner a VM started without a network device (`netEnabled: false`) is not cut off: libkrun's transparent socket
  impersonation hands the guest the host's own sockets, unmediated (a guest reached `http://1.1.1.1` that way;
  Gondolin's newer releases refuse such a VM). So the plugin starts every VM, the system disk's included, through
  one guard (`network.ts`): Gondolin's declarative policy (`createHttpHooks`) with the sandbox's list, never
  `netEnabled: false`, and never an empty list: no host allowed is the one host `deny-all.invalid`, which never
  resolves, so the daemon's default for a missing list (every host) can't apply either. The daemon enforces it the
  same on every backend (krun on Linux and macOS, QEMU). Tests check the list the daemon receives for every VM a
  sandbox starts, and on Linux that a VM with no host allowed gets no answer from `http://1.1.1.1` or
  `https://example.com`.
- Secrets never enter the guest: only placeholders do. Their values stay in Pi's vault and in the server's memory for
  a VM's start.
- A sandbox can't link in Pi's own data or state folders, or a folder holding them.

## Limits

- A crash of Pi's server stops its VMs at once (Gondolin's daemon exits with its controller): what the guest had not
  flushed may be lost; its journal keeps the disk consistent.
- An Apply of this plugin restarts every running sandbox's VM.

## Develop

Pi Roam is a development dependency from npm (`@earendil-works/pi-roam` 1.11.0, its types, `pi-roam plugin check`
and the test loaders) and a peer (`^1.11.0`): Pi Roam's own install of this plugin (`npm install --omit=dev`) leaves it
out and uses the running Pi's.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test          # unit tests; with /dev/kvm also the VM and end-to-end tests (GONDOLIN_TESTS=0 skips those)
npm run test:page
npm run build:image -- <out folder> [x86_64] [aarch64]   # the image's release tarballs and their pins
```
