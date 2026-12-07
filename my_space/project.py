"""Permission-checked project workspace actions for My Space."""

import frappe
from frappe import _
from frappe.model import get_permitted_fields
from frappe.rate_limiter import rate_limit
from frappe.utils import cint, flt, getdate, get_datetime, strip_html

STATUSES = {"Open", "On hold", "Completed", "Cancelled"}
PRIORITIES = {"Low", "Medium", "High"}
PAGE_SIZE = 20


def _require_user():
	if frappe.session.user == "Guest":
		frappe.throw(_("Sign in to manage projects."), frappe.PermissionError)
	if not frappe.db.table_exists("Project"):
		frappe.throw(_("Projects are unavailable."), frappe.PermissionError)


def _clean_name(value):
	name = strip_html(str(value or "")).strip()
	if not name:
		frappe.throw(_("Enter a project name."))
	if len(name) > 140:
		frappe.throw(_("Project names must be 140 characters or fewer."))
	return name


def _project_result(doc):
	doc.check_permission("read")
	return {
		"name": doc.name,
		"project_name": doc.project_name or doc.name,
		"status": doc.status or "Open",
		"priority": doc.priority or "Medium",
		"project_type": doc.project_type or "",
		"customer": doc.customer or "",
		"expected_start_date": str(doc.expected_start_date) if doc.expected_start_date else "",
		"expected_end_date": str(doc.expected_end_date) if doc.expected_end_date else "",
		"percent_complete": max(0, min(100, int(flt(doc.percent_complete)))),
		"percent_complete_method": doc.percent_complete_method or "Task Completion",
		"modified": str(doc.modified),
		"can_edit": bool(doc.has_permission("write")),
		"url": "/app/project/" + frappe.utils.quote(doc.name, safe=""),
	}


@frappe.whitelist(methods=["POST"])
def get_projects(search="", status="", priority="", date_from=None, date_to=None, start=0):
	_require_user()
	meta = frappe.get_meta("Project")
	permitted = set(get_permitted_fields("Project"))
	allowed = ("name", "project_name", "status", "priority", "project_type", "customer", "expected_start_date", "expected_end_date", "percent_complete", "percent_complete_method", "modified")
	fields = [field for field in allowed if field == "name" or (meta.has_field(field) and field in permitted)]
	filters = []
	if status:
		if status not in STATUSES:
			frappe.throw(_("Choose a valid project status."))
		filters.append(["status", "=", status])
	if priority:
		if priority not in PRIORITIES:
			frappe.throw(_("Choose a valid priority."))
		filters.append(["priority", "=", priority])
	if date_from:
		filters.append(["expected_end_date", ">=", getdate(date_from)])
	if date_to:
		filters.append(["expected_end_date", "<=", getdate(date_to)])
	term = str(search or "").strip()[:100]
	or_filters = [["name", "like", f"%{term}%"], ["project_name", "like", f"%{term}%"], ["customer", "like", f"%{term}%"]] if term else None
	start = max(0, min(cint(start), 100000))
	rows = frappe.get_list("Project", fields=fields, filters=filters, or_filters=or_filters, order_by="modified desc", start=start, page_length=PAGE_SIZE + 1)
	has_more = len(rows) > PAGE_SIZE
	projects = []
	for row in rows[:PAGE_SIZE]:
		doc = frappe.get_doc("Project", row.name)
		if doc.has_permission("read"):
			projects.append(_project_result(doc))
	return {"projects": projects, "has_more": has_more, "page_length": PAGE_SIZE}


@frappe.whitelist(methods=["POST"])
@rate_limit(limit=20, seconds=60)
def create_project(project_name, priority="Medium", expected_start_date=None, expected_end_date=None, customer=None, project_type=None):
	_require_user()
	if not frappe.has_permission("Project", "create"):
		frappe.throw(_("You do not have permission to create projects."), frappe.PermissionError)
	if priority not in PRIORITIES:
		frappe.throw(_("Choose a valid priority."))
	doc = frappe.get_doc({
		"doctype": "Project",
		"project_name": _clean_name(project_name),
		"priority": priority,
		"status": "Open",
		"percent_complete_method": "Task Completion",
		"expected_start_date": getdate(expected_start_date) if expected_start_date else None,
		"expected_end_date": getdate(expected_end_date) if expected_end_date else None,
		"customer": customer or None,
		"project_type": project_type or None,
	})
	doc.insert()
	return _project_result(doc)


@frappe.whitelist(methods=["POST"])
@rate_limit(limit=30, seconds=60)
def create_project_task(subject, project=None, priority="Medium", expected_start_date=None, expected_end_date=None, description=None):
	_require_user()
	if not frappe.db.table_exists("Task") or not frappe.has_permission("Task", "create"):
		frappe.throw(_("You do not have permission to create tasks."), frappe.PermissionError)
	subject = strip_html(str(subject or "")).strip()
	if not subject:
		frappe.throw(_("Enter a task name."))
	if len(subject) > 140:
		frappe.throw(_("Task names must be 140 characters or fewer."))
	if priority not in {"Low", "Medium", "High", "Urgent"}:
		frappe.throw(_("Choose a valid task priority."))
	if project:
		project_doc = frappe.get_doc("Project", project)
		project_doc.check_permission("read")
	description = strip_html(str(description or "")).strip()
	if len(description) > 4000:
		frappe.throw(_("Task notes must be 4,000 characters or fewer."))
	doc = frappe.get_doc({
		"doctype": "Task",
		"subject": subject,
		"project": project or None,
		"priority": priority,
		"status": "Open",
		"exp_start_date": get_datetime(f"{getdate(expected_start_date)} 00:00:00") if expected_start_date else None,
		"exp_end_date": get_datetime(f"{getdate(expected_end_date)} 00:00:00") if expected_end_date else None,
		"description": frappe.utils.escape_html(description).replace("\n", "<br>") if description else None,
	})
	doc.insert()
	return {"name": doc.name, "subject": doc.subject, "url": "/app/task/" + frappe.utils.quote(doc.name, safe="")}


def _editable_project(name, modified):
	_require_user()
	doc = frappe.get_doc("Project", name)
	doc.check_permission("read")
	doc.check_permission("write")
	frappe.db.get_value("Project", name, "modified", for_update=True)
	doc.reload()
	doc.check_permission("write")
	if not modified or str(doc.modified) != str(modified):
		frappe.throw(_("This project changed in another window. Reload it before saving."), frappe.TimestampMismatchError)
	return doc


@frappe.whitelist(methods=["POST"])
def update_project(name, modified, project_name, priority="Medium", expected_start_date=None, expected_end_date=None, customer=None, project_type=None, percent_complete=None):
	doc = _editable_project(name, modified)
	if priority not in PRIORITIES:
		frappe.throw(_("Choose a valid priority."))
	doc.project_name = _clean_name(project_name)
	doc.priority = priority
	doc.expected_start_date = getdate(expected_start_date) if expected_start_date else None
	doc.expected_end_date = getdate(expected_end_date) if expected_end_date else None
	doc.customer = customer or None
	doc.project_type = project_type or None
	if doc.percent_complete_method == "Manual" and percent_complete is not None:
		doc.percent_complete = max(0, min(100, flt(percent_complete)))
	doc.save()
	return _project_result(doc)


@frappe.whitelist(methods=["POST"])
def set_project_status(name, modified, status):
	doc = _editable_project(name, modified)
	if status not in STATUSES:
		frappe.throw(_("Choose a valid project action."))
	doc.status = status
	doc.save()
	return _project_result(doc)
