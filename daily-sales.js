(() => {
'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const TOKEN='raj_dashboard_session_token', DEVICE='raj_dashboard_device_id', USER='raj_dashboard_user';
let sb, analysis={}, budget={}, charts={}, detailPage=1, currentView='date_wise';
let salesUploadCache=null, budgetUploadCache=null;
const PAGE=50;
const filterDefs=[['day','Day'],['main_group','Main Group / Company'],['item_group','Item Group'],['customer_code','Customer / Party'],['item_code','Item Code / Part No.'],['sm','SM'],['order','OD / Order'],['area','Area'],['division','Division'],['city','City'],['pincode','Pincode'],['stores','Stores']];
const selections=Object.fromEntries(filterDefs.map(([k])=>[k,new Set()]));
const money=v=>'₹ '+Math.round(Number(v)||0).toLocaleString('en-IN');
const number=v=>(Number(v)||0).toLocaleString('en-IN',{maximumFractionDigits:2});
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function user(){try{return JSON.parse(localStorage.getItem(USER)||'{}')||{}}catch{return {}}}
function list(v){if(Array.isArray(v))return [...new Set(v.map(x=>String(x).trim()).filter(Boolean))];return String(v??'').split(/[,;|]/).map(x=>x.trim()).filter(Boolean)}
function admin(){const u=user();return String(u.role||'').toLowerCase()==='admin'||u.full_view===true||u.fullView===true}
function toast(m,stay=false){const e=$('#toast');e.textContent=m;e.style.display='block';clearTimeout(toast.t);if(!stay)toast.t=setTimeout(()=>e.style.display='none',3500)}
async function rpc(name,args={}){const {data,error}=await sb.rpc(name,args);if(error)throw error;return data}
function authArgs(){return {p_session_token:localStorage.getItem(TOKEN)||'',p_device_id:localStorage.getItem(DEVICE)||''}}
function iso(d){return d.toISOString().slice(0,10)}
function localDate(s){const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)}
function setDefaultDates(){const t=new Date(), y=new Date(t);y.setDate(t.getDate()-1);$('#dateFrom').value=iso(y);$('#dateTo').value=iso(y)}
function roleAllowed(key){if(admin())return null;const u=user(),role=String(u.role||'').toLowerCase();if(key==='sm'){const a=list(u.sm_access).filter(x=>x.toUpperCase()!=='ALL');if(role==='sm'||role==='saleshead')return a.length?a:null}if(key==='order'){const a=list(u.od_access).filter(x=>x.toUpperCase()!=='ALL');if(role==='od'||role==='saleshead')return a.length?a:null}return null}
function effective(key){const chosen=[...selections[key]];const allowed=roleAllowed(key);if(!allowed)return chosen; if(!chosen.length)return allowed; const x=chosen.filter(v=>allowed.includes(v));return x.length?x:['__RAJ_NO_MATCHING_SCOPE__']}
function params(){return {...authArgs(),p_date_from:$('#dateFrom').value,p_date_to:$('#dateTo').value,p_sm:effective('sm'),p_order:effective('order'),p_area:[...selections.area],p_division:[...selections.division],p_city:[...selections.city],p_pincode:[...selections.pincode],p_main_group:[...selections.main_group],p_item_group:[...selections.item_group],p_customer_code:[...selections.customer_code],p_item_code:[...selections.item_code],p_stores:[...selections.stores],p_day:[...selections.day]}}
function budgetParams(){return {...authArgs(),p_date_from:$('#dateFrom').value,p_date_to:$('#dateTo').value,p_sm:effective('sm'),p_order:effective('order'),p_area:[...selections.area],p_division:[...selections.division],p_customer_code:[...selections.customer_code],p_day:[]}}
function buildFilters(){const box=$('#filterPanel');box.innerHTML=filterDefs.map(([k,l])=>`<label>${l}<select multiple size="1" data-filter="${k}" title="Ctrl/Cmd click for multiple"><option value="">All</option></select></label>`).join('');box.addEventListener('change',e=>{const s=e.target;if(!s.matches('select[data-filter]'))return;const k=s.dataset.filter;selections[k]=new Set([...s.selectedOptions].map(o=>o.value).filter(Boolean));detailPage=1;loadAll()})}
function optionValues(){const out={day:['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'],sm:[],order:[],area:[],division:[],city:[],main_group:[],item_group:[],customer_code:[],item_code:[],pincode:[],stores:[]};
  (analysis.sm_wise||[]).forEach(x=>out.sm.push(x.name));(analysis.order_wise||[]).forEach(x=>out.order.push(x.name));(analysis.area_wise||[]).forEach(x=>out.area.push(x.name));(analysis.division_wise||[]).forEach(x=>out.division.push(x.name));(analysis.city_wise||[]).forEach(x=>out.city.push(x.name));(analysis.company_wise||[]).forEach(x=>out.main_group.push(x.name));
  (analysis.customer_wise||[]).forEach(x=>{if(x.customer_code)out.customer_code.push(`${x.customer_code} — ${x.party_name||''}`)});(analysis.product_wise||[]).forEach(x=>{if(x.item_code)out.item_code.push(`${x.item_code} — ${x.description||''}`);if(x.item_group)out.item_group.push(x.item_group)});
  return out}
function refreshFilterOptions(){const vals=optionValues();$$('select[data-filter]').forEach(s=>{const k=s.dataset.filter,keep=new Set(selections[k]),arr=[...new Set(vals[k]||[])].filter(x=>x&&x!=='Blank').sort((a,b)=>a.localeCompare(b));const allowed=roleAllowed(k);const final=allowed?arr.filter(x=>allowed.includes(x)):arr;s.innerHTML='<option value="">All</option>'+final.map(v=>{const raw=(k==='customer_code'||k==='item_code')?v.split(' — ')[0]:v;return `<option value="${esc(raw)}" ${keep.has(raw)?'selected':''}>${esc(v)}</option>`}).join('')})}
function activeFilters(){const parts=[];filterDefs.forEach(([k,l])=>{const a=[...selections[k]];if(a.length)parts.push(`${l}: ${a.join(', ')}`)});$('#activeFilters').textContent=parts.length?'Active Filters: '+parts.join(' | '):'Active Filters: All Data'}
function renderKpis(){const s=analysis.summary||{}, b=budget.summary||{};const incompatible=['main_group','item_group','item_code','city','pincode','stores'].some(k=>selections[k].size);const budgetNote=incompatible?'Budget KPI hidden for product/location-only filters':'Budget matched by Customer Code';const cards=[['Taxable Sales',money(s.total_taxable)],['Customers Billed',number(s.customers_billed)],['Part Nos. Sold',number(s.part_nos_sold)],['Quantity Sold',number(s.quantity_sold)],['Areas Covered',number(s.areas_covered)],['Avg Sale / Customer',money(s.avg_sale_per_customer)],['Budget Target',incompatible?'—':money(b.budget_target),budgetNote],['Achievement',incompatible?'—':number(b.achievement_pct)+'%',budgetNote],['No Sales Customers',incompatible?'—':number(b.zero_sales_customers),budgetNote]];$('#kpis').innerHTML=cards.map(([l,v,n])=>`<div class="kpi"><small>${esc(l)}</small><strong>${esc(v)}</strong>${n?`<em>${esc(n)}</em>`:''}</div>`).join('')}
function chart(id,type,labels,data,label){if(charts[id])charts[id].destroy();const c=document.getElementById(id);if(!c)return;charts[id]=new Chart(c,{type,data:{labels,datasets:[{label,data}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true}}}})}
function renderCharts(){const d=(analysis.date_wise||[]);chart('dateChart','line',d.map(x=>x.doc_date),d.map(x=>x.taxable),'Taxable');const a=(analysis.area_wise||[]).slice(0,12);chart('areaChart','bar',a.map(x=>x.name),a.map(x=>x.taxable),'Taxable')}
function table(rows,cols){if(!rows.length)return '<div class="loading">No data found for selected filters.</div>';return `<table><thead><tr>${cols.map(c=>`<th>${esc(c[1])}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${cols.map(c=>{let v=typeof c[2]==='function'?c[2](r):r[c[0]];return `<td class="${c[3]||''}">${v==null?'':v}</td>`}).join('')}</tr>`).join('')}</tbody></table>`}
function renderAnalysis(){const rows=analysis[currentView]||[];let cols;if(currentView==='date_wise')cols=[['doc_date','Date'],['day_name','Day'],['taxable','Taxable',r=>money(r.taxable),'money'],['customers','Customers'],['part_nos','Part Nos.'],['quantity','Qty',r=>number(r.quantity),'money'],['areas','Areas']];else if(currentView==='customer_wise')cols=[['customer_code','Code'],['party_name','Party'],['sm','SM'],['order_type','Order'],['area','Area'],['taxable','Taxable',r=>money(r.taxable),'money'],['part_nos','Part Nos.'],['billed_days','Billed Days']];else if(currentView==='product_wise')cols=[['item_code','Item Code'],['description','Description'],['main_group','Main Group'],['item_group','Item Group'],['quantity','Qty',r=>number(r.quantity),'money'],['taxable','Taxable',r=>money(r.taxable),'money'],['customers','Customers']];else cols=[['name',currentView.replace('_wise','').replace('_',' ').toUpperCase()],['taxable','Taxable',r=>money(r.taxable),'money'],['amount','Amount',r=>money(r.amount),'money'],['customers','Customers'],['part_nos','Part Nos.'],['quantity','Qty',r=>number(r.quantity),'money']];$('#analysisTable').innerHTML=table(rows,cols)}
function renderDetails(){let rows=[...(budget.customer_details||[])];const q=$('#detailSearch').value.trim().toLowerCase(),st=$('#statusFilter').value;if(q)rows=rows.filter(r=>[r.customer_code,r.party_name,r.sm,r.order_type,r.area].some(v=>String(v||'').toLowerCase().includes(q)));if(st)rows=rows.filter(r=>r.sales_status===st);const pages=Math.max(1,Math.ceil(rows.length/PAGE));detailPage=Math.min(detailPage,pages);const slice=rows.slice((detailPage-1)*PAGE,detailPage*PAGE);$('#customerDetails').innerHTML=table(slice,[['customer_code','Customer Code'],['party_name','Party'],['sm','SM'],['order_type','Order'],['area','Area'],['target_budget','Target',r=>money(r.target_budget),'money'],['actual_sales','Sales',r=>money(r.actual_sales),'money'],['achievement_pct','Achv.',r=>number(r.achievement_pct)+'%','money'],['sales_status','Status',r=>`<span class="status ${r.sales_status==='Sales'?'sales':'no-sales'}">${esc(r.sales_status)}</span>`],['part_nos','Part Nos.'],['billed_days','Billed Days']]);$('#pageInfo').textContent=`Page ${detailPage} of ${pages} • ${rows.length.toLocaleString('en-IN')} customers`;$('#prevPage').disabled=detailPage<=1;$('#nextPage').disabled=detailPage>=pages}
async function loadAll(){if(!$('#dateFrom').value||!$('#dateTo').value)return;toast('Loading Daily Sales...',true);try{analysis=await rpc('raj_daily_sales_analysis',params())||{};const incompatible=['main_group','item_group','item_code','city','pincode','stores'].some(k=>selections[k].size);budget=incompatible?{}:(await rpc('raj_daily_budget_performance',budgetParams())||{});refreshFilterOptions();activeFilters();renderKpis();renderCharts();renderAnalysis();renderDetails();toast('Daily Sales updated.')}catch(e){console.error(e);toast(e.message||'Unable to load Daily Sales.',true)}}
function parseDate(v){if(v==null||v==='')return null;if(v instanceof Date&&!isNaN(v))return iso(v);const s=String(v).trim();let m=s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);if(m)return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);if(m)return `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;return null}
function n(v){const x=Number(String(v??'').replace(/,/g,'').trim());return Number.isFinite(x)?x:0}
function mapSales(r){return {doc_date:parseDate(r.DocDate),customer_code:String(r.Code??'').replace(/\.0$/,'').trim(),party_name:String(r.PartyName??'').trim(),sm:String(r.SM??'').trim(),city:String(r.City??'').trim(),state:String(r.State??'').trim(),main_group:String(r.MainGrp??'').trim(),item_group:String(r.ItemGroup??'').trim(),item_code:String(r.ItemCode??'').trim(),description:String(r.Description??'').trim(),hsn_code:String(r.HSNCode??'').replace(/\.0$/,'').trim(),quantity:n(r.Quantity),rate:n(r.Rate),taxable:n(r.Taxable),amount:n(r.Amt),stores:String(r.Stores??'').trim(),area:String(r.Area??'').trim(),pincode:String(r.Pincode??'').replace(/\.0$/,'').trim(),division:String(r.Division??'').trim(),order_type:String(r.Order??'').trim()}}
function readCsv(file){return new Promise((res,rej)=>Papa.parse(file,{header:true,skipEmptyLines:true,complete:r=>r.errors.length&&r.data.length===0?rej(new Error(r.errors[0].message)):res(r.data),error:rej}))}
function progressStats(id,items){const box=$(id);box.hidden=false;box.innerHTML=items.map(([l,v])=>`<div class="upload-stat"><small>${esc(l)}</small><strong>${esc(v)}</strong></div>`).join('')}
function progressSet(kind,done,total,extra=[]){const pct=total?Math.min(100,Math.round(done/total*100)):0;const pre=kind==='sales'?'#sales':'#budget';$(`${pre}Progress i`).style.width=pct+'%';$(`${pre}ProgressText`).textContent=`${pct}% complete • ${done.toLocaleString('en-IN')} processed • ${(Math.max(0,total-done)).toLocaleString('en-IN')} remaining`;progressStats(`${pre}Stats`,[['Total',total.toLocaleString('en-IN')],['Processed',done.toLocaleString('en-IN')],['Remaining',Math.max(0,total-done).toLocaleString('en-IN')],...extra])}
async function uploadSales(){const f=$('#salesFile').files[0];if(!f)return toast('Choose Sales CSV first.');const card=$('#salesModal .modal-card');$('#confirmSalesUpload').disabled=true;card.classList.add('uploading');let batch=null,finalizing=false;try{let rows,dates;if(salesUploadCache&&salesUploadCache.name===f.name&&salesUploadCache.size===f.size){rows=salesUploadCache.rows;dates=salesUploadCache.dates}else{const raw=await readCsv(f);rows=raw.map(mapSales).filter(r=>r.doc_date);dates=[...new Set(rows.map(r=>r.doc_date))].sort()}if(!rows.length)throw new Error('No valid DocDate rows found.');const size=750,totalBatches=Math.ceil(rows.length/size),common=[['Dates',dates.length],['From',dates[0]],['To',dates.at(-1)]];$('#salesPreview').textContent=`${f.name} • ${rows.length.toLocaleString('en-IN')} rows • ${dates.length} sales date(s) • ${dates[0]} to ${dates.at(-1)}`;progressSet('sales',0,rows.length,[...common,['Batch',`0 / ${totalBatches}`],['Status','Starting']]);toast('Uploading Sales...',true);batch=await rpc('raj_daily_sales_start_upload',authArgs());
for(let i=0,b=1;i<rows.length;i+=size,b++){
  const chunk=rows.slice(i,i+size);
  await rpc('raj_daily_sales_add_chunk',{...authArgs(),p_batch_id:batch,p_rows:chunk});
  progressSet('sales',Math.min(i+chunk.length,rows.length),rows.length,[...common,['Batch',`${b} / ${totalBatches}`],['Status','Uploading']])
}

/* Permanent timeout-safe finalization:
   create one upload history record, then finalize small date groups. */
$('#salesProgressText').textContent='Upload complete • preparing date-wise finalization...';
finalizing=true;
const begin=await rpc('raj_daily_sales_begin_finalize',{
  ...authArgs(),
  p_batch_id:batch,
  p_file_name:f.name,
  p_uploaded_by:user().username||user().name||user().email||''
});
const uploadId=begin?.upload_id;
if(!uploadId)throw new Error('Unable to create Sales upload history.');

const DATE_GROUP=7;
const finalizeGroups=[];
for(let i=0;i<dates.length;i+=DATE_GROUP)finalizeGroups.push(dates.slice(i,i+DATE_GROUP));

for(let g=0;g<finalizeGroups.length;g++){
  const group=finalizeGroups[g];
  const fromDate=group[0],toDate=group[group.length-1];
  await rpc('raj_daily_sales_finalize_dates_safe',{
    ...authArgs(),
    p_batch_id:batch,
    p_upload_id:uploadId,
    p_from_date:fromDate,
    p_to_date:toDate
  });
  const fpct=Math.round(((g+1)/finalizeGroups.length)*100);
  $('#salesProgress i').style.width=fpct+'%';
  $('#salesProgressText').textContent=`Finalizing ${g+1} / ${finalizeGroups.length} date groups • ${fpct}%`;
  progressStats('#salesStats',[
    ['Total Rows',rows.length.toLocaleString('en-IN')],
    ['Processed',rows.length.toLocaleString('en-IN')],
    ['Remaining','0'],
    ['Dates Found',dates.length],
    ['From Date',dates[0]],
    ['To Date',dates.at(-1)],
    ['Batch',`${g+1} / ${finalizeGroups.length}`],
    ['Status','Finalizing']
  ]);
}

await rpc('raj_daily_sales_complete_finalize',{
  ...authArgs(),
  p_batch_id:batch,
  p_upload_id:uploadId
});

/* Keep Main Sales Dashboard cache in sync automatically.
   Only months present in this uploaded file are rebuilt. */
const monthNames=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const changedMonths=[...new Set(dates.map(d=>{
  const m=Number(String(d).slice(5,7));
  return monthNames[m-1];
}).filter(Boolean))];
$('#salesProgressText').textContent='Updating Main Sales Dashboard cache...';
await rpc('raj_main_sales_cache_refresh',{
  ...authArgs(),
  p_months:changedMonths
});

$('#salesProgressText').textContent='Updating fast Sales Dashboard data...';
progressStats('#salesStats',[
  ['Total Rows',rows.length.toLocaleString('en-IN')],
  ['Processed',rows.length.toLocaleString('en-IN')],
  ['Remaining','0'],
  ['Dates Found',dates.length],
  ['From Date',dates[0]],
  ['To Date',dates.at(-1)],
  ['Batch','Final'],
  ['Status','Updating Dashboard']
]);

await rpc('raj_main_fast_rebuild');

$('#salesProgressText').textContent='Upload complete • Sales Dashboard updated';
batch=null;
progressSet('sales',rows.length,rows.length,[...common,['Batch',`${finalizeGroups.length} / ${finalizeGroups.length}`],['Status','Complete']]);salesUploadCache=null;toast(`Sales uploaded: ${dates.length} date(s), ${rows.length.toLocaleString('en-IN')} rows.`);setTimeout(()=>{$('#salesModal').hidden=true},1200);await loadAll()}catch(e){console.error(e);$('#salesProgressText').textContent='Upload failed: '+(e.message||'Unknown error');if(batch&&!finalizing){try{await rpc('raj_daily_sales_cancel_upload',{...authArgs(),p_batch_id:batch})}catch(_){}}toast((finalizing?'Finalizing failed; staged data was kept safely. ':'')+(e.message||'Sales upload failed.'),true)}finally{$('#confirmSalesUpload').disabled=false;card.classList.remove('uploading')}}
async function readBudget(file){if(file.name.toLowerCase().endsWith('.csv'))return readCsv(file);const buf=await file.arrayBuffer(),wb=XLSX.read(buf,{type:'array'}),ws=wb.Sheets[wb.SheetNames[0]];return XLSX.utils.sheet_to_json(ws,{defval:''})}
function mapBudget(r){return {customer_code:String(r.Document??r['Customer Code']??'').replace(/\.0$/,'').trim(),party_name:String(r.Party??'').trim(),sm:String(r.SalesMan??'').trim(),order_type:String(r.Order??'').trim(),area:String(r.Area??'').trim(),division:String(r.Division??'').trim(),planned_day:String(r.Day??'').trim()||null,yearly_budget:n(r['Yearly Budget']),apr_budget:n(r.AprBudval),may_budget:n(r.MayBudval),jun_budget:n(r.JuneBudval??r.JunBudval),jul_budget:n(r.JulyBudval??r.JulBudval),aug_budget:n(r.AugBudval),sep_budget:n(r.SepBudval),oct_budget:n(r.OctBudval),nov_budget:n(r.NovBudval),dec_budget:n(r.DecBudval),jan_budget:n(r.JanBudval),feb_budget:n(r.FebBudval),mar_budget:n(r.MarBudval)}}
async function uploadBudget(){const f=$('#budgetFile').files[0];if(!f)return toast('Choose Budget file first.');const card=$('#budgetModal .modal-card');$('#confirmBudgetUpload').disabled=true;card.classList.add('uploading');let batch=null;try{let rows,uniqueCount,duplicateCount;if(budgetUploadCache&&budgetUploadCache.name===f.name&&budgetUploadCache.size===f.size){rows=budgetUploadCache.rows;uniqueCount=budgetUploadCache.uniqueCount;duplicateCount=budgetUploadCache.duplicateCount}else{const raw=await readBudget(f);rows=raw.map(mapBudget).filter(r=>r.customer_code);const codes=new Set(rows.map(r=>r.customer_code));uniqueCount=codes.size;duplicateCount=rows.length-uniqueCount}if(!rows.length)throw new Error('No Document / Customer Code found.');const size=500,totalBatches=Math.ceil(rows.length/size);$('#budgetPreview').textContent=`${f.name} • ${rows.length.toLocaleString('en-IN')} rows • ${uniqueCount.toLocaleString('en-IN')} unique customers • ${duplicateCount.toLocaleString('en-IN')} duplicate row(s)`;progressSet('budget',0,rows.length,[['Unique Customers',uniqueCount.toLocaleString('en-IN')],['Duplicate Rows',duplicateCount.toLocaleString('en-IN')],['Batch',`0 / ${totalBatches}`],['Status','Starting']]);toast('Uploading Budget Master...',true);batch=await rpc('raj_daily_budget_start_upload',authArgs());for(let i=0,b=1;i<rows.length;i+=size,b++){const chunk=rows.slice(i,i+size);await rpc('raj_daily_budget_add_chunk',{...authArgs(),p_batch_id:batch,p_rows:chunk});progressSet('budget',Math.min(i+chunk.length,rows.length),rows.length,[['Unique Customers',uniqueCount.toLocaleString('en-IN')],['Duplicate Rows',duplicateCount.toLocaleString('en-IN')],['Batch',`${b} / ${totalBatches}`],['Status','Uploading']])}$('#budgetProgressText').textContent='Updating Customer Budget Master...';const result=await rpc('raj_daily_budget_finish_upload',{...authArgs(),p_batch_id:batch,p_file_name:f.name,p_uploaded_by:user().username||user().name||user().email||''});const saved=Number(result?.total_customers??uniqueCount),dupes=Number(result?.duplicate_rows??duplicateCount);progressSet('budget',rows.length,rows.length,[['Unique Customers',saved.toLocaleString('en-IN')],['Duplicate Rows',dupes.toLocaleString('en-IN')],['Batch',`${totalBatches} / ${totalBatches}`],['Status','Complete']]);$('#budgetProgressText').textContent=`Upload Complete • ${saved.toLocaleString('en-IN')} unique customers saved • ${dupes.toLocaleString('en-IN')} duplicate row(s) handled`;budgetUploadCache=null;toast(`Budget Master updated: ${saved.toLocaleString('en-IN')} customers.`);await loadAll()}catch(e){console.error(e);$('#budgetProgressText').textContent='Upload failed: '+(e.message||'Unknown error');if(batch){try{await rpc('raj_daily_budget_cancel_upload',{...authArgs(),p_batch_id:batch})}catch(_){}}toast(e.message||'Budget upload failed.',true)}finally{$('#confirmBudgetUpload').disabled=false;card.classList.remove('uploading')}}

let salesDeletePreview=null;
function setDeletePreview(d){
  const vals=[`${d.date_from||'—'} to ${d.date_to||'—'}`,number(d.rows||0),number(d.dates||0),number(d.quantity||0),money(d.taxable||0)];
  $$('#deleteSalesPreview strong').forEach((x,i)=>x.textContent=vals[i]);
}
function resetDeleteManager(){
  salesDeletePreview=null;
  $$('#deleteSalesPreview strong').forEach(x=>x.textContent='—');
  $('#confirmDeleteSales').disabled=true;
  $('#deleteSalesProgress i').style.width='0%';
  $('#deleteSalesProgressText').textContent='Select both dates, then click Check Data.';
}
async function checkSalesDeleteRange(){
  const from=$('#deleteDateFrom').value,to=$('#deleteDateTo').value;
  salesDeletePreview=null; $('#confirmDeleteSales').disabled=true;
  if(!from||!to)return toast('From Date and To Date are required.',true);
  if(from>to)return toast('From Date cannot be after To Date.',true);
  $('#checkDeleteSales').disabled=true;
  $('#deleteSalesProgressText').textContent='Checking selected Sales data...';
  try{
    const d=await rpc('raj_daily_sales_delete_preview',{...authArgs(),p_date_from:from,p_date_to:to});
    salesDeletePreview=d; setDeletePreview(d);
    const rows=Number(d?.rows||0);
    $('#deleteSalesProgressText').textContent=rows?`${rows.toLocaleString('en-IN')} rows found. Review the period before deleting.`:'No Sales rows found in this date range.';
    $('#confirmDeleteSales').disabled=rows<=0;
  }catch(e){console.error(e);resetDeleteManager();toast(e.message||'Unable to check Sales data.',true)}
  finally{$('#checkDeleteSales').disabled=false}
}
async function deleteSalesRange(){
  const from=$('#deleteDateFrom').value,to=$('#deleteDateTo').value;
  if(!salesDeletePreview||salesDeletePreview.date_from!==from||salesDeletePreview.date_to!==to)return toast('Please click Check Data again before deleting.',true);
  const expected=Number(salesDeletePreview.rows||0); if(!expected)return;
  const ok=confirm(`PERMANENT DELETE\n\nSales Date: ${from} to ${to}\nRows: ${expected.toLocaleString('en-IN')}\n\nDelete this Sales data?`);
  if(!ok)return;
  const typed=prompt(`Final confirmation: type DELETE to remove ${expected.toLocaleString('en-IN')} Sales rows.`);
  if(String(typed||'').trim().toUpperCase()!=='DELETE')return toast('Delete cancelled. Type DELETE exactly to confirm.',true);
  const card=$('#manageSalesModal .modal-card'); card.classList.add('uploading');
  $('#confirmDeleteSales').disabled=true; $('#checkDeleteSales').disabled=true;
  let deleted=0;
  try{
    while(true){
      const r=await rpc('raj_daily_sales_delete_chunk',{...authArgs(),p_date_from:from,p_date_to:to,p_limit:500});
      const n=Number(r?.deleted||0); deleted+=n;
      const pct=expected?Math.min(95,Math.round(deleted/expected*95)):0;
      $('#deleteSalesProgress i').style.width=pct+'%';
      $('#deleteSalesProgressText').textContent=`Deleting in safe batches... ${deleted.toLocaleString('en-IN')} / ${expected.toLocaleString('en-IN')} rows`;
      if(r?.done||n===0)break;
    }
    await rpc('raj_daily_sales_delete_complete',{...authArgs(),p_date_from:from,p_date_to:to,p_deleted_rows:deleted});

    /* IMPORTANT: deletion is already complete at this point. Cache rebuilds are
       separate best-effort steps, so a slow cache can never make the UI report
       that the Sales delete failed. A corrected Sales re-upload also refreshes
       the relevant caches afterwards. */
    $('#deleteSalesProgress i').style.width='100%';
    $('#deleteSalesProgressText').textContent=`Sales data deleted • ${deleted.toLocaleString('en-IN')} rows removed. Updating caches separately...`;
    salesDeletePreview=null;

    const names=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'], months=[];
    let d=new Date(from+'T00:00:00'),end=new Date(to+'T00:00:00'); d=new Date(d.getFullYear(),d.getMonth(),1);
    while(d<=end){const m=names[d.getMonth()];if(!months.includes(m))months.push(m);d=new Date(d.getFullYear(),d.getMonth()+1,1)}

    const pending=[];
    try{await rpc('raj_main_sales_cache_refresh',{...authArgs(),p_months:months})}catch(e){pending.push('Main monthly cache');console.warn('Main monthly cache refresh:',e)}
    try{await rpc('raj_main_fast_rebuild')}catch(e){pending.push('Main fast cache');console.warn('Main fast cache refresh:',e)}
    try{await rpc('raj_stock_sales_refresh_cache')}catch(e){pending.push('Stock Sales cache');console.warn('Stock Sales cache refresh:',e)}

    $('#deleteSalesProgressText').textContent=pending.length
      ? `Delete complete • ${deleted.toLocaleString('en-IN')} rows removed • cache refresh pending: ${pending.join(', ')}. Re-upload corrected Sales now.`
      : `Delete complete • ${deleted.toLocaleString('en-IN')} rows removed • all Sales caches refreshed.`;
    toast(`Sales deleted: ${from} to ${to} • ${deleted.toLocaleString('en-IN')} rows.`);
    try{await loadAll()}catch(e){console.warn('Dashboard reload after delete:',e)}
  }catch(e){console.error(e);$('#deleteSalesProgressText').textContent='Delete stopped: '+(e.message||'Unknown error');toast((e.message||'Sales delete failed.')+' Run Check Data again before retrying.',true)}
  finally{card.classList.remove('uploading');$('#checkDeleteSales').disabled=false}
}

function addSalesSampleButton(){
  const fileInput=$('#salesFile');
  if(!fileInput || $('#downloadSalesSample')) return;
  const wrap=document.createElement('div');
  wrap.style.cssText='display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:4px 0 12px';
  const a=document.createElement('a');
  a.id='downloadSalesSample';
  const sampleCsv = "DocDate,Code,PartyName,SM,City,State,MainGrp,ItemGroup,ItemCode,Description,HSNCode,Quantity,Rate,Taxable,Amt,Stores,Area,Pincode,Division,Order\r\n";
  a.href=URL.createObjectURL(new Blob([sampleCsv],{type:'text/csv;charset=utf-8'}));
  a.download='daily-sales-sample.csv';
  a.textContent='Download Sales Sample';
  a.style.cssText='display:inline-flex;align-items:center;justify-content:center;padding:10px 14px;border-radius:9px;background:#eef2ff;color:#4338ca;font-weight:700;text-decoration:none;border:1px solid #c7d2fe;cursor:pointer';
  const note=document.createElement('span');
  note.textContent='Download template, fill data, then choose the file below.';
  note.style.cssText='font-size:12px;color:#64748b';
  wrap.append(a,note);
  fileInput.parentNode.insertBefore(wrap,fileInput);
}
function wire(){addSalesSampleButton();$('#applyDate').onclick=()=>{detailPage=1;loadAll()};$$('[data-range]').forEach(b=>b.onclick=()=>{const t=new Date(),to=new Date(t);to.setDate(t.getDate()-1);let from=new Date(to);const r=b.dataset.range;if(r==='3')from.setDate(to.getDate()-2);else if(r==='7')from.setDate(to.getDate()-6);else if(r==='week'){from=new Date(to);from.setDate(to.getDate()-((to.getDay()+6)%7))}else if(r==='month')from=new Date(to.getFullYear(),to.getMonth(),1);$('#dateFrom').value=iso(from);$('#dateTo').value=iso(to);detailPage=1;loadAll()});$('#resetFilters').onclick=()=>{Object.values(selections).forEach(s=>s.clear());buildFilters();loadAll()};$('#analysisTabs').onclick=e=>{const b=e.target.closest('[data-view]');if(!b)return;$$('#analysisTabs button').forEach(x=>x.classList.remove('active'));b.classList.add('active');currentView=b.dataset.view;renderAnalysis()};$('#detailSearch').oninput=()=>{detailPage=1;renderDetails()};$('#statusFilter').onchange=()=>{detailPage=1;renderDetails()};$('#prevPage').onclick=()=>{if(detailPage>1){detailPage--;renderDetails()}};$('#nextPage').onclick=()=>{detailPage++;renderDetails()};$('#salesUploadBtn').onclick=()=>$('#salesModal').hidden=false;$('#budgetUploadBtn').onclick=()=>$('#budgetModal').hidden=false;$('#manageSalesBtn').onclick=()=>{resetDeleteManager();$('#deleteDateFrom').value=$('#dateFrom').value;$('#deleteDateTo').value=$('#dateTo').value;$('#manageSalesModal').hidden=false};$('#checkDeleteSales').onclick=checkSalesDeleteRange;$('#confirmDeleteSales').onclick=deleteSalesRange;$('#deleteDateFrom').onchange=resetDeleteManager;$('#deleteDateTo').onchange=resetDeleteManager;$$('[data-close]').forEach(b=>b.onclick=()=>$('#'+b.dataset.close).hidden=true);$('#salesFile').onchange=async()=>{const f=$('#salesFile').files[0];salesUploadCache=null;$('#salesProgress i').style.width='0%';$('#salesProgressText').textContent='';if(!f){$('#salesStats').hidden=true;return}try{$('#salesPreview').textContent='Reading file and checking sales dates...';const raw=await readCsv(f),rows=raw.map(mapSales).filter(r=>r.doc_date),dates=[...new Set(rows.map(r=>r.doc_date))].sort();if(!rows.length)throw new Error('No valid DocDate rows found.');const totalBatches=Math.ceil(rows.length/750);salesUploadCache={name:f.name,size:f.size,rows,dates};$('#salesPreview').textContent=`${f.name} • ${rows.length.toLocaleString('en-IN')} valid rows • ${dates.length} sales date(s) • ${dates[0]} to ${dates.at(-1)}`;progressSet('sales',0,rows.length,[['Dates',dates.length],['From',dates[0]],['To',dates.at(-1)],['Batch',`0 / ${totalBatches}`],['Status','Ready']]);$('#salesProgressText').textContent='Ready to upload • 0% complete';}catch(e){$('#salesPreview').textContent=e.message;$('#salesStats').hidden=true}};$('#budgetFile').onchange=async()=>{const f=$('#budgetFile').files[0];budgetUploadCache=null;$('#budgetProgress i').style.width='0%';$('#budgetProgressText').textContent='';if(!f){progressStats('#budgetStats',[['Total Rows','—'],['Processed','0'],['Remaining','—'],['Unique Customers','—'],['Duplicate Rows','—'],['Batch','0 / —'],['Status','Choose File']]);return}try{$('#budgetPreview').textContent='Reading Budget file and checking Customer Codes...';const raw=await readBudget(f),rows=raw.map(mapBudget).filter(r=>r.customer_code);if(!rows.length)throw new Error('No Document / Customer Code found.');const uniqueCount=new Set(rows.map(r=>r.customer_code)).size,duplicateCount=rows.length-uniqueCount,totalBatches=Math.ceil(rows.length/500);budgetUploadCache={name:f.name,size:f.size,rows,uniqueCount,duplicateCount};$('#budgetPreview').textContent=`${f.name} • ${rows.length.toLocaleString('en-IN')} valid rows • ${uniqueCount.toLocaleString('en-IN')} unique customers • ${duplicateCount.toLocaleString('en-IN')} duplicate row(s)`;progressSet('budget',0,rows.length,[['Unique Customers',uniqueCount.toLocaleString('en-IN')],['Duplicate Rows',duplicateCount.toLocaleString('en-IN')],['Batch',`0 / ${totalBatches}`],['Status','Ready']]);$('#budgetProgressText').textContent='Ready to upload • 0% complete';}catch(e){$('#budgetPreview').textContent=e.message;progressStats('#budgetStats',[['Total Rows','—'],['Processed','0'],['Remaining','—'],['Unique Customers','—'],['Duplicate Rows','—'],['Batch','0 / —'],['Status','Invalid File']])}};$('#confirmSalesUpload').onclick=uploadSales;$('#confirmBudgetUpload').onclick=uploadBudget;$('#mobileFilter').onclick=()=>$('#dsSidebar').classList.toggle('open');$('#logoutBtn').onclick=()=>{localStorage.removeItem(TOKEN);localStorage.removeItem(USER);location.href='index.html'}}
async function init(){if(!localStorage.getItem(TOKEN)){location.href='index.html';return}if(!window.RAJ_CONFIG||!window.supabase){alert('Supabase configuration missing.');return}sb=window.supabase.createClient(RAJ_CONFIG.supabaseUrl,RAJ_CONFIG.supabasePublishableKey||RAJ_CONFIG.supabaseAnonKey);try{await rpc('raj_app_validate_session',authArgs())}catch(e){console.error(e);location.href='index.html';return}$$('.admin-only').forEach(x=>x.style.display=admin()?'':'none');setDefaultDates();buildFilters();wire();await loadAll()}
document.addEventListener('DOMContentLoaded',init);
})();
