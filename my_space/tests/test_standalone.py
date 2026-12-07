"""Standalone packaging regressions; no site/database is required."""
import ast
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import frappe

from my_space import hooks
from my_space import date_limits
from my_space import process
from my_space import entry
from my_space.approvals import get_assets
from my_space.www import welcomes
from my_space.preferences import sanitize_redirect
from my_space.review.workflow_tools import expense_claim_decision
from my_space.site_assets import get_shared_assets

ROOT = Path(__file__).resolve().parents[1]


class StandaloneTests(unittest.TestCase):
    def test_only_erpnext_is_required(self):
        self.assertEqual(hooks.required_apps, ['erpnext'])

    def test_no_external_flow_imports_or_assets(self):
        for path in ROOT.rglob('*'):
            if not path.is_file() or 'dist' in path.parts or path.suffix not in {'.py', '.html', '.js', '.css'}:
                continue
            if path == Path(__file__):
                continue
            text = path.read_text()
            if path.suffix == '.py':
                tree = ast.parse(text)
                for node in ast.walk(tree):
                    names = ([node.module or ''] if isinstance(node, ast.ImportFrom) else
                             [alias.name for alias in node.names] if isinstance(node, ast.Import) else [])
                    self.assertFalse(any(name == 'flow' or name.startswith('flow.') for name in names), str(path))
            self.assertNotIn('/assets/flow/', text, str(path))
            self.assertNotIn('/api/method/flow.', text, str(path))

    def test_shared_assets_are_bundled_locally(self):
        assets = get_shared_assets()
        self.assertEqual(set(assets), {'login_css', 'welcome_css', 'theme_css'})
        for url in assets.values():
            self.assertTrue(url.startswith('/assets/my_space/'))
            self.assertRegex(url, r'\?v=[0-9a-f]{16}$')
            relative = url.split('/assets/my_space/', 1)[1].split('?')[0]
            self.assertTrue((ROOT / 'public' / relative).is_file())
        self.assertTrue((ROOT / 'templates/includes/my_space_supervisor.html').is_file())

    def test_interface_helper_is_versioned_and_shipped(self):
        assets = get_assets()
        self.assertIn('ui_js', assets)
        self.assertRegex(assets['ui_js'], r'^/assets/my_space/js/my_space_ui\.js\?v=[0-9a-f]{12}$')
        self.assertTrue((ROOT / 'public/js/my_space_ui.js').is_file())

    def test_welcome_theme_uses_the_selected_palette(self):
        theme = (ROOT / 'public/css/welcome_theme.css').read_text()
        self.assertIn('--welcome-blue:var(--factory-brand)', theme)
        self.assertIn('body[data-palette="violet"]', theme)
        self.assertIn('body[data-theme="dark"][data-palette="sunset"]', theme)

    def test_redirects_stay_local(self):
        for bad in [None, 'https://example.com', '//example.com', '/\\example.com', '/%2fexample.com', '/bad\npath']:
            self.assertEqual(sanitize_redirect(bad), '/desk')
        for good in ['/desk', '/welcomes', '/my-space-sales-order?name=DEMO-1']:
            self.assertEqual(sanitize_redirect(good), good)

    def test_reporting_date_range_accepts_at_most_365_days_between_endpoints(self):
        self.assertEqual(date_limits.date_range('2024-01-01', '2024-12-31'), ('2024-01-01', '2024-12-31'))
        self.assertEqual(date_limits.date_range('2023-01-01', '2024-01-01'), ('2023-01-01', '2024-01-01'))

    def test_reporting_date_range_defaults_to_today(self):
        today = frappe.utils.nowdate()
        self.assertEqual(date_limits.date_range(), (today, today))

    def test_reporting_date_range_rejects_invalid_or_oversized_ranges(self):
        bad_ranges = [
            ('not-a-date', '2024-01-01'),
            ('2024-02-02', '2024-02-01'),
            ('2023-12-31', '2024-12-31'),
        ]
        for start, end in bad_ranges:
            with self.subTest(start=start, end=end), self.assertRaises(frappe.ValidationError):
                date_limits.date_range(start, end)

    def test_reporting_date_filters_include_the_full_end_date(self):
        filters = date_limits.date_filters(None, '2024-03-01', '2024-03-31', field='posting_date')
        self.assertEqual(filters, [['posting_date', '>=', '2024-03-01'], ['posting_date', '<', '2024-04-01']])

    def test_reference_targets_are_cached_for_the_request(self):
        modules = {'sales': {'lanes': [{'steps': [{'doctype': 'Sales Order'}, {'doctype': 'Sales Invoice'}]}]}}
        with patch.object(frappe.local, 'my_space_reference_targets', None, create=True), patch.object(
            process, 'catalog', return_value=modules
        ) as get_catalog:
            first = process._reference_targets()
            second = process._reference_targets()

        self.assertIs(first, second)
        self.assertEqual(first, {'Sales Order', 'Sales Invoice', 'Quotation', 'Supplier Quotation', 'Request for Quotation'})
        get_catalog.assert_called_once_with()

    def test_reference_collection_respects_visible_fields_permissions_and_self_links(self):
        fields = [
            SimpleNamespace(fieldname='customer', fieldtype='Link', options='Customer', hidden=False),
            SimpleNamespace(fieldname='self_link', fieldtype='Link', options='Sales Order', hidden=False),
            SimpleNamespace(fieldname='reference_doctype', fieldtype='Link', options='DocType', hidden=False),
            SimpleNamespace(fieldname='reference_name', fieldtype='Dynamic Link', options='reference_doctype', hidden=False),
            SimpleNamespace(fieldname='private_customer', fieldtype='Link', options='Customer', hidden=True),
        ]
        meta = SimpleNamespace(fields=fields)
        record = frappe._dict(customer='CUST-1', self_link='SO-1', reference_doctype='Supplier Quotation',
                              reference_name='SQ-1', private_customer='CUST-2')
        targets = {'Customer', 'Sales Order', 'Supplier Quotation'}
        cache = {}
        found, result = set(), []
        with patch.object(frappe, 'has_permission', side_effect=lambda _target, _permission, doc=None: doc != 'SQ-1') as has_permission:
            process._collect_references(record, meta, {field.fieldname for field in fields}, targets,
                                        found, result, cache, ('Sales Order', 'SO-1'))
            process._collect_references(frappe._dict(customer='CUST-1'), meta, {'customer'}, targets,
                                        set(), [], cache)

        self.assertEqual([(item['doctype'], item['name']) for item in result], [('Customer', 'CUST-1')])
        self.assertEqual(has_permission.call_count, 2)

    def test_business_flow_batches_child_reference_reads(self):
        parent_link = SimpleNamespace(fieldname='customer', fieldtype='Link', options='Customer', hidden=False)
        table_field = SimpleNamespace(fieldname='items', fieldtype='Table', options='Sales Order Item', hidden=False, permlevel=0)
        child_link = SimpleNamespace(fieldname='item_code', fieldtype='Link', options='Item', hidden=False)
        parent_meta = SimpleNamespace(fields=[parent_link, table_field], permissions=[], get_table_fields=lambda: [table_field])
        child_meta = SimpleNamespace(fields=[child_link], permissions=[])
        row = frappe._dict(name='SO-1', customer='CUST-1')
        child_row = frappe._dict(parent='SO-1', item_code='ITEM-1')

        with patch.object(process, 'get_permitted_fields', side_effect=[['customer'], ['item_code']]), patch.object(
            frappe, 'get_meta', side_effect=[child_meta]
        ), patch.object(frappe, 'get_all', return_value=[child_row]) as get_all, patch.object(
            process, '_reference_targets', return_value={'Customer', 'Item'}
        ), patch.object(frappe, 'has_permission', return_value=True):
            process._batch_document_references([row], 'Sales Order', parent_meta, {})

        self.assertEqual([(ref['doctype'], ref['name']) for ref in row.references],
                         [('Customer', 'CUST-1'), ('Item', 'ITEM-1')])
        get_all.assert_called_once_with(
            'Sales Order Item',
            filters={'parent': ['in', ['SO-1']], 'parenttype': 'Sales Order', 'parentfield': 'items'},
            fields=['parent', 'item_code'],
            limit_page_length=0,
        )

    def test_business_flow_keeps_child_field_permlevel_rules(self):
        child_table = SimpleNamespace(fieldname='items', fieldtype='Table', hidden=False, permlevel=1)
        readable_meta = SimpleNamespace(permissions=[SimpleNamespace(role='Reviewer', read=1, permlevel=1)])
        unreadable_meta = SimpleNamespace(permissions=[SimpleNamespace(role='Reviewer', read=0, permlevel=1)])
        with patch.dict(frappe.session, {'user': 'reviewer'}), patch.object(
            frappe, 'get_roles', return_value=['Reviewer']
        ):
            self.assertTrue(process._readable_table(readable_meta, child_table))
            self.assertFalse(process._readable_table(unreadable_meta, child_table))

    def test_expense_claim_workflow_actions_map_to_native_decisions(self):
        cases = [
            ('Approve claim', 'Review', 0, 'Approved'),
            ('Continue', 'Approved', 0, 'Approved'),
            ('Reject claim', 'Review', 0, 'Rejected'),
            ('Continue', 'Rejected', 0, 'Rejected'),
            ('Complete', 'Posted', 1, 'Approved'),
            ('Review', 'In Progress', 0, None),
        ]
        for action, state, doc_status, expected in cases:
            with self.subTest(action=action, state=state):
                transition = SimpleNamespace(action=action)
                next_state = SimpleNamespace(state=state, doc_status=doc_status)
                self.assertEqual(expense_claim_decision(transition, next_state), expected)
        self.assertIsNone(expense_claim_decision(None, SimpleNamespace(state='Approved', doc_status=1)))

    def test_setup_checklist_only_links_to_permitted_setup_pages(self):
        profile = {'employee': None, 'can_checkin': False, 'shift': None}
        with patch.object(frappe, 'has_permission', return_value=False) as has_permission, patch.object(
            frappe.db, 'table_exists', return_value=False
        ):
            items = welcomes.get_setup_checklist(profile)

        self.assertEqual([item['ready'] for item in items], [False, False, False, False])
        self.assertTrue(all(not item['url'] for item in items))
        has_permission.assert_not_called()

    def test_admin_diagnostics_suppress_unreadable_links(self):
        with patch.object(frappe.db, 'table_exists', return_value=True), patch.object(
            frappe, 'has_permission', return_value=False
        ):
            checks = welcomes.get_admin_diagnostics()

        self.assertEqual(len(checks), 4)
        self.assertTrue(all(check['ready'] for check in checks))
        self.assertTrue(all(not check['url'] for check in checks))

    def test_personal_expense_claim_fields_follow_field_permissions(self):
        meta = SimpleNamespace(has_field=lambda field: field in {'owner', 'total_claimed_amount', 'remark'})
        self.assertEqual(welcomes.expense_claim_list_fields(meta, {'remark'}), ['name', 'docstatus', 'remark'])

    def test_entry_rejects_unknown_form_and_guest(self):
        with self.assertRaises(frappe.ValidationError):
            entry.require_access('unknown-form')
        with patch.dict(frappe.session, {'user': 'Guest'}), patch.object(frappe, 'get_roles', return_value=[]):
            with self.assertRaises(frappe.PermissionError):
                entry.require_access('sales-order')

    def test_entry_rejects_fields_outside_the_form_allowlist(self):
        spec = entry.FORMS['sales-order']
        with patch.object(entry, '_fields', return_value=[]):
            with self.assertRaises(frappe.PermissionError):
                entry._apply_entry_data(spec, {'unexpected_field': 'value'})

    def test_locked_entry_rejects_stale_and_submitted_documents(self):
        spec = entry.FORMS['sales-order']
        for modified, current_modified, docstatus, exception in [
            ('old-version', 'new-version', 0, frappe.TimestampMismatchError),
            ('current-version', 'current-version', 1, frappe.ValidationError),
        ]:
            with self.subTest(docstatus=docstatus):
                doc = SimpleNamespace(modified=current_modified, docstatus=docstatus, reload=lambda: None)
                doc.check_permission = lambda permission: None
                with patch.object(entry, 'require_access', return_value=spec), patch.object(
                    frappe, 'get_doc', return_value=doc
                ), patch.object(frappe.db, 'get_value', return_value=current_modified):
                    with self.assertRaises(exception):
                        entry._locked_document('sales-order', 'SO-TEST', modified)


if __name__ == '__main__':
    unittest.main()
