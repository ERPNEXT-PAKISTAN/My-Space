/* Small shared interface helpers used by My Space's independent panels. */
(() => {
	const fallbackEscape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
		'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
	})[char]);
	window.MySpaceUI = Object.freeze({
		escape: value => window.frappe?.utils?.escape_html
			? window.frappe.utils.escape_html(String(value ?? ''))
			: fallbackEscape(value),
		errorMessage: (error, fallback = 'Something went wrong. Please retry.') => {
			if (error?.name === 'AbortError') return 'The request timed out. Please retry.';
			if (error instanceof TypeError) return 'The connection is unavailable. Please retry.';
			const message = String(error?.message || error || '').trim();
			return message ? message.slice(0, 250) : fallback;
		},
		setStatus: (element, message, state = '') => {
			if (!element) return;
			element.textContent = String(message ?? '');
			if (state) element.dataset.state = state;
			else delete element.dataset.state;
		}
	});
})();
