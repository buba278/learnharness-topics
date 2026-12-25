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

function formatRelativeTime(ts) {
	if (!ts) return "";
	const diff = Date.now() - ts;
	const min = Math.floor(diff / 60000);
	if (min < 1) return "just now";
	if (min < 60) return `${min}m ago`;
	const hr = Math.floor(min / 60);
	if (hr < 24) return `${hr}h ago`;
	const day = Math.floor(hr / 24);
	if (day < 30) return `${day}d ago`;
	return new Date(ts).toLocaleDateString();
}

export function activate(context) {
	let cachedState = {
		topics: [],
		armedId: null,
		settings: { allowTutorSuggestions: true },
	};
	let settingsWidget = null;
	const listeners = new Set();

	function setState(next) {
		if (!next) return;
		cachedState = {
			topics: Array.isArray(next.topics) ? next.topics : [],
			armedId: null,
			settings: {
				allowTutorSuggestions:
					next.settings && typeof next.settings.allowTutorSuggestions === "boolean"
						? next.settings.allowTutorSuggestions
						: true,
			},
		};
		if (settingsWidget) {
			settingsWidget.update({
				rows: buildSettingsRows(cachedState.settings),
			});
		}
		for (const fn of listeners) fn(cachedState);
	}

	async function loadState() {
		const next = await context.call("list");
		setState(next);
		return cachedState;
	}

	function getArmedTopic() {
		if (!cachedState.armedId) return null;
		return cachedState.topics.find((t) => t.id === cachedState.armedId) || null;
	}

	function buildSettingsRows(settings) {
		return [
			{
				type: "toggle",
				key: "allowTutorSuggestions",
				label: "Allow tutor to suggest topics",
				description:
					"Lets your tutor save tangential topics to this board with the save_topic tool when you ask to park something for later.",
				value: settings.allowTutorSuggestions,
				onChange: async (value) => {
					const res = await context.call("updateSettings", {
						allowTutorSuggestions: value,
					});
					setState(res.state);
				},
			},
		];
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

	function openEditDialog(topic, signal) {
		let dialogHandle = null;
		dialogHandle = context.ui.openDialog(
			{
				title: "Edit topic",
				content: (content) => {
					const form = el("form", "tq-dialog-form");

					const titleLabel = el("label", "tq-field");
					titleLabel.append(el("span", "tq-field-label", "Title"));
					const titleInput = document.createElement("input");
					titleInput.type = "text";
					titleInput.className = "tq-input";
					titleInput.placeholder = "e.g. imaginary numbers";
					titleInput.value = topic.title || "";
					titleLabel.append(titleInput);

					const bodyLabel = el("label", "tq-field");
					bodyLabel.append(el("span", "tq-field-label", "Prompt / details"));
					const bodyInput = document.createElement("textarea");
					bodyInput.className = "tq-textarea";
					bodyInput.rows = 4;
					bodyInput.placeholder = "What do you want to understand or ask about?";
					bodyInput.value = topic.body || "";
					bodyLabel.append(bodyInput);

					const tagLabel = el("label", "tq-field");
					tagLabel.append(el("span", "tq-field-label", "Tag (optional)"));
					const tagInput = document.createElement("input");
					tagInput.type = "text";
					tagInput.className = "tq-input";
					tagInput.placeholder = "e.g. math, physics, ee";
					tagInput.value = topic.tag || "";
					tagLabel.append(tagInput);

					const errorBox = el("div", "tq-error");
					const actions = el("div", "tq-dialog-actions");

					const cancelBtn = el("button", "tq-btn tq-btn-ghost", "Cancel");
					cancelBtn.type = "button";
					cancelBtn.addEventListener("click", () => dialogHandle?.dispose(), { signal });

					const saveBtn = el("button", "tq-btn tq-btn-primary", "Save");
					saveBtn.type = "submit";

					actions.append(cancelBtn, saveBtn);
					form.append(titleLabel, bodyLabel, tagLabel, errorBox, actions);

					form.addEventListener(
						"submit",
						async (ev) => {
							ev.preventDefault();
							errorBox.textContent = "";
							saveBtn.disabled = true;
							try {
								const res = await context.call("update", {
									id: topic.id,
									title: titleInput.value,
									body: bodyInput.value,
									tag: tagInput.value,
								});
								setState(res.state);
								dialogHandle?.dispose();
							} catch (err) {
								errorBox.textContent = err instanceof Error ? err.message : String(err);
							} finally {
								saveBtn.disabled = false;
							}
						},
						{ signal },
					);

					content.append(form);
					setTimeout(() => titleInput.focus(), 0);
				},
			},
			{ signal },
		);
	}

	function openBrainDumpDialog(signal) {
		const localAbort = new AbortController();
		const onOuterAbort = () => localAbort.abort();
		if (signal.aborted) return;
		signal.addEventListener("abort", onOuterAbort, { once: true });

		let dialogHandle = null;
		let dictationHandle = null;
		function cleanupDialog() {
			signal.removeEventListener("abort", onOuterAbort);
			if (dictationHandle) {
				try {
					dictationHandle.dispose();
				} catch {
					// Already disposed.
				}
				dictationHandle = null;
			}
			localAbort.abort();
		}

		dialogHandle = context.ui.openDialog(
			{
				title: "Brain dump",
				onClose: cleanupDialog,
				content: (content) => {
					const dSignal = localAbort.signal;
					const wrap = el("div", "tq-dump-wrap");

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

					const inputError = el("div", "tq-error");
					const inputActions = el("div", "tq-dialog-actions");
					const cancelBtn = el("button", "tq-btn tq-btn-ghost", "Cancel");
					cancelBtn.type = "button";
					cancelBtn.addEventListener(
						"click",
						() => {
							cleanupDialog();
							dialogHandle?.dispose();
						},
						{ signal: dSignal },
					);
					const extractBtn = el("button", "tq-btn tq-btn-primary", "Extract");
					extractBtn.type = "button";
					inputActions.append(cancelBtn, extractBtn);
					stepInput.append(micRow, textarea, inputError, inputActions);

					// Step 2: Review checklist
					const stepReview = el("div", "tq-dialog-form");
					stepReview.hidden = true;
					const previewList = el("div", "tq-dump-list");
					const reviewError = el("div", "tq-error");
					const reviewActions = el("div", "tq-dialog-actions");
					const backBtn = el("button", "tq-btn tq-btn-ghost", "Back");
					backBtn.type = "button";
					const addSelectedBtn = el("button", "tq-btn tq-btn-primary", "Add");
					addSelectedBtn.type = "button";
					reviewActions.append(backBtn, addSelectedBtn);
					stepReview.append(previewList, reviewError, reviewActions);

					wrap.append(stepInput, stepReview);
					content.append(wrap);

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
					let meterRaf = 0;
					let meterStream = null;
					let meterAudioCtx = null;
					let meterAnalyser = null;
					let meterData = null;
					let barLevels = new Float32Array(16).fill(0.14);

					function stopMeter() {
						meterActive = false;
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

						const color = getComputedStyle(wrap).color || "#f87171";
						waveCtx.fillStyle = meterAnalyser ? "#f87171" : color;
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
						wave.hidden = false;
						recText.hidden = true;
						recStatus.hidden = false;
						drawWave();
						if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
						try {
							const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
							if (!meterActive || dSignal.aborted) {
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
							if (meterActive && !dSignal.aborted) {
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
						dSignal.addEventListener(
							"abort",
							() => {
								stopMeter();
								micObserver?.disconnect();
							},
							{ once: true },
						);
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
							const row = el("label", "tq-dump-item");
							const cb = document.createElement("input");
							cb.type = "checkbox";
							cb.checked = selected.has(i);
							cb.addEventListener(
								"change",
								() => {
									if (cb.checked) selected.add(i);
									else selected.delete(i);
									addSelectedBtn.textContent = `Add (${selected.size})`;
									addSelectedBtn.disabled = selected.size === 0;
								},
								{ signal: dSignal },
							);
							const body = el("div", "tq-dump-item-body");
							const titleRow = el("div", "tq-dump-item-title-row");
							titleRow.append(el("strong", "tq-dump-item-title", item.title || "Untitled"));
							if (item.tag) {
								titleRow.append(el("span", "tq-tag", `#${item.tag}`));
							}
							body.append(titleRow);
							if (item.body) {
								body.append(el("div", "tq-dump-item-desc", item.body));
							}
							row.append(cb, body);
							previewList.append(row);
						}
						addSelectedBtn.textContent = `Add (${selected.size})`;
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
							const text = textarea.value.trim();
							if (!text) {
								inputError.textContent = "Dictate or type first.";
								return;
							}
							extractBtn.disabled = true;
							extractBtn.textContent = "Extracting...";
							try {
								const res = await context.call("extractFromTranscript", { text });
								if (dSignal.aborted) return;
								extracted = Array.isArray(res.topics) ? res.topics : [];
								selected = new Set(extracted.map((_, idx) => idx));
								stepInput.hidden = true;
								stepReview.hidden = false;
								renderPreview();
							} catch (err) {
								if (!dSignal.aborted) {
									inputError.textContent = err instanceof Error ? err.message : String(err);
								}
							} finally {
								extractBtn.disabled = false;
								extractBtn.textContent = "Extract";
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
								const res = await context.call("createMany", { items });
								setState(res.state);
								cleanupDialog();
								dialogHandle?.dispose();
							} catch (err) {
								reviewError.textContent = err instanceof Error ? err.message : String(err);
								addSelectedBtn.disabled = false;
							}
						},
						{ signal: dSignal },
					);

					setTimeout(() => textarea.focus(), 0);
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

			// Google Keep-style quick composer
			const composer = el("form", "tq-composer");
			let expanded = false;

			const titleInput = document.createElement("input");
			titleInput.type = "text";
			titleInput.className = "tq-composer-title";
			titleInput.placeholder = "Add a topic...";
			titleInput.autocomplete = "off";

			const bodyInput = document.createElement("textarea");
			bodyInput.className = "tq-composer-body";
			bodyInput.placeholder = "Prompt / notes";
			bodyInput.rows = 3;
			bodyInput.hidden = true;

			const composerFooter = el("div", "tq-composer-footer");
			composerFooter.hidden = true;

			const tagInput = document.createElement("input");
			tagInput.type = "text";
			tagInput.className = "tq-composer-tag";
			tagInput.placeholder = "Tag (optional)";
			tagInput.autocomplete = "off";

			const composerBtns = el("div", "tq-composer-btns");
			const closeBtn = el("button", "tq-btn tq-btn-ghost", "Close");
			closeBtn.type = "button";
			const addBtn = el("button", "tq-btn tq-btn-primary", "Add");
			addBtn.type = "submit";
			composerBtns.append(closeBtn, addBtn);
			composerFooter.append(tagInput, composerBtns);

			const composerError = el("div", "tq-error");
			composer.append(titleInput, bodyInput, composerError, composerFooter);

			function setExpanded(next) {
				expanded = next;
				composer.classList.toggle("is-expanded", expanded);
				bodyInput.hidden = !expanded;
				composerFooter.hidden = !expanded;
				titleInput.placeholder = expanded ? "Title" : "Add a topic...";
			}

			titleInput.addEventListener(
				"focus",
				() => {
					if (!expanded) setExpanded(true);
				},
				{ signal },
			);
			closeBtn.addEventListener(
				"click",
				() => {
					composerError.textContent = "";
					setExpanded(false);
				},
				{ signal },
			);

			composer.addEventListener(
				"submit",
				async (ev) => {
					ev.preventDefault();
					composerError.textContent = "";
					const title = titleInput.value.trim();
					const body = bodyInput.value.trim();
					const tag = tagInput.value.trim();
					if (!title && !body) {
						composerError.textContent = "Write a title or a prompt first.";
						return;
					}
					addBtn.disabled = true;
					try {
						const res = await context.call("create", { title, body, tag });
						setState(res.state);
						titleInput.value = "";
						bodyInput.value = "";
						tagInput.value = "";
						setExpanded(false);
					} catch (err) {
						composerError.textContent = err instanceof Error ? err.message : String(err);
					} finally {
						addBtn.disabled = false;
					}
				},
				{ signal },
			);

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

			// Floating Undo toast shown briefly after deleting a card
			const toast = el("div", "tq-toast");
			toast.hidden = true;
			let toastTimer = null;
			let lastDeleted = null;

			function hideToast() {
				if (toastTimer) {
					clearTimeout(toastTimer);
					toastTimer = null;
				}
				toast.hidden = true;
				toast.replaceChildren();
				lastDeleted = null;
			}

			function showUndoToast(deletedTopic) {
				if (toastTimer) clearTimeout(toastTimer);
				lastDeleted = deletedTopic;
				toast.replaceChildren();
				const label = (deletedTopic.title || formatPrompt(deletedTopic) || "Topic").slice(0, 32);
				toast.append(el("span", "tq-toast-text", `Deleted "${label}"`));
				const undoBtn = el("button", "tq-btn tq-btn-primary tq-btn-sm tq-toast-undo", "Undo");
				undoBtn.type = "button";
				undoBtn.addEventListener(
					"click",
					async () => {
						const topicToRestore = lastDeleted;
						hideToast();
						if (!topicToRestore) return;
						try {
							const res = await context.call("restore", { topic: topicToRestore });
							setState(res.state);
						} catch (err) {
							showStatus(err instanceof Error ? err.message : String(err));
						}
					},
					{ signal },
				);
				toast.append(undoBtn);
				toast.hidden = false;
				toastTimer = setTimeout(hideToast, 6000);
			}

			const composerRow = el("div", "tq-composer-row");
			composerRow.append(composer);
			const brainDumpBtn = el("button", "tq-btn tq-btn-outline tq-dump-trigger", "Brain dump");
			brainDumpBtn.type = "button";
			brainDumpBtn.title = "Dictate or ramble your thoughts and let AI turn them into topic cards";
			brainDumpBtn.addEventListener("click", () => openBrainDumpDialog(signal), { signal });
			composerRow.append(brainDumpBtn);

			root.append(composerRow, toolbar, tagRow, statusMsg, grid, toast);
			container.append(root);

			function getTopicStatus(topic) {
				if (topic.status === "started") return "in_progress";
				if (topic.status === "in_progress" || topic.status === "done") return topic.status;
				return "open";
			}

			function render() {
				const openCount = cachedState.topics.filter((t) => getTopicStatus(t) === "open").length;
				const inProgressCount = cachedState.topics.filter((t) => getTopicStatus(t) === "in_progress").length;
				const allCount = cachedState.topics.length;

				tabButtons.get("open").textContent = `To learn (${openCount})`;
				tabButtons.get("in_progress").textContent = `In progress (${inProgressCount})`;
				tabButtons.get("all").textContent = `All (${allCount})`;
				for (const [key, btn] of tabButtons) {
					btn.classList.toggle("is-active", filterStatus === key);
				}

				// Dynamic tag filter pills
				const tags = Array.from(
					new Set(cachedState.topics.map((t) => (t.tag || "").trim()).filter(Boolean)),
				).sort((a, b) => a.localeCompare(b));
				if (filterTag && !tags.includes(filterTag)) filterTag = "";

				if (tags.length === 0) {
					tagRow.hidden = true;
					tagRow.replaceChildren();
				} else {
					tagRow.hidden = false;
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
					cardContent.addEventListener("click", () => openEditDialog(topic, signal), { signal });
					cardContent.addEventListener(
						"keydown",
						(ev) => {
							if (ev.key === "Enter" || ev.key === " ") {
								ev.preventDefault();
								openEditDialog(topic, signal);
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
						meta.append(el("span", "tq-tag", `#${topic.tag}`));
					}
					if (topic.source === "tutor") {
						const bot = el("span", "tq-ai-icon");
						bot.title = "Generated by AI";
						bot.setAttribute("aria-label", "Generated by AI");
						bot.innerHTML =
							'<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
							'<path d="M12 8V4H8"/>' +
							'<rect width="16" height="12" x="4" y="8" rx="2"/>' +
							'<path d="M2 14h2"/>' +
							'<path d="M20 14h2"/>' +
							'<path d="M15 13v2"/>' +
							'<path d="M9 13v2"/>' +
							"</svg>";
						meta.append(bot);
					}

					const actions = el("div", "tq-card-actions");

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
					const ICON_DONE =
						'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
						'<circle cx="12" cy="12" r="10"/>' +
						'<path d="m9 12 2 2 4-4"/>' +
						"</svg>";
					const ICON_REOPEN =
						'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
						'<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>' +
						'<path d="M3 3v5h5"/>' +
						"</svg>";
					const ICON_TRASH =
						'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
						'<path d="M3 6h18"/>' +
						'<path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/>' +
						'<path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>' +
						"</svg>";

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

					// 3. Done / Reopen icon
					const doneBtn = el("button", isDone ? "tq-icon-btn is-active" : "tq-icon-btn");
					doneBtn.type = "button";
					doneBtn.title = isDone ? "Reopen" : "Mark done";
					doneBtn.setAttribute("aria-label", doneBtn.title);
					doneBtn.innerHTML = isDone ? ICON_REOPEN : ICON_DONE;
					doneBtn.addEventListener(
						"click",
						async (ev) => {
							ev.stopPropagation();
							const next = isDone ? "open" : "done";
							const res = await context.call("setStatus", { id: topic.id, status: next });
							setState(res.state);
						},
						{ signal },
					);

					// 4. Delete icon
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
							if (res.deleted) showUndoToast(res.deleted);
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
				if (statusTimer) clearTimeout(statusTimer);
				if (toastTimer) clearTimeout(toastTimer);
				listeners.delete(render);
				container.replaceChildren();
			};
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

	settingsWidget = context.registerSettings({
		rows: buildSettingsRows(cachedState.settings),
	});

	return () => {
		unsubscribeNotify();
		unsubscribeResync();
		if (settingsWidget) {
			settingsWidget.dispose();
			settingsWidget = null;
		}
		listeners.clear();
	};
}
