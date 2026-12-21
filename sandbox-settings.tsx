// The sandbox's Settings part, for Edit: its VM's state with Stop and Reset, then its settings' fields and Save, then
// the parts every machine's Settings end with (its terminals). Seen from above, or without Edit, it is read only:
// words, nothing to press. One column, desktop and phone alike.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import {
	type Access,
	ErrorLine,
	RowHeading,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useMessageText,
} from "@earendil-works/pi-roam/v1/web";
import { MachineSettingsExtras } from "@earendil-works/pi-roam/v1/web/environments";
import { useState } from "react";
import { type Sandbox, TRY_IT, type TryItResult, type VmState } from "./contract.ts";
import { draftOf, type SettingsDraft, settingsOf } from "./form.ts";
import { messages } from "./messages.ts";
import { SandboxFields } from "./sandbox-form.tsx";

/** What the part reads: its registration's `read` (`web.tsx`). */
export const SETTINGS_READ = ["name", "settings", "vm"] as const;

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
			<VmSection
				confirming={confirming}
				edit={edit}
				name={held.data.name}
				onConfirm={setConfirming}
				owner={held}
				vm={vm}
			/>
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

/** What Edit lets the part do (see `Sandbox`). */
type Editing = Access<typeof Sandbox.contract, "edit">;

/**
 * The VM: its state in words (with the last problem, its own words under Details), Start or Restart and Stop, Reset,
 * Try it with what it printed, and how to use the sandbox once it runs. For Edit; a reader sees the state alone.
 */
function VmSection({
	vm,
	name,
	edit,
	owner,
	confirming,
	onConfirm,
}: {
	readonly vm: VmState;
	readonly name: string;
	readonly edit: Editing | undefined;
	readonly owner: Parameters<typeof useAction>[0];
	readonly confirming: boolean;
	readonly onConfirm: (confirming: boolean) => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const control = useAction(owner);
	const trying = useAction(owner);
	const [tried, setTried] = useState<TryItResult>();
	const busy = vm.phase === "downloading" || vm.phase === "building" || vm.phase === "starting";
	const tryIt = async () => {
		if (edit === undefined) return;
		const answer = await trying.run((ctx) => edit.tryIt(ctx));
		if (answer.kind === "done") setTried(answer.value);
	};
	return (
		<>
			<RowHeading>{t("vm")}</RowHeading>
			<Stack align="stretch" data-gondolin-vm={vm.phase} gap="xSmall">
				<Text data-gondolin-phase>{t(vm.phase)}</Text>
				{vm.problem === null || vm.phase !== "stopped" ? null : (
					<Stack align="stretch" data-gondolin-problem gap="xSmall">
						<Text>{text(vm.problem.message)}</Text>
						{vm.problem.details === "" ? null : (
							<details>
								<summary>{t("details")}</summary>
								<pre className="gondolin-details">{vm.problem.details}</pre>
							</details>
						)}
					</Stack>
				)}
				{vm.phase === "running" ? <Text data-gondolin-use>{t("useIt", name)}</Text> : null}
				{edit === undefined ? null : (
					<>
						{confirming ? <Text>{t("resetHint")}</Text> : null}
						<Stack direction="row" gap="xSmall" wrap="wrap">
							{vm.phase === "running" ? (
								<Button
									data-gondolin-restart
									onClick={() => control.run((ctx) => edit.restart(ctx))}
									pending={control.pending}
								>
									{t("restart")}
								</Button>
							) : (
								<Button
									data-gondolin-start
									disabled={busy}
									onClick={() => control.run((ctx) => edit.start(ctx))}
									pending={control.pending || busy}
									hierarchy="primary"
								>
									{t("start")}
								</Button>
							)}
							<Button
								data-gondolin-stop
								disabled={vm.phase === "stopped" || control.pending}
								onClick={() => control.run((ctx) => edit.stop(ctx))}
							>
								{t("stop")}
							</Button>
							<Button data-gondolin-try disabled={busy} onClick={tryIt} pending={trying.pending}>
								{t("tryIt")}
							</Button>
							{confirming ? (
								<Button
									data-gondolin-reset-confirm
									disabled={control.pending}
									onClick={() => {
										onConfirm(false);
										void control.run((ctx) => edit.reset(ctx));
									}}
									semantic="negative"
								>
									{t("resetConfirm")}
								</Button>
							) : (
								<Button data-gondolin-reset disabled={control.pending} onClick={() => onConfirm(true)}>
									{t("reset")}
								</Button>
							)}
						</Stack>
						<Text>{t("tryItHint", TRY_IT)}</Text>
						<ErrorLine text={control.error ?? trying.error} />
						{tried === undefined ? null : (
							<Stack align="stretch" data-gondolin-tried gap="xSmall">
								<Text>{t("tryItExit", tried.exitCode)}</Text>
								<pre data-gondolin-output>{tried.output}</pre>
							</Stack>
						)}
					</>
				)}
			</Stack>
		</>
	);
}
