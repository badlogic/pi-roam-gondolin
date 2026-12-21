# Gondolin sandboxes

Gondolin sandboxes as machines: a session's agents work inside a local Linux micro-VM
([Gondolin](https://github.com/earendil-works/gondolin), Earendil's sandbox) on the machine Pi's server runs on, with
only the folders of This device and the network hosts you allow. Their coding tools, terminals and Files run in the VM
as they run on This device or an SSH host.

## What it adds

- **Gondolin sandbox** (kind `badlogic.gondolin.sandbox`, a machine: `pi.environments.machine`; configuration). It
  lives at a place and applies there and below, like an SSH host. Its ticks are the machines' (See, Use, Work here)
  and its own:
  - Edit (`edit`, people, Editor): see its settings and its VM's state, change the settings, stop the VM, reset its
    system disk. Making a sandbox, changing its settings and resetting it are an owner's only: its folders are This
    device's.
- **The VM** runs on This device, in Pi's server process (Gondolin's controller), one per sandbox. pi-env's daemon runs
  in it, linked in read-only at `/opt/pi-roam`, so the sandbox is a machine as an SSH host is: commands, files, kept
  terminals, file search, and HTTP requests from the guest (`pi-env http`, with a pi-env that has it).

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| Folders of This device | none | `host folder:folder in the sandbox[:ro or :rw]`, one per line; read-only without `:rw`. Only these folders of This device exist in the guest. |
| Network | none | Host patterns the guest's HTTP and HTTPS requests may reach (`registry.npmjs.org`, `*.github.com`; `*` alone: every public host). None: the VM has no network device. Only HTTP(S) leaves the VM; Gondolin checks the host of each request and intercepts TLS with its own CA, which the guest trusts. Internal addresses stay blocked. |
| Image | `alpine-base:0.5.0` | Gondolin's Alpine Linux image (bash, curl, Node.js and npm, Python and uv, OpenSSH; no git), pinned: `alpine-base:latest` stays at whatever a machine downloaded first. Downloaded at the first start (about 200 MB, to `~/.cache/gondolin/images`). |
| Memory, processors | 2048 MiB, 2 | The VM's. |
| System disk | 8 GiB | The guest's `/` (with `/root`), grown to this size at its first start. |
| Stop after idle minutes | 15 | See "Lifecycle"; 0 keeps it running while Pi runs. |

The guest paths `/`, `/proc`, `/sys`, `/dev`, `/run`, `/data`, `/etc/gondolin`, `/opt/pi-roam`, `/tmp`, `/var/tmp`,
`/var/cache` and `/var/log` (and below them) take no folder; a host folder that is or holds Pi's own data and state
folders is refused, as is a missing one. Host folders are checked again at each VM start.

To install packages, allow the hosts they come from, for example `dl-cdn.alpinelinux.org` (`apk add git`),
`registry.npmjs.org`, `pypi.org` and `files.pythonhosted.org`, `github.com` and `*.githubusercontent.com`.

## Lifecycle

- **Starts** at its first use: the first command, terminal or file a session's agent or a person reaches in it. The
  first start of a sandbox makes its system disk (under a second once the image is there).
- **Runs** while it is used: a command, a terminal attached, or a program running in it keeps it up; so does any
  request within the idle minutes.
- **Stops** when nothing has used it for its idle minutes (nothing in flight, no request), with Stop now, when its
  settings change what the VM runs (the next use starts it with the new ones), on Reset, when it is deleted, and when
  the plugin stops (an Apply of this plugin, Pi's shutdown). A stop flushes the guest's disk first. Programs left
  running in kept terminals end with it; the next use starts it again, and pi-env's connections reconnect by
  themselves.
- **Keeps** its system disk (`/`, so `/root`, `/etc`, what `apk add` installed) across stops, in Pi's data folder
  (`<data>/badlogic.gondolin/sandboxes/<sandbox>/disk.qcow2`). `/tmp`, `/var/tmp`, `/var/cache` and `/var/log` are in
  memory and start empty. A change of image, or Reset, makes the disk anew from the image. Deleting the sandbox
  removes its folder.

## For agents

No tools of its own: a sandbox is a machine, so with Work on it your coding tools and terminals run in it, as root in
an Alpine Linux guest, `~` being `/root`. Find sandboxes with `pi__things__workspace__things({ kind:
"badlogic__gondolin__sandbox" })` (or every machine with `"pi__environments__machine"`) and move with
`pi__sessions__session__configure({ location: { machine, folder } })`. Only the folders the sandbox links in are This
device's; the network reaches only its allowed hosts, over HTTP(S).

```ts
const boxes = await tools.pi__things__workspace__things({ kind: "badlogic__gondolin__sandbox" });
const box = boxes.find((b) => b.may.includes("work"));
if (box === undefined) return "no sandbox I may work in here";
await tools.pi__sessions__session__configure({ location: { machine: box.thing, folder: "/work/app" } });
```

## For people

- **Adding**: New in a place's Settings, "Gondolin sandbox" under "Machines" (owners only). Fill in its folders and
  network; the rest has defaults.
- **Settings** of a sandbox (Edit): the VM's state (Stopped, Starting, Running, with its last problem), Stop now,
  Reset system disk, the settings and Save, and the sandbox's terminals.
- Share it as any machine: any role gives a session's agents Work; Editor gives people Use.

## Requirements

- Linux or macOS on x86_64 or arm64, Node.js as Pi Roam needs it.
- A VM backend. On Linux x86_64 with read and write access to `/dev/kvm` (the `kvm` group: `sudo usermod -aG kvm
  "$USER"`, then sign in again) Gondolin uses krun, whose runner comes with its npm package: nothing to install. On
  Apple silicon, krun too. Elsewhere QEMU: `sudo apt install qemu-system-x86` (Linux x86_64 without KVM, slow) or
  `qemu-system-arm` (Linux arm64), `brew install qemu` (Intel Macs).
- pi-env's daemon for Linux, statically linked: a released Pi Roam has it; with a Pi Roam run from a checkout (whose
  own daemon links glibc, which Alpine has not), the plugin takes the one in its `node_modules` (pi-env, installed
  with Pi Roam as its dev dependency).
- Its dependencies installed in its folder: `npm install --ignore-scripts`. Gondolin (`@earendil-works/gondolin`, with
  its platform packages: the daemon `gondolind` and the krun runner) is kept external (`chord.external`), loaded from
  there.

## Limits

- HTTP requests from the sandbox (a machine's `fetch`: `mcp.json` servers named by URL there) need a pi-env daemon that
  has `pi-env http` (newer than pi-env 1.10.0, whose published daemon lacks it); until then they fail with "The pi-env
  daemon cannot start pi-env http; update it". Commands, files and terminals work.
- Only Gondolin's Alpine images; more packages need the network allowed, or an image of your own (`gondolin build`).
- No Windows: Gondolin has no Windows host.
- A crash of Pi's server stops its VMs at once (Gondolin's daemon exits with its controller): what the guest had not
  flushed may be lost; its journal keeps the disk consistent.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test          # unit tests, and with /dev/kvm the VM and end-to-end tests (GONDOLIN_TESTS=0 skips those)
npm run test:page
```
