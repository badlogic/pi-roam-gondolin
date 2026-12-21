// A sandbox's settings as fields, for the make step and the Settings part alike (`form.ts` reads them), in their order:
// where it runs (said once), the folders of This device it links in (each read-only or read and write), its secrets,
// the hosts it may reach, then its size and idle stop. One column, desktop and phone alike. A secret's value goes to
// the server as soon as its field is left (`SecretDrafts`): the form keeps only its handle, and never shows a value
// again.

import {
	Button,
	Field,
	IconButton,
	Input,
	SegmentedControl,
	Stack,
	Text,
	TextArea,
} from "@earendil-works/elanor-react";
import { CloseIcon, ErrorLine, RowHeading, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { DEFAULT_ALLOWED_HOSTS } from "./contract.ts";
import { type FolderDraft, newFolder, newSecret, type SecretDraft, type SettingsDraft, withHost } from "./form.ts";
import { messages } from "./messages.ts";
import { SecretDrafts } from "./own.ts";

/** Nothing read of the drafts: it has no state. */
const NO_READ = [] as const;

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
	const set = (field: "hosts" | "memory" | "cpus" | "disk" | "idleMinutes") => (value: string) =>
		onChange({ ...draft, [field]: value });
	const folder = (key: string, next: FolderDraft | undefined) =>
		onChange({
			...draft,
			folders:
				next === undefined
					? draft.folders.filter((row) => row.key !== key)
					: draft.folders.map((row) => (row.key === key ? next : row)),
		});
	const secret = (key: string, next: SecretDraft | undefined) =>
		onChange({
			...draft,
			secrets:
				next === undefined
					? draft.secrets.filter((row) => row.key !== key)
					: draft.secrets.map((row) => (row.key === key ? next : row)),
		});
	return (
		<Stack align="stretch" data-gondolin-fields gap="small">
			<Text data-gondolin-where>{t("where")}</Text>
			<RowHeading>{t("folders")}</RowHeading>
			<Text>{t("foldersHint")}</Text>
			{draft.folders.map((row) => (
				<FolderRow
					disabled={disabled}
					key={row.key}
					onChange={(next) => folder(row.key, next)}
					onRemove={() => folder(row.key, undefined)}
					row={row}
				/>
			))}
			<Stack align="start">
				<Button
					data-gondolin-add-folder
					disabled={disabled}
					onClick={() => onChange({ ...draft, folders: [...draft.folders, newFolder()] })}
				>
					{t("addFolder")}
				</Button>
			</Stack>
			<RowHeading>{t("secrets")}</RowHeading>
			<Text>{t("secretsHint")}</Text>
			{draft.secrets.map((row) => (
				<SecretRow
					disabled={disabled}
					key={row.key}
					onChange={(next) => secret(row.key, next)}
					onRemove={() => secret(row.key, undefined)}
					row={row}
				/>
			))}
			<Stack align="start">
				<Button
					data-gondolin-add-secret
					disabled={disabled}
					onClick={() => onChange({ ...draft, secrets: [...draft.secrets, newSecret()] })}
				>
					{t("addSecret")}
				</Button>
			</Stack>
			<RowHeading>{t("hosts")}</RowHeading>
			<Field.Root>
				<Field.Label>{t("hostsLabel")}</Field.Label>
				<TextArea
					data-gondolin-hosts
					disabled={disabled}
					onValueChange={set("hosts")}
					rows={8}
					value={draft.hosts}
				/>
				<Field.Description>{t("hostsHint")}</Field.Description>
			</Field.Root>
			<Stack align="start">
				<Button
					data-gondolin-default-hosts
					disabled={disabled}
					hierarchy="tertiary"
					onClick={() => onChange({ ...draft, hosts: DEFAULT_ALLOWED_HOSTS.join("\n") })}
				>
					{t("defaultHosts")}
				</Button>
			</Stack>
			<RowHeading>{t("size")}</RowHeading>
			<NumberField disabled={disabled} label={t("memory")} onChange={set("memory")} value={draft.memory} />
			<NumberField disabled={disabled} label={t("cpus")} onChange={set("cpus")} value={draft.cpus} />
			<NumberField disabled={disabled} label={t("disk")} onChange={set("disk")} value={draft.disk} />
			<NumberField
				description={t("idleHint")}
				disabled={disabled}
				label={t("idle")}
				onChange={set("idleMinutes")}
				value={draft.idleMinutes}
			/>
		</Stack>
	);
}

/** One folder: the host folder, the folder in the sandbox (following the host folder's name until edited), its access. */
function FolderRow({
	row,
	onChange,
	onRemove,
	disabled,
}: {
	readonly row: FolderDraft;
	readonly onChange: (row: FolderDraft) => void;
	readonly onRemove: () => void;
	readonly disabled: boolean;
}) {
	const { t } = useMessages(messages);
	return (
		<Stack align="stretch" data-gondolin-folder gap="xSmall">
			<Stack align="end" direction="row" gap="xSmall">
				<Field.Root>
					<Field.Label>{t("hostFolder")}</Field.Label>
					<Input
						data-gondolin-folder-host
						disabled={disabled}
						onValueChange={(value: string) => onChange(withHost(row, value))}
						placeholder="/home/me/code/app"
						value={row.host}
					/>
				</Field.Root>
				<IconButton aria-label={t("removeFolder")} disabled={disabled} hierarchy="tertiary" onClick={onRemove}>
					<CloseIcon />
				</IconButton>
			</Stack>
			<Field.Root>
				<Field.Label>{t("guestFolder")}</Field.Label>
				<Input
					data-gondolin-folder-guest
					disabled={disabled}
					onValueChange={(value: string) => onChange({ ...row, guest: value, guestEdited: true })}
					placeholder="/workspace/app"
					value={row.guest}
				/>
			</Field.Root>
			<SegmentedControl.Root<"ro" | "rw">
				aria-label={t("access")}
				data-gondolin-folder-access={row.writable ? "rw" : "ro"}
				disabled={disabled}
				onValueChange={([next]) => {
					if (next !== undefined) onChange({ ...row, writable: next === "rw" });
				}}
				value={[row.writable ? "rw" : "ro"]}
			>
				<SegmentedControl.Item data-gondolin-ro value="ro">
					{t("readOnly")}
				</SegmentedControl.Item>
				<SegmentedControl.Item data-gondolin-rw value="rw">
					{t("readWrite")}
				</SegmentedControl.Item>
			</SegmentedControl.Root>
		</Stack>
	);
}

/**
 * One secret: its name, the hosts it is for, and its value: typed into a masked field and handed to the server when
 * the field is left (its handle kept, the field emptied), or kept (a placeholder says so; typing replaces it).
 */
function SecretRow({
	row,
	onChange,
	onRemove,
	disabled,
}: {
	readonly row: SecretDraft;
	readonly onChange: (row: SecretDraft) => void;
	readonly onRemove: () => void;
	readonly disabled: boolean;
}) {
	const { t } = useMessages(messages);
	const drafts = useHeld(SecretDrafts, {}, NO_READ);
	const staging = useAction(drafts.kind === "ready" ? drafts.held : undefined);
	const stage = async () => {
		if (row.typed === "" || drafts.kind !== "ready") return;
		const typed = row.typed;
		const answer = await staging.run((ctx) => drafts.held.plain.stage({ value: typed }, ctx));
		// The value is the server's now: only its handle stays on the page.
		if (answer.kind === "done") onChange({ ...row, typed: "", handle: answer.value.handle });
	};
	const placeholder = row.handle !== undefined ? t("secretEntered") : row.kept ? t("secretKept") : t("secretValue");
	return (
		<Stack align="stretch" data-gondolin-secret gap="xSmall">
			<Stack align="end" direction="row" gap="xSmall">
				<Field.Root>
					<Field.Label>{t("secretName")}</Field.Label>
					<Input
						autoComplete="off"
						data-gondolin-secret-name
						disabled={disabled}
						onValueChange={(value: string) => onChange({ ...row, name: value })}
						placeholder="GITHUB_TOKEN"
						value={row.name}
					/>
				</Field.Root>
				<IconButton aria-label={t("removeSecret")} disabled={disabled} hierarchy="tertiary" onClick={onRemove}>
					<CloseIcon />
				</IconButton>
			</Stack>
			<Field.Root>
				<Field.Label>{t("secretHosts")}</Field.Label>
				<Input
					autoComplete="off"
					data-gondolin-secret-hosts
					disabled={disabled}
					onValueChange={(value: string) => onChange({ ...row, hosts: value })}
					placeholder="api.github.com"
					value={row.hosts}
				/>
			</Field.Root>
			<Field.Root>
				<Field.Label>{t("secretValueLabel")}</Field.Label>
				<Input
					autoComplete="new-password"
					data-gondolin-secret-value
					disabled={disabled || staging.pending}
					onBlur={stage}
					onValueChange={(value: string) => onChange({ ...row, typed: value, handle: undefined })}
					placeholder={placeholder}
					type="password"
					value={row.typed}
				/>
				<Field.Description>{t("secretValueHint")}</Field.Description>
			</Field.Root>
			<ErrorLine text={staging.error} />
		</Stack>
	);
}

/** A whole number's field. */
function NumberField({
	label,
	description,
	value,
	onChange,
	disabled,
}: {
	readonly label: string;
	readonly description?: string;
	readonly value: string;
	readonly onChange: (value: string) => void;
	readonly disabled: boolean;
}) {
	return (
		<Field.Root>
			<Field.Label>{label}</Field.Label>
			<Input disabled={disabled} inputMode="numeric" onValueChange={onChange} value={value} />
			{description === undefined ? null : <Field.Description>{description}</Field.Description>}
		</Field.Root>
	);
}
