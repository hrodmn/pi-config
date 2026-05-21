# Notes Mode extension

Adds a `/notes` command to Pi for session-scoped note capture into `~/notes/inbox`.

Commands:

- `/notes start [title]` starts a new note, or resumes the last stopped note when no title is given
- `/notes save` asks Pi to write the current note now
- `/notes stop` asks Pi to do one final save, then disables notes mode
- `/notes tag <tag1> <tag2> ...` adds manual tags to the note frontmatter
- `/notes untag <tag1> <tag2> ...` removes manual tags from the note frontmatter
- `/notes status`

What it does:

- keeps one note file per notes-mode session in `~/notes/inbox`
- manages YAML frontmatter automatically
- updates `created` and `updated` timestamps
- keeps `inbox` and `active` tags in sync with the notes-mode state
- infers tags from inline `#tags` in the note body
- preserves an Obsidian-friendly markdown structure
- biases toward workshop/conference-style capture: summarize stream-of-consciousness observations, preserve useful verbatim phrasing, and keep uncertainty visible
- asks targeted follow-up questions when they help tease out nuance instead of jumping straight to solutions
- when a note was started with the default auto-generated title, renames the file to something more descriptive after the conversation reveals a clearer topic

When notes mode is active, Pi is instructed to maintain an Obsidian-friendly markdown file for the session using the `notes_update` tool. The default behavior is to capture and lightly organize the user's thinking, keep a concise working summary alongside key observations and open questions, preserve their wording where practical, and ask at most one follow-up question when it would add meaningful nuance. It should avoid turning notes into plans, recommendations, or next actions unless explicitly asked.

After changing this extension, run `/reload` in Pi or restart Pi.
