"""Permission-filtered Business Flow lists owned by My Space."""
import frappe
from frappe import _
from frappe.utils import cint
from frappe.model import get_permitted_fields
from my_space.review.api import _user
from my_space.process_catalog import workflow_catalog
from my_space.date_limits import date_range, date_filters, document_date_field

FIELDS = {
 "Stock Entry": ["stock_entry_type", "posting_date", "from_warehouse", "to_warehouse"],
 "Stock Reconciliation": ["purpose", "posting_date", "set_warehouse", "difference_amount"],
 "BOM": ["item", "quantity", "uom", "total_cost"],
 "Production Plan": ["posting_date", "total_planned_qty", "total_produced_qty"],
 "Work Order": ["production_item", "qty", "produced_qty", "planned_start_date"],
 "Job Card": ["production_item", "operation", "for_quantity", "total_completed_qty"],
 "Employee Checkin": ["employee_name", "time", "log_type"],
 "Attendance": ["employee_name", "attendance_date", "in_time", "out_time"],
 "Employee": ["employee_name", "designation", "department"],
 "Expense Claim": ["employee_name", "posting_date", "total_claimed_amount"],
 "Employee Advance": ["employee_name", "posting_date", "advance_amount"],
 "Payment Entry": ["party", "posting_date", "paid_amount"],
 "Journal Entry": ["posting_date", "voucher_type", "total_debit"],
 "Salary Slip": ["employee_name", "start_date", "net_pay"],
 "Leave Application": ["employee_name", "leave_type", "from_date", "to_date"],
 "Project": ["project_name", "customer", "percent_complete"],
 "Task": ["subject", "project", "priority"],
 "Timesheet": ["employee_name", "start_date", "total_hours"],
}
SAFE = {"Link", "Dynamic Link", "Data", "Select", "Date", "Datetime", "Time", "Check", "Int", "Float", "Currency", "Percent"}

def catalog():
 return {key:value for key,value in workflow_catalog().items() if not value.get("kind")}

def _reference_targets():
 """Build the static link target set once per request, not once per result row."""
 targets = getattr(frappe.local, "my_space_reference_targets", None)
 if targets is None:
  targets = {step["doctype"] for module in catalog().values() for lane in module["lanes"] for step in lane["steps"]}
  targets.update({"Quotation", "Supplier Quotation", "Request for Quotation"})
  frappe.local.my_space_reference_targets = targets
 return targets

def _link_fields(meta, permitted):
 fields = set()
 for df in meta.fields:
  if df.hidden or df.fieldname not in permitted:
   continue
  if df.fieldtype == "Link":
   fields.add(df.fieldname)
  elif df.fieldtype == "Dynamic Link" and df.options in permitted:
   fields.update((df.options, df.fieldname))
 return sorted(fields)

def _readable_table(meta, df):
 if not df or df.hidden or df.fieldtype not in {"Table", "Table MultiSelect"}:
  return False
 if frappe.session.user == "Administrator" or not df.permlevel:
  return True
 roles = set(frappe.get_roles())
 return any(perm.role in roles and perm.read and perm.permlevel == df.permlevel for perm in meta.permissions)

def _collect_references(record, meta, permitted, targets, found, result, cache, exclude=None):
 for df in meta.fields:
  if df.hidden or df.fieldname not in permitted:
   continue
  if df.fieldtype == "Link":
   target = df.options
  elif df.fieldtype == "Dynamic Link" and df.options in permitted:
   target = record.get(df.options)
  else:
   continue
  name = record.get(df.fieldname)
  if not name or target not in targets or (target, name) == exclude or (target, name) in found:
   continue
  key = (target, name)
  found.add(key)
  if key not in cache:
   cache[key] = bool(frappe.has_permission(target, "read", doc=name))
  if cache[key]:
   result.append(dict(doctype=target, label=_(target), name=name))

def allowed(doctype):
 if doctype not in {step["doctype"] for module in catalog().values() for lane in module["lanes"] for step in lane["steps"]}:
  frappe.throw(_("Unknown process document"), frappe.PermissionError)
 meta = frappe.get_meta(doctype)
 if not frappe.has_permission(doctype, "read"):
  frappe.throw(_("You do not have permission to read this document type"), frappe.PermissionError)
 return meta

@frappe.whitelist()
def get_catalog():
 _user()
 modules=[]
 for key,module in catalog().items():
  lanes=[]
  for lane in module["lanes"]:
   steps=[]
   for step in lane["steps"]:
    dt=step["doctype"]
    if not frappe.db.exists("DocType", dt) or not frappe.has_permission(dt,"read"): continue
    meta=frappe.get_meta(dt)
    if meta.issingle: continue
    steps.append(dict(doctype=dt,label=_(dt),icon=step["icon"]))
   if steps: lanes.append(dict(title=_(lane["title"]),steps=steps))
  if lanes: modules.append(dict(key=key,label=_(key),lanes=lanes))
 return modules

def document_references(doc, permission_cache=None):
 """Collect real upstream links, including item and payment reference rows."""
 from my_space.review.api import _readable_table
 cache = permission_cache if permission_cache is not None else {}
 targets = _reference_targets()
 found = set()
 result = []
 meta = frappe.get_meta(doc.doctype)
 identity = (doc.doctype, doc.name)
 _collect_references(doc, meta, set(get_permitted_fields(doc.doctype)), targets, found, result, cache, identity)
 for df in meta.get_table_fields():
  if df.hidden or not _readable_table(doc, meta, df.fieldname): continue
  child_meta = frappe.get_meta(df.options)
  permitted = set(get_permitted_fields(df.options, parenttype=doc.doctype))
  for child in doc.get(df.fieldname) or []:
   _collect_references(child, child_meta, permitted, targets, found, result, cache, identity)
 return result

def _batch_document_references(rows, doctype, meta, permission_cache):
 """Fetch visible link values for a permitted page in batches, without loading full documents."""
 if not rows:
  return
 parent_permitted = set(get_permitted_fields(doctype))
 names = [row.name for row in rows]
 children_by_parent = {name: [] for name in names}
 readable_tables = []
 for df in meta.get_table_fields():
  if not _readable_table(meta, df):
   continue
  child_meta = frappe.get_meta(df.options)
  child_permitted = set(get_permitted_fields(df.options, parenttype=doctype))
  child_fields = _link_fields(child_meta, child_permitted)
  if child_fields:
   readable_tables.append((df, child_meta, child_permitted, child_fields))

 for df, child_meta, child_permitted, child_fields in readable_tables:
  child_rows = frappe.get_all(
   df.options,
   filters={"parent": ["in", names], "parenttype": doctype, "parentfield": df.fieldname},
   fields=["parent", *child_fields],
   limit_page_length=0,
  )
  for child in child_rows:
   children_by_parent[child.parent].append((child, child_meta, child_permitted))

 targets = _reference_targets()
 for row in rows:
  found = set()
  result = []
  identity = (doctype, row.name)
  _collect_references(row, meta, parent_permitted, targets, found, result, permission_cache, identity)
  for child, child_meta, child_permitted in children_by_parent[row.name]:
   _collect_references(child, child_meta, child_permitted, targets, found, result, permission_cache, identity)
  row["references"] = result
 if doctype == "Sales Order":
  order_names = [row.name for row in rows]
  downstream = {name: [] for name in order_names}
  for childtype, fieldname, parenttype in (("Delivery Note Item", "against_sales_order", "Delivery Note"), ("Sales Invoice Item", "sales_order", "Sales Invoice")):
   if not frappe.get_meta(childtype).has_field(fieldname):
    continue
   child_rows = frappe.get_all(childtype, filters={fieldname: ["in", order_names]}, fields=["parent", fieldname], distinct=True, limit_page_length=0)
   parents = sorted({item.parent for item in child_rows if item.parent})
   if not parents:
    continue
   visible = frappe.get_list(parenttype, filters={"name": ["in", parents], "docstatus": ["<", 2]}, fields=["name"], order_by="modified desc", limit_page_length=1000)
   visible_names = {item.name for item in visible}
   for item in child_rows:
    order_name = item.get(fieldname)
    if item.parent in visible_names and order_name in downstream:
     ref = dict(doctype=parenttype, label=_(parenttype), name=item.parent)
     if ref not in downstream[order_name]:
      downstream[order_name].append(ref)
  for row in rows:
   preferred = downstream[row.name]
   existing = row.get("references", [])
   preferred_keys = {(ref["doctype"], ref["name"]) for ref in preferred}
   row["references"] = preferred + [ref for ref in existing if (ref["doctype"], ref["name"]) not in preferred_keys]


@frappe.whitelist()
def get_documents(doctype, start=0, search="", stage="", company="", date_from=None, date_to=None):
 _user()
 meta=allowed(doctype)
 if meta.issingle: frappe.throw(_("This document has no list"))
 if stage not in ("", "0", "1", "2"): frappe.throw(_("Invalid entry status"))
 permitted=set(get_permitted_fields(doctype))
 fields=["name", "docstatus"]
 choices=FIELDS.get(doctype)
 if choices is None:
  choices=[]
  for options in (("customer_name","supplier_name","customer","supplier","employee_name","applicant_name",meta.title_field), ("transaction_date","posting_date","offer_date","report_date","review_date","from_date"), ("grand_total","base","total_payroll_amount","quantity")):
   match=next((f for f in options if f and meta.has_field(f)),None)
   if match: choices.append(match)
  if not choices: choices=[df.fieldname for df in meta.fields if df.in_list_view][:4]
 columns=[]
 for name in choices[:4]:
  df=meta.get_field(name)
  if df and name in permitted and not df.hidden and df.fieldtype in SAFE:
   fields.append(name);columns.append(dict(fieldname=name,label=_(df.label),fieldtype=df.fieldtype))
 quantity_field=next((name for name in ("total_qty","qty","quantity","total_planned_qty","produced_qty","total_completed_qty","for_quantity") if meta.has_field(name) and name in permitted and meta.get_field(name).fieldtype in {"Int","Float","Currency"}),None)
 if quantity_field and quantity_field not in fields:
  quantity_df=meta.get_field(quantity_field)
  fields.append(quantity_field);columns.append(dict(fieldname=quantity_field,label=_(quantity_df.label),fieldtype=quantity_df.fieldtype))
 if meta.has_field("status") and "status" in permitted: fields.append("status")
 if meta.has_field("currency") and "currency" in permitted: fields.append("currency")
 reference_fields = _link_fields(meta, permitted)
 original_fields = set(fields)
 fields.extend(field for field in reference_fields if field not in original_fields)
 date_from,date_to=date_range(date_from,date_to)
 filters=date_filters(meta,date_from,date_to)
 if stage and meta.is_submittable: filters.append(["docstatus","=",cint(stage)])
 if company and meta.has_field("company") and "company" in permitted: filters.append(["company","=",company])
 term=str(search or "").strip()[:100]
 or_filters=None
 if term:
  searchable=["name"]+[c["fieldname"] for c in columns if c["fieldtype"] in {"Data","Link","Dynamic Link"}]
  or_filters=[[f,"like","%"+term+"%"] for f in searchable]
 start=max(0,min(cint(start),100000))
 rows=frappe.get_list(doctype,fields=list(dict.fromkeys(fields)),filters=filters,or_filters=or_filters,order_by="modified desc",start=start,page_length=21)
 columns.append(dict(fieldname="references",label=_("References"),fieldtype="References"))
 permission_cache = {}
 page_rows = rows[:20]
 _batch_document_references(page_rows, doctype, meta, permission_cache)
 for row in page_rows:
  for field in reference_fields:
   if field not in original_fields:
    row.pop(field, None)
 return dict(rows=rows[:20],has_more=len(rows)>20,columns=columns,submittable=bool(meta.is_submittable),date_from=date_from,date_to=date_to,date_field=document_date_field(meta),page_length=20)
