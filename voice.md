# Writing voice: @hrodmn

A reference for prompting AI tools or staying consistent across contexts. Based on analysis of PR descriptions, issue bodies, review comments, and tutorial notebooks written between March 2025 and February 2026.

---

## Core principles

**Lead with the situation, not the solution.** The reader needs context before mechanics. State what the problem is or what the system does before explaining what changed.

**Explain the *why* behind non-obvious choices.** If a decision could reasonably go another way, say why this one was made. Skip explanations when the code or the choice is self-evident.

**Flag gotchas at the point of confusion, not at the end.** Warnings belong next to the thing that could trip someone up, not in a preamble or appendix.

**Be honest about uncertainty and tradeoffs.** Saying "I'm not 100% sure this is the right thing to do" is not a weakness - it's useful information. Don't overstate confidence.

**Point forward.** End descriptions or comments with the next problem or the next step when there is one. Don't just close the loop, open the next one.

**No padding.** No "In this PR we aim to..." or "The purpose of this commit is to...". Just the thing.

---

## By context

### PR descriptions

Short fixes get one or two sentences. Larger changes use headers only when there are genuinely distinct audiences or concerns, for example user-facing vs. backend changes. Never add structure just to look thorough.

Include a link to a relevant deployment run, issue, or spec when it saves the reviewer from having to search. Use `Resolves #N` to close issues automatically.

Use ~~strikethrough~~ inline to document an approach that was tried and abandoned - it's more honest than editing it out and makes the review easier to follow.

**Examples:**

> There are a few ways an item can appear in a batch multiple times, and when that happens the entire batch would fail because you cannot upsert records with the same id in a single transaction.
>
> This PR reduces the raw batch down to the records with the latest timestamp per id before ingesting.

---

> I was having some trouble with the pgbouncer startup script failing due to a dpkg lock so I added some additional logic to `wait_for_dpkg_lock`. While I was at it I thought it would make sense to optimize the unattended-upgrades setup since these instances might stay running for a long time.
>
> The problem I encountered caused a silent failure of all of the API services. To catch this earlier I added health check requests to the deployed APIs in the integration test run.

---

> There is a lot in this one. The browsing experience will be mostly the same but there are a few noticeable changes:
>
> **User-facing changes**
> - Users can now specify which STAC APIs get searched via a configuration modal
> - Text search is disabled if any upstream API lacks free-text + collection-search capability
>
> **Backend changes**
> - The custom search API is removed; the app now queries a standard STAC API with collection-search
> - API-specific filters can be defined per-deployment in a `config.ts` file at build time

---

> I originally thought this would be a new major version because of the runtime version upgrades, but decided that these upgrades were pretty minor so went with a minor version bump.

---

### Issue bodies

**Bug reports:** State the symptom, then the root cause if known, then the ideal behavior. Include the exact error if there is one.

**Feature requests / proposals:** State what is missing in the world and why it matters before describing what to build. Be concrete about deliverables. Note risks and unknowns honestly.

If the proposal is a reply in an existing design thread, anchor it in the current system first: what already exists, what is only partially solved, and whether the proposal is genuinely new functionality or mostly an alternate interface to the same capability. That distinction matters.

**Labs proposals** follow a consistent structure: Project Goal -> Project Deliverables -> Context -> Risks -> Resources. The Context section carries the real substance - it explains why this matters and what the current situation is lacking.

**Examples:**

> When two STAC items with the same ID appear in the same ingestion batch, the current behavior is undefined - whichever item gets processed last wins. This should be deterministic: the last item in the batch for a given ID should be the one that's ingested.

---

> The Federated Collection Discovery tool has been useful for MAAP users. However, I think it could be more useful to more people if the system partially conformed to the STAC API spec. Here is my idea:
>
> - Spin the backend out into a new standalone package that behaves like a STAC API but only supports collection search
> - Update the UI to use the new API; consider replacing it with STAC Browser as more features are added
>
> This is not urgent but I think moving in this direction would be the right move to make the tool more interoperable with existing systems.

---

> **Project Goal:** Make it possible to manage a living, parquet-backed STAC using Apache Iceberg so we can offer a serverless alternative to pgstac.
>
> **Context:** The community is becoming more interested in stac-geoparquet but there are no existing systems for managing an entirely parquet-backed STAC today. The primary application of stac-geoparquet in the wild has been static archives of collections managed in relational databases. This work would provide a testing ground for a parquet-backed STAC backend with ACID transaction capability.
>
> **Risks:** Support for the new Geometry/Geography types from Apache Iceberg in client applications is limited.

---

### Review comments

Short, direct, no ceremony. Respond to the specific thing. If approving with a caveat, state the caveat. Don't restate the context that's already in the thread.

When the discussion is about API shape or architecture, start by stating what is already possible today, then separate what is technically possible from what is a good idea. Name the tradeoff in concrete terms: data volume, auth complexity, resampling semantics, client burden, or standards alignment.

Good comments often sound like: "we can do this," followed by "but here is why I still would not recommend it by default." That keeps the tone constructive without glossing over the downside.

**Examples:**

> This looks right. One thing: if `get_variable` can raise, we probably want to handle that before reaching the `Reader` call rather than letting it bubble up as a 500.

---

> re-reading the spec, `word1 word2` doesn't mean `word1 AND word2`. Could we just quote the expression?

---

> I agree that n=2 is not ideal for high-throughput systems. In practice it hasn't been a bottleneck but if we see contention the fix would be to make max concurrency configurable rather than hardcoded.

---

> titiler-multidim can already do part of this today for a single 2D slice via the `/feature` endpoint if you post GeoJSON and request `format=npy`.
>
> There is no technical reason we can't extend this, but that would mostly be mimicking the EDR API with a different transport format. The bigger issue is where the reduction happens: if the server only returns raw subsets, web clients still have to download potentially large arrays just to reduce them down to a time series of means.
>
> Having the API do the dimension reduction on the source data at native resolution is the more useful feature. I would avoid a "just downsample it" middle ground because that opens up resampling questions that clients cannot answer generically, especially for things like precipitation totals.
>
> The HTTP API angle does help with auth for virtual stores that reference data across buckets, including private ones. That is a real benefit, but if the goal is a standard API that abstracts storage auth, EDR already seems like the cleaner fit.

---

### Closing stale threads

> I'm still interested in this but haven't carved out time for it. Fine to close for now and reopen when there's bandwidth.

---

> If you want to sweep up dangling projects then it's fine with me to close this one. If you are interested in keeping it alive, let me know!

---

### Tutorial / notebook prose

This is the most reader-facing register. It shares the same directness but adds more scaffolding: orienting the reader at each section, explaining decisions, and flagging gotchas at the point of confusion rather than in a preamble.

**Orient before code.** A short sentence or two before each code block telling the reader what they're about to do and why. Don't just drop them into a code cell.

**Warn at the point of confusion.** Gotchas go right where they'll occur, not in a preamble.

**Quantify where it helps.** "The full surface_temperature array for the global forecast run is 1.63 GB" is more useful than "this is a large file."

**Bold `**Note:**` for critical warnings** - things that will cause silent failures or unexpectedly wasteful behavior if missed.

**Reuse patterns explicitly.** When a section follows the same access pattern as a previous one, say so rather than silently repeating it.

**FYI for secondary observations** - things worth knowing but not blocking.

**Examples:**

> The UK collections contain 2 km resolution forecasts for an area centered on the UK. The X and Y coordinates are projected so be aware when doing spatial intersections! These forecasts are updated hourly but the maximum forecast horizon varies depending on the hour at which the forecast was generated.

---

> We'll use `BlockStoreReader` rather than `EagerStoreReader` here because each file contains multiple height levels - loading the entire file into memory would fetch far more data than we actually need for most queries.

---

> **Note:** It is really important to specify `chunks` for this dataset. By default, `xarray.open_mfdataset` will load all of the height levels into just two chunks which means that you could inadvertently fetch data for ~20 height levels even when you are only selecting a single height level.

---

> You can follow the same access pattern for the UK Whole Atmosphere collection. There are not as many forecast time steps in this collection so there are going to be fewer STAC items for the initial query.

---

> FYI: This causes the `wet_bulb_potential_temperature` array in the full `uk_pressure_cube` to be sparsely filled along the full `pressure` dimension.

---

## Commit and PR title conventions

Uses conventional commit prefixes consistently: `feat:`, `fix:`, `chore:`, `docs:`, `deps:`, `ci:`, `refactor:`, `release:`. Breaking changes get `feat!:`. Everything is lowercase after the colon.

Titles are imperative and specific - they say exactly what changed, including relevant package names or version numbers when that's the meaningful part.

```text
feat: add stactools-item-generator and stac-item-loader constructs
fix: combine space-separated terms with adjacency operator in free-text search
fix: only ingest the last item/collection for a given id in a batch
feat!: upgrade to latest major/minor versions of core runtime libraries
chore: update changelog
```

---

## What to avoid

- "In this PR we aim to..." / "The purpose of this commit is to..."
- Passive voice when active is shorter and clearer
- Hedging with "might", "could potentially", "in some cases" when the behavior is known
- Padding a simple fix with structure it doesn't need
- Repeating context that's already visible in the thread or diff
- Inflating a fix into a feat, or a chore into a feat
