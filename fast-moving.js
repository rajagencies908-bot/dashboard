(() => {
  'use strict';
  const api=window.RajAdminReports,$=id=>document.getElementById(id), fmt=new Intl.NumberFormat('en-IN',{maximumFractionDigits:2}), rupee=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2});
  const number=v=>Number(v)||0, dateFmt=s=>s||'—';
  let report=null,mode='qty',page=1,busy=false,allowed=false,requestId=0;
  const pageSize=100;
  function deny(message='Admin login required.'){
    allowed=false;report=null;$('body').replaceChildren();$('app').hidden=true;$('gate').hidden=false;
    const a=document.createElement('a');a.href='index.html';a.textContent=' Back to Dashboard';
    $('gate').replaceChildren(document.createTextNode(message),a);
  }
  function matching(){
    if(!report)return [];
    const q=$('search').value.toLowerCase().trim(),co=$('company').value;
    return (report.rows||[]).filter(r=>(!co||r.company===co)&&(!q||[r.item_code,r.description,r.item_group,r.company].some(v=>String(v||'').toLowerCase().includes(q))));
  }
  function ranked(){
    const all=matching().sort((a,b)=>number(b[mode==='qty'?'qty':'amount'])-number(a[mode==='qty'?'qty':'amount'])||String(a.item_code).localeCompare(String(b.item_code))||String(a.company).localeCompare(String(b.company)));
    return $('top').value==='all'?all:all.slice(0,Number($('top').value));
  }
  const columns=['Rank','Item Code','Description','Company','Item Group','Total Qty','Daily Avg Qty','Monthly Avg Qty (30d)','Total Amount (Amt)','Daily Avg Amount','Monthly Avg Amount (30d)'];
  function rowValues(r,i){const d=number(report.days),q=number(r.qty),a=number(r.amount);return [i+1,r.item_code,r.description,r.company,r.item_group,q,d?q/d:0,d?q/d*30:0,a,d?a/d:0,d?a/d*30:0];}
  function render(){
    if(!allowed||!report)return;
    const all=matching(),list=ranked(),pages=Math.max(1,Math.ceil(list.length/pageSize));page=Math.min(page,pages);
    $('days').textContent=fmt.format(report.days);$('items').textContent=fmt.format(all.length);$('qty').textContent=fmt.format(all.reduce((s,r)=>s+number(r.qty),0));$('amt').textContent=rupee.format(all.reduce((s,r)=>s+number(r.amount),0));
    $('head').replaceChildren();const header=document.createElement('tr');columns.forEach(c=>{const th=document.createElement('th');th.textContent=c;header.append(th)});$('head').append(header);
    $('body').replaceChildren();const start=(page-1)*pageSize;
    list.slice(start,start+pageSize).forEach((r,i)=>{const tr=document.createElement('tr');rowValues(r,start+i).forEach((v,j)=>{const td=document.createElement('td');td.textContent=j>=8?rupee.format(v):j>=5?fmt.format(v):v??'';tr.append(td)});$('body').append(tr)});
    if(!list.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=columns.length;td.textContent='No matching items in this period.';tr.append(td);$('body').append(tr);}
    $('page').textContent='Page '+page+' of '+pages+' • '+fmt.format(list.length)+' ranked items';$('prev').disabled=page<=1;$('next').disabled=page>=pages;
    $('status').textContent='Ranked by '+(mode==='qty'?'net quantity':'net Amount (Amt)')+' • returns/negative entries reduce totals.';$('status').classList.remove('error');
    $('export').disabled=busy||!list.length;
  }
  async function load(){
    if(busy)return;const id=++requestId;
    const f=$('from').value,t=$('to').value;if(f&&t&&f>t){$('status').textContent='From Date must be on or before To Date.';return;}
    busy=true;$('export').disabled=true;$('status').textContent='Loading latest uploaded sales…';
    try{
      await api.requireAdmin();
      const result=await api.rpc('raj_fast_moving_admin_v1',{...api.args(),p_date_from:f||null,p_date_to:t||null});
      if(id!==requestId||!allowed)return;
      if(!result||!Array.isArray(result.rows))throw Error('Invalid report response.');
      report=result;
      const sel=$('company'),keep=sel.value;sel.replaceChildren(new Option('All Companies',''));[...new Set(result.rows.map(r=>r.company))].sort().forEach(c=>sel.add(new Option(c,c)));sel.value=[...sel.options].some(o=>o.value===keep)?keep:'';
      $('period').textContent='Uploaded data: '+dateFmt(result.data_from)+' to '+dateFmt(result.data_to)+' | Report: '+dateFmt(result.from)+' to '+dateFmt(result.to)+' ('+result.days+' calendar days)';
      ['from','to'].forEach(k=>{$(k).placeholder=k==='from'?result.data_from||'':result.data_to||'';});
      busy=false;render();
    }catch(e){
      if(!await api.verify(true)){deny();return;}
      report=null;$('head').replaceChildren();$('body').replaceChildren();$('period').textContent='No report loaded.';$('status').textContent='Unable to load report: '+e.message+' (check Fast Moving SQL setup).';$('status').classList.add('error');['days','items','qty','amt'].forEach(k=>$(k).textContent='—');$('export').disabled=true;
    }finally{busy=false;}
  }
  async function setRange(days){
    if(busy)return;
    document.querySelectorAll('[data-days]').forEach(b=>b.classList.toggle('active',b.dataset.days===days));
    if(days==='all'){$('from').value='';$('to').value='';}
    else if(report?.data_to){const end=report.data_to,d=new Date(end+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-Number(days)+1);$('from').value=d.toISOString().slice(0,10);$('to').value=end;}
    else return;
    page=1;await load();
  }
  async function check(){if(!await api.verify(true)){++requestId;deny();return false;}return true;}
  async function start(){
    if(!await check())return;
    allowed=true;$('gate').hidden=true;$('app').hidden=false;
    ['company','search','top'].forEach(k=>$(k).addEventListener(k==='search'?'input':'change',()=>{page=1;render();}));
    $('prev').onclick=()=>{page--;render();};$('next').onclick=()=>{page++;render();};
    function setMode(m){mode=m;page=1;['rankQty','rankAmt'].forEach((k,i)=>{const on=(i===0)===(m==='qty');$(k).classList.toggle('active',on);$(k).setAttribute('aria-pressed',String(on));});render();}
    $('rankQty').onclick=()=>setMode('qty');$('rankAmt').onclick=()=>setMode('amt');
    document.querySelectorAll('[data-days]').forEach(b=>b.onclick=()=>setRange(b.dataset.days));
    $('apply').onclick=()=>{document.querySelectorAll('[data-days]').forEach(b=>b.classList.remove('active'));page=1;load();};
    $('refresh').onclick=()=>load();
    $('export').onclick=async()=>{try{await api.requireAdmin();if(!report)return;const values=[columns,...ranked().map(rowValues)];const meta=[['Field','Value'],['Report From',report.from],['Report To',report.to],['Calendar Days',report.days],['Ranking',mode==='qty'?'Qty Wise':'Amount Wise'],['Company',$('company').value||'All Companies'],['Item Search',$('search').value],['Show',$('top').value],['Amount basis','Uploaded Amt (net)'],['Monthly average','Daily average × 30']];await api.exportWorkbook('Fast-Moving-'+mode,[{name:'Fast Moving Items',data:()=>values},{name:'Report Scope',data:()=>meta}]);}catch(e){alert(e.message);}};
    await load();
    const renew=async()=>{if(allowed&&!document.hidden&&!busy&&await check())await load();};
    setInterval(renew,120000);window.addEventListener('focus',renew);
    window.addEventListener('storage',()=>{if(allowed)check();});
    setInterval(()=>{if(allowed&&!busy)api.verify().then(ok=>{if(!ok)deny();});},3000);
  }
  start();
})();
