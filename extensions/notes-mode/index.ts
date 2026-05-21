import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import * as path from "node:path";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { withFileMutationQueue } from "@mariozechner/pi-coding-agent";
import { Type, type Static } from "typebox";

const HOME = process.env.HOME || "/home/henry";
const NOTES_ROOT = path.join(HOME, "notes");
const NOTES_INBOX = path.join(NOTES_ROOT, "inbox");
const STATE_ENTRY_TYPE = "notes_mode_state";

interface NotesModeState {
	enabled: boolean;
	notePath?: string;
	title?: string;
	startedAt?: string;
	lastSavedAt?: string;
	pendingStop?: boolean;
	manualTags?: string[];
	autoTitle?: boolean;
}

const NotesUpdateParams = Type.Object({
	markdown: Type.String({
		description:
			"Complete markdown for the current note file. Write the full note contents, not a patch. Keep it Obsidian-friendly.",
	}),
});

type NotesUpdateInput = Static<typeof NotesUpdateParams>;

function slugify(value: string): string {
	return value
		.toLowerCase()
		.trim()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 80);
}

function normalizeTag(value: string): string {
	return value
		.toLowerCase()
		.trim()
		.replace(/^#+/, "")
		.replace(/[^a-z0-9/_-]+/g, "-")
		.replace(/^-+|-+$/g, "");
}

function timestampPrefix(date: Date): string {
	return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function defaultTitle(date: Date): string {
	const local = date.toLocaleString("en-US", {
		year: "numeric",
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	});
	return `Notes ${local}`;
}

function buildNotePath(title: string, startedAt: string): string {
	const slug = slugify(title) || "note";
	const prefix = timestampPrefix(new Date(startedAt));
	return path.join(NOTES_INBOX, `${prefix}-${slug}.md`);
}

function buildInitialBody(title: string): string {
	return `# ${title}

## Working summary

- 

## Key observations

- 

## Direct quotes / phrases worth keeping

- 

## Open questions

- 

## Follow-up prompts

- 
`;
}

function normalizeMarkdown(markdown: string): string {
	return markdown.endsWith("\n") ? markdown : `${markdown}\n`;
}

function truncateTitle(value: string, maxWords = 8): string {
	const words = value.split(/\s+/).filter(Boolean);
	if (words.length <= maxWords) return value;
	return `${words.slice(0, maxWords).join(" ")}...`;
}

function summarizePath(filePath: string | undefined): string {
	if (!filePath) return "none";
	return filePath.replace(HOME, "~");
}

function stripFrontmatter(markdown: string): string {
	if (!markdown.startsWith("---\n")) return markdown;
	const end = markdown.indexOf("\n---\n", 4);
	if (end === -1) return markdown;
	return markdown.slice(end + 5);
}

function ensureTitleHeading(markdown: string, title: string): string {
	const trimmed = markdown.trim();
	if (!trimmed) return buildInitialBody(title);
	if (/^#\s+/m.test(trimmed)) return `${trimmed}\n`;
	return `# ${title}\n\n${trimmed}\n`;
}

function extractInlineTags(markdown: string): string[] {
	const matches = markdown.match(/(^|[^\w/])#([a-zA-Z0-9][a-zA-Z0-9/_-]*)/g) ?? [];
	const tags = matches
		.map((match) => match.match(/#([a-zA-Z0-9][a-zA-Z0-9/_-]*)/)?.[1] ?? "")
		.map(normalizeTag)
		.filter(Boolean);
	return [...new Set(tags)].sort();
}

function mergeTags(...groups: Array<string[] | undefined>): string[] {
	const merged = groups.flatMap((group) => group ?? []).map(normalizeTag).filter(Boolean);
	return [...new Set(merged)].sort();
}

function formatFrontmatter(state: NotesModeState, updatedAt: string, tags: string[]): string {
	const created = state.startedAt ?? updatedAt;
	const title = state.title ?? defaultTitle(new Date(created));
	const frontmatterTags = mergeTags(["inbox"], state.enabled ? ["active"] : [], tags);
	const tagLines = frontmatterTags.length > 0 ? frontmatterTags.map((tag) => `  - ${tag}`).join("\n") : "  - inbox";
	return `---\ntitle: ${JSON.stringify(title)}\ncreated: ${created}\nupdated: ${updatedAt}\nsource: pi-notes-mode\ntags:\n${tagLines}\n---\n\n`;
}

function buildManagedMarkdown(state: NotesModeState, markdown: string, updatedAt: string): string {
	const withoutFrontmatter = stripFrontmatter(markdown).trim();
	const body = ensureTitleHeading(withoutFrontmatter, state.title ?? defaultTitle(new Date(updatedAt)));
	const tags = mergeTags(state.manualTags, extractInlineTags(body));
	return normalizeMarkdown(`${formatFrontmatter(state, updatedAt, tags)}${body.trim()}\n`);
}

function parseTagArgs(input: string): string[] {
	return input
		.split(/\s+/)
		.map(normalizeTag)
		.filter(Boolean);
}

function inferDescriptiveTitle(markdown: string, fallback: string): string {
	const body = stripFrontmatter(markdown);
	const candidates = body
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean)
		.filter((line) => !/^#{1,6}\s+/.test(line))
		.filter((line) => !/^##\s+(dump|verbatim notes|clarifying questions)$/i.test(line))
		.map((line) => line.replace(/^[-*+]\s+/, ""))
		.map((line) => line.replace(/`([^`]+)`/g, "$1"))
		.map((line) => line.replace(/\[([^\]]+)\]\([^\)]+\)/g, "$1"))
		.map((line) => line.replace(/#[a-zA-Z0-9][a-zA-Z0-9/_-]*/g, ""))
		.map((line) => line.replace(/[>*_~]+/g, ""))
		.map((line) => line.replace(/\s+/g, " ").trim())
		.filter((line) => line.length >= 8);

	const first = candidates[0];
	if (!first) return fallback;

	const title = truncateTitle(first.replace(/[.:;,!?\-\s]+$/, ""));
	return title || fallback;
}

export default function (pi: ExtensionAPI) {
	let state: NotesModeState = { enabled: false };

	function persistState() {
		pi.appendEntry(STATE_ENTRY_TYPE, { ...state });
	}

	function updateUi(ctx: any) {
		if (!state.notePath) {
			ctx.ui.setStatus("notes", undefined);
			ctx.ui.setWidget("notes-mode", undefined);
			return;
		}

		const modeLabel = state.enabled ? "on" : "off";
		const stopLabel = state.pendingStop ? ", stopping after save" : "";
		const tagsLabel = mergeTags(state.manualTags).join(", ") || "inbox";
		ctx.ui.setStatus("notes", `notes: ${modeLabel}${stopLabel} (${summarizePath(state.notePath)})`);
		ctx.ui.setWidget(
			"notes-mode",
			state.enabled
				? [
					state.pendingStop ? "Notes mode finishing" : "Notes mode active",
					`File: ${summarizePath(state.notePath)}`,
					`Manual tags: ${tagsLabel}`,
					state.pendingStop
						? "Pi will stop notes mode after the next note save."
						: "Use /notes save to force an update, /notes tag <tags> to add tags, /notes stop to end the mode.",
				]
				: undefined,
		);
	}

	async function ensureInitialNote() {
		if (!state.notePath || !state.title || !state.startedAt) return;
		await withFileMutationQueue(state.notePath, async () => {
			await mkdir(path.dirname(state.notePath), { recursive: true });
			try {
				await readFile(state.notePath, "utf8");
			} catch {
				const initialMarkdown = buildManagedMarkdown(state, buildInitialBody(state.title), state.startedAt);
				await writeFile(state.notePath, initialMarkdown, "utf8");
			}
		});
	}

	async function rewriteExistingNote() {
		if (!state.notePath) return;
		await withFileMutationQueue(state.notePath, async () => {
			const current = await readFile(state.notePath!, "utf8");
			const rewritten = buildManagedMarkdown(state, current, new Date().toISOString());
			await writeFile(state.notePath!, rewritten, "utf8");
		});
		state.lastSavedAt = new Date().toISOString();
		persistState();
	}

	async function maybeRetitleNote(markdown: string) {
		if (!state.autoTitle || !state.notePath || !state.startedAt || !state.title) return;

		const inferredTitle = inferDescriptiveTitle(markdown, state.title);
		if (!inferredTitle || inferredTitle === state.title) return;

		const nextPath = buildNotePath(inferredTitle, state.startedAt);
		if (nextPath === state.notePath) {
			state = { ...state, title: inferredTitle, autoTitle: false };
			persistState();
			return;
		}

		await mkdir(path.dirname(nextPath), { recursive: true });
		await rename(state.notePath, nextPath);
		state = { ...state, title: inferredTitle, notePath: nextPath, autoTitle: false };
		persistState();
	}

	pi.on("session_start", async (_event, ctx) => {
		state = { enabled: false };
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type === "custom" && entry.customType === STATE_ENTRY_TYPE && entry.data) {
				state = entry.data as NotesModeState;
			}
		}
		state.manualTags = mergeTags(state.manualTags);
		updateUi(ctx);
	});

	pi.on("tool_result", async (event, ctx) => {
		if (event.toolName !== "notes_update" || !state.pendingStop) return;
		state = { ...state, enabled: false, pendingStop: false };
		persistState();
		updateUi(ctx);
		ctx.ui.notify(`Notes mode stopped after saving ${summarizePath(state.notePath)}.`, "info");
	});

	pi.on("before_agent_start", async (event, _ctx) => {
		if (!state.enabled || !state.notePath || !state.title) return;

		const extraPrompt = `

Notes mode is active for this session. Treat the conversation as a live workshop or conference notebook at ${state.notePath}. The note title is "${state.title}". Use the notes_update tool to write the full note whenever the user shares substantive observations, asks to save notes, or when the note would materially benefit from an update. Default to synthesis that keeps the user's rough edges, not a polished report. Preserve uncertainty and tentative language instead of flattening it.

Prefer a structure like:
- title heading
- working summary
- key observations
- direct quotes or phrases worth keeping
- open questions
- follow-up prompts

When the user is dumping thoughts, capture the raw observation first, then summarize it into a concise takeaway. Keep verbatim fragments when they carry nuance. Ask at most one follow-up question per turn, and only when it helps surface a meaningful distinction, example, or implication. Choose the most revealing question rather than a broad interview-style question.

Do not propose solutions, action items, recommendations, or next steps unless the user explicitly asks for them. Avoid over-explaining or injecting your own opinions. Preserve important details from earlier in the conversation. Update the note before your conversational reply when the note content changed. If the turn is only light meta chatter and would not change the note, you may skip the tool. The extension manages YAML frontmatter and timestamps, so you do not need to maintain those carefully yourself.`;

		return {
			systemPrompt: event.systemPrompt + extraPrompt,
		};
	});

	pi.registerTool({
		name: "notes_update",
		label: "Notes Update",
		description: "Write the current session's structured markdown note to the active notes file.",
		promptSnippet: "Write the full active notes-mode markdown file in ~/notes when notes mode is enabled.",
		promptGuidelines: [
			"Use notes_update only when notes mode is enabled via /notes start, and pass the complete markdown note content rather than a patch.",
			"In notes mode, summarize the user's stream of thought into a concise working note while preserving uncertainty and useful verbatim phrasing.",
			"When the user is exploring or thinking out loud, capture the observation first and ask at most one follow-up question that surfaces nuance.",
			"Prefer questions that clarify examples, implications, or what changed in the user's thinking. Avoid broad interview-style questioning.",
		],
		parameters: NotesUpdateParams,
		async execute(_toolCallId, params: NotesUpdateInput) {
			if ((!state.enabled && !state.pendingStop) || !state.notePath) {
				throw new Error("Notes mode is not active. Ask the user to run /notes start first.");
			}

			await maybeRetitleNote(params.markdown);
			const updatedAt = new Date().toISOString();
			const managedMarkdown = buildManagedMarkdown(state, params.markdown, updatedAt);
			await withFileMutationQueue(state.notePath, async () => {
				await mkdir(path.dirname(state.notePath!), { recursive: true });
				await writeFile(state.notePath!, managedMarkdown, "utf8");
			});

			state.lastSavedAt = updatedAt;
			persistState();

			return {
				content: [{ type: "text" as const, text: `Updated note at ${state.notePath}` }],
				details: {
					notePath: state.notePath,
					title: state.title,
					lastSavedAt: state.lastSavedAt,
					manualTags: state.manualTags,
				},
			};
		},
	});

	pi.registerCommand("notes", {
		description: "Start, save, stop, tag, or inspect session-scoped notes mode",
		handler: async (args, ctx) => {
			const trimmed = args.trim?.() || "";
			const [subcommandRaw, ...rest] = trimmed ? trimmed.split(/\s+/) : [];
			const subcommand = (subcommandRaw || "status").toLowerCase();
			const remainder = rest.join(" ").trim();

			switch (subcommand) {
				case "start": {
					if (state.enabled) {
						ctx.ui.notify(`Notes mode is already active: ${summarizePath(state.notePath)}`, "info");
						return;
					}

					if (state.notePath && state.title && state.startedAt && !remainder) {
						state = { ...state, enabled: true, pendingStop: false };
						persistState();
						updateUi(ctx);
						ctx.ui.notify(`Notes mode resumed: ${summarizePath(state.notePath)}`, "info");
						return;
					}

					const now = new Date();
					const startedAt = now.toISOString();
					const title = remainder || defaultTitle(now);
					state = {
						enabled: true,
						title,
						startedAt,
						notePath: buildNotePath(title, startedAt),
						pendingStop: false,
						manualTags: [],
						autoTitle: !remainder,
					};
					await ensureInitialNote();
					persistState();
					updateUi(ctx);
					ctx.ui.notify(`Notes mode started: ${summarizePath(state.notePath)}`, "info");
					return;
				}
				case "save": {
					if (!state.enabled || !state.notePath) {
						ctx.ui.notify("Notes mode is not active. Run /notes start first.", "warning");
						return;
					}

					pi.sendUserMessage(
						`Notes mode is active. Please update the note now using notes_update. Write the full markdown file for ${state.notePath}, incorporating the conversation so far and preserving any open questions or nuance, then briefly confirm that the note was saved.`,
					);
					ctx.ui.notify(`Asked Pi to save ${summarizePath(state.notePath)}`, "info");
					return;
				}
				case "stop": {
					if (!state.notePath || !state.enabled) {
						ctx.ui.notify("Notes mode is not active.", "warning");
						return;
					}

					state = { ...state, pendingStop: true };
					persistState();
					updateUi(ctx);
					pi.sendUserMessage(
						`Notes mode is being stopped. Before stopping, please update the note now using notes_update. Write the full markdown file for ${state.notePath}, incorporating the conversation so far and preserving any open questions or nuance, then briefly confirm that notes mode has been stopped.`,
					);
					ctx.ui.notify(`Asked Pi to save and stop ${summarizePath(state.notePath)}`, "info");
					return;
				}
				case "tag": {
					if (!state.notePath) {
						ctx.ui.notify("Notes mode has no active or resumable note yet.", "warning");
						return;
					}
					const tags = parseTagArgs(remainder);
					if (tags.length === 0) {
						ctx.ui.notify("Usage: /notes tag <tag1> <tag2> ...", "warning");
						return;
					}
					state.manualTags = mergeTags(state.manualTags, tags);
					await rewriteExistingNote();
					updateUi(ctx);
					ctx.ui.notify(`Added tags: ${tags.join(", ")}`, "info");
					return;
				}
				case "untag": {
					if (!state.notePath) {
						ctx.ui.notify("Notes mode has no active or resumable note yet.", "warning");
						return;
					}
					const tags = parseTagArgs(remainder);
					if (tags.length === 0) {
						ctx.ui.notify("Usage: /notes untag <tag1> <tag2> ...", "warning");
						return;
					}
					state.manualTags = (state.manualTags ?? []).filter((tag) => !tags.includes(tag));
					await rewriteExistingNote();
					updateUi(ctx);
					ctx.ui.notify(`Removed tags: ${tags.join(", ")}`, "info");
					return;
				}
				case "status": {
					if (!state.notePath) {
						ctx.ui.notify("Notes mode is idle. Use /notes start [title] to begin.", "info");
						return;
					}
					const saved = state.lastSavedAt ? ` Last saved: ${state.lastSavedAt}.` : " Not saved yet.";
					const tags = mergeTags(state.manualTags).join(", ") || "inbox";
					ctx.ui.notify(
						`${state.enabled ? "Notes mode is active" : "Notes mode is stopped"}. File: ${summarizePath(state.notePath)}.${saved} Tags: ${tags}.`,
						"info",
					);
					return;
				}
				default: {
					ctx.ui.notify(
						"Usage: /notes start [title], /notes save, /notes stop, /notes tag <tags>, /notes untag <tags>, /notes status. Use /notes start with no title to resume the last stopped note.",
						"warning",
					);
					return;
				}
			}
		},
	});
}
