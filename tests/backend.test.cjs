"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");
const backendPath = path.join(repoRoot, "dist", "backend.cjs");
const mainPath = path.join(repoRoot, "dist", "main.js");
const cssPath = path.join(repoRoot, "dist", "styles.css");
const backend = require(backendPath);

function createHarness(options = {}) {
	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "topic-queue-test-"));
	if (options.initialJson) {
		fs.writeFileSync(
			path.join(tmpDir, "topics.json"),
			JSON.stringify(options.initialJson, null, 2),
			"utf8",
		);
	}

	const handlers = new Map();
	const workers = new Map();
	const emitted = [];
	const activeInstructions = new Set();
	const registeredTools = [];
	const cleanups = [];
	const workerStarts = [];
	const cancelledTasks = [];
	let taskSeq = 0;
	let workerResponder = options.workerResponder || (async () => ({ status: "succeeded", result: {} }));
	const pendingWaits = new Map();

	const ac = new AbortController();
	const ctx = {
		dataDirectory: tmpDir,
		signal: ac.signal,
		cleanup(fn) {
			cleanups.push(fn);
		},
		handle(name, fn) {
			handlers.set(name, fn);
			return () => handlers.delete(name);
		},
		events: {
			emit(topic, data) {
				emitted.push({ topic, data });
			},
		},
		registerInstructions(contrib) {
			activeInstructions.add(contrib);
			return () => activeInstructions.delete(contrib);
		},
		registerTools(contrib) {
			registeredTools.push(contrib);
			return () => {};
		},
		learning: options.learning || {
			listSessions() {
				return [{ id: "sess_1", title: "Wireless Power Transfer" }];
			},
			getSession(id) {
				return id === "sess_1" ? { id: "sess_1", title: "Wireless Power Transfer" } : null;
			},
			graph() {
				return { propositions: [], clusters: [] };
			},
		},
		inference: {
			async catalog() {
				return (
					options.catalog || {
						slots: {
							cheap: { model: { provider: "test", id: "cheap-1" }, thinkingLevel: "low" },
						},
					}
				);
			},
		},
		workers: {
			register(def) {
				workers.set(def.id, def);
				return () => workers.delete(def.id);
			},
			start(defId, opts) {
				const id = `task_${++taskSeq}`;
				const entry = { id, defId, opts };
				workerStarts.push(entry);
				return entry;
			},
			async wait(taskId) {
				const entry = workerStarts.find((w) => w.id === taskId);
				if (options.holdWorker) {
					return await new Promise((resolve) => pendingWaits.set(taskId, resolve));
				}
				return await workerResponder(entry);
			},
			cancel(taskId) {
				cancelledTasks.push(taskId);
				const resolve = pendingWaits.get(taskId);
				if (resolve) {
					pendingWaits.delete(taskId);
					resolve({ id: taskId, status: "cancelled", error: { code: "cancelled", message: "Cancelled" } });
				}
			},
		},
	};

	backend.activate(ctx);

	return {
		tmpDir,
		handlers,
		workers,
		emitted,
		activeInstructions,
		registeredTools,
		cleanups,
		workerStarts,
		cancelledTasks,
		setWorkerResponder(fn) {
			workerResponder = fn;
		},
		dispose() {
			for (const fn of cleanups) fn();
			fs.rmSync(tmpDir, { recursive: true, force: true });
		},
	};
}

describe("topic-queue backend", () => {
	it("normalizes tags, supports CRUD, and restores deleted topics", () => {
		const h = createHarness();
		try {
			const created = h.handlers.get("create")({
				title: "Fourier Series",
				body: "From first principles",
				tag: "#Math",
			});
			assert.equal(created.topic.tag, "math");
			assert.equal(created.topic.status, "open");

			const updated = h.handlers.get("update")({
				id: created.topic.id,
				tag: "DSP",
			});
			assert.equal(updated.topic.tag, "dsp");

			const inProg = h.handlers.get("setStatus")({
				id: created.topic.id,
				status: "in_progress",
			});
			assert.equal(inProg.topic.status, "in_progress");
			assert.ok(inProg.topic.startedAt);

			const del = h.handlers.get("delete")({ id: created.topic.id });
			assert.equal(del.state.topics.length, 0);

			const restored = h.handlers.get("restore")({ topic: del.deleted });
			assert.equal(restored.state.topics.length, 1);
			assert.equal(restored.state.topics[0].id, created.topic.id);
		} finally {
			h.dispose();
		}
	});

	it("toggles tutor instructions and save_topic tool together", async () => {
		const h = createHarness();
		try {
			assert.equal(h.activeInstructions.size, 1);
			assert.equal(h.registeredTools[0].create({ chatId: "sess_1" }).length, 1);

			h.handlers.get("updateSettings")({ allowTutorSuggestions: false });
			assert.equal(h.activeInstructions.size, 0);
			assert.equal(h.registeredTools[0].create({ chatId: "sess_1" }).length, 0);

			h.handlers.get("updateSettings")({ allowTutorSuggestions: true });
			assert.equal(h.activeInstructions.size, 1);

			const saveTool = h.registeredTools[0]
				.create({ chatId: "sess_1" })
				.find((t) => t.name === "save_topic");
			const res = await saveTool.execute(
				"tc_1",
				{ title: "Skin Effect", body: "AC current crowding", tag: "EE" },
				new AbortController().signal,
			);
			assert.equal(res.details.saved, true);
			assert.equal(res.details.tag, "ee");
			assert.equal(res.details.body, "AC current crowding");
		} finally {
			h.dispose();
		}
	});

	it("validates extract-topics worker results against invalid or duplicate targetIds", () => {
		const h = createHarness();
		try {
			const worker = h.workers.get("extract-topics");
			assert.throws(
				() =>
					worker.validateResult(
						{
							items: [{ action: "update", targetId: "missing", title: "X", body: "", tag: "", reason: "" }],
						},
						{ input: { existingIds: ["t1"] } },
					),
				/valid existing topic id/,
			);
			assert.throws(
				() =>
					worker.validateResult(
						{
							items: [
								{ action: "update", targetId: "t1", title: "A", body: "", tag: "", reason: "" },
								{ action: "update", targetId: "t1", title: "B", body: "", tag: "", reason: "" },
							],
						},
						{ input: { existingIds: ["t1"] } },
					),
				/updated more than once/,
			);
		} finally {
			h.dispose();
		}
	});

	it("caches merges per tag, skips untouched tags, supports follow-up merges, and undoes batches", async () => {
		const h = createHarness({
			initialJson: {
				version: 1,
				topics: [],
				mergeCache: { topicsHash: "legacy", merges: [], model: "old/m", createdAt: 1 },
				settings: { allowTutorSuggestions: true },
			},
		});
		try {
			const m1 = h.handlers.get("create")({ title: "Fourier Series", body: "Sines", tag: "math" }).topic;
			const m2 = h.handlers.get("create")({ title: "Fourier Forms", body: "Transforms", tag: "math" }).topic;
			const e1 = h.handlers.get("create")({ title: "Qi Coupling", body: "Coils", tag: "ee" }).topic;
			const e2 = h.handlers.get("create")({ title: "Freq Splitting", body: "Peaks", tag: "ee" }).topic;
			const e3 = h.handlers.get("create")({ title: "ZVS Tracking", body: "Efficiency", tag: "ee" }).topic;
			h.handlers.get("create")({ title: "ECC Auth", body: "Single cs card", tag: "cs" });

			h.setWorkerResponder(async (started) => {
				const tag = started.opts.input.tag;
				if (tag === "math") {
					return {
						id: started.id,
						status: "succeeded",
						result: {
							merges: [
								{
									sourceIds: [m1.id, m2.id],
									reason: "Same core topic",
									title: "Fourier Foundations",
									body: "Combined Fourier",
									tag: "math",
								},
							],
						},
					};
				}
				if (tag === "ee") {
					const liveEe = h.handlers.get("list")().topics.filter((t) => t.tag === "ee");
					if (liveEe.length === 3) {
						return {
							id: started.id,
							status: "succeeded",
							result: {
								merges: [
									{
										sourceIds: [e1.id, e2.id],
										reason: "Coupling causes splitting",
										title: "Coupling and Splitting",
										body: "Combined coupling",
										tag: "ee",
									},
								],
							},
						};
					}
					// Follow-up pass after first merge: merged card + e3
					const mergedCard = liveEe.find((t) => t.id !== e3.id);
					return {
						id: started.id,
						status: "succeeded",
						result: {
							merges: [
								{
									sourceIds: [mergedCard.id, e3.id],
									reason: "Follow-up overlap",
									title: "WPT Coupling & ZVS",
									body: "All three combined",
									tag: "ee",
								},
							],
						},
					};
				}
				throw new Error(`Unexpected tag ${tag}`);
			});

			const emittedBefore = h.emitted.length;
			const scan1 = await h.handlers.get("suggestMerges")({ force: false, tagScope: "__all__" });
			assert.equal(h.workerStarts.length, 2);
			assert.equal(scan1.scannedCount, 2);
			assert.equal(scan1.cachedCount, 0);
			assert.equal(h.emitted.length, emittedBefore);

			// Second scan hits cache completely
			h.workerStarts.length = 0;
			const scan2 = await h.handlers.get("suggestMerges")({ force: false, tagScope: "__all__" });
			assert.equal(h.workerStarts.length, 0);
			assert.equal(scan2.cached, true);

			// Apply only the #ee merge -> follow-up scan re-scans #ee only and reuses cached #math
			const eeMerge = scan1.merges.find((m) => m.tag === "ee");
			const applied = h.handlers.get("applyMerges")({ merges: [eeMerge] });
			assert.equal(applied.applied, 1);

			h.workerStarts.length = 0;
			const followUp = await h.handlers.get("suggestMerges")({ force: false, tagScope: "__all__" });
			assert.equal(h.workerStarts.length, 1);
			assert.equal(h.workerStarts[0].opts.input.tag, "ee");
			assert.equal(followUp.cachedCount, 1);
			assert.equal(followUp.scannedCount, 1);
			assert.ok(followUp.merges.some((m) => m.title === "WPT Coupling & ZVS"));

			// Undo restores original #ee cards
			const undone = h.handlers.get("undoBatch")(applied.undo);
			assert.ok(undone.state.topics.some((t) => t.id === e1.id));
			assert.ok(undone.state.topics.some((t) => t.id === e2.id));
		} finally {
			h.dispose();
		}
	});

	it("injects compact bounded knowledge graph context and honors model overrides", async () => {
		const propositions = [];
		for (let i = 0; i < 140; i++) {
			propositions.push({
				id: `n_${i}`,
				name: `Concept ${String(i).padStart(3, "0")}`,
				statement: "Detail",
				aliases: [],
				createdAt: `2026-12-01T00:${String(i % 60).padStart(2, "0")}:00Z`,
				provenance: [],
			});
		}
		const h = createHarness({
			learning: {
				listSessions() {
					return [{ id: "sess_1", title: "Resonant Circuits" }];
				},
				graph() {
					return {
						propositions,
						clusters: [{ id: "c1", label: "AC Theory", members: ["n_1"] }],
					};
				},
			},
			workerResponder: async (started) => ({
				id: started.id,
				status: "succeeded",
				result: {
					items: [{ action: "new", targetId: "", title: "Q Factor", body: "Selectivity", tag: "ee", reason: "" }],
				},
			}),
		});
		try {
			await h.handlers.get("extractFromTranscript")({ text: "q factor in rlc" });
			assert.match(h.workerStarts[0].opts.prompt, /Areas already explored: AC Theory/);

			h.handlers.get("updateSettings")({
				useGraphContext: false,
				modelOverride: { provider: "custom", id: "model-x" },
				thinkingOverride: "medium",
			});
			h.workerStarts.length = 0;
			await h.handlers.get("extractFromTranscript")({ text: "q factor in rlc" });
			assert.equal(h.workerStarts[0].opts.prompt.includes("Areas already explored"), false);
			assert.deepEqual(h.workerStarts[0].opts.model, {
				provider: "custom",
				id: "model-x",
				thinkingLevel: "medium",
			});

			const info = h.handlers.get("sessionInfo")({ id: "sess_1" });
			assert.deepEqual(info, { id: "sess_1", exists: true, title: "Resonant Circuits" });
		} finally {
			h.dispose();
		}
	});

	it("cancels in-flight workers cleanly", async () => {
		const h = createHarness({ holdWorker: true });
		try {
			h.handlers.get("create")({ title: "A", body: "1", tag: "ee" });
			h.handlers.get("create")({ title: "B", body: "2", tag: "ee" });
			const pending = h.handlers.get("suggestMerges")({ force: true, tagScope: "ee" });
			await new Promise((r) => setTimeout(r, 10));
			const res = h.handlers.get("cancelWorker")({ kind: "merge" });
			assert.equal(res.cancelled, true);
			await assert.rejects(pending, /Cancelled|cancelled/);
			assert.equal(h.cancelledTasks.length, 1);
		} finally {
			h.dispose();
		}
	});

	it("keeps CSS classes aligned with main.js without hardcoded dark-only colors", () => {
		const mainSrc = fs.readFileSync(mainPath, "utf8");
		const cssSrc = fs.readFileSync(cssPath, "utf8");
		const cssClasses = new Set([...cssSrc.matchAll(/\.(tq-[a-z0-9-]+)/g)].map((m) => m[1]));
		const unusedCss = [...cssClasses].filter((cls) => !mainSrc.includes(cls));
		assert.deepEqual(unusedCss, []);
		assert.equal(cssSrc.includes("rgba(255, 255, 255"), false);
		assert.equal(cssSrc.includes("#f87171"), false);
	});
});
