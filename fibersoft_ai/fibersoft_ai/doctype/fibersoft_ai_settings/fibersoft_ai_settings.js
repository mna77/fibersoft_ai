// Copyright (c) 2026, Fibersoft and contributors
// For license information, please see license.txt
// Fibersoft AI Settings: live preview of the launcher + chat, where it sits on desktop and phone, usage cards, tools.

const FAI_PREVIEW_FIELDS = [
	"assistant_name", "welcome_message", "launcher_icon", "greeting", "show_launcher", "launcher_style", "launcher_symbol",
	"launcher_label", "launcher_size", "launcher_opacity", "launcher_position", "panel_side", "offset_x", "offset_y",
	"show_on_mobile", "mobile_position", "mobile_size", "mobile_offset", "theme_preset", "theme_color", "header_style",
	"font_family", "corner_style", "text_size", "density", "user_bubble", "show_suggestions", "custom_suggestions",
	"composer_placeholder", "show_disclaimer", "disclaimer_text", "show_context_chip", "panel_size",
];

function fai_esc(s) {
	return frappe.utils.escape_html(s == null ? "" : String(s));
}

// tiny screen: where the launcher sits and which side the chat opens
function fai_screen_map(d, mobile) {
	const ui = fibersoft_ai.ui;
	let pos = d.launcher_position || "Bottom Right";
	if (mobile) {
		if (!cint(d.show_on_mobile)) {
			return `<div class="fai-map"><div class="fai-map-off">${ui.icon("eye-off", 16)}<span>${__("Hidden")}</span></div><small>${__("Phone")}</small></div>`;
		}
		if (d.mobile_position && d.mobile_position !== "Same as Desktop") pos = d.mobile_position;
	}
	const side = pos.includes("Left") ? "left" : pos.includes("Center") ? "center" : "right";
	const vert = pos.startsWith("Top") ? "top" : pos.startsWith("Middle") ? "middle" : "bottom";
	const W = mobile ? 74 : 200, H = mobile ? 130 : 124, k = mobile ? 0.5 : 0.3;
	const ox = Math.max(3, Math.round((mobile ? cint(d.mobile_offset ?? 14) : cint(d.offset_x ?? 22)) * k));
	const oy = Math.max(3, Math.round((mobile ? cint(d.mobile_offset ?? 14) : cint(d.offset_y ?? 22)) * k)) + (vert === "top" ? 10 : 0);
	const dot = {};
	if (side === "center") { dot.left = "50%"; dot.transform = "translateX(-50%)"; } else dot[side] = ox + "px";
	if (vert === "middle") { dot.top = "50%"; dot.transform = dot.transform ? "translate(-50%,-50%)" : "translateY(-50%)"; } else dot[vert] = oy + "px";
	const ps = d.panel_side || "Same Side as Launcher";
	const left = ps === "Left" || (ps === "Same Side as Launcher" && side === "left");
	const sheet = d.panel_size === "Side Sheet", center = d.panel_size === "Centered Window";
	const pan = mobile ? "" : center
		? `<i class="fai-map-pan" style="left:50%;top:26px;bottom:14px;width:90px;transform:translateX(-50%)"></i>`
		: `<i class="fai-map-pan" style="${left ? "left" : "right"}:${sheet ? 0 : 6}px;${sheet ? "top:12px;bottom:0;width:58px" : "width:46px"}"></i>`;
	const css = Object.entries(dot).map(([a, b]) => `${a}:${b}`).join(";");
	return `<div class="fai-map"><div class="fai-map-scr${mobile ? " fai-map-phone" : ""}" style="width:${W}px;height:${H}px">
		<i class="fai-map-bar"></i>${pan}<i class="fai-map-dot" style="${css}"></i></div>
		<small>${mobile ? __("Phone") : __("Desktop")} · ${fai_esc(__(pos))}</small></div>`;
}

frappe.ui.form.on("Fibersoft AI Settings", {
	refresh(frm) {
		frm.trigger("render_usage");
		frm.trigger("preview");
		frm.add_custom_button(__("Token Limits"), () => frappe.set_route("List", "Fibersoft AI Token Limit"), __("View"));
		frm.add_custom_button(__("Usage Report"), () => frappe.set_route("query-report", "Fibersoft AI Usage"), __("View"));
		frm.add_custom_button(__("Action Log"), () => frappe.set_route("List", "Fibersoft AI Action"), __("View"));
		frm.add_custom_button(__("Conversations"), () => frappe.set_route("List", "Fibersoft AI Conversation"), __("View"));
		frm.add_custom_button(__("Reset My Launcher Position"), () => {
			const w = window.fibersoft_ai_widget;
			if (w && w.launcher) w.launcher.resetSpot();
			else {
				localStorage.removeItem("fai:spot");
				sessionStorage.removeItem("fai:dismissed");
			}
			frappe.show_alert({ message: __("Launcher is back in its place"), indicator: "green" });
		}, __("Tools"));
		frm.add_custom_button(__("Test Answer Pop-up"), () => {
			const w = window.fibersoft_ai_widget;
			if (!w) return frappe.msgprint(__("Enable the assistant, save, and reload the page."));
			w.close();
			const keep = w.cfg;
			w.cfg = Object.assign({}, keep, frm.doc, { toast_when_closed: 1 });
			w.notifyReady(__("Here is your answer: sales this month are 12% higher than last month."), false, __("Sales this month vs last month"));
			w.cfg = keep;
		}, __("Tools"));
		frm.add_custom_button(__("Test Sound"), () => fibersoft_ai.ui && fibersoft_ai.ui.playSound(frm.doc.sound), __("Tools"));
		frm.add_custom_button(__("Open Assistant"), () => {
			if (window.fibersoft_ai_widget) window.fibersoft_ai_widget.open();
			else frappe.msgprint(__("Enable the assistant, save, and reload the page."));
		});
	},

	preview(frm) {
		const $w = frm.get_field("launcher_preview").$wrapper;
		const ui = window.fibersoft_ai && fibersoft_ai.ui;
		if (!ui) {
			$w.html(`<div class="text-muted small">${__("Preview loads after the page is reloaded.")}</div>`);
			return;
		}
		const d = frm.doc;
		const { primary, accent } = ui.themeColors(d);
		const radius = { Sharp: 6, Rounded: 12, "Extra Rounded": 18 }[d.corner_style] ?? 12;
		const icon = d.launcher_icon || "/assets/fibersoft_ai/images/fibersoft-ai.svg";
		const style = { "Logo Tile": "tile", Circle: "circle", "Rounded Square": "square", "Pill with Label": "pill", "Side Tab": "pill" }[d.launcher_style] || "tile";
		const px = { Small: 44, Medium: 54, Large: 64 }[d.launcher_size] || 54;
		const sym = style === "tile" || !d.launcher_symbol || d.launcher_symbol === "Logo"
			? `<img src="${fai_esc(icon)}" alt="">`
			: ui.icon(ui.SYMBOLS[d.launcher_symbol] || "sparkles", 24);
		const head = (d.header_style || "Light").toLowerCase();
		const name = fai_esc(d.assistant_name || "Fibersoft AI");
		const sugg = cint(d.show_suggestions)
			? [...String(d.custom_suggestions || "").split("\n").map((x) => x.trim()).filter(Boolean), __("Summarise this report"), __("Which customers have overdue payments?")]
				.slice(0, 2)
				.map((s, i) => `<span class="fai-suggest">${`<span class="fai-suggest-ic">${ui.icon(i ? "wallet" : "file-text", 15)}</span>`}<span class="fai-suggest-tx">${fai_esc(s)}</span></span>`)
				.join("")
			: "";
		$w.html(`<div class="fai-root fai-preview" style="--fai-primary:${primary};--fai-accent:${accent};--fai-radius:${radius}px;--fai-text-size:${{ Small: 12.5, Large: 14.5 }[d.text_size] || 13.5}px">
			<div class="fai-preview-stage">
				<section class="fai-panel fai-head-${head}">
					<header class="fai-header"><img class="fai-logo" src="${fai_esc(icon)}" alt="">
						<div class="fai-titles"><div class="fai-title">${name}</div><div class="fai-subtitle"><span class="fai-status-dot"></span><span>${__("Sharing: {0}", [__("Sales Invoice list")])}</span></div></div>
						<div class="fai-head-actions"><span class="fai-icon-btn">${ui.icon("history", 17)}</span><span class="fai-icon-btn">${ui.icon("square-pen", 17)}</span><span class="fai-icon-btn">${ui.icon("x", 18)}</span></div></header>
					<div class="fai-body"><div class="fai-welcome">
						<div class="fai-welcome-hero"><img src="${fai_esc(icon)}" alt=""><div><div class="fai-welcome-title">${cint(d.greeting) ? __("Good morning, {0}", [fai_esc(frappe.boot.user.first_name || "Ali")]) : name}</div>
						<div class="fai-welcome-text">${fai_esc((d.welcome_message || "").slice(0, 110))}${(d.welcome_message || "").length > 110 ? "…" : ""}</div></div></div>
						${sugg ? `<div class="fai-suggest-grid">${sugg}</div>` : ""}
						<div class="fai-msg fai-user${d.user_bubble === "Theme Colour" ? " fai-user-solid" : ""}"><div class="fai-bubble">${__("Sales this month vs last month?")}</div></div>
					</div></div>
					<footer class="fai-footer"><div class="fai-composer"><textarea rows="1" disabled placeholder="${fai_esc(d.composer_placeholder || "")}"></textarea>
						<div class="fai-composer-bar"><div class="fai-chips">${cint(d.show_context_chip) ? `<span class="fai-chip"><span class="fai-chip-ic">${ui.icon("eye", 13)}</span><span class="fai-chip-tx">${__("Sales Invoice list")}</span></span>` : ""}</div>
						<span class="fai-send">${ui.icon("send", 17)}</span></div></div>
						${cint(d.show_disclaimer) ? `<div class="fai-hint">${fai_esc(d.disclaimer_text || "")}</div>` : ""}</footer>
				</section>
				<div class="fai-preview-side">
					<div class="fai-preview-maps">${fai_screen_map(d, false)}${fai_screen_map(d, true)}</div>
					<div class="fai-preview-launch">
						${cint(d.show_launcher) ? `<span class="fai-launcher fai-ls-${style}" style="position:relative;width:${style === "pill" ? "auto" : px + "px"};height:${px}px;--fai-l-size:${px}px;opacity:${(flt(d.launcher_opacity) || 100) / 100}">
							<span class="fai-l-face fai-l-open">${sym}</span>${style === "pill" ? `<span class="fai-l-label">${fai_esc(d.launcher_label || "Ask AI")}</span>` : ""}<span class="fai-l-badge"></span></span>`
							: `<span class="fai-preview-note">${ui.icon("eye-off", 14)}${__("Launcher hidden — users open it with Ctrl + Shift + K")}</span>`}
					</div>
					<div class="fai-preview-note">${__("Theme")}: <b>${fai_esc(d.theme_preset || "")}</b> <i style="background:${primary}"></i><i style="background:${accent}"></i></div>
				</div>
			</div></div>`);
	},

	test_connection_btn(frm) {
		if (frm.is_dirty()) {
			frappe.msgprint(__("Please save the settings first."));
			return;
		}
		frappe.call({
			method: "fibersoft_ai.api.test_connection",
			freeze: true,
			freeze_message: __("Contacting Claude API..."),
			callback(r) {
				const m = r.message || {};
				frappe.msgprint({
					title: m.ok ? __("Connection successful") : __("Connection failed"),
					indicator: m.ok ? "green" : "red",
					message: frappe.utils.escape_html(m.message || ""),
				});
			},
		});
	},

	render_usage(frm) {
		const wrapper = frm.get_field("usage_html").$wrapper;
		const ui = window.fibersoft_ai && fibersoft_ai.ui;
		const ic = (n) => (ui ? ui.icon(n, 15) : "");
		wrapper.html(`<div class="text-muted small">${__("Loading usage...")}</div>`);
		frappe.call({
			method: "fibersoft_ai.api.get_usage_stats",
			callback(r) {
				const s = r.message || {};
				const rated = (s.good || 0) + (s.bad || 0);
				const card = (iconName, tone, label, value, sub, pct) => `
					<div class="fai-ucard">
						<div class="fai-ucard-head"><span class="fai-ucard-ic fai-tone-${tone}">${ic(iconName)}</span><span>${label}</span></div>
						<div class="fai-ucard-val">${value}</div>
						${pct !== undefined ? `<div class="fai-ucard-bar"><i style="width:${Math.min(100, pct)}%"></i></div>` : ""}
						<div class="fai-ucard-sub">${sub || ""}</div>
					</div>`;
				const budgetPct = s.budget ? (100 * (s.cost || 0)) / s.budget : undefined;
				const max = Math.max(1, ...(s.top_users || []).map((u) => u.tokens || 0));
				const top = (s.top_users || [])
					.map((u) => `<tr><td>${frappe.utils.escape_html(u.user)}</td><td class="text-right">${u.questions}</td>
						<td><div class="fai-ubar"><i style="width:${(100 * (u.tokens || 0)) / max}%"></i></div></td>
						<td class="text-right">${format_number(u.tokens || 0, null, 0)}</td><td class="text-right">$${(u.cost || 0).toFixed(4)}</td></tr>`)
					.join("");
				wrapper.html(`
					<div class="fai-ucards">
						${card("chat-bubble", "blue", __("Questions this month"), format_number(s.questions || 0, null, 0), __("{0} today", [s.questions_today || 0]))}
						${card("wallet", "amber", __("Estimated cost"), "$" + (s.cost || 0).toFixed(2), s.budget ? __("of ${0} budget", [s.budget]) : __("No budget cap"), budgetPct)}
						${card("bar-chart", "violet", __("Counted tokens"), format_number(s.tokens || 0, null, 0), __("Allocate in Token Limits"))}
						${card("users", "green", __("Active users"), s.users || 0, __("this month"))}
						${card("thumbs-up", "teal", __("Answer rating"), rated ? Math.round((100 * s.good) / rated) + "%" : "–", __("{0} rated", [rated]), rated ? (100 * s.good) / rated : undefined)}
						${card("check", "gray", __("Actions executed"), s.actions_executed || 0, __("{0} waiting for confirmation", [s.actions_pending || 0]))}
					</div>
					${top ? `<div class="fai-utable"><div class="fai-utable-head">${ic("trending-up")}${__("Top users this month")}</div>
						<table class="table table-sm"><thead><tr><th>${__("User")}</th><th class="text-right">${__("Questions")}</th><th style="width:30%"></th><th class="text-right">${__("Tokens")}</th><th class="text-right">${__("Cost")}</th></tr></thead><tbody>${top}</tbody></table></div>` : ""}
				`);
			},
		});
	},
});

FAI_PREVIEW_FIELDS.forEach((f) => frappe.ui.form.on("Fibersoft AI Settings", f, (frm) => frm.trigger("preview")));
