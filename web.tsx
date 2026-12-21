// The plugin on the page: the sandbox's look, its make step and Settings part, and the plugin's texts. A sandbox is
// configuration (a machine, listed under "Machines" in a place's Settings) with no view of its own.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { MemoryIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { Sandbox } from "./contract.ts";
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
	self.contribute(Translations, messages.translations);
});
