"""My Space user preferences and safe local navigation."""
from urllib.parse import unquote, urlparse
import frappe
from frappe import _

PALETTES = ('mint', 'purple', 'blue', 'amber', 'graphite', 'gray')


def sanitize_redirect(redirect):
    if not isinstance(redirect, str):
        return '/desk'
    decoded = unquote(redirect)
    if not decoded.startswith('/') or decoded.startswith('//') or chr(92) in decoded or any(ord(char) < 32 for char in decoded):
        return '/desk'
    parsed = urlparse(decoded)
    if parsed.scheme or parsed.netloc:
        return '/desk'
    return redirect


def get_theme():
    theme = frappe.defaults.get_user_default('my_space_theme') or frappe.defaults.get_user_default('flow_theme')
    return theme if theme in ('light', 'dark') else 'light'


def get_palette():
    palette = frappe.defaults.get_user_default('my_space_palette') or frappe.defaults.get_user_default('flow_palette')
    legacy = {'default': 'mint', 'violet': 'purple', 'ocean': 'blue', 'spring': 'mint', 'pastel': 'mint', 'sunset': 'amber'}
    palette = legacy.get(palette, palette)
    return palette if palette in PALETTES else 'mint'


@frappe.whitelist(methods=['POST'])
def set_theme(theme):
    if frappe.session.user == 'Guest':
        raise frappe.PermissionError
    if theme not in ('light', 'dark'):
        frappe.throw(_('Choose Light or Dark mode.'))
    frappe.defaults.set_user_default('my_space_theme', theme)
    return {'theme': theme}


@frappe.whitelist(methods=['POST'])
def set_palette(palette):
    if frappe.session.user == 'Guest':
        raise frappe.PermissionError
    if palette not in PALETTES:
        frappe.throw(_('Choose a valid color palette.'))
    frappe.defaults.set_user_default('my_space_palette', palette)
    return {'palette': palette}
