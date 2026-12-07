/* Native My Space Business Flow; no embedded Desk page. */
(() => {
  const panel=document.getElementById('panel-process');
  const $=id=>document.getElementById('msp-'+id);
  const esc=window.MySpaceUI.escape;
  const state={catalog:[],module:null,doctype:null,start:0,sequence:0,busy:false,columns:new Set(),view:'list',group:'',sort:'modified',descending:true};
  let initializing;
  async function api(method,args={}) {
    const response=await fetch('/api/method/my_space.process.'+method,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Frappe-CSRF-Token':document.getElementById('welcome-csrf').value},body:JSON.stringify(args)});
    const data=await response.json();
    if(!response.ok||data.exc)throw Error(response.status===403?'Your account does not have permission to view these documents.':'Unable to load Business Flow. Please retry.');
    return data.message;
  }
  function renderModules() {
    $('modules').innerHTML=state.catalog.map(m=>`<button type="button" data-module="${esc(m.key)}" aria-pressed="${m.key===state.module}">${esc(m.label)}</button>`).join('');
    $('modules').querySelectorAll('button').forEach(b=>b.onclick=()=>chooseModule(b.dataset.module));
  }
  function renderLanes() {
    const module=state.catalog.find(m=>m.key===state.module);
    $('lanes').innerHTML=module.lanes.map(l=>`<section class="msp-lane"><h3>${esc(l.title)}</h3><div class="msp-steps">${l.steps.map(s=>`<button type="button" data-doctype="${esc(s.doctype)}" aria-pressed="${s.doctype===state.doctype}"><span aria-hidden="true">${esc(s.icon)}</span> ${esc(s.label)}</button>`).join('<span class="msp-arrow" aria-hidden="true">→</span>')}</div></section>`).join('');
    $('lanes').querySelectorAll('button').forEach(b=>b.onclick=()=>chooseStep(b.dataset.doctype));
  }
  async function chooseModule(key) {
    state.module=key;state.doctype=state.catalog.find(m=>m.key===key).lanes[0].steps[0].doctype;
    state.start=0;$('search').value='';$('stage').value='';renderModules();renderLanes();await load();
  }
  async function chooseStep(doctype) {
    state.doctype=doctype;state.start=0;$('search').value='';$('stage').value='';renderLanes();await load();
  }
  function format(value,column,row) {
    if(column.fieldtype==='References'){
      if(!value?.length)return '—';
      const link=ref=>`<a class="msp-reference" href="/app/${encodeURIComponent(String(ref.doctype||'').toLowerCase().replaceAll(' ','-'))}/${encodeURIComponent(ref.name)}" title="${esc(ref.label||ref.doctype)} · ${esc(ref.name)}">${esc(ref.label||ref.doctype)}: <strong>${esc(ref.name)}</strong></a>`;
      if(state.doctype==='Sales Order'){
        const shown=[];for(const type of ['Delivery Note','Sales Invoice']){const ref=value.find(item=>item.doctype===type);if(ref)shown.push(ref);}
        const shownKeys=new Set(shown.map(ref=>ref.doctype+'|'+ref.name)),remaining=value.filter(ref=>!shownKeys.has(ref.doctype+'|'+ref.name));
        return `<div class="msp-references">${shown.map(link).join('<span class="msp-reference-separator">·</span>')}${remaining.length?`<details class="msp-reference-more"><summary aria-label="Show all ${value.length} references" title="Show all references">⌄ <small>+${remaining.length}</small></summary><div>${remaining.map(link).join('')}</div></details>`:''}</div>`;
      }
      return `<div class="msp-references">${value.map(link).join('<span class="msp-reference-separator">·</span>')}</div>`;
    }
    if(value==null||value==='')return '—';
    if(column.fieldtype==='Currency'){try{return esc(new Intl.NumberFormat(undefined,{...(row.currency?{style:'currency',currency:row.currency}:{}),minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value)));}catch{return esc(Number(value).toLocaleString(undefined,{maximumFractionDigits:2}));}}
    if(column.fieldtype==='Date'||column.fieldtype==='Datetime'){const date=new Date(String(value).replace(' ','T'));return esc(Number.isNaN(date.getTime())?value:column.fieldtype==='Date'?date.toLocaleDateString():date.toLocaleString());}
    if(column.fieldtype==='Check')return Number(value)?'Yes':'No';
    if(['Int','Float','Percent'].includes(column.fieldtype)&&Number.isFinite(Number(value)))return esc(Number(value).toLocaleString(undefined,{maximumFractionDigits:2}));
    return esc(value);
  }
  function visibleColumns() {return state.data.columns.filter(c=>state.columns.has(c.fieldname));}
  function updateColumnCount() {
    $('column-count').textContent=`${visibleColumns().length}/${state.data.columns.length}`;
  }
  function quantityField(){return state.data?.columns.find(c=>['total_qty','qty','quantity','total_planned_qty','produced_qty','total_completed_qty','for_quantity'].includes(c.fieldname));}
  function renderIndicators(rows){const qf=quantityField(),qtotal=qf?rows.reduce((sum,row)=>sum+(Number(row[qf.fieldname])||0),0):null;const counts=[['Rows on this page',rows.length],['Draft',rows.filter(r=>Number(r.docstatus)===0).length],['Submitted',rows.filter(r=>Number(r.docstatus)===1).length],...(qf?[[qf.label+' total',qtotal.toLocaleString(undefined,{maximumFractionDigits:2})]]:[])];$('indicators').innerHTML=counts.map(([label,value])=>`<article class="msp-indicator"><small>${esc(label)}</small><strong>${esc(value)}</strong></article>`).join('');}
  function groupLabel(row,key){if(key==='status')return row.status||['Draft','Submitted','Cancelled'][Number(row.docstatus)]||'Other';if(key==='docstatus')return ['Draft','Submitted','Cancelled'][Number(row.docstatus)]||'Other';return row[key]||'Unassigned';}
  function sortRows(rows){const key=state.sort;if(!key)return rows;return [...rows].sort((a,b)=>{const av=a[key]??'',bv=b[key]??'';const result=typeof av==='number'||typeof bv==='number'?Number(av||0)-Number(bv||0):String(av).localeCompare(String(bv),undefined,{numeric:true,sensitivity:'base'});return result*(state.descending?-1:1);});}
  function saveColumns() {
    try{localStorage.setItem('my-space-process:columns:v2:'+state.doctype,JSON.stringify([...state.columns]));}catch{}
    updateColumnCount();renderRows();
  }
  function renderRows() {
    const data=state.data,columns=visibleColumns();
    renderIndicators(data.rows);
    if(!data.rows.length){$('records').innerHTML='<p class="welcome-empty">No documents match your filters and permissions.</p>';return;}
    const rows=sortRows(data.rows),group=state.group,groups=group?[...new Map(rows.map(r=>[groupLabel(r,group),[]])).keys()].map(label=>[label,rows.filter(r=>groupLabel(r,group)===label)]):[['',rows]],documentUrl=r=>`/app/${encodeURIComponent(state.doctype.toLowerCase().replaceAll(' ','-'))}/${encodeURIComponent(r.name)}`;
    const statusCell=r=>`<div class="msp-statuses">${data.submittable?`<span class="msp-entry-${Number(r.docstatus)}"><small>Entry</small><b>${['Draft','Submitted','Cancelled'][Number(r.docstatus)]||'Draft'}</b></span>`:''}${r.status?`<span><small>Status</small><b>${esc(r.status)}</b></span>`:''}${!data.submittable&&!r.status?'—':''}</div>`;
    if(state.view==='kanban'){$('records').innerHTML=`<div class="msp-kanban">${groups.map(([label,items])=>`<section class="msp-kanban-group">${group?`<h4>${esc(label)} <small>${items.length}</small></h4>`:''}<div class="msp-kanban-cards">${items.map(r=>`<article class="msp-kanban-card"><a class="msp-document-link" href="${documentUrl(r)}">${esc(r.name)}</a>${statusCell(r)}<div class="msp-kanban-facts">${columns.slice(0,4).filter(c=>r[c.fieldname]!=null&&r[c.fieldname]!=='').map(c=>`<span><small>${esc(c.label)}</small><b>${format(r[c.fieldname],c,r)}</b></span>`).join('')}</div>${format(r.references,{fieldtype:'References'},r)}</article>`).join('')}</div></section>`).join('')}</div>`;return;}
    const totalColumns=columns.length+2;$('records').innerHTML=`<table class="msp-table"><thead><tr><th data-sort="name">Document${state.sort==='name'?(state.descending?' ↓':' ↑'):''}</th>${columns.map(c=>`<th data-sort="${esc(c.fieldname)}">${esc(c.label)}${state.sort===c.fieldname?(state.descending?' ↓':' ↑'):''}</th>`).join('')}<th data-sort="status">Status${state.sort==='status'?(state.descending?' ↓':' ↑'):''}</th></tr></thead><tbody>${groups.map(([label,items])=>`${group?`<tr class="msp-group-row"><td colspan="${totalColumns}">${esc(label)} <small>· ${items.length} documents</small></td></tr>`:''}${items.map(r=>`<tr><td data-label="Document"><a class="msp-document-link" href="${documentUrl(r)}">${esc(r.name)}</a></td>${columns.map(c=>`<td data-label="${esc(c.label)}">${format(r[c.fieldname],c,r)}</td>`).join('')}<td data-label="Status">${statusCell(r)}</td></tr>`).join('')}`).join('')}</tbody></table>`;
  }
  async function load() {
    if(!state.doctype||!ranges.valid())return;
    const sequence=++state.sequence;state.busy=true;
    window.MySpaceUI.setStatus($('status'),'Loading documents…');$('refresh').disabled=true;$('prev').disabled=true;$('next').disabled=true;
    try {
      const data=await api('get_documents',{doctype:state.doctype,start:state.start,search:$('search').value,stage:$('stage').value,company:$('company').value,date_from:$('from').value,date_to:$('to').value});
      if(sequence!==state.sequence)return;
      state.data=data;state.columns=new Set(data.columns.map(c=>c.fieldname));
      if(!data.columns.some(c=>c.fieldname===state.sort))state.sort=data.columns.some(c=>c.fieldname===data.date_field)?data.date_field:'name';
      try {const saved=JSON.parse(localStorage.getItem('my-space-process:columns:v2:'+state.doctype));if(Array.isArray(saved))state.columns=new Set(saved);}catch{}
      const qtyColumn=data.columns.find(c=>['total_qty','qty','quantity','total_planned_qty','produced_qty','total_completed_qty','for_quantity'].includes(c.fieldname));if(qtyColumn)state.columns.add(qtyColumn.fieldname);
      $('title').textContent=state.doctype;$('stage').disabled=!data.submittable;
      const groupFields=[...data.columns.filter(c=>['Data','Link','Select'].includes(c.fieldtype)).map(c=>[c.fieldname,c.label]),...(data.rows.some(r=>r.status)?[['status','Status']]:[]),...(data.rows.some(r=>r.company)?[['company','Company']]:[]),...(data.submittable?[['docstatus','Entry status']]:[])];
      $('group').innerHTML='<option value="">None</option>'+groupFields.map(([value,label])=>`<option value="${esc(value)}">${esc(label)}</option>`).join('');if(!groupFields.some(([value])=>value===state.group))state.group='';$('group').value=state.group;
      $('columns').innerHTML=data.columns.map(c=>`<label><input type="checkbox" value="${esc(c.fieldname)}" ${state.columns.has(c.fieldname)?'checked':''}><span>${esc(c.label)}</span></label>`).join('');
      $('columns').querySelectorAll('input').forEach(input=>input.onchange=()=>{input.checked?state.columns.add(input.value):state.columns.delete(input.value);saveColumns();});
      updateColumnCount();renderRows();window.MySpaceUI.setStatus($('status'),`${data.rows.length} document${data.rows.length===1?'':'s'} shown · ${$('from').value} – ${$('to').value} · Only records available to your account`,'success');
      $('page').textContent='Page '+(Math.floor(state.start/20)+1);$('prev').disabled=state.start===0;$('next').disabled=!data.has_more;
    }catch(error){if(sequence===state.sequence){window.MySpaceUI.setStatus($('status'),window.MySpaceUI.errorMessage(error,'Unable to load documents. Please retry.'),'error');$('records').replaceChildren();}}
    finally{if(sequence===state.sequence){state.busy=false;$('refresh').disabled=false;}}
  }
  async function init() {
    if(panel.hidden||state.catalog.length||initializing)return;
    initializing=(async()=>{
      $('status').textContent='Loading Business Flow…';
      state.catalog=await api('get_catalog');
      if(!state.catalog.length){$('status').textContent='No process modules are available for your account.';return;}
      await chooseModule(state.catalog[0].key);
    })().catch(error=>{window.MySpaceUI.setStatus($('status'),window.MySpaceUI.errorMessage(error,'Unable to load Business Flow. Please retry.'),'error');}).finally(()=>{initializing=null;});
  }
  $('columns-all').onclick=()=>{
    if(!state.data)return;
    state.columns=new Set(state.data.columns.map(c=>c.fieldname));
    $('columns').querySelectorAll('input').forEach(input=>input.checked=true);
    saveColumns();
  };
  $('columns-done').onclick=()=>{$('column-picker').open=false;$('column-picker').querySelector('summary').focus();};
  document.addEventListener('click',event=>{if(!$('column-picker').contains(event.target))$('column-picker').open=false;});
  $('column-picker').addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();$('column-picker').open=false;$('column-picker').querySelector('summary').focus();}});
  const ranges=window.MySpaceDateRange({period:$('period'),from:$('from'),to:$('to'),onChange:()=>{state.start=0;load();}});
  $('refresh').onclick=()=>state.catalog.length?load():init();
  $('records').addEventListener('click',event=>{const heading=event.target.closest('[data-sort]');if(heading){const key=heading.dataset.sort;state.descending=state.sort===key?!state.descending:false;state.sort=key;renderRows();}});
  panel.querySelectorAll('[data-view]').forEach(button=>button.onclick=()=>{state.view=button.dataset.view;panel.querySelectorAll('[data-view]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));if(state.data)renderRows();});
  $('group').onchange=()=>{state.group=$('group').value;if(state.data)renderRows();};
  let companyTimer;$('company').oninput=()=>{clearTimeout(companyTimer);companyTimer=setTimeout(()=>{state.start=0;load();},350);};
  $('stage').onchange=()=>{state.start=0;load();};
  let timer;$('search').oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{state.start=0;load();},350);};
  $('prev').onclick=()=>{if(!state.busy){state.start=Math.max(0,state.start-20);load();}};
  $('next').onclick=()=>{if(!state.busy){state.start+=20;load();}};
  new MutationObserver(init).observe(panel,{attributes:true,attributeFilter:['hidden']});init();
})();
