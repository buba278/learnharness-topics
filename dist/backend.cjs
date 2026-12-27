"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const SCHEMA_VERSION = 1;
const DATA_FILE = "topics.json";
const LARGE_CONTEXT_WARN_THRESHOLD = 40;
const LARGE_MERGE_BUCKET_WARN_THRESHOLD = 35;
const GRAPH_CONTEXT_MAX_CHARS = 1600;
const GRAPH_CONTEXT_MAX_NODES = 100;

function defaultState() {
	return {
		version: SCHEMA_VERSION,
		topics: [],
		mergeCache: { byTag: {} },
		settings: {
			allowTutorSuggestions: true,
			useGraphContext: true,
			modelOverride: null,
			thinkingOverride: null,
		},
	};
}

function normalizeModelOverride(value) {
	if (!value || typeof value !== "object") return null;
	const provider = typeof value.provider === "string" ? value.provider.trim() : "";
	const id = typeof value.id === "string" ? value.id.trim() : "";
	if (!provider || !id) return null;
	return { provider, id };
}

function normalizeThinkingOverride(value) {
	if (typeof value !== "string") return null;
	const trimmed = value.trim();
	return trimmed ? trimmed : null;
}

function cleanString(value, maxLen) {
	if (typeof value !== "string") return "";
	return value.trim().slice(0, maxLen);
}

function cleanTag(value) {
	if (typeof value !== "string") return "";
	return value.trim().replace(/^#+/, "").toLowerCase().slice(0, 40);
}

function makeId() {
	return `topic_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
}

const VALID_STATUSES = new Set(["open", "in_progress", "done"]);

function normalizeStatus(value) {
	if (value === "started") return "in_progress";
	return VALID_STATUSES.has(value) ? value : "open";
}

function loadState(filePath) {
	try {
		const raw = fs.readFileSync(filePath, "utf8");
		const parsed = JSON.parse(raw);
		if (!parsed || typeof parsed !== "object") return defaultState();
		if (typeof parsed.version === "number" && parsed.version > SCHEMA_VERSION) {
			throw new Error(`Unsupported topics.json schema version ${parsed.version}`);
		}
		const topics = Array.isArray(parsed.topics)
			? parsed.topics
					.filter((t) => t && typeof t === "object" && typeof t.id === "string")
					.map((t) => ({
						...t,
						tag: cleanTag(t.tag),
						status: normalizeStatus(t.status),
					}))
			: [];
		const allowTutorSuggestions =
			parsed.settings && typeof parsed.settings.allowTutorSuggestions === "boolean"
				? parsed.settings.allowTutorSuggestions
				: true;
		const useGraphContext =
			parsed.settings && typeof parsed.settings.useGraphContext === "boolean"
				? parsed.settings.useGraphContext
				: true;
		const modelOverride = parsed.settings
			? normalizeModelOverride(parsed.settings.modelOverride)
			: null;
		const thinkingOverride = parsed.settings
			? normalizeThinkingOverride(parsed.settings.thinkingOverride)
			: null;
		const mergeCache = normalizeMergeCache(parsed.mergeCache);
		return {
			version: SCHEMA_VERSION,
			topics,
			mergeCache,
			settings: {
				allowTutorSuggestions,
				useGraphContext,
				modelOverride,
				thinkingOverride,
			},
		};
	} catch (error) {
		if (error && error.code === "ENOENT") return defaultState();
		throw error;
	}
}

function normalizeMergeCache(raw) {
	const byTag = {};
	if (raw && typeof raw === "object" && raw.byTag && typeof raw.byTag === "object") {
		for (const [tagKey, entry] of Object.entries(raw.byTag)) {
			if (
				entry &&
				typeof entry === "object" &&
				typeof entry.topicsHash === "string" &&
				Array.isArray(entry.merges)
			) {
				byTag[cleanTag(tagKey)] = {
					topicsHash: entry.topicsHash,
					merges: entry.merges,
					model: typeof entry.model === "string" ? entry.model : "",
					createdAt: typeof entry.createdAt === "number" ? entry.createdAt : 0,
				};
			}
		}
	}
	return { byTag };
}

function saveState(filePath, state) {
	fs.mkdirSync(path.dirname(filePath), { recursive: true });
	const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
	const serialized = `${JSON.stringify(state, null, 2)}\n`;
	try {
		fs.writeFileSync(tmpPath, serialized, "utf8");
		fs.renameSync(tmpPath, filePath);
	} catch (error) {
		try {
			fs.unlinkSync(tmpPath);
		} catch {
			// Ignore cleanup failure if temp file was never created or already moved.
		}
		throw error;
	}
}

function requireObject(input) {
	if (!input || typeof input !== "object" || Array.isArray(input)) {
		throw new Error("Expected an object input.");
	}
	return input;
}

exports.activate = (ctx) => {
	const filePath = path.join(ctx.dataDirectory, DATA_FILE);
	let state = loadState(filePath);
	const activeTasks = new Map();
	const activeAborts = new Map();

	function trackTask(kind, taskId) {
		const prev = activeTasks.get(kind);
		if (prev && prev !== taskId) {
			try {
				ctx.workers.cancel(prev);
			} catch {
				// Ignore if already terminal.
			}
		}
		activeTasks.set(kind, taskId);
	}

	function releaseTask(kind, taskId) {
		if (activeTasks.get(kind) === taskId) {
			activeTasks.delete(kind);
		}
	}

	function startOperation(kind) {
		const prevAbort = activeAborts.get(kind);
		if (prevAbort) prevAbort.abort();
		cancelTrackedTask(kind);
		const ac = new AbortController();
		activeAborts.set(kind, ac);
		return ac;
	}

	function finishOperation(kind, ac) {
		if (activeAborts.get(kind) === ac) {
			activeAborts.delete(kind);
		}
	}

	function cancelTrackedTask(kind) {
		const ac = activeAborts.get(kind);
		if (ac) {
			activeAborts.delete(kind);
			ac.abort();
		}
		const taskId = activeTasks.get(kind);
		if (!taskId) return Boolean(ac);
		activeTasks.delete(kind);
		try {
			ctx.workers.cancel(taskId);
			return true;
		} catch {
			return Boolean(ac);
		}
	}

	function persistAndNotify() {
		saveState(filePath, state);
		ctx.events.emit("changed", { updatedAt: Date.now() });
	}

	function snapshot() {
		return {
			topics: [...state.topics].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)),
			settings: { ...state.settings },
		};
	}

	function addTopic({ title, body, tag, source = "user", sourceSessionId = null }) {
		const cleanTitle = cleanString(title, 160);
		const cleanBody = cleanString(body, 4000);
		const cleanTagValue = cleanTag(tag);
		if (!cleanTitle && !cleanBody) {
			throw new Error("Enter a title or a prompt for the topic.");
		}
		const now = Date.now();
		const topic = {
			id: makeId(),
			title: cleanTitle,
			body: cleanBody,
			tag: cleanTagValue,
			status: "open", // "open" | "in_progress" | "done"
			source: source === "tutor" ? "tutor" : "user",
			sourceSessionId: typeof sourceSessionId === "string" ? sourceSessionId : null,
			sessionId: null,
			createdAt: now,
			updatedAt: now,
			startedAt: null,
		};
		state.topics.unshift(topic);
		persistAndNotify();
		return topic;
	}

	function findTopic(id) {
		if (typeof id !== "string" || !id) throw new Error("Missing topic id.");
		const topic = state.topics.find((t) => t.id === id);
		if (!topic) throw new Error("Topic not found.");
		return topic;
	}

	ctx.handle("list", () => snapshot());

	ctx.handle("create", (input) => {
		const data = requireObject(input);
		const topic = addTopic({
			title: data.title,
			body: data.body,
			tag: data.tag,
			source: "user",
		});
		return { topic, state: snapshot() };
	});

	ctx.handle("cancelWorker", (input) => {
		const data = input && typeof input === "object" ? input : {};
		const kind = data.kind === "extract" || data.kind === "merge" ? data.kind : null;
		if (!kind) return { cancelled: false };
		return { cancelled: cancelTrackedTask(kind) };
	});

	function resolveExtractionModel(catalog) {
		if (state.settings.modelOverride) {
			const override = state.settings.modelOverride;
			return {
				spec: {
					provider: override.provider,
					id: override.id,
					...(state.settings.thinkingOverride
						? { thinkingLevel: state.settings.thinkingOverride }
						: {}),
				},
				label: `${override.provider}/${override.id}`,
			};
		}
		const slot = catalog && catalog.slots ? catalog.slots.cheap : null;
		if (!slot || !slot.model) {
			throw new Error(
				"Configure a Cheap model in LearnHarness Settings (or choose a custom model in Settings → Topics) before using Brain dump.",
			);
		}
		return {
			spec: {
				provider: slot.model.provider,
				id: slot.model.id,
				...(slot.thinkingLevel ? { thinkingLevel: slot.thinkingLevel } : {}),
			},
			label: `${slot.model.provider}/${slot.model.id}`,
		};
	}

	function buildCompactGraphSummary() {
		if (!state.settings.useGraphContext || !ctx.learning || typeof ctx.learning.graph !== "function") {
			return "";
		}
		try {
			const graph = ctx.learning.graph();
			if (!graph || typeof graph !== "object") return "";
			const propositions = Array.isArray(graph.propositions)
				? graph.propositions
				: Array.isArray(graph.nodes)
					? graph.nodes
					: [];
			const clusters = Array.isArray(graph.clusters) ? graph.clusters : [];

			const clusterLabels = [];
			const seenClusters = new Set();
			for (const c of clusters) {
				const label = c && typeof c.label === "string" ? c.label.trim() : "";
				if (!label) continue;
				const key = label.toLowerCase();
				if (seenClusters.has(key)) continue;
				seenClusters.add(key);
				clusterLabels.push(label);
				if (clusterLabels.length >= 20) break;
			}

			const sortedProps = [...propositions].sort((a, b) => {
				const ta = a && typeof a.createdAt === "string" ? a.createdAt : "";
				const tb = b && typeof b.createdAt === "string" ? b.createdAt : "";
				return tb.localeCompare(ta);
			});

			const names = [];
			const seenNames = new Set();
			let budget = GRAPH_CONTEXT_MAX_CHARS;
			const parts = [];

			if (clusterLabels.length > 0) {
				const line = `Areas already explored: ${clusterLabels.join(", ")}`;
				parts.push(line);
				budget -= line.length + 1;
			}

			let used = 0;
			for (const node of sortedProps) {
				const name = node && typeof node.name === "string" ? node.name.trim() : "";
				if (!name) continue;
				const key = name.toLowerCase();
				if (seenNames.has(key)) continue;
				const nextLen = (names.length > 0 ? 2 : 0) + name.length;
				if (used + nextLen > Math.max(200, budget - 40)) break;
				seenNames.add(key);
				names.push(name);
				used += nextLen;
				if (names.length >= GRAPH_CONTEXT_MAX_NODES) break;
			}

			if (names.length > 0) {
				const suffix =
					propositions.length > names.length
						? ` (showing ${names.length} most recent of ${propositions.length})`
						: "";
				parts.push(`Known concepts${suffix}: ${names.join(", ")}`);
			}

			return parts.join("\n").slice(0, GRAPH_CONTEXT_MAX_CHARS);
		} catch {
			return "";
		}
	}

	ctx.handle("getCatalog", async () => {
		return await ctx.inference.catalog();
	});

	ctx.handle("sessionInfo", (input) => {
		const data = requireObject(input);
		const id = typeof data.id === "string" ? data.id.trim() : "";
		if (!id || !ctx.learning) return { id, exists: false, title: "" };
		try {
			if (typeof ctx.learning.listSessions === "function") {
				const found = ctx.learning.listSessions().find((s) => s && s.id === id);
				if (found) {
					return {
						id,
						exists: true,
						title: typeof found.title === "string" && found.title.trim() ? found.title.trim() : "Untitled session",
					};
				}
			}
			if (typeof ctx.learning.getSession === "function") {
				const rec = ctx.learning.getSession(id);
				if (rec) {
					return {
						id,
						exists: true,
						title: typeof rec.title === "string" && rec.title.trim() ? rec.title.trim() : "Untitled session",
					};
				}
			}
		} catch {
			// Fall through to not found.
		}
		return { id, exists: false, title: "" };
	});

	ctx.handle("extractionModelInfo", async () => {
		const catalog = await ctx.inference.catalog();
		const model = resolveExtractionModel(catalog);
		return { label: model.label };
	});

	function computeTopicsHash(candidates) {
		const key = [...candidates]
			.sort((a, b) => a.id.localeCompare(b.id))
			.map((t) => `${t.id}:${t.updatedAt || 0}:${t.title || ""}:${t.body || ""}:${t.tag || ""}`)
			.join("\n");
		return crypto.createHash("sha256").update(key).digest("hex");
	}

	ctx.workers.register({
		id: "extract-topics",
		instructions:
			"You extract distinct, well-scoped future learning topics from a learner's spoken ramble or brain dump. " +
			"You are also given the learner's existing saved topics. " +
			"If a spoken idea closely overlaps an existing topic and belongs inside that same single tutoring session, " +
			"return action: 'update' with targetId set to that existing topic's id, and rewrite title/body to cleanly fold the new angle in without losing what was already there. " +
			"Otherwise return action: 'new' with targetId: '' and a concise new card (2-6 word title, 1-2 sentence body prompt, short lowercase tag like 'math', 'physics', 'ee', 'dsp', 'cs', or ''). " +
			"Always include a brief reason (empty string for obvious new topics). " +
			"Finish by calling submit_result with { items: [...] }. Plain final text is not task completion.",
		resultSchema: {
			type: "object",
			properties: {
				items: {
					type: "array",
					minItems: 1,
					maxItems: 20,
					items: {
						type: "object",
						properties: {
							action: { type: "string", enum: ["new", "update"] },
							targetId: { type: "string", maxLength: 120 },
							title: { type: "string", minLength: 1, maxLength: 120 },
							body: { type: "string", maxLength: 1000 },
							tag: { type: "string", maxLength: 40 },
							reason: { type: "string", maxLength: 180 },
						},
						required: ["action", "targetId", "title", "body", "tag", "reason"],
						additionalProperties: false,
					},
				},
			},
			required: ["items"],
			additionalProperties: false,
		},
		validateResult(result, workerCtx) {
			if (!result || !Array.isArray(result.items) || result.items.length === 0) {
				throw new Error("Return at least one item in result.items.");
			}
			const existingIds = new Set(
				workerCtx && workerCtx.input && Array.isArray(workerCtx.input.existingIds)
					? workerCtx.input.existingIds
					: [],
			);
			const updatedTargets = new Set();
			for (const t of result.items) {
				if (!t || typeof t.title !== "string" || !t.title.trim()) {
					throw new Error("Every item must have a non-empty title.");
				}
				if (t.action === "update") {
					const targetId = typeof t.targetId === "string" ? t.targetId.trim() : "";
					if (!targetId || !existingIds.has(targetId)) {
						throw new Error(
							`Update item "${t.title}" must reference a valid existing topic id in targetId, or use action: "new" with targetId: "".`,
						);
					}
					if (updatedTargets.has(targetId)) {
						throw new Error(
							`Topic id "${targetId}" is updated more than once. Combine all updates for the same existing topic into one item.`,
						);
					}
					updatedTargets.add(targetId);
				}
			}
		},
	});

	ctx.handle("extractFromTranscript", async (input) => {
		const data = requireObject(input);
		const transcript = cleanString(data.text, 12000);
		if (!transcript) {
			throw new Error("Dictate or type your thoughts first.");
		}
		const opAbort = startOperation("extract");
		const catalog = await ctx.inference.catalog();
		if (opAbort.signal.aborted || ctx.signal.aborted) {
			finishOperation("extract", opAbort);
			throw new Error("Extraction cancelled.");
		}
		const model = resolveExtractionModel(catalog);
		const existing = state.topics.filter((t) => normalizeStatus(t.status) !== "done");
		const existingById = new Map(existing.map((t) => [t.id, t]));
		const existingList = existing.length
			? existing
					.map(
						(t) =>
							`- id: ${t.id}\n  title: ${t.title || "(no title)"}\n  tag: ${t.tag || "(none)"}\n  body: ${t.body || "(no details)"}`,
					)
					.join("\n\n")
			: "(none yet)";
		const graphSummary = buildCompactGraphSummary();
		const graphSection = graphSummary
			? `Learner's knowledge graph background (use only to tailor prompt depth and build on what they already know, or briefly note in reason if a requested idea is already covered; never invent topics from this list):\n${graphSummary}\n\n`
			: "";
		const prompt =
			`${graphSection}` +
			`Existing saved topics:\n${existingList}\n\n` +
			`Brain dump:\n${transcript}\n\n` +
			"Extract new topics or propose updating an existing topic when the new idea closely fits inside it. " +
			"Never update the same targetId twice; fold multiple additions to the same topic into a single update item. " +
			"Call submit_result when done.";
		const task = ctx.workers.start("extract-topics", {
			requestId: `extract_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`,
			input: { text: transcript, existingIds: existing.map((t) => t.id) },
			prompt,
			model: model.spec,
			purpose: "user",
			maxTurns: 3,
			timeoutMs: 90000,
		});
		trackTask("extract", task.id);
		let outcome;
		try {
			outcome = await ctx.workers.wait(task.id, ctx.signal);
		} finally {
			releaseTask("extract", task.id);
			finishOperation("extract", opAbort);
		}
		if (outcome.status !== "succeeded") {
			const msg =
				outcome.error && outcome.error.message
					? outcome.error.message
					: `Extraction ${outcome.status}.`;
			throw new Error(msg);
		}
		const rawItems = outcome.result && Array.isArray(outcome.result.items) ? outcome.result.items : [];
		const seenTargets = new Set();
		const topics = [];
		for (const item of rawItems) {
			if (!item || typeof item !== "object") continue;
			const rawTargetId = typeof item.targetId === "string" ? item.targetId.trim() : "";
			const isUpdate =
				item.action === "update" &&
				rawTargetId &&
				existingById.has(rawTargetId) &&
				!seenTargets.has(rawTargetId);
			const target = isUpdate ? existingById.get(rawTargetId) : null;
			if (isUpdate) seenTargets.add(rawTargetId);
			const cleanedTitle = cleanString(item.title, 120);
			const cleanedBody = cleanString(item.body, 1000);
			if (!cleanedTitle && !cleanedBody) continue;
			topics.push({
				action: isUpdate ? "update" : "new",
				targetId: isUpdate ? target.id : null,
				targetTitle: target ? target.title || target.body.slice(0, 40) || "Untitled" : null,
				targetBody: target ? target.body || "" : "",
				targetTag: target ? target.tag || "" : "",
				title: cleanedTitle,
				body: cleanedBody,
				tag: cleanTag(item.tag),
				reason: cleanString(item.reason, 180),
			});
			if (topics.length >= 20) break;
		}
		if (topics.length === 0) {
			throw new Error("No clear topics found in that transcript. Try adding a bit more detail.");
		}
		const warning =
			existing.length >= LARGE_CONTEXT_WARN_THRESHOLD
				? `Your queue has ${existing.length} topics, which increases prompt size. Consider trimming or archiving older cards if extraction feels slow.`
				: "";
		return { topics, model: model.label, warning };
	});

	ctx.handle("applyBrainDump", (input) => {
		const data = requireObject(input);
		const items = Array.isArray(data.items) ? data.items : [];
		if (items.length === 0) throw new Error("No items selected.");
		const defaultSourceSessionId =
			typeof data.sourceSessionId === "string" && data.sourceSessionId.trim()
				? data.sourceSessionId.trim()
				: null;
		const now = Date.now();
		let created = 0;
		let updated = 0;
		const createdIds = [];
		const updatedSnapshots = [];
		const updatedIds = new Set();
		for (const item of items.slice(0, 30)) {
			if (!item || typeof item !== "object") continue;
			const cleanTitle = cleanString(item.title, 160);
			const cleanBody = cleanString(item.body, 4000);
			const cleanTagValue = cleanTag(item.tag);
			if (!cleanTitle && !cleanBody) continue;
			if (
				item.action === "update" &&
				typeof item.targetId === "string" &&
				!updatedIds.has(item.targetId)
			) {
				const existing = state.topics.find((t) => t.id === item.targetId);
				if (existing) {
					updatedSnapshots.push({ ...existing });
					existing.title = cleanTitle;
					existing.body = cleanBody;
					existing.tag = cleanTagValue;
					existing.updatedAt = now;
					updatedIds.add(existing.id);
					updated++;
					continue;
				}
			}
			const newTopic = {
				id: makeId(),
				title: cleanTitle,
				body: cleanBody,
				tag: cleanTagValue,
				status: "open",
				source: "tutor",
				sourceSessionId:
					typeof item.sourceSessionId === "string" && item.sourceSessionId.trim()
						? item.sourceSessionId.trim()
						: defaultSourceSessionId,
				sessionId: null,
				createdAt: now,
				updatedAt: now,
				startedAt: null,
			};
			state.topics.unshift(newTopic);
			createdIds.push(newTopic.id);
			created++;
		}
		if (created === 0 && updated === 0) throw new Error("No valid items to apply.");
		persistAndNotify();
		return {
			created,
			updated,
			undo: { removedTopics: [], createdIds, updatedSnapshots },
			state: snapshot(),
		};
	});

	ctx.workers.register({
		id: "suggest-merges",
		instructions:
			"You review a learner's saved topic cards and suggest merges only when two or more cards are strongly overlapping or adjacent enough to belong in a single focused tutoring session. " +
			"Do NOT force merges between unrelated topics. Returning an empty merges array is completely fine if the topics are distinct. " +
			"Never include the same topic id in more than one merge group. " +
			"When merging, rewrite the title (2-6 words) and body (1-3 clear sentences) so it captures the core meat of ALL merged cards without losing important angles. " +
			"Finish by calling submit_result with { merges: [{ sourceIds: string[], reason: string, title: string, body: string, tag: string }] }. " +
			"Plain final text is not task completion.",
		resultSchema: {
			type: "object",
			properties: {
				merges: {
					type: "array",
					maxItems: 12,
					items: {
						type: "object",
						properties: {
							sourceIds: {
								type: "array",
								minItems: 2,
								maxItems: 6,
								items: { type: "string", minLength: 1 },
							},
							reason: { type: "string", minLength: 1, maxLength: 180 },
							title: { type: "string", minLength: 1, maxLength: 120 },
							body: { type: "string", maxLength: 1000 },
							tag: { type: "string", maxLength: 40 },
						},
						required: ["sourceIds", "reason", "title", "body", "tag"],
						additionalProperties: false,
					},
				},
			},
			required: ["merges"],
			additionalProperties: false,
		},
		validateResult(result) {
			if (!result || !Array.isArray(result.merges)) {
				throw new Error("Return a merges array in result.merges.");
			}
			const seen = new Set();
			for (const m of result.merges) {
				if (!m || !Array.isArray(m.sourceIds) || m.sourceIds.length < 2) {
					throw new Error("Each merge must contain at least 2 distinct sourceIds.");
				}
				const unique = new Set(m.sourceIds);
				if (unique.size !== m.sourceIds.length) {
					throw new Error("Duplicate id inside a single merge group.");
				}
				for (const id of unique) {
					if (seen.has(id)) {
						throw new Error(`Topic id "${id}" appears in more than one merge group.`);
					}
					seen.add(id);
				}
			}
		},
	});

	function groupCandidatesByTag(candidates) {
		const buckets = new Map();
		for (const t of candidates) {
			const tagKey = cleanTag(t.tag);
			if (!buckets.has(tagKey)) buckets.set(tagKey, []);
			buckets.get(tagKey).push(t);
		}
		return buckets;
	}

	function hydrateMergeSources(merges, byId) {
		return merges
			.map((m) => {
				const sourceIds = Array.isArray(m.sourceIds) ? m.sourceIds : [];
				const sources = sourceIds
					.filter((id) => typeof id === "string" && byId.has(id))
					.map((id) => {
						const t = byId.get(id);
						return {
							id: t.id,
							title: t.title || t.body.slice(0, 40) || "Untitled",
							body: t.body || "",
							tag: t.tag || "",
						};
					});
				if (sources.length < 2) return null;
				return {
					sourceIds: sources.map((s) => s.id),
					sourceTitles: sources.map((s) => s.title),
					sources,
					sourceTag: typeof m.sourceTag === "string" ? m.sourceTag : sources[0].tag || "",
					reason: cleanString(m.reason, 180),
					title: cleanString(m.title, 120),
					body: cleanString(m.body, 1000),
					tag: cleanTag(m.tag),
				};
			})
			.filter(Boolean);
	}

	ctx.handle("suggestMerges", async (input) => {
		const data = input && typeof input === "object" ? input : {};
		const force = Boolean(data.force);
		const hasTagScope = typeof data.tagScope === "string" && data.tagScope !== "__all__";
		const scopedTag = hasTagScope ? cleanTag(data.tagScope) : null;

		const candidates = state.topics.filter((t) => normalizeStatus(t.status) !== "done");
		const allBuckets = groupCandidatesByTag(candidates);
		const eligibleEntries = [...allBuckets.entries()]
			.filter(([, list]) => list.length >= 2)
			.sort(([a], [b]) => {
				if (a === "" && b !== "") return 1;
				if (b === "" && a !== "") return -1;
				return a.localeCompare(b);
			});

		const targetEntries = hasTagScope
			? eligibleEntries.filter(([tagKey]) => tagKey === scopedTag)
			: eligibleEntries;

		if (targetEntries.length === 0) {
			throw new Error(
				hasTagScope
					? `Need at least 2 topics in ${scopedTag ? `#${scopedTag}` : "Untagged"} to look for merges.`
					: "Need at least 2 topics sharing a tag (or both untagged) to look for merges.",
			);
		}

		if (!state.mergeCache || !state.mergeCache.byTag) {
			state.mergeCache = { byTag: {} };
		}

		const byId = new Map(candidates.map((t) => [t.id, t]));
		const opAbort = startOperation("merge");
		const allMerges = [];
		const cachedTags = [];
		const scannedTags = [];
		const largeBuckets = [];
		let modelLabel = "";
		let resolvedModel = null;
		let cacheDirty = false;

		// Prune cached entries for tags that no longer have >= 2 topics.
		const eligibleKeySet = new Set(eligibleEntries.map(([k]) => k));
		for (const key of Object.keys(state.mergeCache.byTag)) {
			if (!eligibleKeySet.has(key)) {
				delete state.mergeCache.byTag[key];
				cacheDirty = true;
			}
		}

		try {
			for (const [tagKey, bucketTopics] of targetEntries) {
				if (opAbort.signal.aborted || ctx.signal.aborted) {
					throw new Error("Consolidation cancelled.");
				}
				const bucketHash = computeTopicsHash(bucketTopics);
				const cachedEntry = state.mergeCache.byTag[tagKey];
				if (!force && cachedEntry && cachedEntry.topicsHash === bucketHash) {
					const hydrated = hydrateMergeSources(cachedEntry.merges, byId);
					allMerges.push(...hydrated);
					cachedTags.push(tagKey);
					if (!modelLabel && cachedEntry.model) modelLabel = cachedEntry.model;
					continue;
				}

				if (bucketTopics.length >= LARGE_MERGE_BUCKET_WARN_THRESHOLD) {
					largeBuckets.push({ tag: tagKey, count: bucketTopics.length });
				}

				if (!resolvedModel) {
					const catalog = await ctx.inference.catalog();
					resolvedModel = resolveExtractionModel(catalog);
					modelLabel = resolvedModel.label;
				}

				const validById = new Map(bucketTopics.map((t) => [t.id, t]));
				const tagLabel = tagKey ? `#${tagKey}` : "untagged";
				const listing = bucketTopics
					.map(
						(t) =>
							`- id: ${t.id}\n  title: ${t.title || "(no title)"}\n  tag: ${t.tag || "(none)"}\n  body: ${t.body || "(no details)"}`,
					)
					.join("\n\n");
				const prompt =
					`Review these saved learning topics in the "${tagLabel}" group and suggest only genuinely overlapping or adjacent merges that fit cleanly in one focused session. ` +
					"If none should be merged, return { merges: [] }. Call submit_result when done.\n\n" +
					listing;
				const task = ctx.workers.start("suggest-merges", {
					requestId: `merge_${tagKey || "untagged"}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`,
					input: { tag: tagKey, count: bucketTopics.length },
					prompt,
					model: resolvedModel.spec,
					purpose: "user",
					maxTurns: 3,
					timeoutMs: 90000,
				});
				trackTask("merge", task.id);
				let outcome;
				try {
					outcome = await ctx.workers.wait(task.id, ctx.signal);
				} finally {
					releaseTask("merge", task.id);
				}
				if (opAbort.signal.aborted) {
					throw new Error("Consolidation cancelled.");
				}
				if (outcome.status !== "succeeded") {
					const msg =
						outcome.error && outcome.error.message
							? outcome.error.message
							: `Consolidation ${outcome.status}.`;
					throw new Error(msg);
				}
				const rawMerges =
					outcome.result && Array.isArray(outcome.result.merges) ? outcome.result.merges : [];
				const used = new Set();
				const bucketMerges = [];
				for (const m of rawMerges) {
					if (!m || !Array.isArray(m.sourceIds)) continue;
					const sources = [];
					for (const id of m.sourceIds) {
						if (typeof id !== "string" || used.has(id) || !validById.has(id)) continue;
						sources.push(validById.get(id));
					}
					if (sources.length < 2) continue;
					for (const s of sources) used.add(s.id);
					bucketMerges.push({
						sourceIds: sources.map((s) => s.id),
						sourceTitles: sources.map((s) => s.title || s.body.slice(0, 40) || "Untitled"),
						sources: sources.map((s) => ({
							id: s.id,
							title: s.title || s.body.slice(0, 40) || "Untitled",
							body: s.body || "",
							tag: s.tag || "",
						})),
						sourceTag: tagKey,
						reason: cleanString(m.reason, 180),
						title: cleanString(m.title, 120),
						body: cleanString(m.body, 1000),
						tag: cleanTag(m.tag) || tagKey,
					});
				}
				// Cache per tag immediately so partial progress is kept even if a later tag fails.
				const currentBucket = state.topics.filter(
					(t) => normalizeStatus(t.status) !== "done" && cleanTag(t.tag) === tagKey,
				);
				if (computeTopicsHash(currentBucket) === bucketHash) {
					state.mergeCache.byTag[tagKey] = {
						topicsHash: bucketHash,
						merges: bucketMerges,
						model: resolvedModel.label,
						createdAt: Date.now(),
					};
					saveState(filePath, state);
					cacheDirty = false;
				}
				scannedTags.push(tagKey);
				allMerges.push(...bucketMerges);
			}
		} finally {
			finishOperation("merge", opAbort);
			if (cacheDirty) {
				try {
					saveState(filePath, state);
				} catch {
					// Best-effort cache pruning persistence.
				}
			}
		}

		let warning = "";
		if (largeBuckets.length > 0) {
			const desc = largeBuckets
				.map((b) => `${b.tag ? `#${b.tag}` : "Untagged"} (${b.count})`)
				.join(", ");
			warning = `Large tag group processed: ${desc}. Consider splitting into smaller tags or trimming older cards if results miss overlaps.`;
		}

		return {
			merges: allMerges,
			model: modelLabel,
			cached: scannedTags.length === 0 && cachedTags.length > 0,
			cachedCount: cachedTags.length,
			scannedCount: scannedTags.length,
			warning,
		};
	});

	ctx.handle("applyMerges", (input) => {
		const data = requireObject(input);
		const merges = Array.isArray(data.merges) ? data.merges : [];
		if (merges.length === 0) throw new Error("No merges selected.");
		const now = Date.now();
		let applied = 0;
		const removedTopics = [];
		const createdIds = [];
		for (const m of merges) {
			if (!m || !Array.isArray(m.sourceIds) || m.sourceIds.length < 2) continue;
			const idSet = new Set(m.sourceIds.filter((id) => typeof id === "string"));
			const sources = state.topics.filter((t) => idSet.has(t.id));
			if (sources.length < 2) continue;
			const cleanTitle = cleanString(m.title, 160);
			const cleanBody = cleanString(m.body, 4000);
			const cleanTagValue = cleanTag(m.tag);
			if (!cleanTitle && !cleanBody) continue;
			const keepInProgress = sources.some((s) => normalizeStatus(s.status) === "in_progress");
			const removedIds = new Set(sources.map((s) => s.id));
			for (const s of sources) removedTopics.push({ ...s });
			state.topics = state.topics.filter((t) => !removedIds.has(t.id));
			const mergedTopic = {
				id: makeId(),
				title: cleanTitle,
				body: cleanBody,
				tag: cleanTagValue,
				status: keepInProgress ? "in_progress" : "open",
				source: "tutor",
				sourceSessionId: null,
				sessionId: null,
				createdAt: now,
				updatedAt: now,
				startedAt: keepInProgress ? now : null,
			};
			state.topics.unshift(mergedTopic);
			createdIds.push(mergedTopic.id);
			applied++;
		}
		if (applied === 0) throw new Error("Selected topics no longer exist.");
		persistAndNotify();
		return {
			applied,
			undo: { removedTopics, createdIds, updatedSnapshots: [] },
			state: snapshot(),
		};
	});

	ctx.handle("undoBatch", (input) => {
		const data = requireObject(input);
		const createdIds = new Set(
			Array.isArray(data.createdIds) ? data.createdIds.filter((id) => typeof id === "string") : [],
		);
		const removedTopics = Array.isArray(data.removedTopics) ? data.removedTopics : [];
		const updatedSnapshots = Array.isArray(data.updatedSnapshots) ? data.updatedSnapshots : [];

		let changed = false;
		if (createdIds.size > 0) {
			const before = state.topics.length;
			state.topics = state.topics.filter((t) => !createdIds.has(t.id));
			if (state.topics.length !== before) changed = true;
		}
		for (const snap of updatedSnapshots) {
			if (!snap || typeof snap !== "object" || typeof snap.id !== "string") continue;
			const restored = {
				...snap,
				tag: cleanTag(snap.tag),
				status: normalizeStatus(snap.status),
			};
			const idx = state.topics.findIndex((t) => t.id === snap.id);
			if (idx !== -1) {
				state.topics[idx] = restored;
			} else {
				state.topics.unshift(restored);
			}
			changed = true;
		}
		for (const removed of removedTopics) {
			if (!removed || typeof removed !== "object" || typeof removed.id !== "string") continue;
			if (!state.topics.some((t) => t.id === removed.id)) {
				state.topics.unshift({
					...removed,
					tag: cleanTag(removed.tag),
					status: normalizeStatus(removed.status),
				});
				changed = true;
			}
		}
		if (changed) persistAndNotify();
		return { state: snapshot() };
	});

	ctx.handle("update", (input) => {
		const data = requireObject(input);
		const topic = findTopic(data.id);
		const title = data.title !== undefined ? cleanString(data.title, 160) : topic.title;
		const body = data.body !== undefined ? cleanString(data.body, 4000) : topic.body;
		const tag = data.tag !== undefined ? cleanTag(data.tag) : topic.tag;
		if (!title && !body) {
			throw new Error("Topic must have a title or prompt.");
		}
		topic.title = title;
		topic.body = body;
		topic.tag = tag;
		topic.updatedAt = Date.now();
		persistAndNotify();
		return { topic, state: snapshot() };
	});

	ctx.handle("setStatus", (input) => {
		const data = requireObject(input);
		const topic = findTopic(data.id);
		const nextStatus = normalizeStatus(data.status);
		const now = Date.now();
		topic.status = nextStatus;
		topic.updatedAt = now;
		if (nextStatus === "done") {
			topic.completedAt = now;
		} else {
			topic.completedAt = null;
		}
		if (nextStatus === "in_progress" && !topic.startedAt) {
			topic.startedAt = now;
		}
		persistAndNotify();
		return { topic, state: snapshot() };
	});

	ctx.handle("delete", (input) => {
		const data = requireObject(input);
		const id = typeof data.id === "string" ? data.id : "";
		const idx = state.topics.findIndex((t) => t.id === id);
		if (idx === -1) throw new Error("Topic not found.");
		const [removed] = state.topics.splice(idx, 1);
		persistAndNotify();
		return { deleted: removed, state: snapshot() };
	});

	ctx.handle("restore", (input) => {
		const data = requireObject(input);
		const topic = data.topic;
		if (!topic || typeof topic !== "object" || typeof topic.id !== "string") {
			throw new Error("Invalid topic to restore.");
		}
		if (!state.topics.some((t) => t.id === topic.id)) {
			state.topics.unshift({
				...topic,
				tag: cleanTag(topic.tag),
				status: normalizeStatus(topic.status),
			});
			persistAndNotify();
		}
		return { state: snapshot() };
	});

	let unregisterInstructions = null;
	function syncTutorInstructions() {
		if (state.settings.allowTutorSuggestions) {
			if (!unregisterInstructions) {
				unregisterInstructions = ctx.registerInstructions({
					agents: ["prober", "teacher", "practice"],
					text:
						"The learner has a Topics queue plugin for saving future learning ideas and tangents. " +
						"Only when the learner asks to save/park a topic for later (or asks you to suggest tangential topics to explore later), " +
						"call save_topic with a short title, a clear prompt describing what to learn, and an optional short tag (e.g., math, physics, ee). " +
						"Do not interrupt the current lesson to suggest tangents unless requested or clearly helpful at a natural wrap-up.",
				});
			}
		} else if (unregisterInstructions) {
			unregisterInstructions();
			unregisterInstructions = null;
		}
	}

	ctx.handle("updateSettings", (input) => {
		const data = requireObject(input);
		if (typeof data.allowTutorSuggestions === "boolean") {
			state.settings.allowTutorSuggestions = data.allowTutorSuggestions;
			syncTutorInstructions();
		}
		if (typeof data.useGraphContext === "boolean") {
			state.settings.useGraphContext = data.useGraphContext;
		}
		if ("modelOverride" in data) {
			state.settings.modelOverride = normalizeModelOverride(data.modelOverride);
			if (!state.settings.modelOverride) {
				state.settings.thinkingOverride = null;
			}
		}
		if ("thinkingOverride" in data) {
			state.settings.thinkingOverride = state.settings.modelOverride
				? normalizeThinkingOverride(data.thinkingOverride)
				: null;
		}
		persistAndNotify();
		return { state: snapshot() };
	});

	// Optional tutor integration: lets the learner park tangents onto the Topics board.
	syncTutorInstructions();

	ctx.cleanup(() => {
		if (unregisterInstructions) {
			unregisterInstructions();
			unregisterInstructions = null;
		}
		cancelTrackedTask("extract");
		cancelTrackedTask("merge");
	});

	ctx.registerTools({
		agents: ["prober", "teacher", "practice"],
		create: (toolCtx) => {
			if (!state.settings.allowTutorSuggestions) return [];
			return [
				{
					name: "save_topic",
					label: "Save topic to queue",
					description:
						"Save a future topic or tangent idea to the learner's Topics queue board (like a sticky note prompt for a later session).",
					parameters: {
						type: "object",
						properties: {
							title: {
								type: "string",
								minLength: 1,
								maxLength: 120,
								description: "Short topic title, e.g. 'imaginary numbers' or 'Fourier series'.",
							},
							body: {
								type: "string",
								minLength: 1,
								maxLength: 1000,
								description:
									"Brief prompt of what to explore in a future session, e.g. 'where they come from and how they relate to electrical theory'.",
							},
							tag: {
								type: "string",
								maxLength: 40,
								description: "Optional single short category tag, e.g. 'math' or 'physics'.",
							},
						},
						required: ["title", "body"],
						additionalProperties: false,
					},
					execute: async (_toolCallId, input, signal) => {
						if (signal.aborted || ctx.signal.aborted) {
							throw new Error("save_topic cancelled");
						}
						if (!state.settings.allowTutorSuggestions) {
							return {
								content: [
									{
										type: "text",
										text: "Tutor topic suggestions are disabled in Settings → Topics.",
									},
								],
								details: { saved: false },
							};
						}
						const topic = addTopic({
							title: input.title,
							body: input.body,
							tag: input.tag || "",
							source: "tutor",
							sourceSessionId: toolCtx.chatId,
						});
						return {
							content: [
								{
									type: "text",
									text: `Saved to Topics: "${topic.title}"${topic.tag ? ` (#${topic.tag})` : ""}.`,
								},
							],
							details: {
								saved: true,
								id: topic.id,
								title: topic.title,
								body: topic.body,
								tag: topic.tag,
							},
						};
					},
				},
			];
		},
	});
};
