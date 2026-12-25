# Topics (`topic-queue`)

A lightweight, Google Keep-style queue of future learning topics and prompts for [LearnHarness](https://github.com/amosblomqvist/learnharness).

When you're deep in a lesson and notice a tangent you want to explore later (*"where do imaginary numbers come from?"*, *"Fourier series from first principles"*), park it here instead of derailing your current session.

<p align="center">
  <img src="docs/images/topics-board.png" alt="Topics board showing the quick-add composer, Brain dump button, status tabs, tag filter chips, and topic cards" width="760">
</p>

## Features

- **Keep-style cards**: Uniform height-constrained card grid with quick-capture composer, `#tag` filter chips, search, and `To learn` / `Started` / `All` tabs. Click any card to view or edit the full prompt.
- **One-click session queue**: Click **Start session** on a card to queue its prompt for your next **brand-new** Teach session (and copy it to clipboard as a backup). Once you send your first message and it's accepted, the card is automatically ticked off and linked back with an **Open session** button.
  - Existing lessons are never hijacked: the submission interceptor only attaches when a session has no prior user messages.

<p align="center">
  <img src="docs/images/queued-banner.png" alt="Topics board showing the Next session queued banner and highlighted card" width="700">
</p>

- **Voice Brain dump**: Click **Brain dump**, dictate a ramble using LearnHarness's native dictation (with a live centered, low-pass smoothed waveform meter), and extract **multiple** well-scoped topic cards using your configured **Cheap** model via a managed LearnHarness plugin worker (`ctx.workers`). Review and uncheck anything you don't want before clicking **Add**.

<p align="center">
  <img src="docs/images/brain-dump-recording.png" alt="Brain dump dialog recording with the centered live audio waveform" width="440" />
  &nbsp;&nbsp;
  <img src="docs/images/brain-dump-preview.png" alt="Brain dump extracted topics checklist preview with checkboxes and Add button" width="380" />
</p>

- **Optional tutor tool (`save_topic`)**: Lets your tutor drop tangents directly onto your board when you ask to park something for later. Toggleable in **Settings → Topics**.
- **Zero-build, local-first**: Plain JavaScript/CSS with no runtime dependencies. Data is stored in `plugins/topic-queue/data/topics.json` (automatically backed up if you use a Git sync plugin).

## Requirements

- LearnHarness `0.9.0` or newer (desktop app, Plugin API v1).
- For **Brain dump** extraction: a configured **Cheap** model in LearnHarness Settings. Uses LearnHarness's plugin worker runtime (`ctx.workers`), so it works with standard providers as well as Antigravity (ACP).
- For **Brain dump** dictation: LearnHarness dictation configured (or type/use OS dictation like `Win+H`).

## Install

1. Download `topic-queue-0.1.0.zip` from the [Releases](https://github.com/buba278/learnharness-topics/releases) page.
2. Find your plugins folder in **Settings → Community plugins**.
3. Extract the ZIP into `<plugins folder>/topic-queue/dist/` so that `<plugins folder>/topic-queue/dist/manifest.json` exists.
4. Click **Refresh plugins** in **Settings → Community plugins**, then enable **Topics**.

## Privacy & Data

- Topics are saved locally in `<learning data>/plugins/topic-queue/data/topics.json`.
- **Brain dump** only runs when you explicitly click **Extract**, using your configured Cheap model.
- The waveform meter opens a temporary read-only `getUserMedia` audio stream solely while recording is active and releases it immediately when recording stops or the dialog closes.

## License

[MIT](LICENSE)
