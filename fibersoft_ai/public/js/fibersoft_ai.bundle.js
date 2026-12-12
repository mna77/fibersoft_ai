// Fibersoft AI - launcher + chat panel on every desk page.
import { FibersoftAI } from "./fibersoft_ai/widget";
import { icon, SYMBOLS } from "./fibersoft_ai/icons";
import { THEMES, themeColors, playSound } from "./fibersoft_ai/theme";

frappe.provide("fibersoft_ai");
fibersoft_ai.FibersoftAI = FibersoftAI;
// used by the Settings page preview
fibersoft_ai.ui = { icon, SYMBOLS, THEMES, themeColors, playSound };

function create(cfg) {
	if (!cfg || !cfg.allowed) return null;
	try {
		return new FibersoftAI(cfg);
	} catch (e) {
		// a problem in the assistant must never stop the desk from working
		console.error("Fibersoft AI failed to start", e);
		return null;
	}
}

// Settings saved by an admin: rebuild the launcher and chat for everyone who has the desk open
fibersoft_ai.reload = () =>
	frappe.call({ method: "fibersoft_ai.api.get_config", type: "GET" }).then((r) => {
		const cfg = r && r.message;
		if (!cfg) return;
		frappe.boot.fibersoft_ai = cfg;
		const old = window.fibersoft_ai_widget;
		const wasOpen = old && old.isOpen && old.isOpen();
		if (old && old.busy) return; // don't interrupt an answer; the new look applies on next load
		try {
			old && old.destroy();
		} catch (e) {
			console.warn("Fibersoft AI:", e);
		}
		const w = create(cfg);
		if (w && wasOpen) w.open();
	});

function start(attempt = 0) {
	const ready = window.frappe && frappe.boot && frappe.session && frappe.session.user && document.body && window.$ && frappe.realtime;
	if (!ready) {
		if (attempt < 150) setTimeout(() => start(attempt + 1), 200);
		return;
	}
	if (window.fibersoft_ai_widget || frappe.session.user === "Guest") return;
	try {
		frappe.realtime.on("fibersoft_ai_settings", () => fibersoft_ai.reload());
	} catch (e) {
		/* realtime is optional */
	}
	create(frappe.boot.fibersoft_ai);
}

$(document).ready(() => start());
