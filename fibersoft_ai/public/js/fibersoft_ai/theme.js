// Theme engine: turns the Appearance settings into CSS variables on every Fibersoft AI element.
export const THEMES = {
	"Fibersoft Mono": ["#171717", "#171717"],
	"Modern Neutral": ["#18181b", "#2563eb"],
	Violet: ["#6d28d9", "#8b5cf6"],
	Ocean: ["#0369a1", "#0ea5e9"],
	Emerald: ["#047857", "#10b981"],
	Sunset: ["#c2410c", "#f97316"],
	Rose: ["#be123c", "#f43f5e"],
};

const FONTS = {
	Inter: '"Inter", var(--font-stack, system-ui, sans-serif)',
	Poppins: '"Poppins", var(--font-stack, system-ui, sans-serif)',
	Roboto: '"Roboto", var(--font-stack, system-ui, sans-serif)',
	"Noto Sans": '"Noto Sans", var(--font-stack, system-ui, sans-serif)',
};

const RADIUS = { Sharp: 6, Rounded: 12, "Extra Rounded": 18 };
const TEXT = { Small: 12.5, Normal: 13.5, Large: 14.5 };

function validColor(c) {
	return typeof c === "string" && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c.trim()) ? c.trim() : null;
}

export function themeColors(cfg) {
	if ((cfg.theme_preset || "Fibersoft Mono") === "Custom") {
		const c = validColor(cfg.theme_color) || "#171717";
		return { primary: c, accent: c };
	}
	const [primary, accent] = THEMES[cfg.theme_preset] || THEMES["Fibersoft Mono"];
	return { primary, accent };
}

export function applyTheme(cfg) {
	const { primary, accent } = themeColors(cfg);
	const radius = RADIUS[cfg.corner_style] ?? 12;
	const font = FONTS[cfg.font_family] || "var(--font-stack, -apple-system, 'Segoe UI', Roboto, 'Noto Nastaliq Urdu', sans-serif)";
	const text = TEXT[cfg.text_size] || 13.5;
	const gap = cfg.density === "Compact" ? 0.75 : 1;
	let style = document.getElementById("fai-theme");
	if (!style) {
		style = document.createElement("style");
		style.id = "fai-theme";
		document.head.appendChild(style);
	}
	style.textContent = `.fai-root { --fai-primary: ${primary}; --fai-accent: ${accent}; --fai-radius: ${radius}px; --fai-font: ${font};
	--fai-text-size: ${text}px; --fai-gap: ${gap}; }`;
	if (FONTS[cfg.font_family] && Number(cfg.load_web_font) && !document.getElementById("fai-webfont")) {
		const link = document.createElement("link");
		link.id = "fai-webfont";
		link.rel = "stylesheet";
		link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(cfg.font_family)}:wght@400;500;600;700&display=swap`;
		document.head.appendChild(link);
	}
	return { primary, accent };
}

// short sounds made in the browser (no files to load)
const SOUNDS = {
	"Soft Chime": [[880, 0, 0.18], [1320, 0.12, 0.22]],
	Pop: [[620, 0, 0.08]],
	Ding: [[1046, 0, 0.35]],
	Bell: [[784, 0, 0.3], [1046, 0.16, 0.36]],
};

export function playSound(name) {
	try {
		const AC = window.AudioContext || window.webkitAudioContext;
		if (!AC) return;
		const ctx = new AC();
		(SOUNDS[name] || SOUNDS["Soft Chime"]).forEach(([freq, at, dur]) => {
			const o = ctx.createOscillator();
			const g = ctx.createGain();
			o.type = "sine";
			o.frequency.value = freq;
			g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
			g.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + at + 0.02);
			g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + dur);
			o.connect(g).connect(ctx.destination);
			o.start(ctx.currentTime + at);
			o.stop(ctx.currentTime + at + dur + 0.05);
		});
		setTimeout(() => ctx.close(), 1200);
	} catch (e) {
		/* sound is optional */
	}
}
