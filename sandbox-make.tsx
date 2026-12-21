// The sandbox's make form, as rows under the make step's frame (`MakeProps`): the settings' fields, starting from
// the defaults (or a Make request's prefill, less any secret). Make is held while a field says something the server
// would refuse, and while a secret's value is still being handed to the server.

import { type MakeProps, useMakeState, useMessageText } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { DEFAULT_SETTINGS, type SettingsChange } from "./contract.ts";
import { draftOf, settingsOf } from "./form.ts";
import { SandboxFields } from "./sandbox-form.tsx";

/** What the make form hands over. */
type Props = MakeProps<{ readonly settings: SettingsChange }>;

/** The form: see the file's head. */
export function SandboxMake({ onState, blocked, prefill }: Props) {
	const text = useMessageText();
	// A prefill's secrets carry no value the form could keep: they start empty.
	const [draft, setDraft] = useState(() => draftOf({ ...DEFAULT_SETTINGS, ...prefill?.settings, secrets: [] }));
	useMakeState(onState, () => {
		const read = settingsOf(draft);
		if (read.kind === "ready") return { kind: "ready", input: { settings: read.settings } };
		if (read.kind === "waiting") return { kind: "waiting" };
		return { kind: "missing", line: text(read.message) };
	}, [draft, text]);
	return <SandboxFields disabled={blocked} draft={draft} onChange={setDraft} />;
}
