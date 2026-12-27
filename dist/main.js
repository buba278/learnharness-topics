const ICON_MIC =
	'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
	'<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/>' +
	'<path d="M19 10v2a7 7 0 0 1-14 0v-2"/>' +
	'<line x1="12" x2="12" y1="19" y2="22"/>' +
	"</svg>";
const ICON_LAYERS =
	'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
	'<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/>' +
	'<path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>' +
	'<path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/>' +
	"</svg>";
const ICON_BOT =
	'<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
	'<path d="M12 8V4H8"/>' +
	'<rect width="16" height="12" x="4" y="8" rx="2"/>' +
	'<path d="M2 14h2"/>' +
	'<path d="M20 14h2"/>' +
	'<path d="M15 13v2"/>' +
	'<path d="M9 13v2"/>' +
	"</svg>";
const ICON_COPY =
	'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
	'<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/>' +
	'<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>' +
	"</svg>";
const ICON_CHECK =
	'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
	'<path d="M20 6 9 17l-5-5"/>' +
	"</svg>";
const ICON_PROGRESS =
	'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
	'<circle cx="12" cy="12" r="10"/>' +
	'<polyline points="12 6 12 12 16 14"/>' +
	"</svg>";
const ICON_TRASH =
	'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
	'<path d="M3 6h18"/>' +
	'<path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/>' +
	'<path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>' +
	"</svg>";
const ICON_NOTE =
	'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
	'<path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z"/>' +
	'<path d="M15 3v4a2 2 0 0 0 2 2h4"/>' +
	"</svg>";

const TAG_DATALIST_ID = "tq-existing-tags";
const LARGE_CONTEXT_WARN_THRESHOLD = 40;
const LARGE_MERGE_BUCKET_WARN_THRESHOLD = 35;

function el(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

function formatPrompt(topic) {
	const title = (topic.title || "").trim();
	const body = (topic.body || "").trim();
	if (title && body) return `${title}: ${body}`;
	return title || body;
}

function getTopicStatus(topic) {
	if (topic.status === "started") return "in_progress";
	if (topic.status === "in_progress" || topic.status === "done") return topic.status;
	return "open";
}

function normalizeTagKey(tag) {
	return typeof tag === "string" ? tag.trim().replace(/^#+/, "").toLowerCase() : "";
}

function getEligibleTagBuckets(topics) {
	const counts = new Map();
	for (const t of topics) {
		if (getTopicStatus(t) === "done") continue;
		const key = normalizeTagKey(t.tag);
		counts.set(key, (counts.get(key) || 0) + 1);
	}
	return [...counts.entries()]
		.filter(([, count]) => count >= 2)
		.sort(([a], [b]) => {
			if (a === "" && b !== "") return 1;
			if (b === "" && a !== "") return -1;
			return a.localeCompare(b);
		});
}

function autoSizeTextarea(textarea) {
	textarea.style.height = "auto";
	textarea.style.height = `${Math.max(44, textarea.scrollHeight)}px`;
}

function createEditableResultCard(item, { badge = "", signal } = {}) {
	const card = el("div", "tq-merge-result");
	const titleRow = el("div", "tq-dump-item-title-row");
	if (badge) {
		titleRow.append(el("span", "tq-badge tq-badge-update", badge));
	}

	const titleInput = document.createElement("input");
	titleInput.type = "text";
	titleInput.className = "tq-inline-title";
	titleInput.value = item.title || "";
	titleInput.placeholder = "Topic title";
	titleInput.setAttribute("aria-label", "Topic title");
	titleInput.addEventListener(
		"input",
		() => {
			item.title = titleInput.value;
		},
		{ signal },
	);

	const tagWrap = el("span", "tq-inline-tag-wrap");
	tagWrap.append(el("span", "tq-inline-hash", "#"));
	const tagInput = document.createElement("input");
	tagInput.type = "text";
	tagInput.className = "tq-inline-tag";
	tagInput.value = item.tag || "";
	tagInput.placeholder = "tag";
	tagInput.setAttribute("aria-label", "Tag");
	tagInput.setAttribute("list", TAG_DATALIST_ID);
	tagInput.addEventListener(
		"input",
		() => {
			item.tag = tagInput.value.replace(/^#+/, "");
		},
		{ signal },
	);
	tagWrap.append(tagInput);

	titleRow.append(titleInput, tagWrap);
	card.append(titleRow);

	const bodyInput = document.createElement("textarea");
	bodyInput.className = "tq-inline-body";
	bodyInput.rows = 2;
	bodyInput.value = item.body || "";
	bodyInput.placeholder = "Prompt / details...";
	bodyInput.setAttribute("aria-label", "Prompt details");
	bodyInput.addEventListener(
		"input",
		() => {
			item.body = bodyInput.value;
			autoSizeTextarea(bodyInput);
		},
		{ signal },
	);
	card.append(bodyInput);
	requestAnimationFrame(() => {
		if (!signal.aborted) autoSizeTextarea(bodyInput);
	});
	return card;
}

function normalizeClientSettings(raw) {
	const src = raw && typeof raw === "object" ? raw : {};
	const modelOverride =
		src.modelOverride &&
		typeof src.modelOverride === "object" &&
		typeof src.modelOverride.provider === "string" &&
		typeof src.modelOverride.id === "string" &&
		src.modelOverride.provider.trim() &&
		src.modelOverride.id.trim()
			? { provider: src.modelOverride.provider.trim(), id: src.modelOverride.id.trim() }
			: null;
	const thinkingOverride =
		modelOverride && typeof src.thinkingOverride === "string" && src.thinkingOverride.trim()
			? src.thinkingOverride.trim()
			: null;
	return {
		allowTutorSuggestions:
			typeof src.allowTutorSuggestions === "boolean" ? src.allowTutorSuggestions : true,
		useGraphContext: typeof src.useGraphContext === "boolean" ? src.useGraphContext : true,
		modelOverride,
		thinkingOverride,
	};
}

export function activate(context) {
	let cachedState = {
		topics: [],
		settings: normalizeClientSettings(null),
	};
	let activeBoardApplyHandler = null;
	const listeners = new Set();

	function setState(next) {
		if (!next) return;
		cachedState = {
			topics: Array.isArray(next.topics) ? next.topics : [],
			settings: normalizeClientSettings(next.settings),
		};
		for (const fn of listeners) fn(cachedState);
	}

	async function loadState() {
		const next = await context.call("list");
		setState(next);
		return cachedState;
	}

	const unsubscribeNotify = context.onNotification((event) => {
		if (event.topic === "changed") {
			loadState().catch(() => {});
		}
	});
	const unsubscribeResync = context.onResync(() => {
		loadState().catch(() => {});
	});

	loadState().catch(() => {});

	function openTopicDialog(topic, signal) {
		const isEdit = Boolean(topic && topic.id);
		let dialogHandle = null;
		dialogHandle = context.ui.openDialog(
			{
				title: isEdit ? "Edit topic" : "New topic",
				content: (content, dSignal) => {
					const form = el("form", "tq-dialog-form");

					const titleLabel = el("label", "tq-field");
					titleLabel.append(el("span", "tq-field-label", "Title"));
					const titleInput = document.createElement("input");
					titleInput.type = "text";
					titleInput.className = "tq-input";
					titleInput.placeholder = "e.g. imaginary numbers";
					titleInput.value = isEdit ? topic.title || "" : "";
					titleLabel.append(titleInput);

					const bodyLabel = el("label", "tq-field");
					bodyLabel.append(el("span", "tq-field-label", "Prompt / details"));
					const bodyInput = document.createElement("textarea");
					bodyInput.className = "tq-textarea";
					bodyInput.rows = 4;
					bodyInput.placeholder = "What do you want to understand or ask about?";
					bodyInput.value = isEdit ? topic.body || "" : "";
					bodyLabel.append(bodyInput);

					const tagLabel = el("label", "tq-field");
					tagLabel.append(el("span", "tq-field-label", "Tag (optional)"));
					const tagInput = document.createElement("input");
					tagInput.type = "text";
					tagInput.className = "tq-input";
					tagInput.placeholder = "e.g. math, physics, ee";
					tagInput.setAttribute("list", TAG_DATALIST_ID);
					tagInput.value = isEdit ? topic.tag || "" : "";
					tagLabel.append(tagInput);

					const originRow = el("div", "tq-origin-row");
					originRow.hidden = true;
					const originSessionId = isEdit ? topic.sourceSessionId || topic.sessionId || null : null;
					if (originSessionId) {
						context
							.call("sessionInfo", { id: originSessionId })
							.then((info) => {
								if (dSignal.aborted || !info || !info.exists) return;
								originRow.replaceChildren();
								originRow.append(el("span", "tq-origin-label", "From session"));
								const openSessionBtn = el("button", "tq-origin-link", `${info.title} ↗`);
								openSessionBtn.type = "button";
								openSessionBtn.addEventListener(
									"click",
									() => {
										dialogHandle?.dispose();
										context.app.openSession(info.id);
									},
									{ signal: dSignal },
								);
								originRow.append(openSessionBtn);
								originRow.hidden = false;
							})
							.catch(() => {});
					}

					const errorBox = el("div", "tq-error");
					const actions = el("div", "tq-dialog-actions");

					const cancelBtn = el("button", "tq-btn tq-btn-ghost", "Cancel");
					cancelBtn.type = "button";
					cancelBtn.addEventListener("click", () => dialogHandle?.dispose(), { signal: dSignal });

					const saveBtn = el("button", "tq-btn tq-btn-primary", isEdit ? "Save" : "Add");
					saveBtn.type = "submit";
					saveBtn.title = "Ctrl+Enter to submit";

					actions.append(cancelBtn, saveBtn);
					form.append(titleLabel, bodyLabel, tagLabel, originRow, errorBox, actions);

					form.addEventListener(
						"keydown",
						(ev) => {
							if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter" && !saveBtn.disabled) {
								ev.preventDefault();
								form.requestSubmit();
							}
						},
						{ signal: dSignal },
					);

					form.addEventListener(
						"submit",
						async (ev) => {
							ev.preventDefault();
							errorBox.textContent = "";
							saveBtn.disabled = true;
							try {
								const res = isEdit
									? await context.call("update", {
											id: topic.id,
											title: titleInput.value,
											body: bodyInput.value,
											tag: tagInput.value,
										})
									: await context.call("create", {
											title: titleInput.value,
											body: bodyInput.value,
											tag: tagInput.value,
										});
								setState(res.state);
								if (!dSignal.aborted) dialogHandle?.dispose();
							} catch (err) {
								if (!dSignal.aborted) {
									errorBox.textContent = err instanceof Error ? err.message : String(err);
								}
							} finally {
								if (!dSignal.aborted) saveBtn.disabled = false;
							}
						},
						{ signal: dSignal },
					);

					content.append(form);
					const focusTimer = setTimeout(() => {
						if (!dSignal.aborted) titleInput.focus();
					}, 0);
					return () => clearTimeout(focusTimer);
				},
			},
			{ signal },
		);
	}

	function openBrainDumpDialog(signal, onApplied, { sourceSessionId = null } = {}) {
		if (signal.aborted) return;
		let dialogHandle = null;

		dialogHandle = context.ui.openDialog(
			{
				title: "Brain dump",
				content: (content, dSignal) => {
					let dictationHandle = null;
					let extracting = false;
					const wrap = el("div", "tq-dump-wrap");

					// Ensure tag autocomplete exists even when opened from inside a session
					let localDatalist = null;
					if (!document.getElementById(TAG_DATALIST_ID)) {
						localDatalist = document.createElement("datalist");
						localDatalist.id = TAG_DATALIST_ID;
						const knownTags = Array.from(
							new Set(cachedState.topics.map((t) => normalizeTagKey(t.tag)).filter(Boolean)),
						).sort((a, b) => a.localeCompare(b));
						for (const tag of knownTags) {
							const opt = document.createElement("option");
							opt.value = tag;
							localDatalist.append(opt);
						}
						wrap.append(localDatalist);
					}

					// Step 1: Dictate / ramble
					const stepInput = el("div", "tq-dialog-form");

					const micRow = el("div", "tq-dump-mic-row");
					const micSlot = el("div", "tq-dump-mic-slot");
					const recStatus = el("span", "tq-rec-status");
					recStatus.hidden = true;
					const wave = el("canvas", "tq-wave");
					wave.width = 96;
					wave.height = 24;
					const recText = el("span", "tq-rec-text", "Transcribing…");
					recText.hidden = true;
					recStatus.append(wave, recText);
					const modelLabel = el("span", "tq-dump-model", "");
					micRow.append(micSlot, recStatus, el("span", "tq-spacer"), modelLabel);

					const textarea = document.createElement("textarea");
					textarea.className = "tq-textarea tq-dump-textarea";
					textarea.rows = 5;
					textarea.placeholder = "Ramble about what you want to learn...";

					const activeCount = cachedState.topics.filter((t) => getTopicStatus(t) !== "done").length;
					const inputWarn = el("div", "tq-warn");
					if (activeCount >= LARGE_CONTEXT_WARN_THRESHOLD) {
						inputWarn.textContent = `Large queue (${activeCount} active topics) will be sent as context. Consider trimming older cards if extraction feels slow or noisy.`;
					}

					const inputError = el("div", "tq-error");
					const inputActions = el("div", "tq-dialog-actions");
					const cancelBtn = el("button", "tq-btn tq-btn-ghost", "Cancel");
					cancelBtn.type = "button";
					cancelBtn.addEventListener("click", () => dialogHandle?.dispose(), { signal: dSignal });
					const extractBtn = el("button", "tq-btn tq-btn-primary", "Extract");
					extractBtn.type = "button";
					extractBtn.title = "Ctrl+Enter to extract";
					inputActions.append(cancelBtn, extractBtn);
					stepInput.append(micRow, textarea, inputWarn, inputError, inputActions);

					// Step 2: Review checklist
					const stepReview = el("div", "tq-dialog-form");
					stepReview.hidden = true;
					const reviewWarn = el("div", "tq-warn");
					const previewList = el("div", "tq-dump-list");
					const reviewError = el("div", "tq-error");
					const reviewActions = el("div", "tq-dialog-actions");
					const backBtn = el("button", "tq-btn tq-btn-ghost", "Back");
					backBtn.type = "button";
					const addSelectedBtn = el("button", "tq-btn tq-btn-primary", "Add");
					addSelectedBtn.type = "button";
					addSelectedBtn.title = "Ctrl+Enter to apply";
					reviewActions.append(backBtn, addSelectedBtn);
					stepReview.append(reviewWarn, previewList, reviewError, reviewActions);

					wrap.append(stepInput, stepReview);
					content.append(wrap);

					wrap.addEventListener(
						"keydown",
						(ev) => {
							if (!(ev.ctrlKey || ev.metaKey) || ev.key !== "Enter") return;
							if (!stepInput.hidden && !extractBtn.disabled) {
								ev.preventDefault();
								extractBtn.click();
							} else if (!stepReview.hidden && !addSelectedBtn.disabled) {
								ev.preventDefault();
								addSelectedBtn.click();
							}
						},
						{ signal: dSignal },
					);

					// Show which configured model will be used (Cheap slot)
					context
						.call("extractionModelInfo")
						.then((info) => {
							if (!dSignal.aborted && info && info.label) {
								modelLabel.textContent = info.label;
							}
						})
						.catch((err) => {
							if (!dSignal.aborted) {
								modelLabel.textContent = "";
								inputError.textContent = err instanceof Error ? err.message : String(err);
							}
						});

					// Live reactive audio waveform meter (read-only AnalyserNode while host dictates)
					const waveCtx = wave.getContext("2d");
					let meterActive = false;
					let meterGen = 0;
					let meterRaf = 0;
					let meterStream = null;
					let meterAudioCtx = null;
					let meterAnalyser = null;
					let meterData = null;
					let barLevels = new Float32Array(16).fill(0.14);

					function stopMeter() {
						meterActive = false;
						meterGen++;
						if (meterRaf) {
							cancelAnimationFrame(meterRaf);
							meterRaf = 0;
						}
						if (meterStream) {
							for (const track of meterStream.getTracks()) track.stop();
							meterStream = null;
						}
						if (meterAudioCtx) {
							meterAudioCtx.close().catch(() => {});
							meterAudioCtx = null;
						}
						meterAnalyser = null;
						meterData = null;
						barLevels.fill(0.14);
						if (waveCtx) waveCtx.clearRect(0, 0, wave.width, wave.height);
					}

					function drawWave() {
						if (!meterActive || !waveCtx) return;
						const w = wave.width;
						const h = wave.height;
						waveCtx.clearRect(0, 0, w, h);

						const bars = barLevels.length;
						const gap = 3;
						const barW = Math.max(2, Math.floor((w - gap * (bars - 1)) / bars));
						const startX = Math.floor((w - (barW * bars + gap * (bars - 1))) / 2);

						if (meterAnalyser && meterData) {
							meterAnalyser.getByteFrequencyData(meterData);
						}

						const styles = getComputedStyle(wrap);
						const dangerColor = styles.getPropertyValue("--destructive").trim() || "#ef4444";
						const fallbackColor = styles.color || dangerColor;
						waveCtx.fillStyle = meterAnalyser ? dangerColor : fallbackColor;
						waveCtx.globalAlpha = 0.9;

						const half = (bars - 1) / 2;
						for (let i = 0; i < bars; i++) {
							const dist = Math.abs(i - half) / half; // 0 at center, 1 at edges
							let target = 0.14;
							if (meterData) {
								// Mirror speech FFT energy from center outward with a gentle envelope
								const bin = Math.min(meterData.length - 1, 1 + Math.floor(dist * (meterData.length * 0.42)));
								const raw = meterData[bin] / 255;
								const envelope = 0.45 + 0.55 * Math.cos(dist * Math.PI * 0.5);
								target = Math.max(0.14, Math.min(1, Math.pow(raw, 0.85) * envelope));
							}
							// One-pole low-pass filter (faster attack, gentler decay)
							const prev = barLevels[i];
							const alpha = target > prev ? 0.28 : 0.12;
							const level = prev + (target - prev) * alpha;
							barLevels[i] = level;

							const barH = Math.max(3, Math.round(level * (h - 2)));
							const x = startX + i * (barW + gap);
							const y = Math.round((h - barH) / 2);
							const r = Math.min(barW / 2, barH / 2);
							waveCtx.beginPath();
							waveCtx.roundRect(x, y, barW, barH, r);
							waveCtx.fill();
						}
						waveCtx.globalAlpha = 1;
						meterRaf = requestAnimationFrame(drawWave);
					}

					async function startMeter() {
						if (meterActive || dSignal.aborted) return;
						meterActive = true;
						const gen = ++meterGen;
						wave.hidden = false;
						recText.hidden = true;
						recStatus.hidden = false;
						drawWave();
						if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
						try {
							const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
							if (!meterActive || gen !== meterGen || dSignal.aborted) {
								for (const track of stream.getTracks()) track.stop();
								return;
							}
							const AudioCtx = window.AudioContext || window.webkitAudioContext;
							if (!AudioCtx) {
								for (const track of stream.getTracks()) track.stop();
								return;
							}
							const audioCtx = new AudioCtx();
							if (audioCtx.state === "suspended") {
								audioCtx.resume().catch(() => {});
							}
							const source = audioCtx.createMediaStreamSource(stream);
							const analyser = audioCtx.createAnalyser();
							analyser.fftSize = 64;
							analyser.smoothingTimeConstant = 0.85;
							source.connect(analyser);
							meterStream = stream;
							meterAudioCtx = audioCtx;
							meterAnalyser = analyser;
							meterData = new Uint8Array(analyser.frequencyBinCount);
						} catch {
							// Keep minimal fallback if OS denies a second mic stream.
							if (meterActive && gen === meterGen && !dSignal.aborted) {
								wave.hidden = true;
								recText.hidden = false;
								recText.textContent = "Recording…";
							}
						}
					}

					// Mount native LearnHarness dictation button + live reactive waveform
					function syncMicStatus() {
						const btn = micSlot.querySelector("button");
						if (!btn) {
							stopMeter();
							recStatus.hidden = true;
							return;
						}
						const text = (btn.textContent || "").toLowerCase();
						const aria = (btn.getAttribute("aria-label") || "").toLowerCase();
						const pressed = btn.getAttribute("aria-pressed") === "true";
						const isTranscribing = text.includes("transcrib") || aria.includes("transcrib");
						const isRecording =
							pressed ||
							text.includes("stop") ||
							text.includes("listening") ||
							text.includes("recording") ||
							aria.includes("stop") ||
							aria.includes("listening") ||
							aria.includes("recording");
						if (isTranscribing) {
							stopMeter();
							recStatus.hidden = false;
							wave.hidden = true;
							recText.hidden = false;
							recText.textContent = "Transcribing…";
						} else if (isRecording) {
							startMeter();
						} else {
							stopMeter();
							recStatus.hidden = true;
						}
					}

					let micObserver = null;
					try {
						dictationHandle = context.ui.mountDictation(
							micSlot,
							{
								onTranscript: (text) => {
									if (dSignal.aborted) return;
									stopMeter();
									recStatus.hidden = true;
									const chunk = String(text || "").trim();
									if (!chunk) return;
									const existing = textarea.value.trim();
									textarea.value = existing ? `${existing} ${chunk}` : chunk;
									textarea.focus();
								},
							},
							{ signal: dSignal },
						);
						micObserver = new MutationObserver(syncMicStatus);
						micObserver.observe(micSlot, {
							childList: true,
							subtree: true,
							characterData: true,
							attributes: true,
							attributeFilter: ["aria-pressed", "aria-label", "class", "data-state"],
						});
						syncMicStatus();
					} catch {
						micSlot.append(el("span", "tq-dump-mic-label", "Use Win+H to dictate"));
					}

					let extracted = [];
					let selected = new Set();

					function renderPreview() {
						previewList.replaceChildren();
						for (let i = 0; i < extracted.length; i++) {
							const item = extracted[i];
							const isUpdate = item.action === "update" && item.targetId;
							const row = el("div", isUpdate ? "tq-dump-item tq-merge-item" : "tq-dump-item");
							const cb = document.createElement("input");
							cb.type = "checkbox";
							cb.checked = selected.has(i);
							cb.setAttribute("aria-label", `Select ${item.title || "topic"}`);
							cb.addEventListener(
								"change",
								() => {
									if (cb.checked) selected.add(i);
									else selected.delete(i);
									addSelectedBtn.textContent = `Apply (${selected.size})`;
									addSelectedBtn.disabled = selected.size === 0;
								},
								{ signal: dSignal },
							);
							const body = el("div", "tq-merge-flow");
							if (isUpdate) {
								const sourcesRow = el("div", "tq-merge-sources");
								if (item.targetBody) {
									const origDetails = el("details", "tq-orig-details");
									const summary = el("summary", "tq-orig-summary");
									summary.append(
										el("span", "tq-orig-title", item.targetTitle || "Existing topic"),
									);
									if (item.targetTag) {
										summary.append(el("span", "tq-orig-tag", `#${item.targetTag}`));
									}
									summary.append(el("span", "tq-orig-hint", "current"));
									origDetails.append(summary, el("div", "tq-orig-body", item.targetBody));
									sourcesRow.append(origDetails);
								} else {
									sourcesRow.append(el("span", "tq-merge-pill", item.targetTitle || "Existing topic"));
								}
								const arrow = el("div", "tq-merge-arrow", "↓");
								const resultCard = createEditableResultCard(item, {
									badge: "Update",
									signal: dSignal,
								});
								body.append(sourcesRow, arrow, resultCard);
								if (item.reason) {
									const reason = el("div", "tq-merge-reason");
									reason.append(el("span", "tq-merge-reason-label", "Why: "), item.reason);
									body.append(reason);
								}
							} else {
								body.append(createEditableResultCard(item, { signal: dSignal }));
							}
							row.append(cb, body);
							previewList.append(row);
						}
						addSelectedBtn.textContent = `Apply (${selected.size})`;
						addSelectedBtn.disabled = selected.size === 0;
					}

					extractBtn.addEventListener(
						"click",
						async () => {
							inputError.textContent = "";
							if (dictationHandle) {
								try {
									await dictationHandle.finish();
								} catch {
									// Proceed with whatever text is already in the textarea.
								}
							}
							if (dSignal.aborted) return;
							const text = textarea.value.trim();
							if (!text) {
								inputError.textContent = "Dictate or type first.";
								return;
							}
							extracting = true;
							extractBtn.disabled = true;
							extractBtn.textContent = "Extracting...";
							try {
								const res = await context.call("extractFromTranscript", { text });
								if (dSignal.aborted) return;
								extracted = Array.isArray(res.topics) ? res.topics : [];
								selected = new Set(extracted.map((_, idx) => idx));
								reviewWarn.textContent = res.warning || "";
								stepInput.hidden = true;
								stepReview.hidden = false;
								renderPreview();
							} catch (err) {
								if (!dSignal.aborted) {
									inputError.textContent = err instanceof Error ? err.message : String(err);
								}
							} finally {
								extracting = false;
								if (!dSignal.aborted) {
									extractBtn.disabled = false;
									extractBtn.textContent = "Extract";
								}
							}
						},
						{ signal: dSignal },
					);

					backBtn.addEventListener(
						"click",
						() => {
							reviewError.textContent = "";
							stepReview.hidden = true;
							stepInput.hidden = false;
						},
						{ signal: dSignal },
					);

					addSelectedBtn.addEventListener(
						"click",
						async () => {
							reviewError.textContent = "";
							const items = extracted
								.filter((_, idx) => selected.has(idx))
								.map((item) => ({ ...item, source: "tutor" }));
							if (items.length === 0) return;
							addSelectedBtn.disabled = true;
							try {
								const res = await context.call("applyBrainDump", {
									items,
									sourceSessionId,
								});
								setState(res.state);
								if (typeof onApplied === "function") onApplied(res);
								if (!dSignal.aborted) dialogHandle?.dispose();
							} catch (err) {
								if (!dSignal.aborted) {
									reviewError.textContent = err instanceof Error ? err.message : String(err);
									addSelectedBtn.disabled = false;
								}
							}
						},
						{ signal: dSignal },
					);

					const focusTimer = setTimeout(() => {
						if (!dSignal.aborted) textarea.focus();
					}, 0);

					return () => {
						clearTimeout(focusTimer);
						stopMeter();
						micObserver?.disconnect();
						if (dictationHandle) {
							try {
								dictationHandle.dispose();
							} catch {
								// Already disposed.
							}
							dictationHandle = null;
						}
						if (extracting) {
							context.call("cancelWorker", { kind: "extract" }).catch(() => {});
						}
					};
				},
			},
			{ signal },
		);
	}

	context.registerView({
		id: "topics",
		name: "Topics",
		mount(container, signal) {
			const root = el("div", "tq-root");

			// Flat "Add a topic..." trigger (own flex row, flush-left, centered vertically)
			const addTrigger = el("button", "tq-add-trigger", "Add a topic...");
			addTrigger.type = "button";
			addTrigger.addEventListener("click", () => openTopicDialog(null, signal), { signal });

			// Filter bar
			let filterStatus = "open"; // "open" | "in_progress" | "all"
			let filterTag = "";
			let searchQuery = "";

			const toolbar = el("div", "tq-toolbar");
			const statusTabs = el("div", "tq-tabs");
			const tabButtons = new Map();
			for (const [key, label] of [
				["open", "To learn"],
				["in_progress", "In progress"],
				["all", "All"],
			]) {
				const btn = el("button", "tq-tab", label);
				btn.type = "button";
				btn.addEventListener(
					"click",
					() => {
						filterStatus = key;
						render();
					},
					{ signal },
				);
				tabButtons.set(key, btn);
				statusTabs.append(btn);
			}

			const searchInput = document.createElement("input");
			searchInput.type = "search";
			searchInput.className = "tq-search";
			searchInput.placeholder = "Filter...";
			searchInput.addEventListener(
				"input",
				() => {
					searchQuery = searchInput.value.trim().toLowerCase();
					render();
				},
				{ signal },
			);

			toolbar.append(statusTabs, searchInput);

			const tagRow = el("div", "tq-tag-row");
			tagRow.hidden = true;

			const grid = el("div", "tq-grid");
			const statusMsg = el("div", "tq-status");
			statusMsg.hidden = true;

			let statusTimer = null;
			function showStatus(text) {
				if (statusTimer) clearTimeout(statusTimer);
				statusMsg.textContent = text;
				statusMsg.hidden = false;
				statusTimer = setTimeout(() => {
					statusMsg.hidden = true;
				}, 2500);
			}

			// Floating Undo toast shown briefly after delete, merge, or brain dump apply
			const toast = el("div", "tq-toast");
			toast.hidden = true;
			let toastTimer = null;
			let toastTextNode = null;

			function hideToast() {
				if (toastTimer) {
					clearTimeout(toastTimer);
					toastTimer = null;
				}
				toast.hidden = true;
				toast.replaceChildren();
				toastTextNode = null;
			}

			function updateToastText(nextMessage) {
				if (!toast.hidden && toastTextNode) {
					toastTextNode.textContent = nextMessage;
				}
			}

			function showUndoToast(message, onUndo, durationMs = 6000) {
				if (toastTimer) clearTimeout(toastTimer);
				toast.replaceChildren();
				toastTextNode = el("span", "tq-toast-text", message);
				toast.append(toastTextNode);
				const undoBtn = el("button", "tq-btn tq-btn-primary tq-btn-sm tq-toast-undo", "Undo");
				undoBtn.type = "button";
				undoBtn.addEventListener(
					"click",
					async () => {
						hideToast();
						try {
							await onUndo();
						} catch (err) {
							showStatus(err instanceof Error ? err.message : String(err));
						}
					},
					{ signal },
				);
				toast.append(undoBtn);
				toast.hidden = false;
				toastTimer = setTimeout(hideToast, durationMs);
			}

			// Tag autocomplete datalist shared by Add/Edit and inline preview editors
			const tagDatalist = document.createElement("datalist");
			tagDatalist.id = TAG_DATALIST_ID;

			// Full-width in-page Merge panel (grouped and cached by tag)
			const mergePanel = el("section", "tq-merge-panel");
			mergePanel.hidden = true;
			let mergeActive = false;
			let mergeTagScope = "__all__";
			let mergeItems = [];
			let mergeSelected = new Set();
			let mergeBusy = false;
			let mergeFollowUp = false;
			let mergeError = "";
			let mergeWarning = "";
			let mergeCacheNote = "";

			function getPreScanWarning(tagScope) {
				const buckets = getEligibleTagBuckets(cachedState.topics);
				const scoped =
					tagScope === "__all__" ? buckets : buckets.filter(([k]) => k === tagScope);
				const large = scoped.filter(([, count]) => count >= LARGE_MERGE_BUCKET_WARN_THRESHOLD);
				if (large.length === 0) return "";
				const desc = large
					.map(([k, count]) => `${k ? `#${k}` : "Untagged"} (${count})`)
					.join(", ");
				return `Large tag group: ${desc}. Consider splitting tags or trimming older cards if scanning feels slow or misses overlaps.`;
			}

			function setMergeMode(active) {
				if (!active && mergeBusy) {
					context.call("cancelWorker", { kind: "merge" }).catch(() => {});
					mergeBusy = false;
				}
				mergeActive = active;
				if (!active) mergeFollowUp = false;
				composerRow.hidden = active;
				toolbar.hidden = active;
				tagRow.hidden = active || tagRow.childElementCount === 0;
				grid.hidden = active;
				mergePanel.hidden = !active;
				if (active) {
					const eligible = getEligibleTagBuckets(cachedState.topics);
					const eligibleKeys = new Set(eligible.map(([k]) => k));
					mergeTagScope = filterTag && eligibleKeys.has(filterTag) ? filterTag : "__all__";
					runMergeScan(false);
				} else {
					render();
				}
			}

			function renderMergePanel() {
				mergePanel.replaceChildren();
				const header = el("div", "tq-merge-header");
				const left = el("div", "tq-merge-header-left");
				const backBtn = el("button", "tq-btn tq-btn-outline tq-btn-sm", "← Back");
				backBtn.type = "button";
				backBtn.addEventListener("click", () => setMergeMode(false), { signal });
				const countText = mergeBusy
					? mergeFollowUp
						? "Re-checking updated topics for follow-up merges..."
						: "Scanning topics by tag..."
					: mergeItems.length === 0
						? "No overlapping topics found"
						: mergeFollowUp
							? `${mergeItems.length} follow-up merge${mergeItems.length === 1 ? "" : "s"}`
							: `${mergeItems.length} suggested merge${mergeItems.length === 1 ? "" : "s"}`;
				left.append(backBtn, el("span", "tq-merge-heading", countText));
				if (!mergeBusy && mergeCacheNote) {
					left.append(el("span", "tq-merge-cached", mergeCacheNote));
				}

				const right = el("div", "tq-merge-header-right");
				const eligibleBuckets = getEligibleTagBuckets(cachedState.topics);
				if (eligibleBuckets.length > 1) {
					const scopeSelect = document.createElement("select");
					scopeSelect.className = "tq-merge-scope";
					scopeSelect.disabled = mergeBusy;
					scopeSelect.setAttribute("aria-label", "Tag scope for merge scan");
					const allOpt = document.createElement("option");
					allOpt.value = "__all__";
					allOpt.textContent = "All tags (by tag)";
					scopeSelect.append(allOpt);
					for (const [tagKey, count] of eligibleBuckets) {
						const opt = document.createElement("option");
						opt.value = tagKey;
						opt.textContent = `${tagKey ? `#${tagKey}` : "Untagged"} (${count})`;
						scopeSelect.append(opt);
					}
					scopeSelect.value =
						mergeTagScope === "__all__" || eligibleBuckets.some(([k]) => k === mergeTagScope)
							? mergeTagScope
							: "__all__";
					scopeSelect.addEventListener(
						"change",
						() => {
							mergeTagScope = scopeSelect.value;
							runMergeScan(false);
						},
						{ signal },
					);
					right.append(scopeSelect);
				}

				const rerunBtn = el("button", "tq-btn tq-btn-ghost tq-btn-sm", "Re-run");
				rerunBtn.type = "button";
				rerunBtn.disabled = mergeBusy;
				rerunBtn.title = "Ignore cache for this scope and scan again";
				rerunBtn.addEventListener("click", () => runMergeScan(true), { signal });

				const applyBtn = el("button", "tq-btn tq-btn-primary tq-btn-sm", `Merge (${mergeSelected.size})`);
				applyBtn.type = "button";
				applyBtn.disabled = mergeBusy || mergeSelected.size === 0;
				applyBtn.hidden = mergeItems.length === 0;
				applyBtn.addEventListener("click", applySelectedMerges, { signal });

				right.append(rerunBtn, applyBtn);
				header.append(left, right);
				mergePanel.append(header);

				if (mergeWarning) {
					mergePanel.append(el("div", "tq-warn", mergeWarning));
				}

				if (mergeError) {
					mergePanel.append(el("div", "tq-error", mergeError));
				}

				if (mergeBusy) return;

				const rows = el("div", "tq-merge-rows");
				for (let i = 0; i < mergeItems.length; i++) {
					const m = mergeItems[i];
					const row = el("div", "tq-merge-row");

					const cb = document.createElement("input");
					cb.type = "checkbox";
					cb.className = "tq-merge-check";
					cb.checked = mergeSelected.has(i);
					cb.setAttribute("aria-label", `Select merge: ${m.title || "Merged topic"}`);
					cb.addEventListener(
						"change",
						() => {
							if (cb.checked) mergeSelected.add(i);
							else mergeSelected.delete(i);
							applyBtn.textContent = `Merge (${mergeSelected.size})`;
							applyBtn.disabled = mergeSelected.size === 0;
						},
						{ signal },
					);

					// Left column: source cards with expandable original prompt body
					const sourcesCol = el("div", "tq-merge-sources-col");
					const sourcesList =
						Array.isArray(m.sources) && m.sources.length > 0
							? m.sources
							: (m.sourceTitles || []).map((title) => ({ title, body: "" }));
					for (const src of sourcesList) {
						if (src.body) {
							const details = el("details", "tq-merge-source-card tq-merge-source-details");
							const summary = el("summary", "tq-merge-source-summary", src.title || "Untitled");
							details.append(summary, el("div", "tq-merge-source-body", src.body));
							sourcesCol.append(details);
						} else {
							sourcesCol.append(el("div", "tq-merge-source-card", src.title || "Untitled"));
						}
					}

					// Center arrow
					const arrow = el("div", "tq-merge-arrow-h", "→");

					// Right column: inline editable merged card + distinct WHY block
					const resultCol = el("div", "tq-merge-result-col");
					const resultCard = createEditableResultCard(m, { signal });
					resultCol.append(resultCard);

					if (m.reason) {
						const reason = el("div", "tq-merge-reason");
						reason.append(el("span", "tq-merge-reason-label", "Why: "), m.reason);
						resultCol.append(reason);
					}

					row.append(cb, sourcesCol, arrow, resultCol);
					rows.append(row);
				}
				mergePanel.append(rows);
			}

			async function runMergeScan(force, { followUp = false, onNoFollowUp = null } = {}) {
				mergeBusy = true;
				mergeFollowUp = Boolean(followUp);
				mergeError = "";
				mergeCacheNote = "";
				mergeWarning = getPreScanWarning(mergeTagScope);
				renderMergePanel();
				let autoClosed = false;
				try {
					const res = await context.call("suggestMerges", {
						force: Boolean(force),
						tagScope: mergeTagScope,
					});
					if (signal.aborted || !mergeActive) return;
					mergeItems = Array.isArray(res.merges) ? res.merges : [];
					mergeSelected = new Set(mergeItems.map((_, idx) => idx));
					if (res.warning) mergeWarning = res.warning;
					if (res.cached) {
						mergeCacheNote = "Cached";
					} else if (res.cachedCount > 0 && res.scannedCount > 0) {
						mergeCacheNote = `${res.cachedCount} cached · ${res.scannedCount} scanned`;
					} else {
						mergeCacheNote = "";
					}
					if (followUp && mergeItems.length === 0) {
						autoClosed = true;
						mergeBusy = false;
						setMergeMode(false);
						if (typeof onNoFollowUp === "function") onNoFollowUp();
						return;
					}
				} catch (err) {
					if (signal.aborted || !mergeActive) return;
					mergeItems = [];
					mergeSelected = new Set();
					mergeError = err instanceof Error ? err.message : String(err);
				} finally {
					if (!autoClosed) {
						mergeBusy = false;
						if (!signal.aborted && mergeActive) renderMergePanel();
					}
				}
			}

			async function applySelectedMerges() {
				const chosen = mergeItems.filter((_, idx) => mergeSelected.has(idx));
				if (chosen.length === 0) return;
				const affectedTags = new Set();
				for (const m of chosen) {
					affectedTags.add(normalizeTagKey(m.tag));
					if (typeof m.sourceTag === "string") affectedTags.add(normalizeTagKey(m.sourceTag));
					if (Array.isArray(m.sources)) {
						for (const s of m.sources) affectedTags.add(normalizeTagKey(s.tag));
					}
				}
				mergeBusy = true;
				mergeError = "";
				renderMergePanel();
				let handedOffToRecheck = false;
				try {
					const res = await context.call("applyMerges", { merges: chosen });
					setState(res.state);
					mergeItems = [];
					mergeSelected = new Set();

					const label = `Merged ${res.applied} group${res.applied === 1 ? "" : "s"}`;
					if (res.undo) {
						showUndoToast(
							label,
							async () => {
								if (mergeActive) setMergeMode(false);
								const undoRes = await context.call("undoBatch", res.undo);
								setState(undoRes.state);
							},
							8000,
						);
					}

					const eligible = getEligibleTagBuckets(cachedState.topics);
					const eligibleKeys = new Set(eligible.map(([k]) => k));
					const shouldRecheck =
						mergeTagScope !== "__all__"
							? eligibleKeys.has(mergeTagScope)
							: [...affectedTags].some((tag) => eligibleKeys.has(tag));

					if (shouldRecheck && !signal.aborted && mergeActive) {
						handedOffToRecheck = true;
						await runMergeScan(false, {
							followUp: true,
							onNoFollowUp: () => updateToastText(`${label} · no further overlaps`),
						});
					} else {
						setMergeMode(false);
					}
				} catch (err) {
					mergeError = err instanceof Error ? err.message : String(err);
				} finally {
					if (!handedOffToRecheck) {
						mergeBusy = false;
						if (!signal.aborted && mergeActive) renderMergePanel();
					}
				}
			}

			function handleBrainDumpApplied(res) {
				if (!res || !res.undo) return;
				const parts = [];
				if (res.created > 0) parts.push(`Added ${res.created}`);
				if (res.updated > 0) parts.push(`updated ${res.updated}`);
				if (parts.length === 0) return;
				showUndoToast(
					parts.join(", "),
					async () => {
						const undoRes = await context.call("undoBatch", res.undo);
						setState(undoRes.state);
					},
					8000,
				);
			}
			activeBoardApplyHandler = handleBrainDumpApplied;

			const composerRow = el("div", "tq-composer-row");
			composerRow.append(addTrigger);
			const brainDumpBtn = el("button", "tq-btn tq-btn-outline tq-dump-trigger");
			brainDumpBtn.type = "button";
			brainDumpBtn.title = "Dictate or ramble your thoughts and let AI create or update topic cards";
			brainDumpBtn.innerHTML = `${ICON_MIC}<span>Brain dump</span>`;
			brainDumpBtn.addEventListener(
				"click",
				() => openBrainDumpDialog(signal, handleBrainDumpApplied),
				{ signal },
			);
			const mergeBtn = el("button", "tq-btn tq-btn-outline tq-dump-trigger");
			mergeBtn.type = "button";
			mergeBtn.title = "Find adjacent topics within each tag and suggest merges";
			mergeBtn.innerHTML = `${ICON_LAYERS}<span>Merge</span>`;
			mergeBtn.addEventListener("click", () => setMergeMode(true), { signal });
			composerRow.append(brainDumpBtn, mergeBtn);

			root.append(composerRow, toolbar, tagRow, statusMsg, grid, mergePanel, toast, tagDatalist);
			container.append(root);

			function render() {
				const openCount = cachedState.topics.filter((t) => getTopicStatus(t) === "open").length;
				const inProgressCount = cachedState.topics.filter((t) => getTopicStatus(t) === "in_progress").length;
				const allCount = cachedState.topics.length;

				tabButtons.get("open").textContent = `To learn (${openCount})`;
				tabButtons.get("in_progress").textContent = `In progress (${inProgressCount})`;
				tabButtons.get("all").textContent = `All (${allCount})`;
				const hasEligibleMergeGroup = getEligibleTagBuckets(cachedState.topics).length > 0;
				mergeBtn.disabled = !hasEligibleMergeGroup;
				mergeBtn.title = hasEligibleMergeGroup
					? "Find adjacent topics within each tag and suggest merges"
					: "Need at least 2 topics sharing a tag (or both untagged) to merge";
				for (const [key, btn] of tabButtons) {
					btn.classList.toggle("is-active", filterStatus === key);
				}

				// Dynamic tag filter pills + shared autocomplete datalist
				const tags = Array.from(
					new Set(cachedState.topics.map((t) => normalizeTagKey(t.tag)).filter(Boolean)),
				).sort((a, b) => a.localeCompare(b));
				if (filterTag && !tags.includes(filterTag)) filterTag = "";

				tagDatalist.replaceChildren();
				for (const tag of tags) {
					const opt = document.createElement("option");
					opt.value = tag;
					tagDatalist.append(opt);
				}

				if (tags.length === 0) {
					tagRow.hidden = true;
					tagRow.replaceChildren();
				} else {
					tagRow.hidden = mergeActive;
					tagRow.replaceChildren();
					const allPill = el("button", "tq-chip", "All tags");
					allPill.type = "button";
					allPill.classList.toggle("is-active", !filterTag);
					allPill.addEventListener(
						"click",
						() => {
							filterTag = "";
							render();
						},
						{ signal },
					);
					tagRow.append(allPill);
					for (const tag of tags) {
						const pill = el("button", "tq-chip", `#${tag}`);
						pill.type = "button";
						pill.classList.toggle("is-active", filterTag === tag);
						pill.addEventListener(
							"click",
							() => {
								filterTag = filterTag === tag ? "" : tag;
								render();
							},
							{ signal },
						);
						tagRow.append(pill);
					}
				}

				const visible = cachedState.topics.filter((topic) => {
					const st = getTopicStatus(topic);
					if (filterStatus !== "all" && st !== filterStatus) return false;
					if (filterTag && topic.tag !== filterTag) return false;
					if (searchQuery) {
						const hay = `${topic.title || ""} ${topic.body || ""} ${topic.tag || ""}`.toLowerCase();
						if (!hay.includes(searchQuery)) return false;
					}
					return true;
				});

				grid.replaceChildren();
				if (visible.length === 0) {
					const emptyText =
						cachedState.topics.length === 0
							? "No topics yet."
							: "No matches.";
					grid.append(el("p", "tq-empty", emptyText));
					return;
				}

				for (const topic of visible) {
					const st = getTopicStatus(topic);
					const isInProgress = st === "in_progress";
					const isDone = st === "done";

					const card = el("article", "tq-card");
					if (isInProgress) card.classList.add("is-in-progress");
					if (isDone) card.classList.add("is-done");

					const cardContent = el("div", "tq-card-content");
					cardContent.tabIndex = 0;
					cardContent.setAttribute("role", "button");
					cardContent.setAttribute("aria-label", `Edit ${topic.title || "topic"}`);
					cardContent.addEventListener("click", () => openTopicDialog(topic, signal), { signal });
					cardContent.addEventListener(
						"keydown",
						(ev) => {
							if (ev.key === "Enter" || ev.key === " ") {
								ev.preventDefault();
								openTopicDialog(topic, signal);
							}
						},
						{ signal },
					);

					if (topic.title) {
						cardContent.append(el("h3", "tq-card-title", topic.title));
					}
					if (topic.body) {
						cardContent.append(el("p", "tq-card-body", topic.body));
					}

					const footer = el("div", "tq-card-footer");
					const meta = el("div", "tq-card-meta");
					if (topic.tag) {
						const tagKey = normalizeTagKey(topic.tag);
						const tagBtn = el("button", "tq-tag tq-tag-btn", `#${tagKey}`);
						tagBtn.type = "button";
						tagBtn.classList.toggle("is-active", filterTag === tagKey);
						tagBtn.title =
							filterTag === tagKey ? `Clear #${tagKey} filter` : `Filter by #${tagKey}`;
						tagBtn.addEventListener(
							"click",
							(ev) => {
								ev.stopPropagation();
								filterTag = filterTag === tagKey ? "" : tagKey;
								render();
							},
							{ signal },
						);
						meta.append(tagBtn);
					}
					if (topic.source === "tutor") {
						const bot = el("span", "tq-ai-icon");
						bot.title = "Generated by AI";
						bot.setAttribute("aria-label", "Generated by AI");
						bot.innerHTML = ICON_BOT;
						meta.append(bot);
					}

					const actions = el("div", "tq-card-actions");

					// 1. Copy icon
					const copyBtn = el("button", "tq-icon-btn");
					copyBtn.type = "button";
					copyBtn.title = "Copy prompt";
					copyBtn.setAttribute("aria-label", "Copy prompt");
					copyBtn.innerHTML = ICON_COPY;
					copyBtn.addEventListener(
						"click",
						async (ev) => {
							ev.stopPropagation();
							const prompt = formatPrompt(topic);
							try {
								await navigator.clipboard.writeText(prompt);
								copyBtn.innerHTML = ICON_CHECK;
								copyBtn.classList.add("is-active");
								setTimeout(() => {
									if (signal.aborted) return;
									copyBtn.innerHTML = ICON_COPY;
									copyBtn.classList.remove("is-active");
								}, 1200);
							} catch {
								showStatus("Clipboard unavailable.");
							}
						},
						{ signal },
					);

					// 2. In progress icon
					const progressBtn = el(
						"button",
						isInProgress ? "tq-icon-btn is-active" : "tq-icon-btn",
					);
					progressBtn.type = "button";
					progressBtn.title = isInProgress ? "Move to To learn" : "Mark in progress";
					progressBtn.setAttribute("aria-label", progressBtn.title);
					progressBtn.innerHTML = ICON_PROGRESS;
					progressBtn.addEventListener(
						"click",
						async (ev) => {
							ev.stopPropagation();
							const next = isInProgress ? "open" : "in_progress";
							const res = await context.call("setStatus", { id: topic.id, status: next });
							setState(res.state);
						},
						{ signal },
					);

					// 3. Delete icon
					const deleteBtn = el("button", "tq-icon-btn tq-icon-btn-danger");
					deleteBtn.type = "button";
					deleteBtn.title = "Delete";
					deleteBtn.setAttribute("aria-label", "Delete");
					deleteBtn.innerHTML = ICON_TRASH;
					deleteBtn.addEventListener(
						"click",
						async (ev) => {
							ev.stopPropagation();
							const res = await context.call("delete", { id: topic.id });
							setState(res.state);
							if (res.deleted) {
								const deletedTopic = res.deleted;
								const label = (deletedTopic.title || formatPrompt(deletedTopic) || "Topic").slice(0, 32);
								showUndoToast(
									`Deleted "${label}"`,
									async () => {
										const restoreRes = await context.call("restore", { topic: deletedTopic });
										setState(restoreRes.state);
									},
									6000,
								);
							}
						},
						{ signal },
					);

					actions.append(copyBtn, progressBtn, deleteBtn);
					footer.append(meta, actions);
					card.append(cardContent, footer);
					grid.append(card);
				}
			}

			listeners.add(render);
			render();
			loadState().catch((err) => {
				showStatus(err instanceof Error ? err.message : String(err));
			});

			return () => {
				if (activeBoardApplyHandler === handleBrainDumpApplied) {
					activeBoardApplyHandler = null;
				}
				if (mergeBusy) {
					context.call("cancelWorker", { kind: "merge" }).catch(() => {});
					mergeBusy = false;
				}
				if (statusTimer) clearTimeout(statusTimer);
				if (toastTimer) clearTimeout(toastTimer);
				listeners.delete(render);
				container.replaceChildren();
			};
		},
	});

	// Custom transcript card for tutor save_topic tool calls
	const unregisterToolRenderer = context.registerToolRenderer({
		toolName: "save_topic",
		mount(container, tool) {
			const input = tool.input && typeof tool.input === "object" ? tool.input : {};
			const card = el("div", "tq-tool-card");

			if (tool.state === "input-streaming" || tool.state === "input-available") {
				card.classList.add("is-pending");
				const row = el("div", "tq-tool-header");
				const icon = el("span", "tq-tool-icon");
				icon.innerHTML = ICON_NOTE;
				const previewTitle =
					typeof input.title === "string" && input.title.trim() ? `: "${input.title.trim()}"` : "";
				row.append(icon, el("span", "tq-tool-label", `Saving to Topics${previewTitle}…`));
				card.append(row);
				container.append(card);
				return () => container.replaceChildren();
			}

			if (tool.state === "output-error") {
				card.classList.add("is-error");
				const row = el("div", "tq-tool-header");
				const icon = el("span", "tq-tool-icon");
				icon.innerHTML = ICON_NOTE;
				row.append(icon, el("span", "tq-tool-label", tool.errorText || "Could not save topic."));
				card.append(row);
				container.append(card);
				return () => container.replaceChildren();
			}

			const details =
				(tool.output && typeof tool.output === "object" ? tool.output : null) ||
				(tool.result && tool.result.details && typeof tool.result.details === "object"
					? tool.result.details
					: {});

			if (details.saved === false) {
				card.classList.add("is-muted");
				const row = el("div", "tq-tool-header");
				const icon = el("span", "tq-tool-icon");
				icon.innerHTML = ICON_NOTE;
				row.append(
					icon,
					el("span", "tq-tool-label", "Tutor topic suggestions are disabled in Settings → Topics."),
				);
				card.append(row);
				container.append(card);
				return () => container.replaceChildren();
			}

			const title =
				(typeof details.title === "string" && details.title.trim()) ||
				(typeof input.title === "string" && input.title.trim()) ||
				"Untitled topic";
			const body =
				(typeof details.body === "string" && details.body.trim()) ||
				(typeof input.body === "string" && input.body.trim()) ||
				"";
			const tag = normalizeTagKey(
				(typeof details.tag === "string" && details.tag) ||
					(typeof input.tag === "string" && input.tag) ||
					"",
			);

			const header = el("div", "tq-tool-header");
			const icon = el("span", "tq-tool-icon");
			icon.innerHTML = ICON_NOTE;
			header.append(icon, el("span", "tq-tool-label", "Saved to Topics"));
			if (tag) header.append(el("span", "tq-tag", `#${tag}`));
			const openBtn = el("button", "tq-btn tq-btn-ghost tq-btn-sm tq-tool-open", "Open Topics");
			openBtn.type = "button";
			openBtn.addEventListener("click", () => context.app.openView("topics"), {
				signal: tool.signal,
			});
			header.append(el("span", "tq-spacer"), openBtn);
			card.append(header, el("div", "tq-tool-title", title));
			if (body) card.append(el("p", "tq-tool-body", body));

			container.append(card);
			return () => container.replaceChildren();
		},
	});

	context.registerAction({
		id: "open",
		name: "Topics",
		run: () => context.app.openView("topics"),
	});
	context.placeAction({
		id: "sidebar-open",
		actionId: "open",
		location: "sidebar",
	});

	// In-session top-bar Brain dump button + configurable app-wide shortcut
	context.registerAction({
		id: "brain-dump",
		name: "Brain dump",
		icon: ICON_MIC,
		shortcut: { scope: "app" },
		run: (actionCtx) => {
			const sourceSessionId =
				actionCtx && actionCtx.surface === "session" ? actionCtx.sessionId : null;
			openBrainDumpDialog(context.signal, activeBoardApplyHandler, { sourceSessionId });
		},
	});
	context.placeAction({
		id: "session-brain-dump",
		actionId: "brain-dump",
		location: "top-bar",
		sessions: ["teaching", "practice"],
		iconOnly: true,
	});

	const unregisterSettings = context.registerSettings((container, signal) => {
		const root = el("div", "tq-settings-root");
		const fieldsSlot = el("div");
		const followSlot = el("div");
		const pickersWrap = el("div", "tq-settings-model-pickers");
		const modelSlot = el("div");
		const thinkingSlot = el("div");
		pickersWrap.append(modelSlot, thinkingSlot);
		const errorBox = el("div", "tq-error");
		root.append(fieldsSlot, followSlot, pickersWrap, errorBox);
		container.append(root);

		let catalog = null;
		let modelBusy = false;
		let overrideDraft = false;

		function isFollowingCheap(settings) {
			return !overrideDraft && !settings.modelOverride;
		}

		async function savePatch(patch) {
			errorBox.textContent = "";
			const res = await context.call("updateSettings", patch);
			setState(res.state);
		}

		async function changeModels(patch) {
			if (modelBusy || signal.aborted) return;
			modelBusy = true;
			syncAll(cachedState.settings);
			try {
				await savePatch(patch);
				if (!signal.aborted) overrideDraft = false;
			} catch (err) {
				if (!signal.aborted) {
					errorBox.textContent = err instanceof Error ? err.message : String(err);
				}
			} finally {
				modelBusy = false;
				if (!signal.aborted) syncAll(cachedState.settings);
			}
		}

		function primaryRows(settings) {
			return [
				{
					type: "toggle",
					key: "allowTutorSuggestions",
					label: "Allow tutor to suggest topics",
					description:
						"Lets your tutor save tangential topics to this board with the save_topic tool when you ask to park something for later.",
					value: settings.allowTutorSuggestions,
					onChange: (value) => savePatch({ allowTutorSuggestions: value }),
				},
				{
					type: "toggle",
					key: "useGraphContext",
					label: "Use knowledge graph context",
					description:
						"Includes a compact summary of your learned concepts (capped at ~1,600 chars) during Brain dump so prompts build on what you already know.",
					value: settings.useGraphContext,
					onChange: (value) => savePatch({ useGraphContext: value }),
				},
			];
		}

		function followRow(settings) {
			return [
				{
					type: "toggle",
					key: "followCheapSlot",
					label: "AI model",
					description: "Follow LearnHarness's Cheap model slot for Brain dump and Merge.",
					value: isFollowingCheap(settings),
					disabled: modelBusy,
					onChange: async (follow) => {
						if (modelBusy || signal.aborted) return;
						if (follow) {
							overrideDraft = false;
							await changeModels({ modelOverride: null, thinkingOverride: null });
						} else if (catalog && catalog.slots && catalog.slots.cheap && catalog.slots.cheap.model) {
							const cheap = catalog.slots.cheap;
							await changeModels({
								modelOverride: {
									provider: cheap.model.provider,
									id: cheap.model.id,
								},
								thinkingOverride: cheap.thinkingLevel || null,
							});
						} else {
							overrideDraft = true;
							syncAll(cachedState.settings);
						}
					},
				},
			];
		}

		const primaryWidget = context.ui.mountSettingsRows(
			fieldsSlot,
			{ rows: primaryRows(cachedState.settings) },
			{ signal },
		);
		const followWidget = context.ui.mountSettingsRows(
			followSlot,
			{ rows: followRow(cachedState.settings) },
			{ signal },
		);
		const modelPicker = context.ui.mountModelPicker(
			modelSlot,
			{
				value: cachedState.settings.modelOverride || undefined,
				onChange: (value) => changeModels({ modelOverride: value, thinkingOverride: null }),
			},
			{ signal },
		);
		const thinkingPicker = context.ui.mountThinkingPicker(
			thinkingSlot,
			{
				model: cachedState.settings.modelOverride || undefined,
				value: cachedState.settings.thinkingOverride || undefined,
				onChange: (value) => changeModels({ thinkingOverride: value }),
			},
			{ signal },
		);

		function syncAll(settings) {
			if (signal.aborted) return;
			const following = isFollowingCheap(settings);
			const model =
				settings.modelOverride ||
				(catalog && catalog.slots && catalog.slots.cheap && catalog.slots.cheap.model) ||
				undefined;
			primaryWidget.update({ rows: primaryRows(settings) });
			followWidget.update({ rows: followRow(settings) });
			pickersWrap.hidden = following;
			modelPicker.update({ value: model, disabled: following || modelBusy });
			thinkingPicker.update({
				model,
				value:
					settings.thinkingOverride ??
					(settings.modelOverride
						? undefined
						: catalog && catalog.slots && catalog.slots.cheap
							? catalog.slots.cheap.thinkingLevel
							: undefined),
				disabled: following || modelBusy || !model,
			});
		}

		const onStateChange = (state) => syncAll(state.settings);
		listeners.add(onStateChange);
		syncAll(cachedState.settings);
		context
			.call("getCatalog")
			.then((value) => {
				if (!signal.aborted) {
					catalog = value;
					syncAll(cachedState.settings);
				}
			})
			.catch(() => {});

		return () => {
			listeners.delete(onStateChange);
			primaryWidget.dispose();
			followWidget.dispose();
			modelPicker.dispose();
			thinkingPicker.dispose();
			container.replaceChildren();
		};
	});

	return () => {
		unsubscribeNotify();
		unsubscribeResync();
		unregisterToolRenderer();
		if (typeof unregisterSettings === "function") {
			unregisterSettings();
		} else if (unregisterSettings && typeof unregisterSettings.dispose === "function") {
			unregisterSettings.dispose();
		}
		listeners.clear();
	};
}
