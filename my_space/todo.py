"""Permission-checked To Do workspace actions for My Space."""

import frappe
from frappe import _
from frappe.utils import cint, getdate, strip_html
from frappe.model import get_permitted_fields
from frappe.rate_limiter import rate_limit

STATUSES = {"Open", "Closed", "Cancelled"}
PRIORITIES = {"Low", "Medium", "High"}
PAGE_SIZE = 20


def _require_user():
    if frappe.session.user == "Guest":
        frappe.throw(_("Sign in to manage To Do assignments."), frappe.PermissionError)
    if not frappe.db.table_exists("ToDo"):
        frappe.throw(_("To Do assignments are unavailable."), frappe.PermissionError)


def _plain_description(value):
    text = strip_html(str(value or "")).strip()
    if not text:
        frappe.throw(_("Enter a task description."))
    if len(text) > 2000:
        frappe.throw(_("Task descriptions must be 2,000 characters or fewer."))
    return frappe.utils.escape_html(text).replace("\n", "<br>")


def _task_result(doc):
    doc.check_permission("read")
    return {
        "name": doc.name,
        "description": strip_html(doc.description or ""),
        "status": doc.status or "Open",
        "priority": doc.priority or "Medium",
        "date": str(doc.date) if doc.date else "",
        "allocated_to": doc.allocated_to or "",
        "assigned_by": doc.assigned_by or "",
        "owner": doc.owner or "",
        "modified": str(doc.modified),
        "can_edit": bool(doc.has_permission("write")),
        "url": "/app/todo/" + frappe.utils.quote(doc.name, safe=""),
    }


@frappe.whitelist(methods=["POST"])
def get_todos(search="", status="", priority="", date_from=None, date_to=None, start=0):
    _require_user()
    if status and status not in STATUSES:
        frappe.throw(_("Choose a valid To Do status."))
    if priority and priority not in PRIORITIES:
        frappe.throw(_("Choose a valid priority."))
    meta = frappe.get_meta("ToDo")
    permitted = set(get_permitted_fields("ToDo"))
    fields = [name for name in ("name", "description", "status", "priority", "date", "allocated_to", "assigned_by", "owner", "modified") if name == "name" or (meta.has_field(name) and name in permitted)]
    filters = []
    if status:
        filters.append(["status", "=", status])
    if priority:
        filters.append(["priority", "=", priority])
    if date_from:
        filters.append(["date", ">=", getdate(date_from)])
    if date_to:
        filters.append(["date", "<=", getdate(date_to)])
    term = str(search or "").strip()[:100]
    or_filters = [["name", "like", f"%{term}%"], ["description", "like", f"%{term}%"]] if term else None
    start = max(0, min(cint(start), 100000))
    docs = frappe.get_list("ToDo", fields=fields, filters=filters, or_filters=or_filters, order_by="modified desc", start=start, page_length=PAGE_SIZE + 1)
    has_more = len(docs) > PAGE_SIZE
    tasks = []
    for row in docs[:PAGE_SIZE]:
        doc = frappe.get_doc("ToDo", row.name)
        if doc.has_permission("read"):
            tasks.append(_task_result(doc))
    return {"tasks": tasks, "has_more": has_more, "page_length": PAGE_SIZE}


@frappe.whitelist(methods=["POST"])
@rate_limit(limit=30, seconds=60)
def create_todo(description, priority="Medium", date=None):
    _require_user()
    if not frappe.has_permission("ToDo", "create"):
        frappe.throw(_("You do not have permission to create To Do assignments."), frappe.PermissionError)
    if priority not in PRIORITIES:
        frappe.throw(_("Choose a valid priority."))
    doc = frappe.get_doc({
        "doctype": "ToDo",
        "description": _plain_description(description),
        "priority": priority,
        "date": getdate(date) if date else None,
        "status": "Open",
        "allocated_to": frappe.session.user,
        "assigned_by": frappe.session.user,
    })
    doc.insert()
    return _task_result(doc)


def _editable_todo(name, modified):
    _require_user()
    doc = frappe.get_doc("ToDo", name)
    doc.check_permission("read")
    doc.check_permission("write")
    frappe.db.get_value("ToDo", name, "modified", for_update=True)
    doc.reload()
    doc.check_permission("write")
    if not modified or str(doc.modified) != str(modified):
        frappe.throw(_("This To Do changed in another window. Reload it before saving."), frappe.TimestampMismatchError)
    return doc


@frappe.whitelist(methods=["POST"])
def update_todo(name, modified, description, priority="Medium", date=None):
    doc = _editable_todo(name, modified)
    if doc.status != "Open":
        frappe.throw(_("Reopen this To Do before editing it."))
    if priority not in PRIORITIES:
        frappe.throw(_("Choose a valid priority."))
    doc.description = _plain_description(description)
    doc.priority = priority
    doc.date = getdate(date) if date else None
    doc.save()
    return _task_result(doc)


@frappe.whitelist(methods=["POST"])
def set_todo_status(name, modified, status):
    doc = _editable_todo(name, modified)
    if status not in STATUSES:
        frappe.throw(_("Choose a valid To Do action."))
    doc.status = status
    doc.save()
    return _task_result(doc)
