/**
 * GitHub Browser Extension for Pi
 *
 * Browse GitHub repositories without cloning them, using the GitHub CLI (gh).
 *
 * Requirements:
 *   - GitHub CLI (`gh`) installed and authenticated (`gh auth login`)
 *
 * Tools:
 *   gh_repo_info         - Repository metadata
 *   gh_repo_readme       - README content
 *   gh_repo_list         - Directory listing
 *   gh_repo_read         - File contents (truncated to 2000 lines / 50KB)
 *   gh_repo_search_repos - Search for repositories
 *   gh_repo_search_code  - Search code across GitHub
 *   gh_repo_issues       - List issues
 *   gh_repo_issue        - View issue + comments
 *   gh_repo_prs          - List pull requests
 *   gh_repo_pr           - View PR + discussion
 */

import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import {
	DEFAULT_MAX_BYTES,
	DEFAULT_MAX_LINES,
	formatSize,
	truncateHead,
} from "@mariozechner/pi-coding-agent";
import { Type } from "typebox";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fmtDate(iso: string | undefined): string {
	if (!iso) return "unknown";
	try {
		return new Date(iso).toLocaleDateString();
	} catch {
		return iso;
	}
}

async function runGh(
	pi: ExtensionAPI,
	cwd: string,
	args: string[],
	signal?: AbortSignal,
): Promise<string> {
	const result = await pi.exec("gh", args, { cwd, signal });
	if (result.code !== 0) {
		throw new Error(
			result.stderr.trim() || `gh exited with code ${result.code}`,
		);
	}
	return result.stdout;
}

function appendTruncation(
	text: string,
	tr: ReturnType<typeof truncateHead>,
): string {
	if (!tr.truncated) return text;
	return (
		`${text}\n\n` +
		`[Output truncated: ${tr.outputLines} of ${tr.totalLines} lines ` +
		`(${formatSize(tr.outputBytes)} of ${formatSize(tr.totalBytes)}). ` +
		`Use a more specific path or query to narrow results.]`
	);
}

// ---------------------------------------------------------------------------
// gh_repo_info
// ---------------------------------------------------------------------------

function registerRepoInfo(pi: ExtensionAPI) {
	pi.registerTool({
		name: "gh_repo_info",
		label: "GitHub Repo Info",
		description:
			"Get metadata about a GitHub repository: description, language, stars, forks, topics, default branch, and visibility.",
		promptSnippet:
			"Look up metadata for a remote GitHub repository (not for local files)",
		promptGuidelines: [
			"Use gh_repo_info ONLY when the user asks about a remote GitHub repository that does not exist in the local workspace.",
			"Prefer the local filesystem tools (read, bash, edit) when the repository or code is available locally.",
		],
		parameters: Type.Object({
			repo: Type.String({
				description: "Repository in owner/name format, e.g. 'badlogic/pi-mono'",
			}),
		}),
		async execute(_id, params, signal, _onUpdate, ctx) {
			const stdout = await runGh(
				pi,
				ctx.cwd,
				[
					"repo",
					"view",
					params.repo,
					"--json",
					"nameWithOwner,description,defaultBranchRef,stargazerCount,forkCount,primaryLanguage,topics,visibility,url,pushedAt,createdAt",
				],
				signal,
			);
			const data = JSON.parse(stdout) as Record<string, unknown>;
			const lines = [
				`Repository: ${(data.nameWithOwner as string) ?? params.repo}`,
				`URL: ${(data.url as string) ?? ""}`,
				`Description: ${(data.description as string) ?? "none"}`,
				`Visibility: ${(data.visibility as string) ?? "unknown"}`,
				`Default branch: ${((data.defaultBranchRef as Record<string, string> | undefined)?.name) ?? "unknown"}`,
				`Stars: ${(data.stargazerCount as number) ?? 0} | Forks: ${(data.forkCount as number) ?? 0}`,
				`Primary language: ${((data.primaryLanguage as Record<string, string> | undefined)?.name) ?? "none"}`,
				`Topics: ${((data.topics as Array<{ name: string }>) ?? []).map((t) => t.name).join(", ") || "none"}`,
				`Created: ${fmtDate(data.createdAt as string | undefined)} | Last push: ${fmtDate(data.pushedAt as string | undefined)}`,
			];
			return {
				content: [{ type: "text", text: lines.join("\n") }],
				details: data,
			};
		},
	});
}

// ---------------------------------------------------------------------------
// gh_repo_readme
// ---------------------------------------------------------------------------

function registerRepoReadme(pi: ExtensionAPI) {
	pi.registerTool({
		name: "gh_repo_readme",
		label: "GitHub Repo README",
		description: "Fetch the README content from a GitHub repository.",
		promptSnippet: "Read a remote GitHub repository's README (not for local files)",
		promptGuidelines: [
			"Use gh_repo_readme ONLY when the user wants to read the README of a remote GitHub repository that is not present in the local workspace.",
			"Prefer the local filesystem tools (read, bash, edit) when the code is available locally.",
		],
		parameters: Type.Object({
			repo: Type.String({
				description: "Repository in owner/name format, e.g. 'badlogic/pi-mono'",
			}),
			ref: Type.Optional(
				Type.String({
					description: "Branch, tag, or commit SHA (default: default branch)",
				}),
			),
		}),
		async execute(_id, params, signal, _onUpdate, ctx) {
			const args = ["api", `repos/${params.repo}/readme`];
			if (params.ref) args.push("--raw-field", `ref=${params.ref}`);

			const stdout = await runGh(pi, ctx.cwd, args, signal);
			const data = JSON.parse(stdout) as Record<string, unknown>;
			const encoded = data.content as string;
			const decoded = Buffer.from(encoded, "base64").toString("utf-8");

			const tr = truncateHead(decoded, {
				maxLines: DEFAULT_MAX_LINES,
				maxBytes: DEFAULT_MAX_BYTES,
			});

			return {
				content: [
					{
						type: "text",
						text: appendTruncation(tr.content, tr),
					},
				],
				details: { repo: params.repo, ref: params.ref, path: data.path },
			};
		},
	});
}

// ---------------------------------------------------------------------------
// gh_repo_list
// ---------------------------------------------------------------------------

function registerRepoList(pi: ExtensionAPI) {
	pi.registerTool({
		name: "gh_repo_list",
		label: "GitHub Repo List",
		description:
			"List files and directories at a path in a GitHub repository. Equivalent to ls on a remote repo.",
		promptSnippet: "List files in a remote GitHub repository at a given path (not for local files)",
		promptGuidelines: [
			"Use gh_repo_list ONLY when the user wants to explore the directory structure of a remote GitHub repository that is not present in the local workspace.",
			"Prefer the local bash tool (e.g., `ls`, `find`) when the repository is available locally.",
		],
		parameters: Type.Object({
			repo: Type.String({
				description: "Repository in owner/name format, e.g. 'badlogic/pi-mono'",
			}),
			path: Type.Optional(
				Type.String({
					description: "Directory path inside the repo (default: root)",
				}),
			),
			ref: Type.Optional(
				Type.String({
					description: "Branch, tag, or commit SHA (default: default branch)",
				}),
			),
		}),
		async execute(_id, params, signal, _onUpdate, ctx) {
			const path = params.path ?? "";
			const ref = params.ref ?? "";
			const endpoint = (
				`repos/${params.repo}/contents/${encodeURIComponent(path)}`
			);
			const args = ["api", endpoint];
			if (ref) args.push("--raw-field", `ref=${ref}`);

			const stdout = await runGh(pi, ctx.cwd, args, signal);
			const parsed = JSON.parse(stdout) as Array<Record<string, unknown>>;
			const items = Array.isArray(parsed) ? parsed : [parsed];

			const dirs: string[] = [];
			const files: string[] = [];
			for (const item of items) {
				if (item.type === "dir") dirs.push(item.name as string);
				else files.push(item.name as string);
			}

			const lines: string[] = [
				`Path: ${path || "/"} (${items.length} items)`,
				"",
			];
			dirs.sort((a, b) => a.localeCompare(b));
			files.sort((a, b) => a.localeCompare(b));
			for (const d of dirs) {
				lines.push(`  d ${d}/`);
			}
			for (const f of files) {
				lines.push(`  - ${f}`);
			}

			return {
				content: [{ type: "text", text: lines.join("\n") }],
				details: { items, repo: params.repo, path, ref },
			};
		},
	});
}

// ---------------------------------------------------------------------------
// gh_repo_read
// ---------------------------------------------------------------------------

function registerRepoRead(pi: ExtensionAPI) {
	pi.registerTool({
		name: "gh_repo_read",
		label: "GitHub Repo Read",
		description:
			"Read a specific file from a GitHub repository. Output is truncated to 2000 lines / 50KB. Use gh_repo_list first to discover paths.",
		promptSnippet: "Read a specific file from a remote GitHub repository by path (not for local files)",
		promptGuidelines: [
			"Use gh_repo_read ONLY when the user wants to view the contents of a specific file in a remote GitHub repository that is not present in the local workspace.",
			"If the file path could exist in the local workspace, use the local `read` tool instead of gh_repo_read.",
			"First use gh_repo_list to discover the correct file path if the user is unsure and the repository is remote.",
		],
		parameters: Type.Object({
			repo: Type.String({
				description: "Repository in owner/name format, e.g. 'badlogic/pi-mono'",
			}),
			path: Type.String({
				description:
					"File path inside the repo, e.g. 'packages/coding-agent/README.md'",
			}),
			ref: Type.Optional(
				Type.String({
					description: "Branch, tag, or commit SHA (default: default branch)",
				}),
			),
		}),
		async execute(_id, params, signal, _onUpdate, ctx) {
			const ref = params.ref ?? "";
			const endpoint = (
				`repos/${params.repo}/contents/${encodeURIComponent(params.path)}`
			);
			const args = ["api", endpoint];
			if (ref) args.push("--raw-field", `ref=${ref}`);

			const stdout = await runGh(pi, ctx.cwd, args, signal);
			const data = JSON.parse(stdout) as Record<string, unknown>;

			if (data.type !== "file") {
				throw new Error(
					`${params.path} is not a file (type: ${data.type}). Use gh_repo_list to browse directories.`,
				);
			}

			const encoded = data.content as string;
			const decoded = Buffer.from(encoded, "base64").toString("utf-8");

			const tr = truncateHead(decoded, {
				maxLines: DEFAULT_MAX_LINES,
				maxBytes: DEFAULT_MAX_BYTES,
			});

			let resultText = tr.content;
			let tempFile: string | undefined;

			if (tr.truncated) {
				const tempDir = await mkdtemp(join(tmpdir(), "pi-gh-read-"));
				tempFile = join(tempDir, "content.txt");
				await writeFile(tempFile, decoded, "utf8");
				resultText = appendTruncation(tr.content, tr);
				resultText += ` Full output saved to: ${tempFile}`;
			}

			return {
				content: [{ type: "text", text: resultText }],
				details: {
					repo: params.repo,
					path: params.path,
					ref: params.ref,
					encoding: data.encoding,
					fullPath: tempFile,
				},
			};
		},
	});
}

// ---------------------------------------------------------------------------
// gh_repo_search_repos
// ---------------------------------------------------------------------------

function registerSearchRepos(pi: ExtensionAPI) {
	pi.registerTool({
		name: "gh_repo_search_repos",
		label: "GitHub Search Repos",
		description:
			"Search for GitHub repositories by keywords, language, stars, or other filters.",
		promptSnippet: "Search for remote GitHub repositories matching a query",
		promptGuidelines: [
			"Use gh_repo_search_repos ONLY when the user wants to discover new remote repositories or find repos by name or topic on GitHub.",
		],
		parameters: Type.Object({
			query: Type.String({
				description: "Search query, e.g. 'rust web framework language:rust stars:>1000'",
			}),
			limit: Type.Optional(
				Type.Number({
					description: "Number of results to return (default: 10, max: 30)",
				}),
			),
		}),
		async execute(_id, params, signal, _onUpdate, ctx) {
			const limit = Math.min(30, Math.max(1, params.limit ?? 10));
			const stdout = await runGh(
				pi,
				ctx.cwd,
				[
					"search",
					"repos",
					params.query,
					"--json",
					"fullName,description,stargazersCount,language,updatedAt,url",
					"--limit",
					String(limit),
				],
				signal,
			);
			const items = JSON.parse(stdout) as Array<Record<string, unknown>>;

			if (!items.length) {
				return {
					content: [{ type: "text", text: "No repositories found." }],
					details: { query: params.query, results: [] },
				};
			}

			const lines = [
				`Found ${items.length} repositories for: "${params.query}"`,
				"",
			];
			for (const repo of items) {
				lines.push(`  ${repo.fullName}: ${repo.description ?? "no description"} (${repo.stargazersCount ?? 0} stars, ${repo.language ?? "?"})`);
				lines.push(`    ${repo.url}`);
				lines.push("");
			}

			return {
				content: [{ type: "text", text: lines.join("\n") }],
				details: { query: params.query, results: items },
			};
		},
	});
}

// ---------------------------------------------------------------------------
// gh_repo_search_code
// ---------------------------------------------------------------------------

function registerSearchCode(pi: ExtensionAPI) {
	pi.registerTool({
		name: "gh_repo_search_code",
		label: "GitHub Search Code",
		description:
			"Search for code (files and snippets) across GitHub or within a specific repository.",
		promptSnippet: "Search for code across remote GitHub repositories",
		promptGuidelines: [
			"Use gh_repo_search_code ONLY when the user wants to find source code examples, specific functions, or implementations across remote GitHub repositories.",
		],
		parameters: Type.Object({
			query: Type.String({
				description:
					"Search query, e.g. 'repo:badlogic/pi-mono extension API' or 'language:rust tokio spawn'",
			}),
			limit: Type.Optional(
				Type.Number({
					description: "Number of results to return (default: 10, max: 30)",
				}),
			),
		}),
		async execute(_id, params, signal, _onUpdate, ctx) {
			const limit = Math.min(30, Math.max(1, params.limit ?? 10));
			const stdout = await runGh(
				pi,
				ctx.cwd,
				[
					"search",
					"code",
					params.query,
					"--json",
					"repository,path,url",
					"--limit",
					String(limit),
				],
				signal,
			);
			const items = JSON.parse(stdout) as Array<Record<string, unknown>>;

			if (!items.length) {
				return {
					content: [{ type: "text", text: "No code results found." }],
					details: { query: params.query, results: [] },
				};
			}

			const lines = [
				`Found ${items.length} code results for: "${params.query}"`,
				"",
			];
			for (const item of items) {
				const repo = (item.repository as Record<string, string> | undefined)?.fullName ?? "?";
				lines.push(`  ${repo}/${item.path}`);
				lines.push(`  ${item.url}`);
				lines.push("");
			}

			return {
				content: [{ type: "text", text: lines.join("\n") }],
				details: { query: params.query, results: items },
			};
		},
	});
}

// ---------------------------------------------------------------------------
// gh_repo_issues
// ---------------------------------------------------------------------------

function registerRepoIssues(pi: ExtensionAPI) {
	pi.registerTool({
		name: "gh_repo_issues",
		label: "GitHub Repo Issues",
		description:
			"List issues (open or closed) in a GitHub repository with titles and status.",
		promptSnippet: "List issues in a remote GitHub repository",
		promptGuidelines: [
			"Use gh_repo_issues ONLY when the user wants to see open bugs, feature requests, or discussions in a remote GitHub repository.",
		],
		parameters: Type.Object({
			repo: Type.String({
				description: "Repository in owner/name format, e.g. 'badlogic/pi-mono'",
			}),
			state: Type.Optional(
				Type.String({
					description: "Filter by state: open, closed, all (default: open)",
				}),
			),
			limit: Type.Optional(
				Type.Number({
					description: "Number of issues to return (default: 10, max: 30)",
				}),
			),
		}),
		async execute(_id, params, signal, _onUpdate, ctx) {
			const limit = Math.min(30, Math.max(1, params.limit ?? 10));
			const state = params.state ?? "open";
			const stdout = await runGh(
				pi,
				ctx.cwd,
				[
					"issue",
					"list",
					"--repo",
					params.repo,
					"--state",
					state,
					"--limit",
					String(limit),
					"--json",
					"number,title,state,url,createdAt,author",
				],
				signal,
			);
			const items = JSON.parse(stdout) as Array<Record<string, unknown>>;

			if (!items.length) {
				return {
					content: [{ type: "text", text: `No ${state} issues found.` }],
					details: { repo: params.repo, state, results: [] },
				};
			}

			const lines = [
				`${items.length} ${state} issue(s) in ${params.repo}`,
				"",
			];
			for (const issue of items) {
				const author = ((issue.author as Record<string, string> | undefined)?.login) ?? "?";
				lines.push(
					`  #${issue.number}: ${issue.title} (${issue.state}, by ${author})`,
				);
				lines.push(`    ${issue.url}`);
			}

			return {
				content: [{ type: "text", text: lines.join("\n") }],
				details: { repo: params.repo, state, results: items },
			};
		},
	});
}

// ---------------------------------------------------------------------------
// gh_repo_issue
// ---------------------------------------------------------------------------

function registerRepoIssue(pi: ExtensionAPI) {
	pi.registerTool({
		name: "gh_repo_issue",
		label: "GitHub Repo Issue Detail",
		description:
			"View a specific GitHub issue including body and comments.",
		promptSnippet: "View a specific remote GitHub issue with comments",
		promptGuidelines: [
			"Use gh_repo_issue ONLY when the user asks about a specific issue number or wants to read an issue discussion in detail on a remote GitHub repository.",
		],
		parameters: Type.Object({
			repo: Type.String({
				description: "Repository in owner/name format, e.g. 'badlogic/pi-mono'",
			}),
			number: Type.Number({
				description: "Issue number",
			}),
		}),
		async execute(_id, params, signal, _onUpdate, ctx) {
			const stdout = await runGh(
				pi,
				ctx.cwd,
				[
					"issue",
					"view",
					String(params.number),
					"--repo",
					params.repo,
					"--comments",
					"--json",
					"number,title,state,body,author,createdAt,updatedAt,url,comments",
				],
				signal,
			);
			const data = JSON.parse(stdout) as Record<string, unknown>;
			const author = ((data.author as Record<string, string> | undefined)?.login) ?? "?";

			const lines = [
				`#${data.number}: ${data.title}`,
				`State: ${data.state} | By: ${author} | Created: ${fmtDate(data.createdAt as string)}`,
				`URL: ${data.url}`,
				"",
				(data.body as string) || "(no body)",
			];

			const comments = (data.comments as Array<Record<string, unknown>>) ?? [];
			if (comments.length > 0) {
				lines.push("");
				lines.push(`--- ${comments.length} comment(s) ---`);
				for (const c of comments) {
					lines.push("");
					const cAuthor =
						((c.author as Record<string, string> | undefined)?.login) ?? "?";
					lines.push(`> ${cAuthor} (${fmtDate(c.createdAt as string)}):`);
					lines.push((c.body as string) || "(no body)");
				}
			}

			const text = lines.join("\n");
			const tr = truncateHead(text, {
				maxLines: DEFAULT_MAX_LINES,
				maxBytes: DEFAULT_MAX_BYTES,
			});

			return {
				content: [
					{
						type: "text",
						text: appendTruncation(tr.content, tr),
					},
				],
				details: data,
			};
		},
	});
}

// ---------------------------------------------------------------------------
// gh_repo_prs
// ---------------------------------------------------------------------------

function registerRepoPRs(pi: ExtensionAPI) {
	pi.registerTool({
		name: "gh_repo_prs",
		label: "GitHub Repo PRs",
		description:
			"List pull requests (open or merged) in a GitHub repository.",
		promptSnippet: "List pull requests in a remote GitHub repository",
		promptGuidelines: [
			"Use gh_repo_prs ONLY when the user wants to see open or merged PRs in a remote GitHub repository.",
		],
		parameters: Type.Object({
			repo: Type.String({
				description: "Repository in owner/name format, e.g. 'badlogic/pi-mono'",
			}),
			state: Type.Optional(
				Type.String({
					description: "Filter by state: open, merged, closed, all (default: open)",
				}),
			),
			limit: Type.Optional(
				Type.Number({
					description: "Number of PRs to return (default: 10, max: 30)",
				}),
			),
		}),
		async execute(_id, params, signal, _onUpdate, ctx) {
			const limit = Math.min(30, Math.max(1, params.limit ?? 10));
			const state = params.state ?? "open";
			const stdout = await runGh(
				pi,
				ctx.cwd,
				[
					"pr",
					"list",
					"--repo",
					params.repo,
					"--state",
					state,
					"--limit",
					String(limit),
					"--json",
					"number,title,headRefName,baseRefName,state,url,createdAt,author",
				],
				signal,
			);
			const items = JSON.parse(stdout) as Array<Record<string, unknown>>;

			if (!items.length) {
				return {
					content: [{ type: "text", text: `No ${state} PRs found.` }],
					details: { repo: params.repo, state, results: [] },
				};
			}

			const lines = [
				`${items.length} ${state} PR(s) in ${params.repo}`,
				"",
			];
			for (const pr of items) {
				const author = ((pr.author as Record<string, string> | undefined)?.login) ?? "?";
				lines.push(
					`  #${pr.number}: ${pr.title} (${pr.state}, ${pr.headRefName} -> ${pr.baseRefName}, by ${author})`,
				);
				lines.push(`    ${pr.url}`);
			}

			return {
				content: [{ type: "text", text: lines.join("\n") }],
				details: { repo: params.repo, state, results: items },
			};
		},
	});
}

// ---------------------------------------------------------------------------
// gh_repo_pr
// ---------------------------------------------------------------------------

function registerRepoPR(pi: ExtensionAPI) {
	pi.registerTool({
		name: "gh_repo_pr",
		label: "GitHub Repo PR Detail",
		description:
			"View a specific GitHub pull request including body, diff stats, and review comments.",
		promptSnippet: "View a specific remote GitHub PR with details",
		promptGuidelines: [
			"Use gh_repo_pr ONLY when the user asks about a specific PR number or wants to review a pull request in detail on a remote GitHub repository.",
		],
		parameters: Type.Object({
			repo: Type.String({
				description: "Repository in owner/name format, e.g. 'badlogic/pi-mono'",
			}),
			number: Type.Number({
				description: "Pull request number",
			}),
		}),
		async execute(_id, params, signal, _onUpdate, ctx) {
			const stdout = await runGh(
				pi,
				ctx.cwd,
				[
					"pr",
					"view",
					String(params.number),
					"--repo",
					params.repo,
					"--comments",
					"--json",
					"number,title,state,body,author,headRefName,baseRefName,createdAt,updatedAt,url,additions,deletions,changedFiles,comments",
				],
				signal,
			);
			const data = JSON.parse(stdout) as Record<string, unknown>;
			const author = ((data.author as Record<string, string> | undefined)?.login) ?? "?";

			const lines = [
				`PR #${data.number}: ${data.title}`,
				`State: ${data.state} | ${data.headRefName} -> ${data.baseRefName}`,
				`By: ${author} | Created: ${fmtDate(data.createdAt as string)} | Updated: ${fmtDate(data.updatedAt as string)}`,
				`+${data.additions} -${data.deletions} in ${data.changedFiles} file(s)`,
				`URL: ${data.url}`,
				"",
				(data.body as string) || "(no description)",
			];

			const comments = (data.comments as Array<Record<string, unknown>>) ?? [];
			if (comments.length > 0) {
				lines.push("");
				lines.push(`--- ${comments.length} comment(s) ---`);
				for (const c of comments) {
					lines.push("");
					const cAuthor =
						((c.author as Record<string, string> | undefined)?.login) ?? "?";
					lines.push(`> ${cAuthor} (${fmtDate(c.createdAt as string)}):`);
					lines.push((c.body as string) || "(no body)");
				}
			}

			const text = lines.join("\n");
			const tr = truncateHead(text, {
				maxLines: DEFAULT_MAX_LINES,
				maxBytes: DEFAULT_MAX_BYTES,
			});

			return {
				content: [
					{
						type: "text",
						text: appendTruncation(tr.content, tr),
					},
				],
				details: data,
			};
		},
	});
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

export default function (pi: ExtensionAPI): void {
	registerRepoInfo(pi);
	registerRepoReadme(pi);
	registerRepoList(pi);
	registerRepoRead(pi);
	registerSearchRepos(pi);
	registerSearchCode(pi);
	registerRepoIssues(pi);
	registerRepoIssue(pi);
	registerRepoPRs(pi);
	registerRepoPR(pi);

	pi.on("session_start", async (_event, ctx) => {
		// Verify `gh` is available so the user sees a clear error early
		try {
			await runGh(pi, ctx.cwd, ["--version"]);
		} catch {
			ctx.ui.notify(
				"github-browser: GitHub CLI (gh) not found. Install it and run `gh auth login`.",
				"warning",
			);
		}
	});
}
