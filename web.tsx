// The plugin on the page: the sandbox's look, its make step and Settings part, the sandbox tools' switches, and the
// plugin's texts. A sandbox is configuration (a machine, listed under "Machines" in a place's Settings) with no view of
// its own.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, MemoryIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { SANDBOX_SWITCHES, Sandbox, SandboxToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { SandboxMake } from "./sandbox-make.tsx";
import { SandboxSettingsPart, SETTINGS_READ } from "./sandbox-settings.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, Sandbox, {
		title: messages.message("kindTitle"),
		icon: MemoryIcon,
		views: [],
		configuration: true,
		make: { component: SandboxMake },
		settings: { component: SandboxSettingsPart, read: SETTINGS_READ },
	});
	switchesPage(self, SandboxToolsKind, {
		title: messages.message("toolsTitle"),
		icon: MemoryIcon,
		makeRow: CheckRow,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		switches: SANDBOX_SWITCHES,
		labels: {
			start: { heading: messages.message("toolsRun"), label: messages.message("toolStart") },
			stop: { label: messages.message("toolStop") },
			restart: { label: messages.message("toolRestart") },
			reset: { label: messages.message("toolReset"), line: messages.message("toolResetLine") },
			try_it: { label: messages.message("toolTryIt"), line: messages.message("toolTryItLine") },
			config: { heading: messages.message("toolsSetUp"), label: messages.message("toolConfig") },
			configure: { label: messages.message("toolConfigure") },
			make: { label: messages.message("toolMake") },
		},
	});
	self.contribute(Translations, messages.translations);
});
