// A sandbox's settings as fields, for the make step and the Settings part alike (`form.ts` reads them). One column,
// desktop and phone alike.

import { Field, Input, Stack, TextArea } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { SettingsDraft } from "./form.ts";
import { messages } from "./messages.ts";

/** The fields over `draft`, each change to `onChange`; all read only while `disabled`. */
export function SandboxFields({
	draft,
	onChange,
	disabled,
}: {
	readonly draft: SettingsDraft;
	readonly onChange: (draft: SettingsDraft) => void;
	readonly disabled: boolean;
}) {
	const { t } = useMessages(messages);
	const set = (field: keyof SettingsDraft) => (value: string) => onChange({ ...draft, [field]: value });
	return (
		<Stack align="stretch" data-gondolin-fields gap="small">
			<Field.Root>
				<Field.Label>{t("folders")}</Field.Label>
				<TextArea
					data-gondolin-folders
					disabled={disabled}
					onValueChange={set("folders")}
					placeholder="/home/me/code/app:/work/app:rw"
					rows={3}
					value={draft.folders}
				/>
				<Field.Description>{t("foldersHint")}</Field.Description>
			</Field.Root>
			<Field.Root>
				<Field.Label>{t("hosts")}</Field.Label>
				<TextArea
					data-gondolin-hosts
					disabled={disabled}
					onValueChange={set("hosts")}
					placeholder={"registry.npmjs.org\ndl-cdn.alpinelinux.org"}
					rows={3}
					value={draft.hosts}
				/>
				<Field.Description>{t("hostsHint")}</Field.Description>
			</Field.Root>
			<Field.Root>
				<Field.Label>{t("image")}</Field.Label>
				<Input data-gondolin-image disabled={disabled} onValueChange={set("image")} value={draft.image} />
				<Field.Description>{t("imageHint")}</Field.Description>
			</Field.Root>
			<Field.Root>
				<Field.Label>{t("memory")}</Field.Label>
				<Input
					data-gondolin-memory
					disabled={disabled}
					inputMode="numeric"
					onValueChange={set("memory")}
					value={draft.memory}
				/>
			</Field.Root>
			<Field.Root>
				<Field.Label>{t("cpus")}</Field.Label>
				<Input
					data-gondolin-cpus
					disabled={disabled}
					inputMode="numeric"
					onValueChange={set("cpus")}
					value={draft.cpus}
				/>
			</Field.Root>
			<Field.Root>
				<Field.Label>{t("disk")}</Field.Label>
				<Input
					data-gondolin-disk
					disabled={disabled}
					inputMode="numeric"
					onValueChange={set("disk")}
					value={draft.disk}
				/>
			</Field.Root>
			<Field.Root>
				<Field.Label>{t("idle")}</Field.Label>
				<Input
					data-gondolin-idle
					disabled={disabled}
					inputMode="numeric"
					onValueChange={set("idleMinutes")}
					value={draft.idleMinutes}
				/>
				<Field.Description>{t("idleHint")}</Field.Description>
			</Field.Root>
		</Stack>
	);
}
