import { renderMarkdown, escapeHtml as esc } from "./markdown";
import { captureContext, describeContext, stripHtml } from "./context";
import { icon, suggestionIcon } from "./icons";
import { applyTheme, playSound } from "./theme";
import { Launcher, routeText } from "./launcher";

const API = "fibersoft_ai.api.";
const EVENT = "fibersoft_ai";
const POLL_MS = 1500;
const SIZES = { Compact: "compact", Standard: "standard", Wide: "wide", "Side Sheet": "sheet", "Centered Window": "center" };

const ACTION_LABELS = {
	Create: __("Create"),
	Update: __("Update"),
	Submit: __("Submit"),
	Cancel: __("Cancel"),
	Workflow: __("Workflow"),
	Comment: __("Comment"),
	Assign: __("Assign"),
};

const on = (v, d = 1) => {
	const n = parseInt(v, 10);
	return (Number.isFinite(n) ? n : d) === 1;
};

function storage(key, value) {
	try {
		if (value === undefined) return localStorage.getItem(key);
		if (value === null) localStorage.removeItem(key);
		else localStorage.setItem(key, value);
	} catch (e) {
		return null;
	}
}

function call(method, args = {}, opts = {}) {
	return new Promise((resolve, reject) => {
		frappe.call({
			method: API + method,
			args,
			type: opts.type || "POST",
			freeze: false,
			silent: !!opts.silent, // the chat shows the error itself, no extra pop-up
			callback: (r) => resolve(r.message),
			error: (r) => reject(r),
		});
	});
}

function greeting(name) {
	const h = new Date().getHours();
	const part = h < 12 ? __("Good morning") : h < 17 ? __("Good afternoon") : __("Good evening");
	return name ? `${part}, ${name}` : part;
}

export class FibersoftAI {
	constructor(cfg) {
		this.cfg = cfg;
		this.user = frappe.session.user;
		this.conversation = storage(`fai:conv:${this.user}`) || null;
		this.loadedConversation = null;
		this.busy = false;
		this.turn = null;
		const saved = storage("fai:ctx");
		this.includeContext = saved === null ? on(cfg.share_screen_by_default) : saved !== "0";
		this.lastError = null;
		this.selection = null;
		this.size = (on(cfg.remember_panel_size) && storage("fai:size")) || SIZES[cfg.panel_size] || "standard";
		this.maximized = storage("fai:max") === "1";
		applyTheme(cfg);
		this.make();
		this.bind();
		this.watchErrors();
		this.watchSelection();
		this.updateContextLabel();
		window.fibersoft_ai_widget = this;
	}

	// ------------------------------------------------------------------ DOM
	make() {
		const c = this.cfg;
		const name = esc(c.assistant_name);
		this.$root = $(`<div class="fai-root"></div>`).appendTo("body");
		this.launcher = new Launcher(c, this.$root, () => this.toggle());
		this.launcher.onMoved = () => this.placePanel();
		const head = (c.header_style || "Light").toLowerCase();
		this.$shade = $(`<div class="fai-shade"></div>`).appendTo(this.$root).on("click", () => this.close());
		this.$panel = $(`
<section class="fai-panel fai-head-${head}${c.density === "Compact" ? " fai-compact" : ""}" role="dialog" aria-label="${name}" hidden>
	<header class="fai-header">
		<img class="fai-logo" src="${esc(c.icon)}" alt="">
		<div class="fai-titles">
			<div class="fai-title">${name}</div>
			<div class="fai-subtitle"><span class="fai-status-dot"></span><span class="fai-ctx-label"></span></div>
		</div>
		<div class="fai-head-actions">
			${on(c.show_history_button) ? `<button class="fai-icon-btn" data-act="history" title="${__("Chat history")}">${icon("history", 17)}</button>` : ""}
			<button class="fai-icon-btn" data-act="new" title="${__("New chat")}">${icon("square-pen", 17)}</button>
			<button class="fai-icon-btn fai-hide-mobile" data-act="max" title="${__("Expand")}"></button>
			<button class="fai-icon-btn" data-act="close" title="${__("Close")} (Esc)">${icon("x", 18)}</button>
		</div>
	</header>
	<div class="fai-history" hidden>
		<div class="fai-history-head">
			<button class="fai-icon-btn" data-h="back" title="${__("Back to chat")}">${icon("arrow-left", 17)}</button>
			<label class="fai-history-search">${icon("search", 15)}<input type="search" placeholder="${__("Search your chats")}"></label>
		</div>
		<div class="fai-history-list"></div>
	</div>
	<div class="fai-body"><div class="fai-messages"></div></div>
	<button class="fai-jump" type="button" hidden title="${__("Jump to latest")}">${icon("arrow-down", 16)}</button>
	<footer class="fai-footer">
		<div class="fai-meter" hidden><div class="fai-meter-bar"><i></i></div><div class="fai-meter-text"></div></div>
		<div class="fai-composer">
			<textarea rows="1" placeholder="${esc(c.composer_placeholder || __("Ask about this screen, a record or a report…"))}" maxlength="8000"></textarea>
			<div class="fai-composer-bar">
				<div class="fai-chips">
					${on(c.show_context_chip) ? `<button class="fai-chip fai-chip-ctx" type="button" title="${__("Share this screen with the assistant")}"><span class="fai-chip-ic"></span><span class="fai-chip-tx"></span></button>` : ""}
					<button class="fai-chip fai-chip-sel" type="button" hidden title="${__("Remove selected text")}">${icon("text-select", 13)}<span class="fai-chip-tx"></span>${icon("x", 11)}</button>
				</div>
				${c.voice && (window.SpeechRecognition || window.webkitSpeechRecognition) ? `<button class="fai-icon-btn fai-mic" type="button" title="${__("Speak")}">${icon("mic", 17)}</button>` : ""}
				<button class="fai-send" type="button" title="${__("Send")}">${icon("send", 17)}</button>
			</div>
		</div>
		${on(c.show_disclaimer) ? `<div class="fai-hint">${esc(c.disclaimer_text || __("AI can make mistakes. Check important figures before acting on them."))}</div>` : ""}
	</footer>
</section>`).appendTo(this.$root);
		this.$messages = this.$panel.find(".fai-messages");
		this.$body = this.$panel.find(".fai-body");
		this.$input = this.$panel.find("textarea");
		this.$send = this.$panel.find(".fai-send");
		this.$history = this.$panel.find(".fai-history");
		this.$jump = this.$panel.find(".fai-jump");
		this.$toasts = $(`<div class="fai-toasts"></div>`).appendTo(this.$root);
		this.setSize(this.size, true);
		this.renderCtxChip();
	}

	bind() {
		this.$panel.find(".fai-head-actions").on("click", "button", (e) => {
			const act = $(e.currentTarget).data("act");
			if (act === "close") this.close();
			if (act === "new") this.newChat();
			if (act === "max") this.toggleMax();
			if (act === "history") this.toggleHistory();
		});
		this.$send.on("click", () => (this.busy ? this.stop() : this.send()));
		this.$input.on("keydown", (e) => {
			const enterSends = on(this.cfg.enter_to_send);
			if (e.key === "Enter" && !e.isComposing && ((enterSends && !e.shiftKey && !e.ctrlKey) || (!enterSends && (e.ctrlKey || e.metaKey)))) {
				e.preventDefault();
				if (!this.busy) this.send();
			}
			if (e.key === "Escape") this.close();
		});
		this.$input.on("input", () => this.autosize());
		this.$body.on("scroll", () => {
			const el = this.$body[0];
			// stop following the stream if the user scrolls up to read
			this.autoScroll = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
			this.$jump.prop("hidden", this.autoScroll);
		});
		this.$jump.on("click", () => this.scrollBottom(true));
		this.$panel.find(".fai-chip-ctx").on("click", () => {
			this.includeContext = !this.includeContext;
			storage("fai:ctx", this.includeContext ? "1" : "0");
			this.renderCtxChip();
			this.updateContextLabel();
		});
		this.$panel.find(".fai-chip-sel").on("click", () => {
			this.selection = null;
			this.renderSelChip();
		});
		this.$panel.find(".fai-mic").on("click", () => this.toggleVoice());
		this.$panel.on("click", "a[data-fai-internal]", (e) => {
			e.preventDefault();
			const href = $(e.currentTarget).attr("href");
			if (href.startsWith("/app/")) frappe.set_route(decodeURIComponent(href.slice(5)));
			else window.location.href = href;
			if (window.innerWidth < 640) this.close();
		});
		this.$messages.on("click", "[data-suggest]", (e) => {
			this.$input.val($(e.currentTarget).attr("data-suggest"));
			this.send();
		});
		this.$history.on("click", "[data-h=back]", () => this.toggleHistory(false));
		this.$history.on("input", "input", frappe.utils.debounce(() => this.loadHistory(), 300));
		this.$history.on("click", ".fai-history-item", (e) => {
			if ($(e.target).closest(".fai-history-tools").length) return;
			this.openConversation($(e.currentTarget).data("name"));
		});
		this.$history.on("click", "[data-hd]", (e) => {
			e.stopPropagation();
			const $item = $(e.currentTarget).closest(".fai-history-item");
			const name = $item.data("name");
			if ($(e.currentTarget).data("hd") === "rename") {
				frappe.prompt(
					{ fieldtype: "Data", label: __("Chat title"), fieldname: "title", default: $item.find(".fai-history-title").text(), reqd: 1 },
					(v) => call("rename_conversation", { conversation: name, title: v.title }).then(() => this.loadHistory()),
					__("Rename chat"),
					__("Save")
				);
				return;
			}
			frappe.confirm(__("Delete this chat?"), () =>
				call("delete_conversation", { conversation: name }).then(() => {
					if (name === this.conversation) this.newChat(true);
					this.loadHistory();
				})
			);
		});
		$(document).on("keydown.fai", (e) => {
			if (on(this.cfg.keyboard_shortcut) && (e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "K" || e.key === "k")) {
				e.preventDefault();
				this.toggle();
			}
			if (e.key === "Escape" && this.isOpen() && !$(".modal.show").length && !this.$panel[0].contains(document.activeElement)) this.close();
		});
		frappe.realtime.on(EVENT, (data) => !this.dead && this.onRealtime(data));
		const onRoute = () =>
			setTimeout(() => {
				if (this.dead) return;
				this.launcher.setRoute(routeText());
				this.updateContextLabel();
				if (on(this.cfg.close_on_navigation, 0) && this.isOpen()) this.close();
			}, 400);
		if (frappe.router && frappe.router.on) frappe.router.on("change", onRoute);
		$(document).on("page-change.fai form-refresh.fai", () => setTimeout(() => !this.dead && this.updateContextLabel(), 400));
		$(window).on("resize.fai", frappe.utils.debounce ? frappe.utils.debounce(() => this.placePanel(), 150) : () => this.placePanel());
	}

	watchErrors() {
		const self = this;
		const orig = frappe.msgprint;
		if (!orig || orig.__fai) return;
		const wrapped = function (msg, title) {
			try {
				let text = msg,
					t = title,
					indicator = "";
				if (msg && typeof msg === "object") {
					text = msg.message;
					t = msg.title || title;
					indicator = msg.indicator || "";
				}
				const plain = stripHtml(Array.isArray(text) ? text.join("\n") : text);
				if (plain && (indicator === "red" || /error|missing|not allowed|cannot|invalid|mandatory|required/i.test(`${t} ${plain}`))) {
					const w = window.fibersoft_ai_widget || self;
					w.lastError = { text: (t ? stripHtml(t) + ": " : "") + plain.slice(0, 2000), at: Date.now() };
				}
			} catch (e) {
				/* never break msgprint */
			}
			return orig.apply(this, arguments);
		};
		wrapped.__fai = true;
		frappe.msgprint = wrapped;
	}

	watchSelection() {
		this.onSelection = () => {
			if (this.dead) return;
			const sel = window.getSelection();
			if (!sel || sel.isCollapsed) return;
			const node = sel.anchorNode;
			if (node && this.$root[0].contains(node)) return;
			const text = sel.toString().trim();
			if (text.length >= 3) this.pendingSelection = { text: text.slice(0, 3000), at: Date.now() };
		};
		document.addEventListener("selectionchange", this.onSelection);
	}

	// ------------------------------------------------------------------ panel state
	isOpen() {
		return !this.$panel.prop("hidden");
	}

	toggle() {
		this.isOpen() ? this.close() : this.open();
	}

	open() {
		if (this.pendingSelection && Date.now() - this.pendingSelection.at < 60000) {
			this.selection = this.pendingSelection.text;
			this.pendingSelection = null;
		}
		this.placePanel();
		this.$panel.prop("hidden", false);
		this.$root.addClass("fai-open");
		this.$shade.toggleClass("fai-on", this.size === "center" && !this.maximized);
		this.launcher.setOpen(true, this.coversLauncher());
		this.updateContextLabel();
		this.renderSelChip();
		this.refreshUsage();
		if (this.conversation && this.loadedConversation !== this.conversation) this.openConversation(this.conversation);
		else if (!this.$messages.children().length) this.renderWelcome();
		setTimeout(() => this.$input.trigger("focus"), 60);
	}

	close() {
		this.$panel.prop("hidden", true);
		this.$root.removeClass("fai-open");
		this.$shade.removeClass("fai-on");
		this.launcher.setOpen(false);
		this.stopVoice();
	}

	coversLauncher() {
		return this.size === "sheet" || this.maximized;
	}

	setSize(size, quiet) {
		this.size = size;
		if (!quiet && on(this.cfg.remember_panel_size)) storage("fai:size", size);
		this.$panel.removeClass("fai-sz-compact fai-sz-standard fai-sz-wide fai-sz-sheet fai-sz-center").addClass("fai-sz-" + size);
		this.$panel.toggleClass("fai-max", this.maximized);
		this.$panel.find('[data-act="max"]').html(icon(this.maximized ? "minimize" : "maximize", 16)).attr("title", this.maximized ? __("Restore size") : __("Expand"));
		this.placePanel();
		if (this.launcher && this.isOpen()) this.launcher.setOpen(true, this.coversLauncher());
	}

	toggleMax() {
		this.maximized = !this.maximized;
		storage("fai:max", this.maximized ? "1" : "0");
		this.setSize(this.size, true);
		this.$shade.toggleClass("fai-on", this.isOpen() && this.size === "center" && !this.maximized);
	}

	// the panel opens on the launcher's side and keeps clear of it
	placePanel() {
		if (!this.$panel || !this.launcher) return;
		const ps = this.cfg.panel_side || "Same Side as Launcher";
		const left = ps === "Left" || (ps === "Same Side as Launcher" && this.launcher.side === "left");
		this.$panel.toggleClass("fai-left", left).toggleClass("fai-right", !left);
		const p = this.$panel[0];
		const gap = this.launcher.edgeGap();
		const sameSide = (left ? "left" : "right") === this.launcher.side || this.launcher.side === "center";
		const bottom = sameSide && this.launcher.vert === "bottom" ? gap : 16;
		const top = sameSide && this.launcher.vert === "top" ? gap : 16;
		p.style.setProperty("--fai-pb", bottom + "px");
		p.style.setProperty("--fai-pt", top + "px");
		p.style.setProperty("--fai-pz", String(Math.max(parseInt(this.cfg.z_index, 10) || 1035, 1035) + 26));
	}

	toggleHistory(force) {
		const show = force === undefined ? this.$history.prop("hidden") : force;
		this.$history.prop("hidden", !show);
		if (show) {
			this.loadHistory();
			setTimeout(() => this.$history.find("input").trigger("focus"), 50);
		}
	}

	newChat(quiet) {
		if (this.busy) return;
		this.conversation = null;
		this.loadedConversation = null;
		storage(`fai:conv:${this.user}`, null);
		this.$history.prop("hidden", true);
		this.$messages.empty();
		this.renderWelcome();
		if (!quiet) this.$input.trigger("focus");
	}

	autosize() {
		const el = this.$input[0];
		el.style.height = "auto";
		el.style.height = Math.min(el.scrollHeight, 180) + "px";
	}

	scrollBottom(force) {
		const el = this.$body[0];
		if (force) this.autoScroll = true;
		if (force || this.autoScroll !== false) el.scrollTop = el.scrollHeight;
		if (force) this.$jump.prop("hidden", true);
	}

	// ------------------------------------------------------------------ context
	currentContext() {
		return captureContext({ lastError: this.lastError, selection: this.selection });
	}

	updateContextLabel() {
		let label;
		try {
			label = describeContext(captureContext({}));
		} catch (e) {
			label = "";
		}
		this.contextLabel = label;
		this.$panel.find(".fai-ctx-label").text(this.includeContext ? __("Sharing: {0}", [label]) : __("Screen not shared"));
		this.$panel.find(".fai-status-dot").toggleClass("fai-off", !this.includeContext);
		this.renderCtxChip();
		if (this.isOpen() && this.$messages.find(".fai-welcome").length) this.renderWelcome();
	}

	renderCtxChip() {
		const chip = this.$panel.find(".fai-chip-ctx");
		chip.toggleClass("fai-chip-off", !this.includeContext);
		chip.find(".fai-chip-ic").html(icon(this.includeContext ? "eye" : "eye-off", 13));
		chip.find(".fai-chip-tx").text(this.includeContext ? this.contextLabel || __("This screen") : __("Screen not shared"));
	}

	renderSelChip() {
		const chip = this.$panel.find(".fai-chip-sel");
		chip.prop("hidden", !this.selection);
		if (this.selection) chip.find(".fai-chip-tx").text(__("Selected: {0}", [this.selection.slice(0, 26) + (this.selection.length > 26 ? "…" : "")]));
	}

	suggestions() {
		const ctx = captureContext({});
		const dt = ctx.doctype ? __(ctx.doctype) : "";
		const own = String(this.cfg.custom_suggestions || "").split("\n").map((x) => x.trim()).filter(Boolean);
		const s = [];
		if (ctx.view === "form" && !ctx.is_new) {
			s.push(__("Summarise this {0}", [dt]));
			if (ctx.docstatus === 0) s.push(__("Is anything missing before I can submit it?"));
			s.push(__("Who changed this and when?"));
			if (["Customer", "Supplier"].includes(ctx.doctype)) s.push(__("What is the outstanding balance and ageing?"));
			if (["Sales Invoice", "Purchase Invoice"].includes(ctx.doctype)) s.push(__("Has this been paid? Show payments."));
			if (ctx.doctype === "Item") s.push(__("Show current stock of this item by warehouse"));
		} else if (ctx.view === "form") {
			s.push(__("Help me fill this {0}", [dt]));
		} else if (ctx.view === "list" || ctx.view === "report_view") {
			s.push(__("Summarise these {0} records", [dt]));
			const meta = frappe.get_meta(ctx.doctype);
			const money = (meta?.fields || []).find((f) => f.fieldtype === "Currency" && f.in_list_view) || (meta?.fields || []).find((f) => f.fieldtype === "Currency");
			if ((meta?.fields || []).some((f) => f.fieldname === "status")) s.push(__("Totals by status"));
			if (money) s.push(__("Top 10 by {0} this month", [__(money.label)]));
			else s.push(__("How many were created this month?"));
		} else if (ctx.view === "query_report") {
			s.push(__("Summarise this report"));
			s.push(__("Show the top 10 rows and a chart"));
			s.push(__("Anything unusual I should look at?"));
		} else if (ctx.view === "workspace" || ctx.view === "dashboard") {
			s.push(__("Explain the numbers on this page"));
			s.push(__("What needs my attention today?"));
		}
		if (this.lastError && Date.now() - this.lastError.at < 15 * 60 * 1000) s.unshift(__("Explain the last error and how to fix it"));
		if (s.length < 3) {
			s.push(__("Sales this month vs last month"));
			s.push(__("Which customers have overdue payments?"));
			s.push(__("What can you help me with?"));
		}
		const n = Math.min(Math.max(parseInt(this.cfg.suggestion_count, 10) || 4, 1), 8);
		return [...new Set([...own, ...s])].slice(0, n);
	}

	renderWelcome() {
		const c = this.cfg;
		let warn = "";
		if (!c.configured) {
			warn = c.is_manager
				? `<div class="fai-warn">${icon("lock", 15)}<div>${__("Add your Claude API key in {0} to start.", [`<a href="/app/fibersoft-ai-settings" data-fai-internal="1">${__("Fibersoft AI Settings")}</a>`])}</div></div>`
				: `<div class="fai-warn">${icon("lock", 15)}<div>${__("The assistant is not configured yet. Please contact your System Manager.")}</div></div>`;
		}
		const sugg = on(c.show_suggestions)
			? `<div class="fai-suggest-head">${__("Try asking")}</div><div class="fai-suggest-grid">${this.suggestions()
					.map((s) => `<button class="fai-suggest" data-suggest="${esc(s)}"><span class="fai-suggest-ic">${icon(suggestionIcon(s), 15)}</span><span class="fai-suggest-tx">${esc(s)}</span>${icon("arrow-right", 14, "fai-suggest-go")}</button>`)
					.join("")}</div>`
			: "";
		const shared = this.includeContext && this.contextLabel
			? `<div class="fai-welcome-ctx">${icon("monitor", 14)}<span>${__("I can see: {0}", [`<b>${esc(this.contextLabel)}</b>`])}</span></div>`
			: "";
		this.$messages.html(`
			<div class="fai-welcome">
				<div class="fai-welcome-hero">
					<img src="${esc(c.icon)}" alt="">
					<div>
						<div class="fai-welcome-title">${on(c.greeting) ? esc(greeting(c.first_name)) : esc(c.assistant_name)}</div>
						<div class="fai-welcome-text">${esc(c.welcome_message || "")}</div>
					</div>
				</div>
				${warn}${shared}${sugg}
				<div class="fai-caps">
					<span>${icon("file-text", 13)}${__("Reads this screen")}</span>
					<span>${icon("bar-chart", 13)}${__("Totals & charts")}</span>
					${c.actions ? `<span>${icon("check", 13)}${__("Prepares changes — you confirm")}</span>` : `<span>${icon("search", 13)}${__("Finds records & reports")}</span>`}
				</div>
			</div>`);
	}

	// ------------------------------------------------------------------ history
	loadHistory() {
		const search = this.$history.find("input").val();
		const $list = this.$history.find(".fai-history-list").html(`<div class="fai-muted fai-center">${__("Loading…")}</div>`);
		call("list_conversations", { search }, { type: "GET" }).then((rows) => {
			if (!rows || !rows.length) {
				$list.html(`<div class="fai-empty">${icon("history", 26)}<div>${search ? __("No chats match") : __("No chats yet")}</div></div>`);
				return;
			}
			const today = frappe.datetime.get_today();
			const group = (d) => {
				const day = String(d || "").slice(0, 10);
				const diff = frappe.datetime.get_day_diff(today, day);
				if (diff <= 0) return __("Today");
				if (diff === 1) return __("Yesterday");
				if (diff < 7) return __("Previous 7 days");
				if (diff < 30) return __("Previous 30 days");
				return __("Older");
			};
			let last = null;
			$list.html(
				rows
					.map((r) => {
						const g = group(r.last_message_on);
						const head = g !== last ? `<div class="fai-history-group">${g}</div>` : "";
						last = g;
						return `${head}<div class="fai-history-item${r.name === this.conversation ? " active" : ""}" data-name="${esc(r.name)}">
							<div class="fai-history-tx"><div class="fai-history-title">${esc(r.title || __("Untitled"))}</div>
							<div class="fai-history-meta">${esc(frappe.datetime.prettyDate ? frappe.datetime.prettyDate(r.last_message_on) : r.last_message_on || "")}${r.message_count ? ` · ${r.message_count == 1 ? __("1 message") : __("{0} messages", [r.message_count])}` : ""}</div></div>
							<div class="fai-history-tools"><button class="fai-icon-btn" data-hd="rename" title="${__("Rename")}">${icon("pencil", 14)}</button><button class="fai-icon-btn" data-hd="delete" title="${__("Delete")}">${icon("trash", 14)}</button></div>
						</div>`;
					})
					.join("")
			);
		});
	}

	openConversation(name) {
		this.$history.prop("hidden", true);
		this.$messages.html(`<div class="fai-muted fai-center">${__("Loading chat…")}</div>`);
		call("get_conversation", { conversation: name }, { type: "GET" })
			.then((data) => {
				this.conversation = name;
				this.loadedConversation = name;
				storage(`fai:conv:${this.user}`, name);
				this.$messages.empty();
				(data.messages || []).forEach((m) => {
					if (m.role === "user") this.addUser(m.content);
					else if (m.role === "assistant") {
						const $m = this.addAssistant();
						this.finishAssistant($m, {
							text: m.content,
							error: m.status === "Error" ? m.error : null,
							actions: m.actions || [],
							message: m.name,
							feedback: m.feedback,
							steps: [],
						});
					} else if (m.role === "event") this.addEvent(m.content);
				});
				if (!this.$messages.children().length) this.renderWelcome();
				this.scrollBottom(true);
			})
			.catch(() => {
				storage(`fai:conv:${this.user}`, null);
				this.conversation = null;
				this.renderWelcome();
			});
	}

	// ------------------------------------------------------------------ messages
	addUser(text) {
		this.$messages.find(".fai-welcome").remove();
		const $m = $(`<div class="fai-msg fai-user${this.cfg.user_bubble === "Theme Colour" ? " fai-user-solid" : ""}"><div class="fai-bubble"></div></div>`);
		$m.find(".fai-bubble").text(text);
		this.$messages.append($m);
		this.scrollBottom(true);
		return $m;
	}

	addEvent(text) {
		this.$messages.append(`<div class="fai-event">${icon("check", 12)}<span>${esc(text)}</span></div>`);
	}

	addAssistant() {
		const $m = $(`
			<div class="fai-msg fai-assistant">
				<img class="fai-avatar" src="${esc(this.cfg.icon)}" alt="">
				<div class="fai-content">
					<div class="fai-steps" hidden></div>
					<div class="fai-text"><span class="fai-typing"><i></i><i></i><i></i></span></div>
					<div class="fai-actions"></div>
					<div class="fai-msg-foot" hidden></div>
				</div>
			</div>`);
		this.$messages.append($m);
		this.scrollBottom(true);
		return $m;
	}

	renderSteps($m, steps, live) {
		const $s = $m.find(".fai-steps");
		if (!steps || !steps.length) {
			$s.prop("hidden", true);
			return;
		}
		const running = steps.find((s) => s.status === "running");
		const done = steps.filter((s) => s.status !== "running").length;
		const mark = (s) =>
			s.status === "running" ? '<span class="fai-spin"></span>' : s.status === "error" ? icon("alert-circle", 13) : icon("check", 13);
		const list = steps.map((s) => `<li class="fai-step-${s.status}">${mark(s)}<span>${esc(s.label)}</span></li>`).join("");
		const head = live && running ? `<span class="fai-spin"></span><span>${esc(running.label)}…</span>` : `${icon("search", 13)}<span>${__("Checked {0} source(s)", [done])}</span>`;
		const open = $s.find("details").prop("open");
		$s.html(`<details${open ? " open" : ""}><summary>${head}${icon("arrow-down", 12, "fai-steps-caret")}</summary><ul>${list}</ul></details>`).prop("hidden", false);
	}

	renderText($m, text, streaming) {
		const $t = $m.find(".fai-text");
		if (!text) {
			if (!streaming) $t.html("");
			return;
		}
		$t.html(renderMarkdown(text) + (streaming ? '<span class="fai-caret"></span>' : ""));
		if (!streaming) this.enhance($t);
	}

	enhance($t) {
		$t.find(".fai-chart").each((_, el) => this.renderChart(el));
		$t.find(".fai-table-wrap").each((_, el) => {
			const $tools = $(`<div class="fai-table-tools"><button data-t="copy">${icon("copy", 12)}${__("Copy")}</button><button data-t="csv">${icon("download", 12)}CSV</button></div>`);
			$(el).after($tools);
			$tools.on("click", "button", (e) => {
				const rows = [...el.querySelectorAll("tr")].map((tr) => [...tr.children].map((td) => td.innerText.trim()));
				if ($(e.currentTarget).data("t") === "copy") {
					this.copy(rows.map((r) => r.join("\t")).join("\n"));
				} else {
					const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
					const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
					const a = document.createElement("a");
					a.href = URL.createObjectURL(blob);
					a.download = "fibersoft-ai-table.csv";
					document.body.appendChild(a);
					a.click();
					setTimeout(() => {
						URL.revokeObjectURL(a.href);
						a.remove();
					}, 500);
				}
			});
		});
		$t.find("pre.fai-code").each((_, el) => {
			const $b = $(`<button class="fai-code-copy" title="${__("Copy")}">${icon("copy", 13)}</button>`);
			$(el).addClass("fai-code-wrap").append($b);
			$b.on("click", () => this.copy(el.querySelector("code")?.innerText || el.innerText));
		});
	}

	renderChart(el) {
		let spec;
		try {
			spec = JSON.parse(el.getAttribute("data-chart"));
		} catch (e) {
			el.outerHTML = `<pre class="fai-code"><code>${esc(el.getAttribute("data-chart") || "")}</code></pre>`;
			return;
		}
		const type = ["bar", "line", "pie", "percentage", "donut"].includes(spec.type) ? spec.type : "bar";
		const datasets = (spec.datasets || []).map((d) => ({ name: String(d.name || ""), values: (d.values || []).map((v) => Number(v) || 0) }));
		if (!spec.labels || !datasets.length) {
			el.remove();
			return;
		}
		const $card = $(`<div class="fai-chart-card">${spec.title ? `<div class="fai-chart-title">${icon(type === "line" ? "trending-up" : ["pie", "donut", "percentage"].includes(type) ? "pie-chart" : "bar-chart", 14)}${esc(spec.title)}</div>` : ""}</div>`);
		$(el).before($card);
		$card.append(el);
		try {
			const { primary, accent } = applyTheme(this.cfg);
			// eslint-disable-next-line no-new
			new frappe.Chart(el, {
				data: { labels: spec.labels.map(String), datasets },
				type,
				height: 230,
				colors: [accent, primary === accent ? "#737373" : primary, "#a3a3a3", "#d4d4d4", "#525252", "#94a3b8", "#cbd5e1"],
				axisOptions: { xIsSeries: type === "line", shortenYAxisNumbers: datasets.some((d) => d.values.some((v) => Math.abs(v) >= 10000)) ? 1 : 0 },
				tooltipOptions: { formatTooltipY: (d) => (typeof d === "number" ? format_number(d, null, 2) : d) },
			});
		} catch (e) {
			el.innerHTML = `<div class="fai-muted">${__("Could not draw chart")}</div>`;
		}
	}

	finishAssistant($m, state) {
		$m.find(".fai-typing").remove();
		this.renderSteps($m, state.steps, false);
		if (state.error) {
			$m.find(".fai-text").html(`<div class="fai-error">${icon("alert-circle", 15)}<div>${esc(state.error)}</div></div>`);
		} else {
			this.renderText($m, state.text || "", false);
			if (!state.text && !(state.actions || []).length) $m.find(".fai-text").html(`<span class="fai-muted">${__("(no answer)")}</span>`);
		}
		this.renderActions($m, state.actions || []);
		const $f = $m.find(".fai-msg-foot").empty();
		if (state.message || state.error) {
			if (state.message) $m.attr("data-message", state.message);
			if (state.text) $f.append(`<button class="fai-foot-btn" data-f="copy" title="${__("Copy answer")}">${icon("copy", 14)}</button>`);
			if (state.message) {
				$f.append(`<button class="fai-foot-btn${state.feedback === "Good" ? " on" : ""}" data-f="Good" title="${__("Helpful")}">${icon("thumbs-up", 14)}</button>`);
				$f.append(`<button class="fai-foot-btn${state.feedback === "Bad" ? " on" : ""}" data-f="Bad" title="${__("Not helpful")}">${icon("thumbs-down", 14)}</button>`);
			}
			if (state.error && state.retry_text) $f.append(`<button class="fai-foot-btn fai-foot-retry" data-f="retry" title="${__("Try again")}">${icon("retry", 14)}<span>${__("Try again")}</span></button>`);
			if (on(this.cfg.show_answer_usage) && state.usage && state.usage.billable_tokens) {
				const cost = this.cfg.is_manager ? ` · $${Number(state.usage.cost_usd || 0).toFixed(4)}` : "";
				$f.append(`<span class="fai-usage" title="${__("Counted tokens for this answer")}">${format_number(state.usage.billable_tokens, null, 0)} ${__("tokens")}${cost}</span>`);
			}
			$f.prop("hidden", !$f.children().length);
			$f.off("click").on("click", "button", (e) => {
				const f = $(e.currentTarget).data("f");
				if (f === "copy") return this.copy(state.text || "");
				if (f === "retry") {
					this.$input.val(state.retry_text);
					return this.send();
				}
				const btn = $(e.currentTarget);
				const turnOff = btn.hasClass("on");
				const send = (note) =>
					call("set_feedback", { message: state.message, feedback: turnOff ? "" : f, note }).then(() => {
						$f.find('[data-f="Good"],[data-f="Bad"]').removeClass("on");
						if (!turnOff) btn.addClass("on");
						if (!turnOff) frappe.show_alert({ message: __("Thanks for the feedback"), indicator: "green" }, 2);
					});
				if (f === "Bad" && !turnOff) {
					frappe.prompt(
						{ fieldtype: "Small Text", label: __("What was wrong? (optional)"), fieldname: "note" },
						(v) => send(v.note),
						__("Feedback"),
						__("Send")
					);
				} else send();
			});
		}
		this.scrollBottom();
	}

	// ------------------------------------------------------------------ actions
	renderActions($m, actions) {
		const $a = $m.find(".fai-actions");
		const existing = new Set($a.children().map((_, el) => el.dataset.action).get());
		actions.forEach((a) => {
			if (existing.has(a.name)) {
				this.updateActionCard($a.find(`[data-action="${a.name}"]`), a);
				return;
			}
			const $card = $(`<div class="fai-action" data-action="${esc(a.name)}"></div>`);
			$a.append($card);
			this.updateActionCard($card, a);
		});
	}

	previewHtml(preview) {
		if (!preview || typeof preview !== "object") return "";
		const val = (v) => {
			if (Array.isArray(v)) {
				if (v.length && typeof v[0] === "object") {
					const keys = [...new Set(v.flatMap((r) => Object.keys(r)))].slice(0, 6);
					return `<table class="fai-mini"><tr>${keys.map((k) => `<th>${esc(k)}</th>`).join("")}</tr>${v
						.slice(0, 20)
						.map((r) => `<tr>${keys.map((k) => `<td>${esc(r[k] ?? "")}</td>`).join("")}</tr>`)
						.join("")}</table>`;
				}
				return esc(v.join(", "));
			}
			if (v && typeof v === "object") {
				if ("from" in v || "to" in v) return `<span class="fai-from">${esc(v.from ?? "—")}</span> ${icon("arrow-right", 12)} <b>${esc(v.to ?? "—")}</b>`;
				return `<div class="fai-kv">${Object.entries(v).map(([k, x]) => `<div><span>${esc(k)}</span><div>${val(x)}</div></div>`).join("")}</div>`;
			}
			return esc(typeof v === "number" ? format_number(v, null, 2) : v ?? "");
		};
		const parts = [];
		Object.entries(preview).forEach(([k, v]) => {
			if (["values", "changes", "calculated", "calculated_after_change"].includes(k) && v && typeof v === "object") {
				const title = { values: __("Values"), changes: __("Changes"), calculated: __("Calculated by system"), calculated_after_change: __("After change") }[k];
				parts.push(`<div class="fai-preview-sec"><div class="fai-preview-title">${title}</div>${val(v)}</div>`);
			} else {
				parts.push(`<div class="fai-kv"><div><span>${esc(frappe.unscrub ? frappe.unscrub(k) : k)}</span><div>${val(v)}</div></div></div>`);
			}
		});
		return parts.join("");
	}

	updateActionCard($card, a) {
		const statusClass = { Pending: "pending", Executed: "done", Rejected: "muted", Failed: "failed", Expired: "muted", Undone: "muted" }[a.status] || "pending";
		const gone = a.action_type === "Create" && a.status === "Undone";
		const link = a.url && a.reference_name && !gone ? `<a href="${esc(a.url)}" data-fai-internal="1">${esc(a.reference_name)}</a>` : esc(a.reference_name || "");
		let buttons = "";
		if (a.status === "Pending") {
			buttons = `<button class="fai-btn fai-btn-primary" data-do="execute">${icon("check", 14)}${__("Confirm")}</button><button class="fai-btn" data-do="reject">${__("Reject")}</button>`;
		} else if (a.status === "Executed" && a.undoable) {
			buttons = `<button class="fai-btn" data-do="undo">${icon("retry", 14)}${__("Undo")}</button>`;
		}
		$card.attr("class", `fai-action fai-action-${statusClass}`).html(`
			<div class="fai-action-head">
				<span class="fai-badge">${esc(ACTION_LABELS[a.action_type] || a.action_type)}</span>
				<span class="fai-action-dt">${esc(__(a.reference_doctype || ""))} ${link}</span>
				<span class="fai-action-status fai-st-${statusClass}">${esc(__(a.status))}</span>
			</div>
			<div class="fai-action-summary">${esc(a.summary || "")}</div>
			${a.status === "Pending" ? `<div class="fai-action-preview">${this.previewHtml(a.preview)}</div>` : ""}
			${a.warnings && a.status === "Pending" ? `<div class="fai-action-notes">${icon("alert-triangle", 13)}<span>${esc(a.warnings)}</span></div>` : ""}
			${a.result || a.error ? `<div class="fai-action-result">${esc(a.error || a.result)}</div>` : ""}
			${buttons ? `<div class="fai-action-btns">${buttons}</div>` : ""}`);
		$card.find("[data-do]").on("click", (e) => this.actOn($card, a, $(e.currentTarget).data("do")));
	}

	actOn($card, a, what) {
		const run = () => {
			$card.find("button").prop("disabled", true);
			const method = { execute: "execute_action", reject: "reject_action", undo: "undo_action" }[what];
			call(method, { action: a.name })
				.then((view) => {
					this.updateActionCard($card, view);
					if (what === "execute" && view.status === "Executed") {
						frappe.show_alert({ message: view.result || __("Done"), indicator: "green" });
						if (window.cur_frm && cur_frm.doctype === view.reference_doctype && cur_frm.docname === view.reference_name) cur_frm.reload_doc();
						if (window.cur_list && cur_list.doctype === view.reference_doctype) cur_list.refresh();
					}
					if (view.status === "Failed") frappe.show_alert({ message: __("Action failed"), indicator: "red" });
				})
				.catch(() => $card.find("button").prop("disabled", false));
		};
		if (what === "execute" && ["Submit", "Cancel", "Workflow"].includes(a.action_type)) {
			frappe.confirm(__("Please confirm: {0}", [esc(a.summary || a.action_type)]), run);
		} else run();
	}

	// ------------------------------------------------------------------ send / stream
	send() {
		const text = (this.$input.val() || "").trim();
		if (!text || this.busy) return;
		if (!this.cfg.configured) {
			this.renderWelcome();
			return;
		}
		const context = this.includeContext ? this.currentContext() : null;
		this.$input.val("");
		this.autosize();
		this.addUser(text);
		const $m = this.addAssistant();
		this.setBusy(true);
		this.selection = null;
		this.renderSelChip();
		this.turn = { id: null, $m, text: "", lastEvent: 0, done: false, question: text };

		call("send_message", { message: text, conversation: this.conversation, context: context ? JSON.stringify(context) : null }, { silent: true })
			.then((r) => {
				this.conversation = r.conversation;
				this.loadedConversation = r.conversation;
				storage(`fai:conv:${this.user}`, r.conversation);
				this.turn.id = r.turn_id;
				if (r.mode === "sync") return this.finishTurn(r.state);
				this.startPolling();
			})
			.catch((err) => {
				let msg = __("Could not send your message.");
				try {
					const sm = JSON.parse(err?._server_messages || "[]");
					if (sm.length) msg = stripHtml(JSON.parse(sm[0]).message);
				} catch (e) {
					/* keep default */
				}
				this.finishAssistant($m, { error: msg, steps: [], retry_text: text });
				this.setBusy(false);
				this.turn = null;
				this.refreshUsage();
			});
	}

	setBusy(busy) {
		this.busy = busy;
		this.$send.html(icon(busy ? "stop" : "send", 17)).attr("title", busy ? __("Stop") : __("Send")).toggleClass("fai-stop", busy);
		this.$panel.find(".fai-status-dot").toggleClass("fai-thinking", busy);
	}

	stop() {
		if (this.turn && this.turn.id) call("cancel_turn", { turn_id: this.turn.id });
	}

	startPolling() {
		clearInterval(this.pollTimer);
		const started = Date.now();
		this.pollTimer = setInterval(() => {
			const t = this.turn;
			if (!t || t.done || this.dead) return clearInterval(this.pollTimer);
			if (Date.now() - t.lastEvent < 2500) return; // realtime is flowing
			if (Date.now() - started > 15 * 60 * 1000) {
				clearInterval(this.pollTimer);
				return this.finishTurn({ status: "error", error: __("The answer took too long. Please try again."), steps: [] });
			}
			call("get_turn", { turn_id: t.id }, { type: "GET" })
				.then((state) => {
					if (!state || this.turn !== t || t.done) return;
					if (state.status === "done" || state.status === "error") this.finishTurn(state);
					else this.applyProgress(state);
				})
				.catch(() => {});
		}, POLL_MS);
	}

	onRealtime(data) {
		const t = this.turn;
		if (!t || !data || data.turn_id !== t.id || t.done) return;
		t.lastEvent = Date.now();
		if (data.type === "delta") this.applyProgress({ text: data.text });
		else if (data.type === "step") this.applyProgress({ steps: data.steps, actions: data.actions });
		else if (data.type === "done") this.finishTurn(data.state);
	}

	applyProgress(state) {
		const t = this.turn;
		if (!t) return;
		if (state.steps) this.renderSteps(t.$m, state.steps, true);
		if (state.actions && state.actions.length) this.renderActions(t.$m, state.actions);
		if (typeof state.text === "string" && state.text.length >= t.text.length && state.text !== t.text) {
			t.text = state.text;
			if (!t.raf) {
				t.raf = requestAnimationFrame(() => {
					t.raf = null;
					if (t.done) return;
					t.$m.find(".fai-typing").remove();
					this.renderText(t.$m, t.text, true);
					this.scrollBottom();
				});
			}
		}
	}

	finishTurn(state) {
		const t = this.turn;
		if (!t || t.done) return;
		t.done = true;
		clearInterval(this.pollTimer);
		state = state || {};
		const failed = state.status === "error";
		this.finishAssistant(t.$m, {
			text: state.text || t.text,
			error: failed ? state.error || __("Something went wrong") : null,
			actions: state.actions || [],
			steps: state.steps || [],
			message: state.message,
			usage: state.usage,
			retry_text: t.question,
		});
		this.setBusy(false);
		this.turn = null;
		this.refreshUsage();
		if (!this.isOpen() || document.hidden) this.notifyReady(state.text || t.text, failed, t.question);
	}

	// answer arrived while the chat was closed (or the tab is in the background)
	notifyReady(text, failed, question) {
		const c = this.cfg;
		if (!this.isOpen()) this.launcher.setBadge(true);
		if (on(c.notify_sound, 0)) playSound(c.sound);
		const plain = stripHtml(renderMarkdown(text || "")).replace(/\s+/g, " ").trim();
		const title = failed ? __("{0} could not answer", [c.assistant_name]) : __("{0} answered", [c.assistant_name]);
		if (on(c.desktop_notification, 0) && document.hidden && window.Notification) {
			const show = () => {
				try {
					const n = new Notification(title, { body: plain.slice(0, 160) || question, icon: c.icon, tag: "fibersoft-ai" });
					n.onclick = () => {
						window.focus();
						this.open();
						n.close();
					};
				} catch (e) {
					/* not available */
				}
			};
			if (Notification.permission === "granted") show();
			else if (Notification.permission === "default") Notification.requestPermission().then((p) => p === "granted" && show());
		}
		if (on(c.toast_when_closed) && !this.isOpen()) {
			const $t = $(`<div class="fai-toast${failed ? " fai-toast-err" : ""}">
				<img src="${esc(c.icon)}" alt="">
				<div class="fai-toast-tx"><b>${esc(title)}</b><span>${esc(plain.slice(0, 120) || question)}</span></div>
				<button class="fai-btn fai-btn-primary fai-toast-open">${__("Open")}</button>
				<button class="fai-icon-btn fai-toast-x" title="${__("Dismiss")}">${icon("x", 14)}</button>
			</div>`).appendTo(this.$toasts);
			const kill = () => $t.addClass("fai-toast-out") && setTimeout(() => $t.remove(), 200);
			$t.find(".fai-toast-open").on("click", () => {
				kill();
				this.open();
			});
			$t.find(".fai-toast-x").on("click", kill);
			setTimeout(kill, 9000);
		}
	}

	// ------------------------------------------------------------------ token allocation meter
	refreshUsage() {
		if (!on(this.cfg.show_token_meter)) return;
		call("get_my_usage", {}, { type: "GET" })
			.then((st) => this.renderUsage(st))
			.catch(() => {});
	}

	renderUsage(st) {
		const $m = this.$panel.find(".fai-meter");
		if (!st || !st.has_limits) {
			$m.prop("hidden", true);
			return;
		}
		const names = { daily: __("Today"), weekly: __("This week"), monthly: __("This month") };
		// show the allocation closest to running out
		const [key, e] = Object.entries(st.periods)
			.filter(([, v]) => v.limit)
			.sort((a, b) => b[1].percent - a[1].percent)[0];
		const pct = Math.min(e.percent, 100);
		const fmt = (n) => format_number(n || 0, null, 0);
		$m.toggleClass("fai-meter-warn", pct >= 75 && pct < 100).toggleClass("fai-meter-full", pct >= 100);
		$m.find(".fai-meter-text").html(
			pct >= 100
				? __("{0}: token allocation used up. Resets {1}.", [names[key], esc(e.resets)])
				: __("{0}: {1} of {2} tokens used ({3}%)", [names[key], fmt(e.used), fmt(e.limit), e.percent])
		);
		$m.find(".fai-meter-bar i").css("width", pct + "%");
		$m.attr("title", Object.entries(st.periods).filter(([, v]) => v.limit).map(([k, v]) => `${names[k]}: ${fmt(v.used)} / ${fmt(v.limit)}`).join("\n"));
		$m.prop("hidden", false);
	}

	// ------------------------------------------------------------------ voice
	toggleVoice() {
		if (this.recognition) return this.stopVoice();
		const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
		if (!SR) return;
		const rec = new SR();
		const lang = (frappe.boot.lang || "en").toLowerCase();
		rec.lang = lang.startsWith("ur") ? "ur-PK" : navigator.language || "en-US";
		rec.interimResults = true;
		rec.continuous = false;
		const base = this.$input.val() ? this.$input.val() + " " : "";
		rec.onresult = (e) => {
			let text = "";
			for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
			this.$input.val(base + text);
			this.autosize();
		};
		rec.onend = () => this.stopVoice();
		rec.onerror = () => this.stopVoice();
		this.recognition = rec;
		this.$panel.find(".fai-mic").addClass("fai-recording");
		rec.start();
	}

	stopVoice() {
		if (this.recognition) {
			try {
				this.recognition.stop();
			} catch (e) {
				/* ignore */
			}
		}
		this.recognition = null;
		this.$panel && this.$panel.find(".fai-mic").removeClass("fai-recording");
	}

	copy(text) {
		const done = () => frappe.show_alert({ message: __("Copied"), indicator: "green" }, 2);
		if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done);
		else {
			const ta = document.createElement("textarea");
			ta.value = text;
			document.body.appendChild(ta);
			ta.select();
			document.execCommand("copy");
			ta.remove();
			done();
		}
	}

	// ------------------------------------------------------------------ teardown (settings changed)
	destroy() {
		this.dead = true;
		clearInterval(this.pollTimer);
		this.stopVoice();
		$(document).off(".fai");
		$(window).off(".fai");
		document.removeEventListener("selectionchange", this.onSelection);
		this.launcher.destroy();
		this.$root.remove();
		if (window.fibersoft_ai_widget === this) window.fibersoft_ai_widget = null;
	}
}
