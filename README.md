# Gondolin sandboxes

Gondolin sandboxes as machines: a session's agents work inside a Linux micro-VM
([Gondolin](https://github.com/earendil-works/gondolin), Earendil's sandbox) on this Pi's own machine (This device),
with only the folders, secrets and network hosts you allow. Their coding tools, terminals and Files run in the VM as
they run on This device or an SSH host.

## What it adds

- **Gondolin sandbox** (kind `badlogic.gondolin.sandbox`, a machine: `pi.environments.machine`; configuration). It
  lives at a place and applies there and below, like an SSH host. Its ticks are the machines' (See, Use, Work here)
  and its own:
  - Edit (`edit`, people, Editor): see its settings and its VM's state, change the settings, stop the VM, reset its
    system disk. Making a sandbox, changing its settings and resetting it also need Use of This device at the place
    (the machine rule): its folders are This device's and the VM runs there.
  - Inspect (`inspect`, agents, Admin): its settings and its VM's state.
  - Manage (`manage`, agents, Admin): what Edit gives people; changing the settings and resetting also need Work on
    This device at the place (the machine rule, as Use for people). Agents make one at Admin, with Work on This device.
- **The VM** runs on This device, controlled from Pi's server process, one per sandbox. pi-env's daemon runs in it,
  linked in read-only at `/opt/pi-roam`, so the sandbox is a machine as an SSH host is: commands, files, kept
  terminals, file search, and HTTP requests from the guest (`pi-env http`, with a pi-env that has it).

## Making one

New in a place's Settings, "Gondolin sandbox" under "Machines". The form, top to bottom (Settings shows the same):

1. **Where it runs**, said once: a Linux VM on this Pi's own machine; the folders are that machine's.
2. **Folders**: Add folder, then the folder on This device (`/home/me/code/app`), the folder in the sandbox (it
   follows the host folder's name, `/workspace/app`, until you edit it), and Read only or Read and write (read only
   by default). Nothing else of This device is visible in the sandbox.
3. **Secrets**: Add secret, then the environment variable's name (`GITHUB_TOKEN`), the hosts it is sent to
   (`api.github.com github.com`), and its value. The value goes to Pi when you leave its field and into Pi's vault
   when you make or save; it is never shown again, not on a page, not to an agent, not in a log. The agent sees only
   a placeholder in the variable; Gondolin puts the real value into its HTTPS requests to the secret's hosts on the
   way out (headers, including Basic auth), and every other host gets the placeholder.
4. **Network**: the allowed hosts, one per line, prefilled with the defaults below; trim or extend them, or Use the
   default hosts again. Empty: no network at all.
5. **Size**: memory (2048 MiB), processors (2), system disk (8 GiB), stop after idle minutes (15; 0 keeps it running
   while Pi runs).

Default hosts: `registry.npmjs.org`, `registry.yarnpkg.com`, `repo.yarnpkg.com`, `nodejs.org`, `jsr.io`,
`deno.land`, `pypi.org`, `files.pythonhosted.org`, `dl-cdn.alpinelinux.org`, `crates.io`, `index.crates.io`,
`static.crates.io`, `static.rust-lang.org`, `sh.rustup.rs`, `proxy.golang.org`, `sum.golang.org`, `github.com`,
`api.github.com`, `codeload.github.com`, `objects.githubusercontent.com`, `raw.githubusercontent.com`,
`release-assets.githubusercontent.com`, `gist.githubusercontent.com`, `gitlab.com`. Only HTTP and HTTPS leave the
VM: Gondolin checks each request's host (and blocks internal addresses), intercepting TLS with its own CA, which the
guest trusts. SSH to GitHub doesn't work; use HTTPS remotes.

Refused: guest folders `/`, `/proc`, `/sys`, `/dev`, `/run`, `/data`, `/etc/gondolin`, `/opt/pi-roam`, `/tmp`,
`/var/tmp`, `/var/cache`, `/var/log` (and below); a host folder that is missing, or is or holds Pi's own data; a
folder in the sandbox twice; a secret named like the guest's own variables (`HOME`, `PATH`, …, `GONDOLIN_*`) or
twice. Host folders are checked again at each VM start.

## Starting it and trying it

Settings shows the VM's state in words: Stopped, Downloading or Building the sandbox image (the first time on a
machine), Starting the VM, Running; a failure in plain words with what to do, its own words under Details. Start
starts it now (else the first use does), Restart and Stop now stop it, Try it runs `uname -a; node -v; npm -v; python3
--version; git --version` in it and shows the output. Once it runs, Settings says how to use it: under Where it works
(or Change location… in a session), pick the sandbox among the machines, then a folder in it.

## The image

One image, the plugin's own: Gondolin's Alpine Linux 3.23 build with bash, coreutils and the usual command line
(findutils, grep, sed, gawk, diff, patch, file, tree, less, procps, psmisc, util-linux, vim), git with LFS, the GitHub
CLI (`gh`), curl, wget, OpenSSH's client, rsync, ripgrep, fd, jq, yq, sqlite, zip and unzip, tar, gzip, xz, zstd,
bzip2, build tools (gcc, g++, make, cmake, pkgconf, the kernel headers), Node.js 24 (the current LTS) with npm, and
Python 3.12 with pip, venv, virtualenv, its headers and uv. About 750 MB in a 1 GB root file system; Rust and Go are
not in it (install them in the sandbox: rustup's and Go's hosts are allowed by default).

- **Kept** in Gondolin's image store (`~/.cache/gondolin/images`) as `pi-roam-sandbox:0.1.0`, once per machine.
- **Got** at the first start of a sandbox (its state says "Getting the sandbox image (once)"): downloaded from the
  pinned release for the machine's architecture, its size, SHA-256 and Gondolin build id checked before it is
  imported (`IMAGE_RELEASES` in `image.ts`: x86_64 293 MB, aarch64 274 MB as `.tar.gz`). Until the releases are
  published (`IMAGE_BASE_URL` empty), Linux builds it itself instead: about half a minute with Docker or Podman, or
  natively with `lz4`, `cpio` and `e2fsprogs`. A Mac never builds it.
- **Built** for both architectures by `npm run build:image` (Gondolin's builder; aarch64 builds on x86_64 too, in a
  container): the release tarballs and the pins to paste. Builds are not byte-reproducible, so the pins name the very
  tarballs uploaded.
- A system disk stays on the image it was made from while that image is in the store; Reset makes it anew from the
  current one.

## Lifecycle

- **Starts** at its first use: the first command, terminal or file a session's agent or a person reaches in it. The
  first start of a sandbox makes its system disk (under a second once the image is there).
- **Runs** while it is used: a command, a terminal attached, or a program running in it keeps it up; so does any
  request within the idle minutes.
- **Stops** when nothing has used it for its idle minutes, with Stop now, when its settings change what the VM runs
  (folders, secrets, network, size; the next use starts it with the new ones), on Reset, when it is deleted, and when
  the plugin stops (an Apply of this plugin, Pi's shutdown). A stop flushes the guest's disk first. Programs left in
  kept terminals end with it; pi-env's connections reconnect by themselves at the next use.
- **Keeps** its system disk (`/`, so `/root`, `/etc`, what `apk add` installed) across stops, in Pi's data folder
  (`<data>/badlogic.gondolin/sandboxes/<sandbox>/disk.qcow2`). `/tmp`, `/var/tmp`, `/var/cache` and `/var/log` are in
  memory and start empty. Deleting the sandbox removes its folder and its secrets.

## For agents

A sandbox is a machine, so with Work on it your coding tools and terminals run in it, as root in an Alpine Linux
guest, `~` being `/root`. Find sandboxes with `pi__things__workspace__things({ kind: "badlogic__gondolin__sandbox" })`
(or every machine with `"pi__environments__machine"`) and move with `pi__sessions__session__configure({ location: {
machine, folder } })`. Only the folders the sandbox links in are This device's; the network reaches only its allowed
hosts, over HTTP(S). A secret is an environment variable holding a placeholder: use it as the value (`curl -H
"Authorization: Bearer $GITHUB_TOKEN" …`), and it works for its hosts.

The kind's tools (code mode, `api("badlogic__gondolin__sandbox")`), with the agents' two ticks, both at Admin (an
elevation): agents that only work in a sandbox neither read nor change it.

- `config` (Inspect): its settings (folders, secrets' names and
  hosts, never their values, allowed hosts, size, idle minutes), its VM's state and last problem, and whether you may
  manage it.
- `configure`, `make`, `start`, `stop`, `restart`, `reset`, `try-it` (Manage).
  `configure`, `make` and `reset` also need Work on This device where you are, checked on the server as Use is for
  people: a project that hides This device keeps its agents from linking in This device's folders. `configure` takes
  each field only when given (`mounts` and `allowedHosts` replace their lists); `secrets` lists those to keep, with
  their hosts. Agents never hand Pi a secret's value: a person adds one in Settings.

```ts
const boxes = await tools.pi__things__workspace__things({ kind: "badlogic__gondolin__sandbox" });
const box = boxes.find((b) => b.may.includes("work"));
if (box === undefined) return "no sandbox I may work in here";
await tools.pi__sessions__session__configure({ location: { machine: box.thing, folder: "/workspace/app" } });
```

## Requirements: the VM backend, per system

Chosen in `backend.ts`, never left to a guess:

| This device | Backend | Needs |
| --- | --- | --- |
| Linux x86_64 | krun on KVM | read and write access to `/dev/kvm` (the `kvm` group: `sudo usermod -aG kvm "$USER"`, then restart Pi); the runner comes with Gondolin's npm package |
| macOS, Apple silicon | krun on Hypervisor.framework | nothing: the runner comes with Gondolin's npm package (`@earendil-works/gondolin-krun-runner-darwin-arm64`), signed with the hypervisor entitlement, which Gondolin checks before it boots |
| Linux arm64 | QEMU with KVM | `sudo apt install qemu-system-arm` and `/dev/kvm` (Gondolin publishes no krun runner for it) |
| macOS, Intel | QEMU with HVF | `brew install qemu` |
| Windows | none | Gondolin has no Windows host |

Also: pi-env's daemon for Linux, statically linked (a released Pi Roam has it; with a Pi Roam run from a checkout,
whose own daemon links glibc, the plugin takes the one in its `node_modules`), and the plugin's dependencies installed
in its folder (`npm install --ignore-scripts`; Gondolin stays external, `chord.external`, with its platform packages:
the daemon `gondolind` and the krun runner).

## Limits

- HTTP requests sent from the sandbox as a machine (a machine's `fetch`: `mcp.json` servers named by URL there) need a
  pi-env daemon with `pi-env http` (newer than pi-env 1.10.0's published one); until then they fail with "The pi-env
  daemon cannot start pi-env http; update it". The agents' commands, files and terminals work.
- Never `netEnabled: false`: on Gondolin 0.15.0's krun runner a VM without a network device gets libkrun's socket
  impersonation, the host's sockets unmediated. "No network" is an empty allow-list instead.
- A crash of Pi's server stops its VMs at once (Gondolin's daemon exits with its controller): what the guest had not
  flushed may be lost; its journal keeps the disk consistent.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test          # unit tests, and with /dev/kvm the VM and end-to-end tests (GONDOLIN_TESTS=0 skips those)
npm run test:page
npm run build:image -- <out folder> [x86_64] [aarch64]   # the image's release tarballs and their pins
```
