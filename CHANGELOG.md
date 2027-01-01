## [0.2.0]

### Added

- The agents' tools (`badlogic__gondolin__sandbox`): `config` reads a sandbox's settings and VM state (Inspect, Admin);
  `configure`, `make`, `start`, `stop`, `restart`, `reset` and `try-it` set one up (Manage, Admin), changing
  what it links in only with Work on This device where the agents are. They keep, re-host or drop secrets, never add
  a value. The kind's version 2.
- Sandbox tools: the agents' tools over sandboxes come from a set, as Pi Roam's own do. A place switches single tools off,
  sets them differently or takes them out (Settings → Things → Agent tools).

### Fixed

- Agents get the tools over sandboxes on Pi Roam 1.11 and 1.12 too. Those who installed this repository since the tools came
  from a set had none of them.

### Changed

- The tools over sandboxes keep their names; in a closed place (Inherit things off) agents no longer have them until
  somebody lets Sandbox tools in there.
- An agent disables, moves or deletes a sandbox only as Admin, as it makes one. People notice nothing.
- Needs Pi Roam 1.11 or newer. Its guest runs pi-env 1.11.0, whose static daemon
  has `pi-env http`, which a machine's HTTP requests (the `mcp.json` servers named by URL) need. The
  `dev:pi-roam` script for a local Pi Roam release is gone.

## [0.1.0]

First release. The image's tarballs are the assets of release v0.1.0.

### Added

- Gondolin sandbox (`badlogic.gondolin.sandbox`): a machine that is a Gondolin micro-VM on This device. Its settings:
  folders of This device, each read-only or read and write; secrets (environment variables the guest sees as
  placeholders, their values in Pi's vault and put into HTTPS requests to their hosts only); the allowed hosts,
  defaulting to the package registries and GitHub; memory, processors, system disk and idle minutes. Making one and
  changing it need Use of This device. Started at its first use, stopped when idle, its system disk kept across stops.
  Commands, files, kept terminals and file search through pi-env's daemon in the guest.
- The plugin's image (`pi-roam-sandbox:0.1.0`): Alpine Linux with git, gh, bash, curl, ripgrep, fd, jq, build tools,
  Node.js 24 with npm, Python 3.12 with pip, venv and uv, and more; downloaded pinned per architecture, or built on
  Linux; `npm run build:image` builds its releases.
- The VM backend chosen per system: krun on Linux x86_64 (KVM) and Apple silicon, QEMU on Linux arm64 and Intel Macs.
- Settings: Start, Restart, Stop now, Try it (a command run in the VM, its output shown), the VM's progress in words
  (downloading or building the image, starting, running), failures in plain words with what to do.

### Fixed

- Every VM the plugin starts goes through one guard: Gondolin's declarative policy with an explicit, never empty
  allow-list (none allowed: `deny-all.invalid`), never `netEnabled: false`.

- A sandbox made with the default settings didn't start ("no sandbox"): its settings document holds no value then.
