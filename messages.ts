// The plugin's texts people read: the kind's title, Edit's label, the settings form, the VM's state and the refusals.

import { gondolinPlugin } from "./plugin.ts";

export const messages = gondolinPlugin.messages({
	en: {
		kindTitle: "Gondolin sandbox",
		tickEdit: "Edit",
		image: "Image",
		imageHint:
			"A Gondolin image: name:tag (alpine-base:0.5.0 is Gondolin's Alpine Linux with bash, Node.js, Python).",
		folders: "Folders of This device",
		foldersHint:
			"One per line: host folder:folder in the sandbox, then :ro (read-only, the default) or :rw (writable). Example: /home/me/code/app:/work/app:rw",
		hosts: "Network",
		hostsHint:
			"The hosts the sandbox's HTTP and HTTPS requests may go to, one per line; * matches any text (*.npmjs.org), * alone every public host. None: no network.",
		memory: "Memory (MiB)",
		cpus: "Processors",
		disk: "System disk (GiB)",
		idle: "Stop after idle minutes",
		idleHint: "Stopped when no session has used it this long (0: kept running while Pi runs).",
		badFolder: (line: string) => `Write the folder as host folder:folder in the sandbox[:ro|:rw]: ${line}`,
		badHost: (host: string) => `Not a host name pattern: ${host}`,
		badNumber:
			"Enter whole numbers: memory 256 to 65536 MiB, processors 1 to 64, system disk 1 to 1024 GiB, idle minutes 0 to 10080.",
		badImage: "Enter an image as name:tag.",
		save: "Save",
		saved: "Saved. The sandbox restarts at its next use when this changed what it runs.",
		vm: "Sandbox",
		stopped: "Stopped",
		starting: "Starting…",
		running: "Running",
		stop: "Stop now",
		reset: "Reset system disk",
		resetConfirm: "Reset: remove what was installed",
		resetHint: "Stops the sandbox and makes its system disk anew from the image: installed packages and /root go.",
		lastProblem: "Last problem",
		ownerOnly: "Only an owner may set up a sandbox: its folders are This device's.",
		notAgent: "Only a session's agents working on this sandbox reach it.",
		guestReserved: (path: string) => `${path} is the sandbox's own: link the folder somewhere else (/work, /mnt).`,
		guestTwice: (path: string) => `${path} is linked twice.`,
		hostMissing: (path: string) => `${path} isn't there on This device.`,
		hostNoFolder: (path: string) => `${path} is no folder.`,
		hostHidden: (path: string) => `${path} is or holds Pi's own data, which no sandbox may see.`,
		noBackend:
			"The VM can't start: Gondolin needs read and write access to /dev/kvm (krun), or QEMU installed. See the plugin's README.",
		noDaemon: "Pi has no static pi-env daemon for the sandbox: run npm install in the plugin's folder.",
		noImage: "The sandbox's image can't be found or downloaded: check its name.",
		startFailed: "The sandbox couldn't start.",
	},
	de: {
		kindTitle: "Gondolin-Sandbox",
		tickEdit: "Bearbeiten",
		image: "Image",
		imageHint:
			"Ein Gondolin-Image: name:tag (alpine-base:0.5.0 ist Gondolins Alpine Linux mit bash, Node.js, Python).",
		folders: "Ordner dieses Geräts",
		foldersHint:
			"Einer pro Zeile: Ordner des Hosts:Ordner in der Sandbox, dann :ro (nur lesen, Standard) oder :rw (beschreibbar). Beispiel: /home/ich/code/app:/work/app:rw",
		hosts: "Netzwerk",
		hostsHint:
			"Die Hosts, die HTTP- und HTTPS-Anfragen der Sandbox erreichen dürfen, einer pro Zeile; * passt auf beliebigen Text (*.npmjs.org), * allein auf jeden öffentlichen Host. Keiner: kein Netzwerk.",
		memory: "Speicher (MiB)",
		cpus: "Prozessoren",
		disk: "Systemfestplatte (GiB)",
		idle: "Stoppen nach Minuten ohne Nutzung",
		idleHint: "Gestoppt, wenn keine Sitzung sie so lange genutzt hat (0: läuft, solange Pi läuft).",
		badFolder: (line: string) => `Schreib den Ordner als Ordner des Hosts:Ordner in der Sandbox[:ro|:rw]: ${line}`,
		badHost: (host: string) => `Kein Muster eines Hostnamens: ${host}`,
		badNumber:
			"Gib ganze Zahlen ein: Speicher 256 bis 65536 MiB, Prozessoren 1 bis 64, Systemfestplatte 1 bis 1024 GiB, Minuten 0 bis 10080.",
		badImage: "Gib ein Image als name:tag ein.",
		save: "Speichern",
		saved: "Gespeichert. Die Sandbox startet bei ihrer nächsten Nutzung neu, wenn das ändert, was sie ausführt.",
		vm: "Sandbox",
		stopped: "Gestoppt",
		starting: "Startet …",
		running: "Läuft",
		stop: "Jetzt stoppen",
		reset: "Systemfestplatte zurücksetzen",
		resetConfirm: "Zurücksetzen: Installiertes entfernen",
		resetHint:
			"Stoppt die Sandbox und erstellt ihre Systemfestplatte neu aus dem Image: installierte Pakete und /root gehen verloren.",
		lastProblem: "Letztes Problem",
		ownerOnly: "Nur ein Eigentümer darf eine Sandbox einrichten: ihre Ordner gehören zu diesem Gerät.",
		notAgent: "Nur die Agenten einer Sitzung, die in dieser Sandbox arbeiten, erreichen sie.",
		guestReserved: (path: string) =>
			`${path} gehört der Sandbox selbst: verknüpfe den Ordner woanders (/work, /mnt).`,
		guestTwice: (path: string) => `${path} ist doppelt verknüpft.`,
		hostMissing: (path: string) => `${path} gibt es auf diesem Gerät nicht.`,
		hostNoFolder: (path: string) => `${path} ist kein Ordner.`,
		hostHidden: (path: string) => `${path} ist oder enthält Pis eigene Daten, die keine Sandbox sehen darf.`,
		noBackend:
			"Die VM kann nicht starten: Gondolin braucht Lese- und Schreibzugriff auf /dev/kvm (krun) oder ein installiertes QEMU. Siehe die README des Plugins.",
		noDaemon: "Pi hat keinen statischen pi-env-Daemon für die Sandbox: führe npm install im Ordner des Plugins aus.",
		noImage: "Das Image der Sandbox kann nicht gefunden oder geladen werden: prüfe seinen Namen.",
		startFailed: "Die Sandbox konnte nicht starten.",
	},
});
