/* New admin reporting controls. Local storage is never used as proof of admin role. */
(() => {
  'use strict';
  const tokenKey='raj_dashboard_session_token', deviceKey='raj_dashboard_device_id';
  const providers=new Map();
  let client, admin=false, checkedKey='', checkedAt=0, pending=null;
  const args=()=>({p_session_token:localStorage.getItem(tokenKey)||'',p_device_id:localStorage.getItem(deviceKey)||''});
  const key=()=>JSON.stringify(args());
  function db(){
    if(!client){const c=window.RAJ_CONFIG||{};client=window.supabase.createClient(c.supabaseUrl,c.supabasePublishableKey||c.supabaseAnonKey);}
    return client;
  }
  async function rpc(name,params={}){const {data,error}=await db().rpc(name,params);if(error)throw Error(error.message);return data;}
  function paint(){document.querySelectorAll('[data-raj-admin-report]').forEach(e=>{e.hidden=!admin;});}
  function revoke(){admin=false;paint();}
  async function verify(force=false){
    const k=key(),a=args();
    if(!a.p_session_token||!a.p_device_id){checkedKey=k;revoke();return false;}
    if(pending){await pending;if(k!==key())return false; if(!force&&checkedKey===k)return admin;}
    if(!force&&k===checkedKey&&Date.now()-checkedAt<60000)return admin;
    if(k!==checkedKey)revoke();
    const operation=(async()=>{
      let ok=false;
      try{const result=await rpc('raj_app_validate_session',a);ok=result?.success===true&&String(result?.user?.role||'').trim().toLowerCase()==='admin';}
      catch(e){console.warn('Admin reporting session validation failed:',e.message);}
      if(k!==key()){revoke();return false;}
      checkedKey=k;checkedAt=Date.now();admin=ok;paint();return ok;
    })();
    pending=operation;
    try{return await operation;}finally{if(pending===operation)pending=null;}
  }
  async function requireAdmin(){if(!await verify(true))throw Error('Admin login required. Please sign in as Admin.');}
  const asNumber=v=>{const n=Number(v);return Number.isFinite(n)?n:0;};
  function tableData(table){
    const rows=[...table.rows].filter(r=>!r.hidden&&getComputedStyle(r).display!=='none');
    if(!rows.length)return [];
    const headers=[...rows[0].cells].map(c=>c.textContent.trim().replace(/[▲▼↑↓↕]/g,'').trim());
    const skip=new Set(headers.map((h,i)=>/^view$|^action(s)?$/i.test(h)?i:-1));
    return rows.filter((r,i)=>i===0||![...r.cells].some(c=>c.colSpan>1||c.classList.contains('empty'))).map((r,i)=>[...r.cells].filter((c,j)=>!skip.has(j)).map(c=>{
      let val=c.textContent.trim();
      if(i){const h=headers[c.cellIndex]||'';if(/qty|quantity|amount|sales|taxable|balance|value|budget|target|diff|record|count|customers|parts|pdc|^\d+$|achv|^avg|rank/i.test(h)&&!(/code|name|status|party|group|customer \/|salesman/i.test(h))){
        const clean=val.replace(/[₹,\s%]/g,'');if(/^-?\d+(\.\d+)?$/.test(clean))return Number(clean);
      }}
      return val;
    }));
  }
  function records(data,cols){
    if(!cols){cols=[...new Set(data.flatMap(r=>Object.keys(r)))].map(k=>[k,k]);}
    return [cols.map(c=>c[1]),...data.map(r=>cols.map(([key,label,transform])=>{const v=transform?transform(r):r[key]??'';return /^(qty|quantity|taxable|amount|balance|stock_value|closing_qty|min_qty|max_qty|sales_qty|target_budget|actual_sales|achievement_pct|part_nos|billed_days|customers|areas)$/.test(key)&&v!==''&&Number.isFinite(Number(v))?Number(v):v;}))];
  }
  async function exportWorkbook(name,sheets){
    const session=key(); await requireAdmin();
    if(!window.XLSX)throw Error('Excel library could not load. Check internet connection and refresh.');
    const wb=XLSX.utils.book_new();let count=0;
    for(const s of sheets){
      const data=await s.data();
      if(!Array.isArray(data)||data.length<2)continue;
      // Explicit cell values; text beginning with = is stored as text, not a formula.
      for(let start=1,part=1;start<data.length;start+=1048575,part++){
        const ws=XLSX.utils.aoa_to_sheet([data[0],...data.slice(start,start+1048575)]);
        ws['!cols']=data[0].map(v=>({wch:Math.max(13,Math.min(38,String(v).length+3))}));
        const suffix=part>1?' '+part:'';
        let title=String(s.name).replace(/[\\/?*\[\]:]/g,' ').slice(0,31-suffix.length)+suffix;
        while(wb.SheetNames.includes(title))title=title.slice(0,27)+' '+(++count);
        XLSX.utils.book_append_sheet(wb,ws,title);
      }
    }
    if(!wb.SheetNames.some(n=>n!=='Report Scope'))throw Error('No report rows to export. Load data first.');
    if(session!==key())throw Error('Session changed. Please sign in again.');
    await requireAdmin();
    XLSX.writeFile(wb,name+'-'+new Date().toISOString().slice(0,10)+'.xlsx');
  }
  function reportLabel(t){const id=t.id||t.tBodies[0]?.id||t.parentElement?.id;const names={tableBody:'Sales Records',groupSummaryBody:'Sales Analysis',budgetTableBody:'Customer Budget',analysisTable:'Performance Analysis',customerDetails:'Customer Details',uploadHistory:'Upload History',topCustomers:'Top Customers',overdueCustomers:'Overdue Customers',summaryCompare:'Summary Comparison',snapshotHistory:'Snapshot History',groupBody:'Stock Group Summary',historyBody:'Upload History',detailBody:'Part Number Details'};return names[id]||t.closest('section,article,.card,.panel')?.querySelector('h2,h3,.card-title b,.card-head b')?.textContent?.trim()||'Report';}
  function providerFor(t){return providers.get(t.id)||providers.get(t.tBodies[0]?.id)||providers.get(t.parentElement?.id);}
  function sheet(t){const provider=providerFor(t);return {name:reportLabel(t),data:()=>provider?provider():tableData(t)};}
  function visible(t){return t.getClientRects().length>0&&!t.closest('[hidden]');}
  function dashboardSheets(){
    const meta=[['Field','Value'],['Dashboard',document.title]];
    for(const id of ['activeFiltersBar','activeFilters','activeScope','dateFrom','dateTo','stockDate','salesFrom','salesTo','snapshotSelect','compareSnapshotSelect']){
      const e=document.getElementById(id);if(e&&visible(e))meta.push([id,e.selectedOptions?.[0]?.textContent||e.value||e.textContent.trim()]);
    }
    const sheets=[...document.querySelectorAll('main table')].filter(visible).map(sheet);
    if(window.Chart?.getChart)for(const c of document.querySelectorAll('main canvas')){
      if(!visible(c))continue;const chart=Chart.getChart(c);if(!chart||!chart.data?.labels?.length)continue;
      const labels=chart.data.labels,sets=chart.data.datasets||[];
      const data=[['Label',...sets.map((d,i)=>d.label||('Series '+(i+1)))],...labels.map((l,i)=>[l,...sets.map(d=>Array.isArray(d.data)?d.data[i]??'':'')])];
      sheets.push({name:c.closest('.card,.panel,article')?.querySelector('b,h2,h3')?.textContent?.trim()||c.id||'Chart Data',data:()=>data});
    }
    return [{name:'Report Scope',data:()=>meta},...sheets];
  }
  function action(btn,fn){btn.addEventListener('click',async()=>{if(btn.disabled)return;btn.disabled=true;const label=btn.textContent;btn.textContent='Preparing Excel…';try{await fn();}catch(e){alert(e.message||String(e));}finally{btn.disabled=false;btn.textContent=label;}});}
  function button(label){const b=document.createElement('button');b.type='button';b.className='raj-export-btn';b.textContent=label;b.dataset.rajAdminReport='';b.hidden=!admin;return b;}
  function scan(){
    if(!admin)return;
    for(const t of document.querySelectorAll('main table, #detailModal table')){
      if(!visible(t))continue;
      const mount=t.closest('.table-wrap,.summary-table-wrap,.budget-table-wrap')||t;
      if(!mount||mount.previousElementSibling?.classList.contains('raj-export-bar'))continue;
      const bar=document.createElement('div');bar.className='raj-export-bar';bar.dataset.rajAdminReport='';
      const b=button('Export to Excel');bar.append(b);mount.before(bar);
      action(b,()=>{const current=mount.matches("table")?mount:mount.querySelector("table");if(!current)throw Error("No data loaded.");return exportWorkbook(reportLabel(current).replace(/[^a-z0-9 -]/gi,""),[sheet(current)]);});
    }
  }
  function start(){
    const nav=document.querySelector('.dash-menu-nav,.sidebar nav');
    if(nav&&!nav.querySelector('[href="fast-moving.html"]')){
      const a=document.createElement('a');a.href='fast-moving.html';a.textContent='Fast Moving Items';a.dataset.rajAdminReport='';a.hidden=true;nav.append(a);
    }
    const header=document.querySelector('main header,header.topbar');
    if(header){const b=button('Export Dashboard to Excel');header.append(b);action(b,()=>exportWorkbook(document.title.replace(/[^a-z0-9 -]/gi,''),dashboardSheets()));}
    const refresh=async()=>{await verify();scan();};
    refresh();setInterval(refresh,1500);
    window.addEventListener('storage',()=>{if(key()!==checkedKey)revoke();refresh();});
    window.addEventListener('focus',async()=>{await verify(true);scan();});
    new MutationObserver(()=>{if(key()!==checkedKey)revoke();}).observe(document.body,{childList:true,subtree:true});
  }
  window.RajAdminReports={args,rpc,verify,requireAdmin,exportWorkbook,records,register:(id,fn)=>providers.set(id,fn),asNumber,tableData};
  if(!document.documentElement.dataset.fastMoving){
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
  }
})();
