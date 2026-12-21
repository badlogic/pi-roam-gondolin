## [0.1.0]

### Added

- Gondolin sandbox (`badlogic.gondolin.sandbox`): a machine that is a Gondolin micro-VM on This device, with the host
  folders it links in (read-only or writable), the hosts its HTTP(S) requests may reach (none by default), its image,
  memory, processors, system disk and idle minutes. Started at its first use, stopped when idle, its system disk kept
  across stops. Commands, files, kept terminals and file search through pi-env's daemon in the guest.
