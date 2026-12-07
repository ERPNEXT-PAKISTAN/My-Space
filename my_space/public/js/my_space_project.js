(function () {
	'use strict';
	const panel = document.getElementById('project-workspace');
	if (!panel || panel.dataset.canView !== '1') return;
	const tab = document.getElementById('panel-projects');
	const $ = (selector) => panel.querySelector(selector);
	const results = $('#project-results');
	const message = $('#project-message');
	const state = { projects: [], page: 0, hasMore: false, view: 'list', group: 'status', busy: false, total: 0 };
	const pageSize = 20;
	const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
	const csrf = document.getElementById('welcome-csrf')?.value || window.frappe?.csrf_token || '';
	const api = async (method, args = {}) => {
		const response = await fetch(`/api/method/my_space.project.${method}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Frappe-CSRF-Token': csrf }, body: JSON.stringify(args) });
		const payload = await response.json();
		if (!response.ok || payload.exc) {
			let error = payload.message || 'Unable to complete this action.';
			try { if (payload._server_messages) error = JSON.parse(payload._server_messages).map((item) => JSON.parse(item).message).join(' '); } catch (_) { /* use the server message */ }
			throw new Error(error);
		}
		return payload.message;
	};
	const callArgs = () => ({ search: $('#project-search').value, status: $('#project-status').value, priority: $('#project-priority').value, date_from: $('#project-from').value || null, date_to: $('#project-to').value || null, start: state.page * pageSize });
	function setMessage(text, error = false) { message.textContent = text || ''; message.classList.toggle('is-error', error); }
	function projectUrl(project) { return `/app/project/${encodeURIComponent(project.name)}`; }
	function bucket(project) { return project[state.group] || (state.group === 'customer' ? 'No customer' : 'Not set'); }
	function groups(projects) { const grouped = new Map(); projects.forEach((project) => { const key = state.group ? bucket(project) : 'Projects'; if (!grouped.has(key)) grouped.set(key, []); grouped.get(key).push(project); }); return grouped; }
	function priorityClass(value) { return `todo-priority-${String(value || 'medium').toLowerCase()}`; }
	function actions(project) { const status = project.status === 'Open' ? 'On hold' : project.status === 'On hold' ? 'Open' : ''; return `<div class="todo-row-actions">${project.can_edit ? `<button type="button" data-project-edit="${esc(project.name)}">Edit</button>${status ? `<button type="button" data-project-status="${esc(project.name)}" data-status="${esc(status)}">${status === 'Open' ? 'Resume' : 'Put on hold'}</button>` : ''}` : ''}<a href="${esc(projectUrl(project))}" aria-label="Open ${esc(project.project_name)} in Desk">↗</a></div>`; }
	function card(project) { return `<article class="todo-card project-card"><div class="todo-card-top"><span class="todo-status-badge todo-state-${esc(project.status.toLowerCase().replaceAll(' ', '-'))}">${esc(project.status)}</span><span class="todo-priority ${priorityClass(project.priority)}">${esc(project.priority)}</span></div><h3>${esc(project.project_name)}</h3><div class="project-progress-line"><span><i style="width:${project.percent_complete}%"></i></span><b>${project.percent_complete}%</b></div><div class="todo-card-meta"><span>Due ${esc(project.expected_end_date || 'No end date')}</span><span>${esc(project.customer || project.project_type || 'No customer')}</span></div><div class="todo-card-foot"><a href="${esc(projectUrl(project))}">${esc(project.name)}</a>${actions(project)}</div></article>`; }
	function renderKpis() {
		const projects = state.projects;
		$('#project-kpis').innerHTML = [['Open projects', projects.filter((p) => p.status === 'Open').length], ['On hold', projects.filter((p) => p.status === 'On hold').length], ['Completed', projects.filter((p) => p.status === 'Completed').length], ['Visible projects', state.total]].map(([label, value]) => `<article><span>${label}</span><strong>${value}</strong></article>`).join('');
	}
	function renderList() {
		let rows = '';
		for (const [heading, projects] of groups(state.projects)) {
			if (state.group) rows += `<tr class="todo-group-row"><th colspan="7">${esc(heading)} <small>${projects.length}</small></th></tr>`;
			rows += projects.map((p) => `<tr><td><a class="todo-task-name" href="${esc(projectUrl(p))}">${esc(p.project_name)}</a><small class="todo-document-id">${esc(p.name)}</small></td><td><span class="todo-status-badge todo-state-${esc(p.status.toLowerCase().replaceAll(' ', '-'))}">${esc(p.status)}</span></td><td><span class="todo-priority ${priorityClass(p.priority)}">${esc(p.priority)}</span></td><td>${esc(p.customer || '—')}</td><td>${esc(p.expected_end_date || '—')}</td><td><span class="project-progress-line"><span><i style="width:${p.percent_complete}%"></i></span><b>${p.percent_complete}%</b></span></td><td>${actions(p)}</td></tr>`).join('');
		}
		return `<div class="todo-table-wrap"><table class="todo-table project-table"><thead><tr><th>Project</th><th>Status</th><th>Priority</th><th>Customer</th><th>Expected end</th><th>Progress</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="todo-no-results">No projects match these filters.</td></tr>'}</tbody></table></div>`;
	}
	function renderKanban() { return `<div class="todo-kanban">${[...groups(state.projects)].map(([heading, projects]) => `<section class="todo-kanban-column"><header><strong>${esc(heading)}</strong><span>${projects.length}</span></header><div>${projects.map(card).join('') || '<p class="todo-no-results">No projects</p>'}</div></section>`).join('')}</div>`; }
	function renderChart() {
		const data = [...groups(state.projects)].map(([label, projects]) => [label, projects.length, projects.length ? Math.round(projects.reduce((sum, p) => sum + p.percent_complete, 0) / projects.length) : 0]).sort((a, b) => b[1] - a[1]);
		const max = Math.max(1, ...data.map((row) => row[1]));
		return `<section class="todo-chart"><div class="todo-chart-heading"><div><h3>Projects by ${esc($('#project-group').selectedOptions[0]?.textContent || 'group')}</h3><p>Bars show project count. Average completion appears beside each group.</p></div><span>${state.total} total</span></div><div class="todo-chart-bars">${data.map(([label, count, completion]) => `<div class="todo-chart-row"><span>${esc(label)}</span><div><i style="width:${Math.max(count ? 5 : 0, count / max * 100)}%"></i></div><strong>${count} · ${completion}%</strong></div>`).join('') || '<p class="todo-no-results">No projects to chart.</p>'}</div></section>`;
	}
	function render() {
		renderKpis(); results.innerHTML = state.view === 'kanban' ? renderKanban() : state.view === 'chart' ? renderChart() : renderList();
		$('#project-page').textContent = `${state.total ? state.page * pageSize + 1 : 0}–${state.page * pageSize + state.projects.length} of ${state.total} loaded projects`;
		$('#project-prev').disabled = state.page === 0 || state.busy; $('#project-next').disabled = !state.hasMore || state.busy;
		panel.querySelectorAll('[data-project-view]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.projectView === state.view)));
	}
	async function load() {
		if (state.busy) return; state.busy = true; setMessage('Loading projects…'); render();
		try { const result = await api('get_projects', callArgs()); state.projects = result.projects || []; state.hasMore = Boolean(result.has_more); state.total = state.page * pageSize + state.projects.length + (state.hasMore ? 1 : 0); setMessage(state.projects.length ? 'Projects updated.' : 'No projects found. Create a project or adjust your filters.'); }
		catch (error) { setMessage(error.message, true); state.projects = []; state.hasMore = false; }
		finally { state.busy = false; render(); }
	}
	function openEditor(project = null) {
		if (project && !project.can_edit) return;
		const manual = project?.percent_complete_method === 'Manual';
		const dialog = document.createElement('dialog'); dialog.className = 'todo-editor';
		dialog.innerHTML = `<form method="dialog"><header><div><span class="welcome-eyebrow">PROJECT DETAILS</span><h2>${project ? 'Edit project' : 'Create project'}</h2></div><button class="todo-dialog-close" value="cancel" aria-label="Close">×</button></header><label>Project name<input name="project_name" maxlength="140" required value="${esc(project?.project_name || '')}" placeholder="Enter a clear project name"></label><div class="todo-editor-fields"><label>Priority<select name="priority"><option ${project?.priority === 'Low' ? 'selected' : ''}>Low</option><option ${!project || project.priority === 'Medium' ? 'selected' : ''}>Medium</option><option ${project?.priority === 'High' ? 'selected' : ''}>High</option></select></label><label>Expected start<input name="expected_start_date" type="date" value="${esc(project?.expected_start_date || '')}"></label><label>Expected end<input name="expected_end_date" type="date" value="${esc(project?.expected_end_date || '')}"></label>${manual ? `<label>Completion %<input name="percent_complete" type="number" min="0" max="100" step="1" value="${project.percent_complete}"></label>` : ''}</div><div class="todo-editor-fields"><label>Customer<input name="customer" value="${esc(project?.customer || '')}" placeholder="Customer ID (optional)"></label><label>Project type<input name="project_type" value="${esc(project?.project_type || '')}" placeholder="Project type (optional)"></label></div><small class="project-editor-note">${manual ? 'Completion is manually controlled for this project.' : 'Completion follows linked task progress in ERPNext.'}</small><footer><button value="cancel">Cancel</button><button type="button" class="todo-primary" data-save>${project ? 'Save changes' : 'Create project'}</button></footer></form>`;
		document.body.append(dialog);
		dialog.querySelector('[data-save]').addEventListener('click', async () => {
			const form = dialog.querySelector('form'); if (!form.reportValidity()) return; const values = Object.fromEntries(new FormData(form)); const button = dialog.querySelector('[data-save]'); button.disabled = true; button.textContent = 'Saving…';
			try { if (project) await api('update_project', { name: project.name, modified: project.modified, ...values }); else await api('create_project', values); dialog.close(); setMessage(project ? 'Project updated.' : 'Project created.'); await load(); }
			catch (error) { setMessage(error.message, true); button.disabled = false; button.textContent = project ? 'Save changes' : 'Create project'; }
		});
		dialog.addEventListener('close', () => dialog.remove(), { once: true }); dialog.showModal();
	}
	function openTaskEditor() {
		const dialog = document.createElement('dialog'); dialog.className = 'todo-editor';
		dialog.innerHTML = `<form method="dialog"><header><div><span class="welcome-eyebrow">TASK DETAILS</span><h2>New task</h2></div><button class="todo-dialog-close" value="cancel" aria-label="Close">×</button></header><label>Task name<input name="subject" maxlength="140" required placeholder="What needs to be done?"></label><div class="todo-editor-fields"><label>Project ID (optional)<input name="project" placeholder="Select or enter a project ID"></label><label>Priority<select name="priority"><option>Medium</option><option>High</option><option>Urgent</option><option>Low</option></select></label><label>Expected start<input name="expected_start_date" type="date"></label><label>Expected end<input name="expected_end_date" type="date"></label></div><label>Notes<textarea name="description" rows="4" maxlength="4000" placeholder="Add task details"></textarea></label><footer><button value="cancel">Cancel</button><button type="button" class="todo-primary" data-save>Create task</button></footer></form>`;
		document.body.append(dialog);
		dialog.querySelector('[data-save]').addEventListener('click', async () => {
			const form = dialog.querySelector('form'); if (!form.reportValidity()) return; const values = Object.fromEntries(new FormData(form)); const button = dialog.querySelector('[data-save]'); button.disabled = true; button.textContent = 'Creating…';
			try { const task = await api('create_project_task', values); dialog.close(); setMessage(`Task ${task.name} created.`); }
			catch (error) { setMessage(error.message, true); button.disabled = false; button.textContent = 'Create task'; }
		});
		dialog.addEventListener('close', () => dialog.remove(), { once: true }); dialog.showModal();
	}
	async function changeStatus(project, status) { if (!project?.can_edit || state.busy) return; try { await api('set_project_status', { name: project.name, modified: project.modified, status }); setMessage('Project status updated.'); await load(); } catch (error) { setMessage(error.message, true); } }
	tab.addEventListener('click', (event) => {
		const view = event.target.closest('[data-project-view]'); if (view) { state.view = view.dataset.projectView; render(); return; }
		if (event.target.closest('#project-create')) return openEditor();
		if (event.target.closest('#project-task-create')) return openTaskEditor();
		if (event.target.closest('#project-refresh') || event.target.closest('#project-apply')) { state.page = 0; return load(); }
		if (event.target.closest('#project-clear')) { ['#project-search', '#project-status', '#project-priority', '#project-from', '#project-to'].forEach((selector) => { $(selector).value = ''; }); state.page = 0; return load(); }
		if (event.target.closest('#project-prev')) { state.page = Math.max(0, state.page - 1); return load(); }
		if (event.target.closest('#project-next')) { state.page += 1; return load(); }
		const edit = event.target.closest('[data-project-edit]'); if (edit) return openEditor(state.projects.find((project) => project.name === edit.dataset.projectEdit));
		const status = event.target.closest('[data-project-status]'); if (status) return changeStatus(state.projects.find((project) => project.name === status.dataset.projectStatus), status.dataset.status);
	});
	$('#project-group').addEventListener('change', (event) => { state.group = event.target.value; render(); });
	$('#project-search').addEventListener('keydown', (event) => { if (event.key === 'Enter') { state.page = 0; load(); } });
	['#project-status', '#project-priority', '#project-from', '#project-to'].forEach((selector) => $(selector).addEventListener('change', () => { state.page = 0; load(); }));
	load();
})();
