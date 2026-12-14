# Snack Court

A small, interactive snack vote built with vanilla HTML, CSS, and JavaScript.

**[Open Snack Court](https://pascalvanderheiden.github.io/snack-court-wayfinder/)** · [Deployment runs](https://github.com/pascalvanderheiden/snack-court-wayfinder/actions/workflows/pages.yml)

## Features

- Pick **Potato chips**, **Popcorn**, **Pretzels**, **Stroopwafels**, **Bitterballen**, **Kroketten**, **Magwinya**, **Phaphatha**, or **Fried mopane worms** from the dark-green scoreboard.
- See your choice and its total update immediately after a successful save.
- Choose tomorrow’s snack throughout today, with changes open until midnight in your browser’s local timezone.
- Keep today’s choice across reloads using `localStorage`.
- Change your snack with the same Pick controls; each successful save replaces your previous choice.
- Synchronize open tabs; Web Locks serialize changes so every tab converges on one saved choice.
- Recover from storage failures with retry, or explicitly reset unreadable data.
- Use keyboard-accessible controls and a responsive layout.

**These are browser-local totals, not a shared leaderboard.** Each retained storage area saves one choice, not a history or a global tally. At local midnight, the previous target date closes and the board opens for the following day’s snack. The previous record stays in storage until a successful choice replaces it, but an expired choice no longer appears as tomorrow’s selection. Clearing storage or using another profile, browser, device, or origin separates or resets it. There are no accounts, admin tools, backend, or server synchronization.

Voting requires available browser storage and Web Locks in a secure context (HTTPS or localhost). The app disables voting and explains the issue rather than claiming an unsaved vote succeeded.

Older undated three-, six-, and nine-snack records remain valid. Missing totals appear as zero without rewriting stored data. An undated choice appears in the active selection window until its first successful replacement saves the full current lineup with `selectionDay` and `snackDate` calendar dates. Dated records must identify consecutive calendar dates; invalid or inconsistent data requires the existing explicit reset flow.

The app uses local calendar dates and the next local midnight, not UTC date slicing or a fixed 24-hour duration. An open page refreshes its window at midnight and on resume or focus. A choice queued behind another tab’s lock cannot cross into another selection day: the app asks you to choose again for the displayed target date.

The lineup in `app.js` is configured as release-ordered groups. Add new snacks as another group to retain support for each earlier complete lineup, and keep their stable identifiers and labels aligned with the rows in `index.html`. Storage and lock keys must remain unchanged.

## Run locally

With Node.js installed:

```sh
node server.js
```

Open <http://127.0.0.1:4173>. Use HTTP(S), not a `file:` URL. The server serves static files only; it does not collect votes.

## Test

Install Microsoft Edge, then run:

```sh
npm ci
npm test
```

Playwright uses the installed **Microsoft Edge** browser by default. To use another Chromium executable, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to its absolute path. In a sandbox with a global HTTP proxy, set `NO_PROXY=127.0.0.1,localhost` and `NODE_USE_ENV_PROXY=0` for the local test server. Tests exercise voting, reloads, concurrent tabs, storage failures, recovery, keyboard interaction, and deployment beneath a project URL. Tests start and stop their own local server; stop any manually running server on port 4173 first.

## GitHub Pages deployment

The [deployment workflow](.github/workflows/pages.yml) publishes on every push to `main`, including merged pull requests. It also supports **Actions > Deploy Snack Court to GitHub Pages > Run workflow** on `main`.

The workflow uses standard GitHub Actions, not an AI agent: deployment is deterministic and needs no inference credentials. It copies only the four runtime assets into the Pages artifact, then deploys with the `github-pages` environment and scoped Pages/OIDC permissions. Repository sources, tests, and agent skills are not included in the site artifact. Asset URLs are relative so the app works under `/snack-court-wayfinder/`. Bump an asset's `?v=` in `index.html` when changing it so the new page does not load an older cached copy.

The repository is public, Pages uses **GitHub Actions** as its publishing source, and the repository's About website links to the live app. No build step, application server, or custom deployment secrets are required.

## How Wayfinder shaped the app

We planned before implementing. The [Wayfinder map](https://github.com/pascalvanderheiden/snack-court-wayfinder/issues/1) defined the destination and boundaries, then tracked exactly three child decisions:

1. [Agree on the three fixed snacks](https://github.com/pascalvanderheiden/snack-court-wayfinder/issues/4): Potato chips, Popcorn, and Pretzels.
2. [Research storage across reloads and tabs](https://github.com/pascalvanderheiden/snack-court-wayfinder/issues/3): establish persistence limits, local-only results, and cross-tab races.
3. [Prototype the voting flow](https://github.com/pascalvanderheiden/snack-court-wayfinder/issues/2): try three interactive designs and decide the experience.

The prototype decision depended on the snack and storage decisions. Three alternatives were compared: **A - Snack stand**, **B - Scoreboard**, and **C - Paper ballot**. After reopening the decision to correct the interactive preview, **B - Scoreboard was selected**, superseding the earlier A selection. [Screenshots of all three and the final choice](https://github.com/pascalvanderheiden/snack-court-wayfinder/issues/2#issuecomment-7187366165) are preserved on the decision issue. Throwaway prototypes and research remain on separate reference branches, not in the production site.

The completed map fed an [implementation spec](https://github.com/pascalvanderheiden/snack-court-wayfinder/issues/5), then three vertical-slice tickets: [safe voting](https://github.com/pascalvanderheiden/snack-court-wayfinder/issues/6) first, followed by [tab synchronization](https://github.com/pascalvanderheiden/snack-court-wayfinder/issues/7) and [storage recovery](https://github.com/pascalvanderheiden/snack-court-wayfinder/issues/8) in parallel. Implementation used browser-level test-driven development in Edge, then standards/spec reviews and integration fixes.
