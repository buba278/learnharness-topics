# Topics (`topic-queue`)

A lightweight, Google Keep-style queue of future learning topics and prompts for [LearnHarness](https://github.com/amosblomqvist/learnharness).

When you're deep in a lesson and notice a tangent you want to explore later (*"where do imaginary numbers come from?"*, *"Fourier series from first principles"*), park it here instead of derailing your current session.

<p align="center">
  <img src="docs/images/topics-board.png" alt="Topics board showing the quick-add composer, Brain dump button, status tabs, tag filter chips, and topic cards" width="760">
</p>

## Features

- **Keep-style cards**: Uniform height-constrained card grid with quick-capture dialog, clickable `#tag` filter chips, tag autocomplete, search, and `To learn` / `In progress` / `All` tabs. Click any card to view or edit the full prompt (and jump back to its originating session if captured mid-lesson).
- **Minimal icon footer**: Clickable `#tag` and a tiny robot icon (for AI-generated cards) on the left, with **Copy**, **In progress**, and **Delete** icons grouped on the right. Deleting, merging, or applying a Brain dump shows a floating **Undo** toast so accidental changes are painless.
- **Voice Brain dump (board + in-session)**: Click **Brain dump** on the board, click the mic button in the top bar of any teaching or practice session, or bind a custom shortcut in **Settings → Shortcuts**. Dictate a ramble using LearnHarness's native dictation (with a live centered, low-pass smoothed waveform meter) and let AI extract new cards or propose clean updates to existing ones. Review original prompts, edit titles/tags/prompts inline, and uncheck anything you don't want before clicking **Apply**.

<p align="center">
  <img src="docs/images/brain-dump-recording.png" alt="Brain dump dialog recording with the centered live audio waveform" width="440" />
  &nbsp;&nbsp;
  <img src="docs/images/brain-dump-preview.png" alt="Brain dump extracted topics checklist preview with checkboxes and Add button" width="380" />
</p>

- **Per-tag Merge with automatic follow-up pass**: Click **Merge** to scan each tag group for overlapping or adjacent topics that fit into a single focused lesson. Results are cached per tag, so adding a card to `#ee` only re-scans `#ee`. Expand original source prompts, edit merged cards inline, and apply. After merging, Topics automatically re-checks updated tags for any follow-up merges (and returns cleanly to your board when no further overlaps remain).
- **Knowledge-graph awareness**: Brain dump optionally shares a compact, bounded summary (~1,600 chars) of your already-learned LearnHarness graph concepts so generated prompts build on what you know. Toggleable in **Settings → Topics**.
- **Custom tutor tool (`save_topic`) + transcript card**: Lets your tutor drop tangents directly onto your board when you ask to park something for later, rendered as a compact native card in the session transcript with a quick **Open Topics** link. Toggleable in **Settings → Topics**.
- **Configurable AI model**: Follows LearnHarness's **Cheap** model slot by default, with an optional model and thinking-level override in **Settings → Topics**.
- **Zero-build, local-first**: Plain JavaScript/CSS with no runtime dependencies. Data is stored in `plugins/topic-queue/data/topics.json` (automatically backed up if you use a Git sync plugin).

## Requirements

- LearnHarness `0.9.0` or newer (desktop app, Plugin API v1).
- For **Brain dump** and **Merge**: a configured **Cheap** model in LearnHarness Settings (or a custom model selected in **Settings → Topics**). Uses LearnHarness's plugin worker runtime (`ctx.workers`), so it works with standard providers as well as Antigravity (ACP).
- For **Brain dump** dictation: LearnHarness dictation configured (or type/use OS dictation like `Win+H`).

## Install

1. Download `topic-queue-0.3.0.zip` from the [Releases](https://github.com/buba278/learnharness-topics/releases) page.
2. Find your plugins folder in **Settings → Community plugins**.
3. Extract the ZIP into `<plugins folder>/topic-queue/dist/` so that `<plugins folder>/topic-queue/dist/manifest.json` exists.
4. Click **Refresh plugins** in **Settings → Community plugins**, then enable **Topics**.

## Development & Tests

Run the zero-dependency test suite with Node:

```bash
node --test tests/backend.test.cjs
```

## Privacy & Data

- Topics are saved locally in `<learning data>/plugins/topic-queue/data/topics.json`.
- **Brain dump** and **Merge** only run when you explicitly trigger them, using your configured Cheap slot (or chosen model override).
- The waveform meter opens a temporary read-only `getUserMedia` audio stream solely while recording is active and releases it immediately when recording stops or the dialog closes.

## License

[MIT](LICENSE)
