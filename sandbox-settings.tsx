// The sandbox's Settings part, for Edit: its VM's state with Stop and Reset, then its settings' fields and Save, then
// the parts every machine's Settings end with (its terminals). Seen from above, or without Edit, it is read only:
// words, nothing to press. One column, desktop and phone alike.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	RowHeading,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useMessageText,
} from "@earendil-works/pi-roam/v1/web";
import { MachineSettingsExtras } from "@earendil-works/pi-roam/v1/web/environments";
import { useState } from "react";
import type { Sandbox, VmState } from "./contract.ts";
import { draftOf, type SettingsDraft, settingsOf } from "./form.ts";
import { messages } from "./messages.ts";
import { SandboxFields } from "./sandbox-form.tsx";

/** What the part reads: its registration's `read` (`web.tsx`). */
export const SETTINGS_READ = ["settings", "vm"] as const;

/** The part: see the file's head. */
export function SandboxSettingsPart({
	held,
	readOnly,
	thing,
	workspace,
}: ThingSettingsProps<typeof Sandbox, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { settings, vm } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	// What the person typed and hasn't saved yet; none: the fields show the settings as they are now.
	const [draft, setDraft] = useState<SettingsDraft>();
	const [saved, setSaved] = useState(false);
	// Reset asks once more: it removes what was installed in the sandbox.
	const [confirming, setConfirming] = useState(false);
	const shown = draft ?? draftOf(settings);
	const read = settingsOf(shown);
	const save = async () => {
		if (edit === undefined || read.kind !== "ready") return;
		const result = await action.run((ctx) => edit.configure({ settings: read.settings }, ctx));
		if (result.kind === "done") {
			setDraft(undefined);
			setSaved(true);
		}
	};
	return (
		<>
			<RowHeading>{t("vm")}</RowHeading>
			<Stack align="stretch" data-gondolin-vm={vm.phase} gap="xSmall">
				<Text>{t(vm.phase)}</Text>
				{vm.problem === null ? null : (
					<Text data-gondolin-problem>
						{t("lastProblem")}: {text(vm.problem.message)}
						{vm.problem.details === "" ? null : ` (${vm.problem.details})`}
					</Text>
				)}
				{edit === undefined ? null : confirming ? <Text>{t("resetHint")}</Text> : null}
				{edit === undefined ? null : (
					<Stack direction="row" gap="xSmall">
						<Button
							data-gondolin-stop
							disabled={vm.phase === "stopped" || action.pending}
							onClick={() => action.run((ctx) => edit.stop(ctx))}
						>
							{t("stop")}
						</Button>
						{confirming ? (
							<Button
								data-gondolin-reset-confirm
								disabled={action.pending}
								onClick={() => {
									setConfirming(false);
									void action.run((ctx) => edit.reset(ctx));
								}}
								semantic="negative"
							>
								{t("resetConfirm")}
							</Button>
						) : (
							<Button data-gondolin-reset disabled={action.pending} onClick={() => setConfirming(true)}>
								{t("reset")}
							</Button>
						)}
					</Stack>
				)}
			</Stack>
			<SandboxFields
				disabled={edit === undefined || action.pending}
				draft={shown}
				onChange={(next) => {
					setSaved(false);
					setDraft(next);
				}}
			/>
			{edit === undefined ? null : (
				<Stack align="stretch" gap="xSmall">
					{read.kind === "wrong" ? <ErrorLine text={text(read.message)} /> : null}
					<ErrorLine text={action.error} />
					{saved ? <Text data-gondolin-saved>{t("saved")}</Text> : null}
					<Stack align="end">
						<Button
							data-gondolin-save
							disabled={draft === undefined || read.kind !== "ready"}
							onClick={save}
							pending={action.pending}
						>
							{t("save")}
						</Button>
					</Stack>
				</Stack>
			)}
			<MachineSettingsExtras machine={thing} readOnly={readOnly} workspace={workspace} />
		</>
	);
}

/** A VM state's phase, as its words' key. */
export type Phase = VmState["phase"];
