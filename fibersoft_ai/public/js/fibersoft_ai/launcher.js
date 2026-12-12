// The floating launcher: placement, mobile rules, dragging, visibility, entrance and stacking next to other
// floating buttons (e.g. the Help Desk button). Every position property is set with priority, so no other
// stylesheet on the desk can move it.
import { escapeHtml as esc } from "./markdown";
import { icon, SYMBOLS } from "./icons";

const SIZES = { Small: 44, Medium: 54, Large: 64 };
const OTHER_FLOATING = ".fhd-fab, [data-floating-launcher]:not(.fai-launcher)";

const int = (v, d) => {
	const n = parseInt(v, 10);
	return Number.isFinite(n) ? n : d;
};

function store(area, key, value) {
	try {
		const s = window[area];
		if (value === undefined) return s.getItem(key);
		if (value === null) s.removeItem(key);
		else s.setItem(key, value);
	} catch (e) {
		return null;
	}
}

export function routeText() {
	// never throws, even while the router has no route yet
	try {
		const r = frappe.get_route && frappe.get_route();
		if (Array.isArray(r)) return r.filter((x) => x != null).join("/");
	} catch (e) {
		/* ignore */
	}
	return "";
}

export class Launcher {
	constructor(cfg, $root, onClick) {
		this.cfg = cfg;
		this.$root = $root;
		this.onClick = onClick;
		this.style = { "Logo Tile": "tile", Circle: "circle", "Rounded Square": "square", "Pill with Label": "pill", "Side Tab": "tab" }[cfg.launcher_style] || "tile";
		this.make();
		this.place();
		this.bind();
		this.enter();
	}

	make() {
		const c = this.cfg;
		const label = esc(c.launcher_label || c.assistant_name || __("Ask AI"));
		const tip = int(c.show_tooltip, 1) && !["pill", "tab"].includes(this.style)
			? `<span class="fai-tip">${label}${int(c.keyboard_shortcut, 1) ? ' <kbd>Ctrl Shift K</kbd>' : ""}</span>`
			: "";
		this.$el = $(`<button type="button" class="fai-launcher fai-ls-${this.style}" data-floating-launcher="fibersoft-ai" aria-label="${label}">
			<span class="fai-l-face fai-l-open">${this.symbol()}</span>
			<span class="fai-l-face fai-l-close">${icon("x", 22)}</span>
			${["pill", "tab"].includes(this.style) ? `<span class="fai-l-label">${label}</span>` : ""}
			${tip}
			${int(c.user_can_dismiss, 0) ? `<span class="fai-l-dismiss" role="button" title="${__("Hide until next login")}">${icon("x", 11)}</span>` : ""}
			<span class="fai-l-badge" hidden></span>
		</button>`).appendTo(this.$root);
	}

	symbol() {
		const c = this.cfg;
		const sym = c.launcher_symbol || "Logo";
		if (this.style === "tile" || sym === "Logo") return `<img src="${esc(c.icon)}" alt="" draggable="false">`;
		return icon(SYMBOLS[sym] || "sparkles", 24);
	}

	isSmall() {
		return window.innerWidth < int(this.cfg.mobile_breakpoint, 768);
	}

	// ---------------------------------------------------------------- placement
	place() {
		const c = this.cfg, el = this.$el[0], small = this.isSmall();
		let pos = c.launcher_position || "Bottom Right";
		let size = c.launcher_size || "Medium";
		let ox = int(c.offset_x, 22), oy = int(c.offset_y, 22);
		this.hiddenOnMobile = small && !int(c.show_on_mobile, 1);
		if (small) {
			if (c.mobile_position && c.mobile_position !== "Same as Desktop") pos = c.mobile_position;
			if (c.mobile_size && c.mobile_size !== "Same as Desktop") size = c.mobile_size;
			ox = oy = int(c.mobile_offset, 14);
		}
		const px = SIZES[size] || 54;
		const side = pos.includes("Left") ? "left" : pos.includes("Center") ? "center" : "right";
		const vert = pos.startsWith("Top") ? "top" : pos.startsWith("Middle") ? "middle" : "bottom";
		const wide = this.style === "pill" || this.style === "tab";
		const st = {
			position: "fixed", top: "auto", bottom: "auto", left: "auto", right: "auto", margin: "0", transform: "none",
			width: wide ? "auto" : px + "px", height: (this.style === "tab" ? 40 : px) + "px",
			"z-index": String(int(c.z_index, 1035)), "--fai-l-size": px + "px",
		};
		const spot = int(c.allow_drag, 0) && !small ? this.savedSpot() : null;
		if (spot) {
			st.left = spot.x + "px";
			st.top = spot.y + "px";
			this.side = spot.x + px / 2 > window.innerWidth / 2 ? "right" : "left";
			this.vert = spot.y + px / 2 > window.innerHeight / 2 ? "bottom" : "top";
		} else {
			if (side === "center") {
				st.left = "50%";
				st.transform = "translateX(-50%)";
			} else st[side] = ox + "px";
			if (vert === "middle") {
				st.top = "50%";
				st.transform = side === "center" ? "translate(-50%, -50%)" : "translateY(-50%)";
			} else st[vert] = oy + "px";
			if (this.style === "tab" && vert === "middle" && side !== "center") {
				// side tab hugs the screen edge, turned on its side
				st[side] = "0px";
				st.transform = side === "right" ? "translateY(-50%) rotate(-90deg) translateY(-100%)" : "translateY(-50%) rotate(90deg) translateY(-100%)";
				st["transform-origin"] = side === "right" ? "top right" : "top left";
			}
			this.side = side;
			this.vert = vert;
		}
		this.base = { st, spot: !!spot };
		Object.entries(st).forEach(([k, v]) => el.style.setProperty(k, v, "important"));
		this.$el
			.removeClass("fai-side-left fai-side-right fai-side-center fai-v-top fai-v-middle fai-v-bottom")
			.addClass(`fai-side-${this.side} fai-v-${this.vert}`);
		this.applyVisibility();
		this.avoidOthers();
	}

	// stack above (or below, at the top) another floating button sitting in the same spot
	avoidOthers() {
		if (!int(this.cfg.avoid_overlap, 1) || this.base.spot || this.vert === "middle" || !this.visible()) return;
		const el = this.$el[0];
		const key = this.vert;           // move away from this edge
		let shift = 0;
		for (let i = 0; i < 4; i++) {
			const me = el.getBoundingClientRect();
			const hit = [...document.querySelectorAll(OTHER_FLOATING)].find((o) => {
				if (o === el || !o.offsetParent && getComputedStyle(o).position !== "fixed") return false;
				const cs = getComputedStyle(o);
				if (cs.display === "none" || cs.visibility === "hidden") return false;
				const r = o.getBoundingClientRect();
				return r.width && r.height && !(r.right < me.left - 6 || r.left > me.right + 6 || r.bottom < me.top - 6 || r.top > me.bottom + 6);
			});
			if (!hit) break;
			const r = hit.getBoundingClientRect();
			shift = key === "bottom" ? window.innerHeight - r.top + 12 : r.bottom + 12;
			el.style.setProperty(key, shift + "px", "important");
		}
		this.stacked = shift || 0;
	}

	edgeGap() {
		// how far the panel should stay from the launcher's edge
		const r = this.$el[0].getBoundingClientRect();
		if (!this.visible()) return 16;
		if (this.vert === "bottom") return Math.max(16, window.innerHeight - r.top + 12);
		if (this.vert === "top") return Math.max(16, r.bottom + 12);
		return 16;
	}

	savedSpot() {
		let p = this.sessionSpot;
		if (!p && int(this.cfg.remember_drag, 1)) {
			try {
				p = JSON.parse(store("localStorage", "fai:spot") || "null");
			} catch (e) {
				p = null;
			}
		}
		if (!p) return null;
		const w = this.$el.outerWidth() || 54, h = this.$el.outerHeight() || 54;
		return { x: Math.min(Math.max(4, p.x), window.innerWidth - w - 4), y: Math.min(Math.max(4, p.y), window.innerHeight - h - 4) };
	}

	resetSpot() {
		this.sessionSpot = null;
		store("localStorage", "fai:spot", null);
		store("sessionStorage", "fai:dismissed", null);
		this.place();
	}

	// ---------------------------------------------------------------- behaviour
	bind() {
		const el = this.$el[0];
		this.$el.on("click", (e) => {
			if ($(e.target).closest(".fai-l-dismiss").length) {
				e.stopPropagation();
				store("sessionStorage", "fai:dismissed", "1");
				this.applyVisibility();
				frappe.show_alert({ message: __("Assistant hidden until next login. Press Ctrl + Shift + K to open it."), indicator: "blue" });
				return;
			}
			if (this.justDragged) {
				this.justDragged = false;
				return;
			}
			this.onClick();
		});
		$(window).on("resize.failauncher", frappe.utils.debounce ? frappe.utils.debounce(() => this.place(), 150) : () => this.place());
		if (int(this.cfg.allow_drag, 0)) {
			let start = null;
			el.addEventListener("pointerdown", (e) => {
				if (e.button !== 0 || this.isSmall()) return;
				const r = el.getBoundingClientRect();
				start = { px: e.clientX, py: e.clientY, x: r.left, y: r.top, moved: false };
			});
			this.onMove = (e) => {
				if (!start || this.dead) return;
				const dx = e.clientX - start.px, dy = e.clientY - start.py;
				if (!start.moved && Math.abs(dx) + Math.abs(dy) < 6) return;
				start.moved = true;
				this.$el.addClass("fai-dragging");
				const x = Math.min(Math.max(4, start.x + dx), window.innerWidth - el.offsetWidth - 4);
				const y = Math.min(Math.max(4, start.y + dy), window.innerHeight - el.offsetHeight - 4);
				["right", "bottom"].forEach((k) => el.style.setProperty(k, "auto", "important"));
				el.style.setProperty("transform", "none", "important");
				el.style.setProperty("left", x + "px", "important");
				el.style.setProperty("top", y + "px", "important");
				start.last = { x, y };
			};
			this.onUp = () => {
				if (!start) return;
				if (start.moved && start.last) {
					this.justDragged = true;
					this.sessionSpot = start.last;
					if (int(this.cfg.remember_drag, 1)) store("localStorage", "fai:spot", JSON.stringify(start.last));
					this.$el.removeClass("fai-dragging");
					this.place();
					this.onMoved && this.onMoved();
				}
				start = null;
			};
			window.addEventListener("pointermove", this.onMove);
			window.addEventListener("pointerup", this.onUp);
			this.$el.on("dblclick", (e) => {
				e.preventDefault();
				this.resetSpot();
				this.onMoved && this.onMoved();
			});
		}
		if (int(this.cfg.hide_on_scroll, 0)) {
			let last = window.scrollY, timer;
			$(window).on("scroll.failauncher", () => {
				const y = window.scrollY;
				this.$el.toggleClass("fai-scroll-hidden", y > last + 4 && y > 120);
				last = y;
				clearTimeout(timer);
				timer = setTimeout(() => this.$el.removeClass("fai-scroll-hidden"), 900);
			});
		}
		// other floating buttons may appear a little later (their own entrance delay)
		[400, 1500, 4000].forEach((ms) => setTimeout(() => !this.dead && this.place(), ms));
	}

	enter() {
		const anim = { "Fade In": "fade", "Slide Up": "slide", Pop: "pop", Bounce: "bounce" }[this.cfg.entrance_animation] || "";
		this.$el.addClass("fai-l-wait");
		setTimeout(() => {
			this.$el.removeClass("fai-l-wait");
			if (anim) this.$el.addClass("fai-l-in-" + anim);
			this.avoidOthers();
		}, Math.max(0, int(this.cfg.show_delay, 0)) * 1000 + 60);
	}

	// ---------------------------------------------------------------- visibility
	setRoute(route) {
		this.route = route;
		this.applyVisibility();
	}

	applyVisibility() {
		const c = this.cfg;
		const norm = (x) => {
			let v = String(x || "");
			try {
				v = decodeURIComponent(v);
			} catch (e) {
				/* keep raw */
			}
			return v.trim().toLowerCase().replace(/^\/?(app\/)?/, "").replace(/\s+/g, "-");
		};
		const list = (v) => String(v || "").split(/\n|,/).map(norm).filter(Boolean);
		const here = [norm(window.location.pathname), norm(this.route || routeText())];
		const hit = (h) => here.some((r) => r === h || r.startsWith(h));
		const only = list(c.show_on_routes), hide = list(c.hide_on_routes);
		let show = int(c.show_launcher, 1) === 1 && !hide.some(hit);
		if (only.length && !only.some(hit)) show = false;
		if (this.hiddenOnMobile || store("sessionStorage", "fai:dismissed")) show = false;
		this.$el.toggleClass("fai-l-off", !show);
	}

	visible() {
		return !this.$el.hasClass("fai-l-off");
	}

	setOpen(open, hide) {
		// hide: the chat covers the launcher's spot (side sheet / expanded) - its header has a close button
		const closeIcon = int(this.cfg.close_icon_when_open, 1) === 1 && !hide;
		this.$el.toggleClass("fai-l-is-open", open && closeIcon);
		this.$el.toggleClass("fai-l-hide-open", open && !closeIcon);
		// above the chat's backdrop while open, so a second click closes it
		this.$el[0].style.setProperty("z-index", String(open ? Math.max(int(this.cfg.z_index, 1035), 1062) : int(this.cfg.z_index, 1035)), "important");
		if (open) this.setBadge(false);
	}

	setBadge(on) {
		this.$el.find(".fai-l-badge").prop("hidden", !(on && int(this.cfg.show_badge, 1)));
		this.$el.toggleClass("fai-l-pulse", !!on && int(this.cfg.pulse_on_answer, 1) === 1);
	}

	destroy() {
		this.dead = true;
		$(window).off(".failauncher");
		if (this.onMove) window.removeEventListener("pointermove", this.onMove);
		if (this.onUp) window.removeEventListener("pointerup", this.onUp);
		this.$el.remove();
	}
}
