"""v1.2: the new launcher / panel / appearance options start with their defaults; a colour that was
customised before keeps working as the Custom theme."""

import frappe

SKIP = ("Table", "Table MultiSelect", "HTML", "Section Break", "Column Break", "Tab Break", "Button", "Password")


def execute():
	frappe.reload_doc("fibersoft_ai", "doctype", "fibersoft_ai_settings")
	dt = "Fibersoft AI Settings"
	meta = frappe.get_meta(dt)
	stored = set(frappe.db.sql_list("select field from `tabSingles` where doctype = %s", dt))
	for df in meta.fields:
		if df.default is not None and df.fieldname not in stored and df.fieldtype not in SKIP:
			frappe.db.set_single_value(dt, df.fieldname, df.default)
	color = (frappe.db.get_single_value(dt, "theme_color") or "").strip().lower()
	if "theme_preset" not in stored:
		frappe.db.set_single_value(dt, "theme_preset", "Fibersoft Mono" if color in ("", "#111111", "#111") else "Custom")
	pos = frappe.db.get_single_value(dt, "launcher_position")
	if pos not in (meta.get_field("launcher_position").options or "").split("\n"):
		frappe.db.set_single_value(dt, "launcher_position", "Bottom Right")
	frappe.clear_cache(doctype=dt)
	frappe.cache.delete_key("bootinfo")
