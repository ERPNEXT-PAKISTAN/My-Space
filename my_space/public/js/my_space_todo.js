(function () {
	'use strict';
	const panel = document.getElementById('todo-workspace');
	if (!panel || panel.dataset.canView !== '1') return;
	const tab = document.getElementById('panel-todo');
	const $ = (selector) => panel.querySelector(selector);
	const results = $('#todo-results');
	const message = $('#todo-message');
	const state = { tasks: [], page: 0, hasMore: false, view: 'list', group: 'status', busy: false, total: 0 };
	const pageSize = 20;
	const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
	const csrf = document.getElementById('welcome-csrf')?.value || frappe?.csrf_token || '';
	const api = async (method, args = {}) => {
		const response = await fetch(`/api/method/my_space.todo.${method}`, {
			method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Frappe-CSRF-Token': csrf },
			body: JSON.stringify(args),
		});
		const payload = await response.json();
		if (!response.ok || payload.exc) throw new Error(payload._server_messages ? JSON.parse(payload._server_messages)[0] : payload.message || 'Unable to complete this action.');
		return payload.message;
	};
	const callArgs = () => ({ search: $('#todo-search').value, status: $('#todo-status').value, priority: $('#todo-priority').value, date_from: $('#todo-from').value || null, date_to: $('#todo-to').value || null, start: state.page * pageSize });
	function setMessage(text, error = false) { message.textContent = text || ''; message.classList.toggle('is-error', error); }
	function taskUrl(task) { return `/app/todo/${encodeURIComponent(task.name)}`; }
	function bucket(task) { return state.group === 'allocated_to' ? task.allocated_to || 'Unassigned' : task[state.group] || 'Not set'; }
	function groups(tasks) { const map = new Map(); tasks.forEach((task) => { const key = state.group ? bucket(task) : 'Tasks'; if (!map.has(key)) map.set(key, []); map.get(key).push(task); }); return map; }
	function priorityClass(value) { return `todo-priority-${String(value || 'medium').toLowerCase()}`; }
	function actions(task) { return `<div class="todo-row-actions">${task.can_edit ? `<button type="button" data-todo-edit="${esc(task.name)}">Edit</button><button type="button" data-todo-status="${esc(task.name)}" data-status="${task.status === 'Open' ? 'Closed' : 'Open'}">${task.status === 'Open' ? 'Mark done' : 'Reopen'}</button>` : ''}<a href="${esc(taskUrl(task))}" aria-label="Open ${esc(task.name)} in Desk">↗</a></div>`; }
	function card(task) { return `<article class="todo-card"><div class="todo-card-top"><span class="todo-status-badge todo-state-${esc(task.status.toLowerCase())}">${esc(task.status)}</span><span class="todo-priority ${priorityClass(task.priority)}">${esc(task.priority)}</span></div><h3>${esc(task.description || '(No description)')}</h3><div class="todo-card-meta"><span>Due ${esc(task.date || 'No due date')}</span><span>${esc(task.allocated_to || 'Unassigned')}</span></div><div class="todo-card-foot"><a href="${esc(taskUrl(task))}">${esc(task.name)}</a>${actions(task)}</div></article>`; }
	function renderKpis() {
		const tasks = state.tasks;
		const open = tasks.filter((task) => task.status === 'Open').length;
		const closed = tasks.filter((task) => task.status === 'Closed').length;
		const overdue = tasks.filter((task) => task.status === 'Open' && task.date && task.date < new Date().toISOString().slice(0, 10)).length;
		$('#todo-kpis').innerHTML = [['Open on this page', open], ['Completed', closed], ['Overdue', overdue], ['Visible tasks', state.total]].map(([label, value]) => `<article><span>${label}</span><strong>${value}</strong></article>`).join('');
	}
	function renderList() {
		const grouped = groups(state.tasks);
		let rows = '';
		for (const [heading, tasks] of grouped) {
			if (state.group) rows += `<tr class="todo-group-row"><th colspan="6">${esc(heading)} <small>${tasks.length}</small></th></tr>`;
			rows += tasks.map((task) => `<tr><td><a class="todo-task-name" href="${esc(taskUrl(task))}">${esc(task.description || '(No description)')}</a><small class="todo-document-id">${esc(task.name)}</small></td><td><span class="todo-status-badge todo-state-${esc(task.status.toLowerCase())}">${esc(task.status)}</span></td><td><span class="todo-priority ${priorityClass(task.priority)}">${esc(task.priority)}</span></td><td>${esc(task.allocated_to || 'Unassigned')}</td><td>${esc(task.date || '—')}</td><td>${actions(task)}</td></tr>`).join('');
		}
		return `<div class="todo-table-wrap"><table class="todo-table"><thead><tr><th>Task</th><th>Status</th><th>Priority</th><th>Assigned to</th><th>Due date</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="todo-no-results">No tasks match these filters.</td></tr>'}</tbody></table></div>`;
	}
	function renderKanban() {
		return `<div class="todo-kanban">${[...groups(state.tasks)].map(([heading, tasks]) => `<section class="todo-kanban-column"><header><strong>${esc(heading)}</strong><span>${tasks.length}</span></header><div>${tasks.map(card).join('') || '<p class="todo-no-results">No tasks</p>'}</div></section>`).join('')}</div>`;
	}
	function renderChart() {
		const data = [...groups(state.tasks)].map(([label, tasks]) => [label, tasks.length]).sort((a, b) => b[1] - a[1]);
		const max = Math.max(1, ...data.map((row) => row[1]));
		return `<section class="todo-chart"><div class="todo-chart-heading"><div><h3>Tasks by ${esc($('#todo-group').selectedOptions[0]?.textContent || 'group')}</h3><p>Counts for the current filters and loaded page.</p></div><span>${state.total} total</span></div><div class="todo-chart-bars">${data.map(([label, value]) => `<div class="todo-chart-row"><span>${esc(label)}</span><div><i style="width:${Math.max(value ? 5 : 0, (value / max) * 100)}%"></i></div><strong>${value}</strong></div>`).join('') || '<p class="todo-no-results">No tasks to chart.</p>'}</div></section>`;
	}
	function render() {
		renderKpis();
		results.innerHTML = state.view === 'kanban' ? renderKanban() : state.view === 'chart' ? renderChart() : renderList();
		$('#todo-page').textContent = `${state.total ? state.page * pageSize + 1 : 0}–${state.page * pageSize + state.tasks.length} of ${state.total} loaded tasks`;
		$('#todo-prev').disabled = state.page === 0 || state.busy;
		$('#todo-next').disabled = !state.hasMore || state.busy;
		panel.querySelectorAll('[data-todo-view]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.todoView === state.view)));
	}
	async function load() {
		if (state.busy) return;
		state.busy = true; setMessage('Loading tasks…'); render();
		try {
			const result = await api('get_todos', callArgs());
			state.tasks = result.tasks || []; state.hasMore = Boolean(result.has_more); state.total = state.page * pageSize + state.tasks.length + (state.hasMore ? 1 : 0);
			setMessage(state.tasks.length ? 'Tasks updated.' : 'No tasks found. Create a task or adjust your filters.');
		} catch (error) { setMessage(error.message, true); state.tasks = []; state.hasMore = false; }
		finally { state.busy = false; render(); }
	}
	function openEditor(task = null) {
		if (task && !task.can_edit) return;
		const dialog = document.createElement('dialog'); dialog.className = 'todo-editor';
		dialog.innerHTML = `<form method="dialog"><header><div><span class="welcome-eyebrow">TASK DETAILS</span><h2>${task ? 'Edit task' : 'Create task'}</h2></div><button class="todo-dialog-close" value="cancel" aria-label="Close">×</button></header><label>Description<textarea name="description" rows="5" maxlength="2000" required placeholder="What needs to be done?">${esc(task?.description || '')}</textarea></label><div class="todo-editor-fields"><label>Priority<select name="priority"><option ${task?.priority === 'Low' ? 'selected' : ''}>Low</option><option ${!task || task.priority === 'Medium' ? 'selected' : ''}>Medium</option><option ${task?.priority === 'High' ? 'selected' : ''}>High</option></select></label><label>Due date<input name="date" type="date" value="${esc(task?.date || '')}"></label></div><footer><button value="cancel">Cancel</button><button type="button" class="todo-primary" data-save>${task ? 'Save changes' : 'Create task'}</button></footer></form>`;
		document.body.append(dialog);
		dialog.querySelector('[data-save]').addEventListener('click', async () => {
			const form = dialog.querySelector('form'); if (!form.reportValidity()) return;
			const values = Object.fromEntries(new FormData(form)); const button = dialog.querySelector('[data-save]'); button.disabled = true; button.textContent = 'Saving…';
			try {
				if (task) await api('update_todo', { name: task.name, modified: task.modified, ...values });
				else await api('create_todo', values);
				dialog.close(); setMessage(task ? 'Task updated.' : 'Task created.'); await load();
			} catch (error) { setMessage(error.message, true); button.disabled = false; button.textContent = task ? 'Save changes' : 'Create task'; }
		});
		dialog.addEventListener('close', () => dialog.remove(), { once: true }); dialog.showModal();
	}
	async function changeStatus(task, status) {
		if (!task?.can_edit || state.busy) return;
		try { await api('set_todo_status', { name: task.name, modified: task.modified, status }); setMessage(status === 'Closed' ? 'Task marked done.' : 'Task reopened.'); await load(); }
		catch (error) { setMessage(error.message, true); }
	}
	tab.addEventListener('click', async (event) => {
		const viewButton = event.target.closest('[data-todo-view]'); if (viewButton) { state.view = viewButton.dataset.todoView; render(); return; }
		if (event.target.closest('#todo-create')) return openEditor();
		if (event.target.closest('#todo-refresh') || event.target.closest('#todo-apply')) { state.page = 0; return load(); }
		if (event.target.closest('#todo-clear')) { ['#todo-search', '#todo-status', '#todo-priority', '#todo-from', '#todo-to'].forEach((selector) => { $(selector).value = ''; }); state.page = 0; return load(); }
		if (event.target.closest('#todo-prev')) { state.page = Math.max(0, state.page - 1); return load(); }
		if (event.target.closest('#todo-next')) { state.page += 1; return load(); }
		const editButton = event.target.closest('[data-todo-edit]'); if (editButton) return openEditor(state.tasks.find((task) => task.name === editButton.dataset.todoEdit));
		const statusButton = event.target.closest('[data-todo-status]'); if (statusButton) return changeStatus(state.tasks.find((task) => task.name === statusButton.dataset.todoStatus), statusButton.dataset.status);
	});
	$('#todo-group').addEventListener('change', (event) => { state.group = event.target.value; render(); });
	$('#todo-search').addEventListener('keydown', (event) => { if (event.key === 'Enter') { state.page = 0; load(); } });
	['#todo-status', '#todo-priority', '#todo-from', '#todo-to'].forEach((selector) => $(selector).addEventListener('change', () => { state.page = 0; load(); }));
	load();
})();
