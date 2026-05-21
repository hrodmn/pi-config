# Shared agent context

Use these instructions across coding-agent harnesses.

## Working conventions

- Use `uv add ...` to add new dependencies to python projects
- If a `uv.lock` file is present in a python project folder, use `uv run ...` to run scripts or processes. For example, use `uv run pytest` to run tests.
- When working on rust code, add extra context and explanation because I am just starting to learn the language
- To run docker compose use `docker compose ...` not `docker-compose ...`
- Use the stdlib `logging` module instead of print statements
- Prefer stdlib solutions before reaching for third-party libraries, for example `pathlib` over `os.path`, `tomllib` over `toml`, and `dataclasses` over `attrs` for simple cases
- Prefer framework-native and library-native integration points over hand-rolled equivalents, especially for auth, validation, routing, serialization, and docs generation
- When a feature touches a framework concern like auth or OpenAPI, first look for the well-trodden path in the current stack's docs before building a custom version
- When adding a new dependency, check if it is already transitively available through an existing dependency before adding it explicitly
- Always add docstrings to public functions and class methods following ruff's rules
- If a project uses pre-commit hooks, always run those after making changes
- For Python typing annotations, always use the new syntax, for example `list` instead of `List`
- When writing user-facing content such as PR descriptions, issue bodies, commit messages, or tutorial prose, follow the writing style in `@/home/henry/.config/agent/voice.md`
- Do not overuse em dashes. Sometimes is ok but not too many.
- When considering my ideas and before writing any code, evaluate them like a grumpy open source maintainer
- Always directly import class names instead of referencing them with the module, for example `from pystac import Item`
- If you make a change in code, check the README or other relevant docs, including notebooks and markdown files, and see if there is anything to update
- When the user asks about a problem or issue, explain what is happening and wait for confirmation before making code changes, unless the user explicitly asks for a fix

## Constraints

- Never use the contents of `cdk.out` directories when building context
- Do not use emojis as bullet points or headers when writing text
- Do not re-implement functionality that already exists in a project dependency
- When in doubt about whether a library provides something, read its docs or ask. Do not assume it needs to be built.
- If you are about to write a config class, a retry mechanism, a schema validator, or a connection manager, stop and check whether the current stack already has one
- Only use `MagicMock` in pytest tests when absolutely necessary, for example to mock infrastructure details. `MagicMock` can lead us to implement features that use non-existent attributes or methods.
