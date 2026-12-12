import frappe
from frappe.utils import cint

from fibersoft_ai import __version__
from fibersoft_ai.ai.settings import actions_enabled, get_settings, user_is_allowed

# launcher / panel / appearance options sent to the browser as they are
UI_FIELDS = (
	"show_launcher", "launcher_style", "launcher_symbol", "launcher_label", "launcher_size", "launcher_opacity", "z_index",
	"show_tooltip", "keyboard_shortcut", "close_icon_when_open", "launcher_position", "panel_side", "offset_x", "offset_y",
	"avoid_overlap", "allow_drag", "remember_drag", "show_on_mobile", "mobile_position", "mobile_breakpoint", "mobile_size",
	"mobile_offset", "entrance_animation", "show_delay", "hide_on_scroll", "user_can_dismiss", "show_on_routes",
	"hide_on_routes", "show_badge", "pulse_on_answer", "theme_preset", "header_style", "font_family", "load_web_font",
	"corner_style", "text_size", "density", "user_bubble", "panel_size", "remember_panel_size", "show_history_button",
	"show_context_chip", "share_screen_by_default", "show_token_meter", "show_answer_usage", "close_on_navigation",
	"show_suggestions", "suggestion_count", "custom_suggestions", "composer_placeholder", "enter_to_send",
	"show_disclaimer", "disclaimer_text", "toast_when_closed", "notify_sound", "sound", "desktop_notification", "greeting",
)


def widget_config():
	s = get_settings()
	allowed = user_is_allowed()
	cfg = {"allowed": allowed}
	if not allowed:
		return cfg
	cfg.update({f: s.get(f) for f in UI_FIELDS})
	cfg.update({
		"assistant_name": s.assistant_name or "Fibersoft AI",
		"welcome_message": s.welcome_message or "",
		"icon": s.launcher_icon or f"/assets/fibersoft_ai/images/fibersoft-ai.svg?v={__version__}",
		"theme_color": s.theme_color or "#111111",
		"position": "left" if "Left" in (s.launcher_position or "") else "right",
		"voice": cint(s.enable_voice),
		"actions": actions_enabled(),
		"is_manager": "System Manager" in frappe.get_roles(),
		"configured": bool(s.get_password("api_key", raise_exception=False)),
		"first_name": frappe.db.get_value("User", frappe.session.user, "first_name") or "",
		"version": __version__,
	})
	return cfg


def boot_session(bootinfo):
	try:
		if frappe.session.user == "Guest":
			return
		bootinfo.fibersoft_ai = widget_config()
	except Exception:
		# never break desk loading because of the assistant
		frappe.log_error(title="Fibersoft AI boot failed")
		bootinfo.fibersoft_ai = {"allowed": False}
