"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const SCHEMA_VERSION = 1;
const DATA_FILE = "topics.json";

function defaultState() {
	return {
		version: SCHEMA_VERSION,
		topics: [],
		armedId: null,
		settings: {
			allowTutorSuggestions: true,
		},
	};
}

function cleanString(value, maxLen) {
	if (typeof value !== "string") return "";
	return value.trim().slice(0, maxLen);
}

function cleanTag(value) {
	if (typeof value !== "string") return "";
	return value.trim().replace(/^#+/, "").slice(0, 40);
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
					.map((t) => ({ ...t, status: normalizeStatus(t.status) }))
			: [];
		const allowTutorSuggestions =
			parsed.settings && typeof parsed.settings.allowTutorSuggestions === "boolean"
				? parsed.settings.allowTutorSuggestions
				: true;
		return {
			version: SCHEMA_VERSION,
			topics,
			armedId: null,
			settings: { allowTutorSuggestions },
		};
	} catch (error) {
		if (error && error.code === "ENOENT") return defaultState();
		throw error;
	}
}

function saveState(filePath, state) {
	fs.mkdirSync(path.dirname(filePath), { recursive: true });
	const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
	const serialized = `${JSON.stringify(state, null, 2)}\n`;
	fs.writeFileSync(tmpPath, serialized, "utf8");
	fs.renameSync(tmpPath, filePath);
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

	function persistAndNotify() {
		saveState(filePath, state);
		ctx.events.emit("changed", { updatedAt: Date.now() });
	}

	function snapshot() {
		return {
			topics: [...state.topics].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)),
			armedId: state.armedId,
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
			status: "open", // "open" | "started"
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

	ctx.handle("createMany", (input) => {
		const data = requireObject(input);
		const items = Array.isArray(data.items) ? data.items : [];
		if (items.length === 0) throw new Error("No topics selected.");
		const created = [];
		const now = Date.now();
		for (const item of items.slice(0, 30)) {
			if (!item || typeof item !== "object") continue;
			const cleanTitle = cleanString(item.title, 160);
			const cleanBody = cleanString(item.body, 4000);
			const cleanTagValue = cleanTag(item.tag);
			if (!cleanTitle && !cleanBody) continue;
			const topic = {
				id: makeId(),
				title: cleanTitle,
				body: cleanBody,
				tag: cleanTagValue,
				status: "open",
				source: item.source === "tutor" ? "tutor" : "user",
				sourceSessionId: null,
				sessionId: null,
				createdAt: now,
				updatedAt: now,
				startedAt: null,
			};
			state.topics.unshift(topic);
			created.push(topic);
		}
		if (created.length === 0) throw new Error("No valid topics to add.");
		persistAndNotify();
		return { created, state: snapshot() };
	});

	function resolveExtractionModel(catalog) {
		const slot = catalog && catalog.slots ? catalog.slots.cheap : null;
		if (!slot || !slot.model) {
			throw new Error(
				"Configure a Cheap model in LearnHarness Settings before using Brain dump.",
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

	function extractAssistantText(message) {
		if (!message || !Array.isArray(message.content)) return "";
		return message.content
			.filter((part) => part && part.type === "text" && typeof part.text === "string")
			.map((part) => part.text)
			.join("\n")
			.trim();
	}

	function parseTopicsJson(rawText) {
		let text = String(rawText || "").trim();
		const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
		if (fenced && fenced[1]) text = fenced[1].trim();
		let parsed;
		try {
			parsed = JSON.parse(text);
		} catch {
			const start = text.indexOf("[");
			const end = text.lastIndexOf("]");
			if (start === -1 || end === -1 || end <= start) {
				throw new Error("The model did not return a valid JSON list of topics. Try again.");
			}
			parsed = JSON.parse(text.slice(start, end + 1));
		}
		const arr = Array.isArray(parsed)
			? parsed
			: parsed && Array.isArray(parsed.topics)
				? parsed.topics
				: null;
		if (!arr) {
			throw new Error("The model did not return a list of topics.");
		}
		return arr
			.filter((item) => item && typeof item === "object")
			.map((item) => ({
				title: cleanString(item.title, 120),
				body: cleanString(item.body, 1000),
				tag: cleanTag(item.tag),
			}))
			.filter((item) => item.title || item.body)
			.slice(0, 20);
	}

	ctx.handle("extractionModelInfo", async () => {
		const catalog = await ctx.inference.catalog();
		const model = resolveExtractionModel(catalog);
		return { label: model.label };
	});

	ctx.workers.register({
		id: "extract-topics",
		instructions:
			"You extract distinct, well-scoped future learning topics from a learner's spoken ramble or brain dump. " +
			"Each topic should be small enough to fit cleanly in one focused tutoring session (not a giant textbook). " +
			"Finish by calling submit_result with { topics: [{ title, body, tag }, ...] }. " +
			"Each topic needs: title (2-6 words), body (1-2 sentences describing the specific angle or question as a lesson prompt), " +
			"and tag (one short lowercase category like 'math', 'physics', 'ee', 'dsp', 'cs', or '' if unclear). " +
			"Plain final text is not task completion.",
		resultSchema: {
			type: "object",
			properties: {
				topics: {
					type: "array",
					minItems: 1,
					maxItems: 20,
					items: {
						type: "object",
						properties: {
							title: { type: "string", minLength: 1, maxLength: 120 },
							body: { type: "string", maxLength: 1000 },
							tag: { type: "string", maxLength: 40 },
						},
						required: ["title", "body", "tag"],
						additionalProperties: false,
					},
				},
			},
			required: ["topics"],
			additionalProperties: false,
		},
		validateResult(result) {
			if (!result || !Array.isArray(result.topics) || result.topics.length === 0) {
				throw new Error("Return at least one topic in result.topics.");
			}
			for (const t of result.topics) {
				if (!t || typeof t.title !== "string" || !t.title.trim()) {
					throw new Error("Every topic must have a non-empty title.");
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
		const catalog = await ctx.inference.catalog();
		const model = resolveExtractionModel(catalog);
		const task = ctx.workers.start("extract-topics", {
			requestId: `extract_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`,
			input: { text: transcript },
			prompt: `Extract distinct future learning topics from this brain dump and call submit_result:\n\n${transcript}`,
			model: model.spec,
			purpose: "user",
			maxTurns: 3,
			timeoutMs: 90000,
		});
		const outcome = await ctx.workers.wait(task.id, ctx.signal);
		if (outcome.status !== "succeeded") {
			const msg =
				outcome.error && outcome.error.message
					? outcome.error.message
					: `Extraction ${outcome.status}.`;
			throw new Error(msg);
		}
		const rawTopics = outcome.result && Array.isArray(outcome.result.topics) ? outcome.result.topics : [];
		const topics = rawTopics
			.filter((item) => item && typeof item === "object")
			.map((item) => ({
				title: cleanString(item.title, 120),
				body: cleanString(item.body, 1000),
				tag: cleanTag(item.tag),
			}))
			.filter((item) => item.title || item.body)
			.slice(0, 20);
		if (topics.length === 0) {
			throw new Error("No clear topics found in that transcript. Try adding a bit more detail.");
		}
		return { topics, model: model.label };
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

	ctx.handle("toggleDone", (input) => {
		const data = requireObject(input);
		const topic = findTopic(data.id);
		const now = Date.now();
		if (topic.status === "done") {
			topic.status = "open";
			topic.completedAt = null;
		} else {
			topic.status = "done";
			topic.completedAt = now;
		}
		topic.updatedAt = now;
		persistAndNotify();
		return { topic, state: snapshot() };
	});

	ctx.handle("delete", (input) => {
		const data = requireObject(input);
		const id = typeof data.id === "string" ? data.id : "";
		const idx = state.topics.findIndex((t) => t.id === id);
		if (idx === -1) throw new Error("Topic not found.");
		const [removed] = state.topics.splice(idx, 1);
		if (state.armedId === id) state.armedId = null;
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
				status: normalizeStatus(topic.status),
			});
			persistAndNotify();
		}
		return { state: snapshot() };
	});

	ctx.handle("arm", (input) => {
		const data = requireObject(input);
		if (data.id === null || data.id === undefined) {
			state.armedId = null;
		} else {
			const topic = findTopic(data.id);
			state.armedId = topic.id;
		}
		persistAndNotify();
		return { state: snapshot() };
	});

	ctx.handle("markStarted", (input) => {
		const data = requireObject(input);
		const topic = findTopic(data.id);
		const now = Date.now();
		topic.status = "started";
		topic.startedAt = now;
		topic.updatedAt = now;
		if (typeof data.sessionId === "string" && data.sessionId) {
			topic.sessionId = data.sessionId;
		}
		if (state.armedId === topic.id) state.armedId = null;
		persistAndNotify();
		return { topic, state: snapshot() };
	});

	ctx.handle("updateSettings", (input) => {
		const data = requireObject(input);
		if (typeof data.allowTutorSuggestions === "boolean") {
			state.settings.allowTutorSuggestions = data.allowTutorSuggestions;
		}
		persistAndNotify();
		return { state: snapshot() };
	});

	// Optional tutor integration: lets the learner park tangents onto the Topics board.
	ctx.registerInstructions({
		agents: ["prober", "teacher", "practice"],
		text:
			"The learner has a Topics queue plugin for saving future learning ideas and tangents. " +
			"Only when the learner asks to save/park a topic for later (or asks you to suggest tangential topics to explore later), " +
			"call save_topic with a short title, a clear prompt describing what to learn, and an optional short tag (e.g., math, physics, ee). " +
			"Do not interrupt the current lesson to suggest tangents unless requested or clearly helpful at a natural wrap-up.",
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
							details: { saved: true, id: topic.id, title: topic.title, tag: topic.tag },
						};
					},
				},
			];
		},
	});
};
