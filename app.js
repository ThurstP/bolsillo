'use strict';
const $=s=>document.querySelector(s), today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota'}).format(new Date()), month=()=>today().slice(0,7);
const money=n=>new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',maximumFractionDigits:0}).format(n);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cats=['Comida','Transporte','Compras','Servicios','Otros'],types=['Gasto','Ingreso','Sueldo','Transferencia propia','Pago de tarjeta','Pendiente','Préstamo'];
const key='mi-bolsillo-personal-v1';
let raw=localStorage.getItem(key),db=prepareLedger(raw?JSON.parse(raw):{balance:0,rows:[],dues:[],alerts:[]}),undo=null,msg='',page=0,edit=null,filter='',period=month();
function id(){
  let last=1;
  for(const table of [db.rows,db.dues,db.alerts])for(const item of table)last=Math.max(last,item.id);
  for(const log of db.journal||[])for(const change of log.changes)last=Math.max(last,change.id);
  return last+1;
}
const field=(title,name,type='text',value='',attrs='')=>'<label>'+title+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+attrs+'></label>';
const select=(title,name,options,val)=>'<label>'+title+'<select name="'+name+'">'+options.map(x=>'<option '+(x===val?'selected':'')+'>'+esc(x)+'</option>').join('')+'</select></label>';
const suggestions=['Mercado','Restaurantes','Domicilios','Café','Arriendo','Energía','Agua','Internet','Celular','Gasolina','Parqueaderos','Peajes','Taxi','Bus','Pádel','Gimnasio','Farmacia','Consultas médicas','Ropa','Mascotas','Suscripciones','Viajes','Educación','Regalos'];
function categoryNames(){
  return [...new Set([...cats,...suggestions,...db.rows.map(r=>r.cat),...db.dues.map(d=>d.cat)].filter(Boolean))];
}
function categoryInput(value=''){
  return field('Busca o escribe una categoría','customCategory','text',value,'list="categorias" maxlength="60" placeholder="Por ejemplo, Pádel"')+
    '<datalist id="categorias">'+categoryNames().map(c=>'<option value="'+esc(c)+'"></option>').join('')+'</datalist>';
}
function canonicalCategory(value){
  const name=value.trim().replace(/\s+/g,' ').normalize('NFC');
  return categoryNames().find(c=>c.localeCompare(name,'es-CO',{sensitivity:'accent'})===0)||name;
}
function groupDigits(s){return s.replace(/\B(?=(\d{3})+(?!\d))/g,'.')}
function currencyField(title,name,value='',attrs='',currency='COP'){
  const [whole,frac]=String(value??'').split('.');
  const formatted=groupDigits(whole)+(frac?','+frac:'');
  return '<label>'+esc(title)+'<span class="currency-field"><span aria-hidden="true">'+(currency==='USD'?'US$':'$')+'</span>'+
    '<input type="text" data-money="'+currency+'" inputmode="'+(currency==='USD'?'decimal':'numeric')+'" autocomplete="off" placeholder="0" value="'+esc(formatted)+'" '+attrs+'>'+
    '<input type="hidden" name="'+name+'" value="'+esc(value)+'"></span></label>';
}
function syncAmount(input){
  const hidden=input.nextElementSibling;
  const raw=input.value.trim().replace(/^(?:US\$|\$)\s*/i,'');
  const usd=input.dataset.money==='USD';
  const digits=raw.replaceAll('.','');
  const syntax=/^\d*(?:,\d{0,2})?$/.test(digits)&&(usd||!digits.includes(','));
  const [whole,frac]=digits.split(',');
  const number=digits?Number(digits.replace(',','.')):0;
  const limit=input.getAttribute('max');
  const ok=syntax&&Number.isSafeInteger(Math.round(number*(usd?100:1)))&&
    (!digits||(number>=Number(input.getAttribute('min')||0)&&(limit===null||number<=Number(limit))));
  input.setCustomValidity(ok?'':(usd?'Revisa el valor en dólares; usa coma para los centavos.':'Revisa el valor en pesos enteros y el saldo permitido.'));
  hidden.value=ok&&digits?String(number):'';
  if(!syntax)return;
  const formatted=groupDigits(whole)+(frac!==undefined?','+frac:'');
  if(input.value===formatted)return;
  const count=input.value.slice(0,input.selectionStart).replace(/[^\d,]/g,'').length;
  input.value=formatted;
  let pos=0,seen=0;
  while(pos<formatted.length&&seen<count){if(formatted[pos++]!=='.')seen++}
  input.setSelectionRange(pos,pos);
}
// Intl keyboards sometimes send a dot for the decimal key, even with a Spanish locale.
document.addEventListener('beforeinput',e=>{
  const input=e.target;
  if(input.dataset.money!=='USD'||e.inputType!=='insertText'||e.data!=='.')return;
  e.preventDefault();
  input.setRangeText(',',input.selectionStart,input.selectionEnd,'end');
  input.dispatchEvent(new Event('input',{bubbles:true}));
});
document.addEventListener('paste',e=>{
  const input=e.target;
  if(!input.dataset.money||!e.clipboardData)return;
  const value=e.clipboardData.getData('text').trim().replace(/^(?:US\$|\$)\s*/i,'');
  let canonical=value;
  if(input.dataset.money==='USD'&&/^\d+\.\d{1,2}$/.test(value))canonical=value.replace('.',',');
  const valid=/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(canonical);
  e.preventDefault();
  if(!valid||(input.dataset.money==='COP'&&canonical.includes(','))){
    alert('Revisa el importe. Por ejemplo, 125.000 en pesos o 20,99 en dólares.');return;
  }
  input.setRangeText(canonical.replaceAll('.',''),input.selectionStart,input.selectionEnd,'end');
  input.dispatchEvent(new Event('input',{bubbles:true}));
});
document.addEventListener('input',e=>{if(e.target.matches('[data-money]'))syncAmount(e.target)},true);
const num=(title,name,v='',attrs='')=>name==='count'?field(title,name,'number',v,'step="1" '+attrs):currencyField(title,name,v,attrs);
const btn=(txt,action)=>'<button type="button" onclick="'+action+'">'+txt+'</button>';
const spent=r=>r.type==='Gasto'&&r.cop!=null?r.cop-(r.share||0):0;
const cash=r=>['Ingreso','Sueldo','Abono'].includes(r.type)?r.cop:['Gasto','Pago de tarjeta','Préstamo'].includes(r.type)&&r.method!=='Tarjeta'?-(r.cop||0):0;
const owing=r=>(r.type==='Préstamo'?r.cop:r.share)||0;
const abonos=r=>db.rows.filter(x=>x.parent===r.id);
const paid=d=>db.rows.find(r=>r.due===d.id);
const tabs=['Registrar','Movimientos','Resumen','Obligaciones','Deudores'];
function go(i){page=i;edit=null;filter='';msg='';render();scrollTo(0,0)}
function render(){document.querySelector('nav').hidden=!db.opening;document.querySelector('nav').innerHTML=tabs.map((t,i)=>'<button aria-current="'+(page===i?'page':'false')+'" onclick="go('+i+')"><span>'+['＋','≡','◔','▤','♧'][i]+'</span>'+t+'</button>').join('');$('#titulo').textContent=!db.opening?'Empezar mi registro':edit?'Editar movimiento':page===3?'Deudas y obligaciones':tabs[page];$('#status').innerHTML=esc(msg)+(undo?btn('Deshacer','revert()'):'');$('#vista').innerHTML=!db.opening?openingView():edit?editor(db.rows.find(r=>r.id===edit)):[register,movements,summary,obligations,debtors][page]();$('#monthControl').innerHTML=db.opening&&!edit&&page===2?'<input aria-label="Mes" type="month" value="'+esc(period)+'" onchange="if(this.value){period=this.value;render()}">':'';if($('#entry'))updateEntry()}
function register(){
  const b=balances();
  return '<details class="cash-strip"><summary>Lo que tengo <strong>'+money(b.current)+' ▾</strong></summary>'+
    '<p>Pagos pendientes · '+money(b.total)+'</p><p>Después de pagar todo'+(b.estimated?' (estimado)':'')+' · '+money(b.after)+'</p>'+
    (b.unresolved?'<p>Hay pagos antiguos por revisar en Obligaciones.</p>':'')+'</details>'+form();
}
// En los registros antiguos, la primera persona y sus abonos no tenían identificador.
function people(r){
  if(r.type==='Gasto' && r.people) return r.people;
  return owing(r)>0 ? [{slot:0,name:r.person,amount:owing(r)}] : [];
}
function paymentsFor(r,slot){return abonos(r).filter(x=>(x.slot??0)===slot)}
function sumPayments(rows){return rows.reduce((sum,x)=>sum+x.cop,0)}
function personFields(p){
  return '<fieldset data-slot="'+p.slot+'"><legend>Persona que me debe</legend>'+
    field('Nombre o apodo','who','text',p.name,'maxlength="60" required')+
    num('¿Cuánto le toca? (COP)','portion',p.amount,'required min="1"')+
    btn('Quitar persona','removePerson(this)')+'</fieldset>';
}
function addPerson(){
  const f=$('#entry'),slot=Number(f.dataset.next++);
  $('#people').insertAdjacentHTML('beforeend',personFields({slot,name:'',amount:''}));
  $('#people fieldset:last-child input').focus();updateEntry();
}
function removePerson(button){
  const row=button.closest('fieldset'),origin=db.rows.find(r=>r.id===edit);
  if(origin && paymentsFor(origin,Number(row.dataset.slot)).length)return alert('Esta persona ya tiene abonos en esta cuenta.');
  row.remove();updateEntry();
}
function updateEntry(){
  const f=$('#entry'),v=f.elements,usd=v.currency.value==='USD',kind=v.kind.value;
  for(const [key,show] of [['source',kind==='Sueldo'],['person',kind==='Préstamo'],['real',usd]]){
    v[key].closest('label').hidden=!show;v[key].disabled=!show;
  }
  const main=f.querySelector('#entryAmount'),currency=usd?'USD':'COP';
  if(main.dataset.money!==currency){
    main.dataset.money=currency;main.inputMode=usd?'decimal':'numeric';
    main.previousElementSibling.textContent=usd?'US$':'$';
    syncAmount(main);
  }
  v.real.previousElementSibling.disabled=!usd;
  $('#split').hidden=kind!=='Gasto';
  const boxes=[...f.querySelectorAll('[data-slot]')];
  boxes.forEach(box=>box.disabled=kind!=='Gasto');
  const total=Number(usd?v.real.value:v.amount.value);
  const shared=boxes.reduce((n,box)=>n+Number(box.querySelector('[name=portion]').value),0);
  $('#mine').textContent=!boxes.length?'':!total?'Escribe el total en pesos para ver tu parte.':shared>total?'Las partes superan el total de la cuenta.':'Mi parte: '+money(total-shared);
  const category=v.customCategory.value.trim();
  for(const button of f.querySelectorAll('[data-cat]')){
    button.setAttribute('aria-pressed',String(button.value.localeCompare(category,'es-CO',{sensitivity:'accent'})===0));
  }
  const saveButton=f.querySelector('.save-entry');
  saveButton.textContent=edit?'Guardar cambios':kind==='Gasto'?'Guardar gasto':'Guardar movimiento';
  saveButton.disabled=!category||!v.amount.value||Number(v.amount.value)<=0||!v.note.value.trim();
}
function chooseCategory(button){
  const f=button.form;
  f.elements.customCategory.value=button.value;
  updateEntry();
}
function frequentCategories(){
  const counts=new Map();
  for(const r of db.rows)if(r.type==='Gasto'&&r.cat)counts.set(r.cat,(counts.get(r.cat)||0)+1);
  const ranked=[...counts.keys()].sort((a,b)=>counts.get(b)-counts.get(a));
  return [...new Set([...ranked,'Mercado','Restaurantes','Transporte','Pádel'])].slice(0,4);
}
function form(r={}){
  const parts=r.type==='Préstamo'?[]:people(r),next=Math.max(0,...parts.map(p=>p.slot))+1;
  const chips=frequentCategories().map(c=>'<button type="button" data-cat value="'+esc(c)+'" aria-pressed="false" onclick="chooseCategory(this)">'+esc(c)+'</button>').join('');
  return '<form id="entry" data-next="'+next+'" oninput="updateEntry()" onchange="updateEntry()" onsubmit="entry(event)"><button type="submit" disabled hidden></button>'+
    '<section class="entry-card">'+
    currencyField('Monto','amount',r.usd??r.cop,'id="entryAmount" required min="0.01"',r.usd?'USD':'COP')+
    field('Motivo','note','text',r.note,'required maxlength="100" placeholder="Por ejemplo, partido con amigos"')+
    '<div class="entry-pair">'+select('Tipo','kind',types,r.type)+
    select('Medio','method',['Cuenta','Efectivo','Tarjeta'],r.method)+'</div>'+
    field('¿Quién te pagó o cómo sabes que fue tu sueldo?','source','text',r.source)+
    field('¿A quién le prestaste?','person','text',r.type==='Préstamo'?r.person:'')+'</section>'+
    '<section class="entry-card"><h2>Categoría</h2><div class="category-grid">'+chips+'</div>'+
    categoryInput(r.cat||'')+'</section>'+
    '<details class="entry-options" '+(parts.length||r.usd||r.id?'open':'')+'><summary>Compartir cuenta, fecha y moneda</summary>'+
    '<details id="split" '+(parts.length?'open':'')+'><summary>Compartí esta cuenta</summary><div id="people">'+parts.map(personFields).join('')+'</div>'+
    btn('＋ Agregar persona','addPerson()')+'<p id="mine" aria-live="polite"></p></details>'+
    select('Moneda','currency',['COP','USD'],r.usd?'USD':'COP')+
    num('¿Cuánto te cobraron en pesos? (si ya lo sabes)','real',r.usd?r.cop:'')+
    field('¿Qué día fue?','date','date',r.date||today(),'required')+
    field('¿Qué día apareció en el banco? (opcional)','posted','date',r.posted)+'</details>'+
    '<button type="submit" class="save-entry">Guardar gasto</button></form>';
}
function entry(e){
  e.preventDefault();
  if(!e.submitter?.matches('.save-entry'))return;
  const f=e.target,v=Object.fromEntries(new FormData(f)),usd=v.currency==='USD'?+v.amount:null;
  const cop=usd?(v.real?+v.real:null):+v.amount,type=v.kind;
  const parts=type==='Gasto'?[...f.querySelectorAll('[data-slot]')].map(box=>({
    slot:Number(box.dataset.slot),name:box.querySelector('[name=who]').value.trim(),amount:Number(box.querySelector('[name=portion]').value)
  })):[];
  if(!v.note.trim())return alert('Escribe el motivo del movimiento.');
  if(v.date>today())return alert('Registra el movimiento cuando ocurra. Para un pago futuro usa Obligaciones.');
  const share=parts.reduce((n,p)=>n+p.amount,0);
  if((cop!==null&&(!Number.isSafeInteger(cop)||cop<=0))||(usd&&Math.abs(usd*100-Math.round(usd*100))>1e-6))return alert('Usa pesos enteros o hasta dos decimales en dólares.');
  if(parts.some(p=>!p.name||!Number.isSafeInteger(p.amount)||p.amount<=0))return alert('Escribe el nombre y la parte de cada persona.');
  if(share && !cop)return alert('Para dividir la cuenta, escribe primero cuánto te cobraron en pesos.');
  if(share>cop)return alert('Las partes suman más que la cuenta. Revisa los valores.');
  if(!cop&&type!=='Gasto')return alert('Escribe el valor en pesos.');
  if(type==='Préstamo'&&!v.person?.trim())return alert('Escribe el nombre de quien recibió el préstamo.');
  if(type==='Sueldo'&&!v.source?.trim())return alert('Cuéntame cómo sabes que este pago fue tu sueldo.');
  if(type==='Pago de tarjeta'&&v.method==='Tarjeta')return alert('Elige la cuenta o el efectivo que usaste para pagar la tarjeta.');
  const cat=canonicalCategory(v.customCategory);
  if(!cat)return alert('Elige una categoría o escribe la tuya.');
  const r={id:edit||id(),date:v.date,posted:v.posted,type,cat,method:v.method,person:v.person?.trim(),people:parts,share,cop,usd,note:v.note,source:v.source};
  const updated=people(r);
  const previous=db.rows.find(x=>x.id===edit);
  if(previous && people(previous).some(p=>{
    const received=sumPayments(paymentsFor(previous,p.slot));
    return received>(updated.find(x=>x.slot===p.slot)?.amount||0);
  }))return alert('Ya hay abonos para esta persona. Su parte debe cubrir lo que ya pagó.');
  const reason=edit?prompt('¿Por qué corriges este movimiento?')?.trim():v.note.trim();
  if(!reason)return;
  save(()=>{db.rows=db.rows.filter(x=>x.id!==r.id);db.rows.push(r);edit=null},previous?'Movimiento corregido':'Movimiento guardado',reason);
}
function editor(r){if(!r.parent&&!r.due)return form(r);return '<form onsubmit="adjust(event)">'+num('Monto en COP','amount',r.cop,'required min="1"')+field('Fecha','date','date',r.date,'required')+'<button>Guardar corrección</button></form>'}
function adjust(e){e.preventDefault();let r=db.rows.find(x=>x.id===edit),f=e.target;if(r.parent){let origin=db.rows.find(x=>x.id===r.parent),part=people(origin).find(p=>p.slot===(r.slot??0)),other=paymentsFor(origin,part.slot).filter(x=>x!==r).reduce((s,x)=>s+x.cop,0);if(other+Number(f.amount.value)>part.amount)return alert('El abono supera el saldo pendiente.')}const reason=prompt('¿Por qué corriges este registro?')?.trim();if(!reason)return;if(f.date.value>today())return alert('Elige hoy o una fecha anterior.');save(()=>{r.cop=+f.amount.value;r.date=f.date.value;edit=null},'Corrección guardada',reason)}
function list(rows){return rows.slice().sort((a,b)=>b.date.localeCompare(a.date)||b.id-a.id).map(r=>'<article><b>'+esc(r.note||r.cat||r.type)+'</b> · '+(r.cop==null?'COP pendiente':money(r.cop))+'<small>'+esc([r.date,r.type,r.cat,r.usd?'USD '+r.usd:'',r.posted?'Banco '+r.posted:''].filter(Boolean).join(' · '))+'</small> Efectivo '+money(cash(r))+(r.share?' · Propio '+money(spent(r)):'')+btn('Corregir','edit='+r.id+';render()')+'</article>').join('')||'<p>Sin movimientos.</p>'}
function movements(){return journalView()+(filter?btn('Quitar filtro','go(1)'):'')+list(db.rows.filter(r=>!filter||(r.date.startsWith(period)&&spent(r)>0&&(filter===true||filter===r.cat))))+'<h2>Avisos simulados</h2><p>Puedes anotar un aviso bancario ficticio y asociarlo a un movimiento. El aviso sirve como referencia y no cambia tu saldo.</p><form onsubmit="notice(event)">'+num('Monto del aviso COP','amount','','required min="1"')+field('Descripción ficticia','note','text','','required')+'<button>Crear aviso</button></form>'+db.alerts.map(a=>'<article>'+esc(a.note)+' · '+money(a.amount)+(a.link?' · Vinculado a #'+a.link:'<form onsubmit="linkNotice(event,'+a.id+')"><select required name="target"><option value="">Elige el movimiento</option>'+db.rows.filter(r=>r.cop===a.amount&&!db.alerts.some(b=>b.link===r.id)).map(r=>'<option value="'+r.id+'">#'+r.id+' '+esc(r.note||r.cat)+' '+r.date+'</option>').join('')+'</select><button>Confirmar que es el mismo</button></form>')+'</article>').join('')}
function notice(e){e.preventDefault();let f=e.target;save(()=>db.alerts.push({id:id(),note:f.note.value,amount:+f.amount.value}),'Aviso creado')}
function linkNotice(e,i){e.preventDefault();save(()=>db.alerts.find(a=>a.id===i).link=+e.target.target.value,'Aviso vinculado')}
function drill(c){page=1;filter=c;render()}
function summary(){
  const rows=db.rows.filter(r=>r.date.startsWith(period));
  const amounts=new Map();
  for(const r of rows){
    const amount=spent(r);
    if(amount>0)amounts.set(r.cat,(amounts.get(r.cat)||0)+amount);
  }
  const total=[...amounts.values()].reduce((sum,n)=>sum+n,0);
  const percent=new Intl.NumberFormat('es-CO',{maximumFractionDigits:1});
  const breakdown=[...amounts].sort((a,b)=>b[1]-a[1]).map(([cat,n])=>{
    const share=100*n/total;
    return '<button type="button" class="category-row" data-category="'+esc(cat)+'" onclick="drill(this.dataset.category)">'+
      '<span class="row-heading"><span>'+esc(cat)+'</span><span>'+money(n)+' ›</span></span>'+
      '<span class="share-track" aria-hidden="true"><span style="width:'+share+'%"></span></span>'+
      '<small>'+percent.format(share)+' %</small></button>';
  }).join('');
  const pending=rows.filter(r=>r.type==='Pendiente'||r.cop==null);
  return '<button type="button" class="summary-total" onclick="drill(true)" aria-label="Ver movimientos del gasto propio del mes: '+money(total)+'">Gasto propio del mes<strong>'+money(total)+'</strong></button>'+
    '<article class="breakdown"><h2>En qué se fue</h2>'+(breakdown||'<p>Sin gastos propios este mes.</p>')+'</article>'+
    '<details class="summary-link"><summary>Revisar pendientes ('+pending.length+')</summary>'+list(pending)+'</details>'+
    '<details class="summary-link"><summary>Copia de mis datos</summary>'+backupPanel(true)+'</details>';
}
function addDue(e){e.preventDefault();let f=e.target,group=id();save(()=>{for(let i=0;i<+f.count.value;i++){let [y,m,day]=f.date.value.split('-').map(Number),last=new Date(Date.UTC(y,m+i,0)),date=new Date(Date.UTC(y,m+i-1,Math.min(day,last.getUTCDate()))).toISOString().slice(0,10);db.dues.push({id:id(),group,seq:i+1,date,name:f.concept.value,amount:+f.amount.value,usd:+f.usd.value||null,cat:canonicalCategory(f.customCategory.value)||'Servicios',type:f.kind.value})}},'Obligación creada')}
function pay(e,i){e.preventDefault();let f=e.target,d=db.dues.find(x=>x.id===i);if(paid(d))return;save(()=>db.rows.push({id:id(),due:i,date:f.date.value,type:d.type,note:d.name,cat:d.cat||'Servicios',method:'Cuenta',cop:+f.amount.value,usd:d.usd,ref:'No incluido'}),'Pago vinculado a la obligación')}
function debtDetail({r,p,payments,left},open){
  return '<details '+(open?'open':'')+'><summary>'+esc(r.note||r.cat||r.type)+' · '+esc(r.date)+'</summary>'+
    '<p>Su parte: '+money(p.amount)+' · Falta por pagar: <b>'+money(left)+'</b></p>'+
    (payments.length?'<h3>Abonos</h3>'+list(payments):'')+
    (left?'<form onsubmit="repay(event,'+r.id+','+p.slot+')">'+num('¿Cuánto te pagó? (COP)','amount','','min="1" max="'+left+'" required')+
      field('¿Qué día te pagó?','date','date',today(),'required max="'+today()+'"')+'<button>Guardar abono</button></form>':'<p>Ya te pagó todo.</p>')+'</details>';
}
function debtorGroups(){
  const groups=new Map();
  for(const r of db.rows){
    for(const p of people(r)){
      const name=p.name.trim().replace(/\s+/gu,' ').normalize('NFC');
      const key=name.toLocaleLowerCase('es-CO');
      if(!groups.has(key))groups.set(key,{name,total:0,accounts:[]});
      const group=groups.get(key),payments=paymentsFor(r,p.slot);
      const left=p.amount-sumPayments(payments);
      group.total+=left;
      group.accounts.push({r,p,payments,left});
    }
  }
  return groups;
}
function compareDebtAge(a,b){
  return a.r.date.localeCompare(b.r.date)||a.r.id-b.r.id||a.p.slot-b.p.slot;
}
function totalRepaymentForm(key,total){
  if(total===0)return '<p>Está al día contigo.</p>';
  return '<form data-person="'+esc(key)+'" onsubmit="repayTotal(event)"><h3>Abonar al total</h3>'+
    num('¿Cuánto te pagó en total? (COP)','amount','','min="1" max="'+total+'" required')+
    field('¿Qué día te pagó?','date','date',today(),'required max="'+today()+'"')+
    '<small>Se cubre primero la cuenta más antigua.</small><button>Guardar abono al total</button></form>';
}
function debtors(){
  const cards=Array.from(debtorGroups(),([key,group])=>
    '<article><h2>'+esc(group.name)+'</h2><p>Total que me debe <strong>'+money(group.total)+'</strong></p>'+
      totalRepaymentForm(key,group.total)+
      group.accounts.sort(compareDebtAge).map(account=>debtDetail(account,false)).join('')+'</article>');
  return cards.join('')||'<p>Cuando pagues por alguien, abre «Compartí esta cuenta» en Registrar y agrega su nombre y su parte.</p>';
}
function repayTotal(e){
  e.preventDefault();
  const f=e.target,group=debtorGroups().get(f.dataset.person);
  const amount=Number(f.elements.amount.value),date=f.elements.date.value;
  if(!group||!Number.isSafeInteger(amount)||amount<=0||amount>group.total||!date){
    return alert('Escribe la fecha y un abono entre un peso y el total que te debe.');
  }
  const allocations=[];
  let remaining=amount;
  for(const {r,p,left} of group.accounts.sort(compareDebtAge)){
    if(!remaining)break;
    if(left<=0)continue;
    const cop=Math.min(left,remaining);
    allocations.push({parent:r.id,slot:p.slot,cop,date,type:'Abono'});
    remaining-=cop;
  }
  if(remaining)return alert('Revisa el saldo antes de guardar el abono.');
  const message='Abono de '+money(amount)+' guardado. '+group.name+
    (group.total===amount?' está al día.':' te debe '+money(group.total-amount)+'.');
  save(()=>{
    let next=id();
    for(const allocation of allocations)db.rows.push({...allocation,id:next++});
  },message);
}
function repay(e,parent,slot){
  e.preventDefault();
  const f=e.target,r=db.rows.find(x=>x.id===parent),p=people(r).find(x=>x.slot===slot),cop=Number(f.amount.value);
  if(!Number.isSafeInteger(cop)||cop<=0||cop>p.amount-sumPayments(paymentsFor(r,slot)))return alert('Revisa el abono. Debe estar dentro de lo que te debe esta persona.');
  save(()=>db.rows.push({id:id(),parent,slot,date:f.date.value,type:'Abono',cop}),'Abono guardado');
}
if(!raw)persist(db);render();
