'use strict';
function openingView(){
  const existing=db.rows.length||db.dues.length;
  return '<article><h2>¿Con cuánto empiezas?</h2><p>Escribe lo que tienes ahora entre tus cuentas y tu efectivo. Este será tu primer saldo. Después, cada cambio tendrá su propio registro.</p>'+
    (existing?'<p>Conservas tus simulaciones. El saldo que confirmes ya incluye los movimientos registrados hasta hoy.</p>':'')+
    '<form onsubmit="startLedger(event)">'+num('Mi saldo inicial en pesos','amount',existing?balances().current:'','required')+
    '<button>Confirmar mi saldo inicial</button></form></article>'+backupPanel();
}
function unchanged(){
  if(localStorage.getItem(key)===raw)return true;
  alert('Otra pestaña cambió tus cuentas. Recarga esta página antes de guardar.');return false;
}
function persist(next){
  const serialized=JSON.stringify(next);
  localStorage.setItem(key,serialized);raw=serialized;
}
function startLedger(e){
  e.preventDefault();
  if(db.opening||!unchanged())return;
  const amount=Number(e.target.elements.amount.value);
  if(!Number.isSafeInteger(amount)||amount<0)return;
  if(!confirm('¿Empezar con '+money(amount)+'? Este saldo quedará fijo.'))return;
  const next=structuredClone(db);
  next.balanceOffset+=amount-balances().current;
  next.opening={amount,date:today(),time:new Date().toISOString()};
  next.journal=[];
  // The opening amount is the actual balance today, including legacy payments.
  for(const r of next.rows)if(r.ref==='Sin confirmar'&&r.date<=today())r.ref='No incluido';
  try{persist(next)}catch{alert('No pude guardar la apertura. Inténtalo de nuevo.');return}
  db=next;undo=null;msg='Saldo inicial confirmado';page=0;render();
}
function changeSet(before,after){
  const result=[];
  for(const table of ['rows','dues','alerts']){
    const old=new Map(before[table].map(x=>[x.id,x])),now=new Map(after[table].map(x=>[x.id,x]));
    for(const id of new Set([...old.keys(),...now.keys()])){
      const from=old.get(id),to=now.get(id);
      if(JSON.stringify(from)!==JSON.stringify(to))result.push({table,id,from:from??null,to:to??null});
    }
  }
  return result;
}
function reasonFor(change){
  const item=change.to||change.from;
  if(item.note?.trim())return item.note.trim();
  if(item.type==='Abono'){
    const origin=db.rows.find(r=>r.id===item.parent);
    const person=origin&&people(origin).find(p=>p.slot===(item.slot??0));
    if(person)return 'Abono de '+person.name+' por '+(origin.note||origin.cat||'préstamo');
  }
  return item.name?.trim()||'';
}
function save(fn,message,reason='',isUndo=false){
  if(!db.opening||!unchanged())return;
  const before=structuredClone(db),prior=balances().current;
  try{
    fn();
    const changes=changeSet(before,db);
    if(!changes.length){msg='Sin cambios';render();return}
    const reasons=[...new Set(changes.map(reasonFor).filter(Boolean))];
    const detail=reason.trim()||reasons.join(' · ');
    if(!detail)throw new Error('Escribe el motivo del movimiento.');
    const after=balances().current;
    db.journal.push({time:new Date().toISOString(),date:today(),action:message,reason:detail,before:prior,after,changes});
    persist(db);
    undo=isUndo?null:changes;msg=message;render();
  }catch(e){db=before;alert(e.message)}
}
function revert(){
  if(!undo||!db.opening)return;
  const reason=prompt('¿Por qué quieres deshacer este registro?')?.trim();
  if(!reason)return;
  const changes=undo;
  save(()=>{
    for(const c of changes){
      db[c.table]=db[c.table].filter(x=>x.id!==c.id);
      if(c.from)db[c.table].push(structuredClone(c.from));
    }
    edit=null;
  },'Registro deshecho',reason,true);
}
function journalView(){
  const o=db.opening;
  const details=db.journal.slice().reverse().map(j=>
    '<article><b>'+esc(j.action)+'</b> · '+esc(j.date)+'<p>'+esc(j.reason)+'</p>Saldo: '+money(j.before)+' → '+money(j.after)+
    '<details><summary>Ver registros afectados</summary>'+j.changes.map(c=>{
      const describe=x=>x?esc([x.note||x.name||x.type,x.date,x.cop!=null?money(x.cop):x.amount!=null?money(x.amount):'',x.cat].filter(Boolean).join(' · ')):'—';
      return '<p>#'+c.id+' · Antes: '+describe(c.from)+'<br>Después: '+describe(c.to)+'</p>';
    }).join('')+'</details></article>').join('');
  return '<details><summary>Historial de cambios de saldo</summary><p>Apertura · '+esc(o.date)+' · '+money(o.amount)+'</p>'+details+'</details>';
}
