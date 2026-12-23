'use strict';
const backupFormat='mi-bolsillo';
function backupPanel(compact=false){
  return (compact?'<div>':'<article><h2>Copia de mis datos</h2>')+'<p>Guarda tus cuentas en un archivo o recupera una copia que ya tengas.</p>'+
    btn('Guardar copia','downloadBackup()')+
    (db.opening?'':btn('Restaurar copia',"document.getElementById('backupFile').click()"))+
    '<input hidden type="file" id="backupFile" accept=".json,application/json" onchange="readBackup(this)">'+
    '<div id="backupPreview" aria-live="polite"></div>'+(compact?'</div>':'</article>');
}
function downloadBackup(){
  const now=new Date();
  const file=new Blob([JSON.stringify({format:backupFormat,version:db.opening?3:2,created:now.toISOString(),data:db})],{type:'application/json'});
  const url=URL.createObjectURL(file),link=document.createElement('a');
  link.href=url;
  link.download='Mi-bolsillo-'+now.toISOString().replace(/[:.]/g,'-')+'.json';
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}

function validateBackup(file){
  function check(condition){
    if(!condition)throw new Error('Esta copia está incompleta o contiene datos que no se pueden recuperar.');
  }
  const integer=Number.isSafeInteger;
  const amount=n=>integer(n)&&n>0;
  const nonnegative=n=>integer(n)&&n>=0;
  const name=s=>typeof s==='string'&&s.trim().length>0;
  const date=s=>typeof s==='string'&&/^\d{4,}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s));
  if(file?.format!==backupFormat)throw new Error('Elige un archivo creado con «Guardar copia» en Mi bolsillo.');
  if(![1,2,3].includes(file.version))throw new Error('Esta versión de Mi bolsillo no puede abrir ese formato de copia.');
  const d=file.data;
  check(d&&nonnegative(d.balance)&&[d.rows,d.dues,d.alerts].every(Array.isArray));
  if(file.version>=2)check(integer(d.balanceOffset));
  else check(d.balanceOffset===undefined);
  if(file.version===3){
    check(d.opening&&nonnegative(d.opening.amount)&&date(d.opening.date)&&Array.isArray(d.journal));
    for(const j of d.journal){
      check(j&&date(j.date)&&name(j.action)&&name(j.reason)&&integer(j.before)&&integer(j.after)&&Array.isArray(j.changes));
      for(const c of j.changes)check(c&&amount(c.id)&&['rows','dues','alerts'].includes(c.table)&&[c.from,c.to].every(x=>x===null||x&&x.id===c.id));
    }
  }else check(d.opening===undefined&&d.journal===undefined);
  const ids=new Set();
  for(const item of [...d.rows,...d.dues,...d.alerts]){
    check(item&&amount(item.id)&&!ids.has(item.id));ids.add(item.id);
  }
  const dues=new Map(d.dues.map(x=>[x.id,x])), rows=new Map(d.rows.map(x=>[x.id,x]));
  for(const x of d.dues){
    check((x.cat==null||typeof x.cat==='string')&&typeof x.name==='string'&&date(x.date)&&amount(x.seq)&&amount(x.group)&&amount(x.amount)&&
      ['Gasto','Pago de tarjeta'].includes(x.type)&&(x.usd==null||Number.isFinite(x.usd)&&x.usd>0));
  }
  const credits=new Map(),settled=new Set();
  for(const r of d.rows){
    check(date(r.date)&&[...types,'Abono'].includes(r.type));
    check(amount(r.cop)||(r.cop===null&&r.type==='Gasto'&&r.usd>0));
    check(r.usd==null||Number.isFinite(r.usd)&&r.usd>0);
    for(const k of ['note','cat','person','source','method','posted'])check(r[k]==null||typeof r[k]==='string');
    check(r.share==null||nonnegative(r.share)&&r.share<=r.cop);
    if(r.people!=null){
      check(Array.isArray(r.people));
      const slots=new Set();
      for(const p of r.people){
        check(p&&name(p.name)&&amount(p.amount)&&nonnegative(p.slot)&&!slots.has(p.slot));
        slots.add(p.slot);
      }
      check(r.people.reduce((s,p)=>s+p.amount,0)===(r.share||0));
    }
    if(r.type==='Préstamo'||(r.share&&!r.people))check(name(r.person));
    if(r.due!=null){
      check(dues.has(r.due)&&dues.get(r.due).type===r.type&&!settled.has(r.due)&&['Sin confirmar','Incluido','No incluido'].includes(r.ref));
      settled.add(r.due);
    }
    if(r.type==='Abono'){
      const origin=rows.get(r.parent),slot=r.slot??0;
      check(origin&&nonnegative(slot)&&['Préstamo','Gasto'].includes(origin.type));
      const part=people(origin).find(p=>p.slot===slot);
      check(part);
      const key=r.parent+'/'+slot,total=(credits.get(key)||0)+r.cop;
      check(total<=part.amount);credits.set(key,total);
    }else check(r.parent==null);
  }
  for(const a of d.alerts)check(typeof a.note==='string'&&nonnegative(a.amount)&&(a.link==null||rows.has(a.link)));
  return prepareLedger(d);
}

async function readBackup(input){
  if(db.opening)return;
  const file=input.files[0],preview=document.getElementById('backupPreview');
  input.value='';
  preview.replaceChildren();
  if(!file)return;
  // A second choice or a tab change invalidates a read that is still in flight.
  const panel=document.createElement('section');
  preview.append(panel);
  try{
    let envelope;
    try{envelope=JSON.parse(await file.text())}catch{throw new Error('No pude leer el archivo. Elige una copia JSON de Mi bolsillo.')}
    const data=validateBackup(envelope);
    if(!panel.isConnected)return;
    const payments=data.rows.filter(r=>r.type==='Abono').length;
    panel.innerHTML='<h3>Revisa la copia</h3><p>'+esc(file.name)+'</p><p>Lo que tienes según la copia: <b>'+money(balances(data).current)+'</b><br>'+
      data.rows.length+' movimientos (incluidos '+payments+' registros de abono)<br>'+data.dues.length+' cuotas o pagos programados · '+data.alerts.length+' avisos</p>'+
      '<p>Al confirmar, las cuentas de este navegador se reemplazarán con las del archivo.</p>'+
      '<button type="button" data-restore>Reemplazar mis datos</button><button type="button" data-cancel>Cancelar</button>';
    panel.querySelector('[data-cancel]').onclick=()=>panel.remove();
    panel.querySelector('[data-restore]').onclick=()=>{
      if(db.opening||!unchanged())return;
      try{persist(data)}catch{
        panel.textContent='No hubo espacio o permiso para guardar la copia. Tus datos actuales siguen aquí.';return;
      }
      db=data;undo=null;msg='Copia restaurada';edit=null;filter='';period=month();render();
    };
  }catch(error){panel.textContent=error.message}
}
