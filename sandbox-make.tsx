// The sandbox's make form, as rows under the make step's frame (`MakeProps`): the settings' fields, starting from
// the defaults (or a Make request's prefill). Make is held while a field says something the server would refuse.

import { type MakeProps, useMakeState, useMessageText } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { DEFAULT_SETTINGS } from "./contract.ts";
import { draftOf, settingsOf } from "./form.ts";
import { SandboxFields } from "./sandbox-form.tsx";

/** What the make form hands over. */
type Props = MakeProps<{ readonly settings: typeof DEFAULT_SETTINGS }>;

/** The form: see the file's head. */
export function SandboxMake({ onState, blocked, prefill }: Props) {
	const text = useMessageText();
	const [draft, setDraft] = useState(() => draftOf({ ...DEFAULT_SETTINGS, ...prefill?.settings }));
	useMakeState(onState, () => {
		const read = settingsOf(draft);
		return read.ok
			? { kind: "ready", input: { settings: read.settings } }
			: { kind: "missing", line: text(read.message) };
	}, [draft, text]);
	return <SandboxFields disabled={blocked} draft={draft} onChange={setDraft} />;
}
