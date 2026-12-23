'use strict';

// En la primera versión solo los pagos de obligaciones guardaban si estaban
// incluidos en el saldo manual. El almuerzo de muestra acompañaba al saldo inicial.
function prepareLedger(data){
  if(data.balanceOffset!==undefined)return data;
  let offset=0;
  for(const r of data.rows){
    const demoLunch=r.id===1&&r.type==='Gasto'&&r.note==='Almuerzo de ejemplo';
    if(r.ref==='Incluido')offset+=r.cop;
    else if(demoLunch)offset+=24000;
  }
  data.balanceOffset=offset;
  return data;
}
function balances(data=db){
  const through=today();
  const rows=data.rows.filter(r=>r.date<=through);
  const current=data.balance+data.balanceOffset+rows.reduce((s,r)=>s+cash(r),0);
  const posted=new Map(rows.filter(r=>r.due).map(r=>[r.due,r]));
  const pending=data.dues.filter(d=>!posted.has(d.id)).sort((a,b)=>a.date.localeCompare(b.date)||a.id-b.id);
  const scheduled=pending.reduce((s,d)=>s+d.amount,0);
  // La tarjeta es una sola cuenta en esta versión. Un pago de una deuda anterior
  // no crea crédito a favor para compras futuras.
  let card=0;
  const cardRows=rows.filter(r=>(r.type==='Gasto'&&r.method==='Tarjeta')||r.type==='Pago de tarjeta');
  for(const r of cardRows.sort((a,b)=>a.date.localeCompare(b.date)||a.id-b.id)){
    card=Math.max(0,card+(r.type==='Gasto'?(r.cop||0):-r.cop));
  }
  const scheduledCard=pending.filter(d=>d.type==='Pago de tarjeta').reduce((s,d)=>s+d.amount,0);
  const extraCard=Math.max(0,card-scheduledCard);
  const total=scheduled+extraCard;
  return {current,pending,posted,extraCard,total,after:current-total,
    estimated:pending.some(d=>d.usd)||rows.some(r=>r.type==='Gasto'&&r.cop==null),
    unresolved:rows.some(r=>r.ref==='Sin confirmar')};
}
function projection(b){
  return '<div class="hero">Lo que tengo ahora<strong>'+money(b.current)+'</strong>'+
    '<p>Pagos pendientes · '+money(b.total)+'</p><hr><p>Después de pagar todo'+(b.estimated?' (estimado)':'')+
    '<strong>'+money(b.after)+'</strong></p>'+
    (b.unresolved?'<small>Hay pagos antiguos por revisar en Obligaciones. El cálculo supone que salieron del saldo inicial.</small>':'')+
    (b.estimated?'<small>Las cuotas en dólares usan su estimación. Las compras sin valor en pesos quedan pendientes.</small>':'')+'</div>';
}
function scheduledItem(d){
  const count=db.dues.filter(x=>x.group===d.group).length;
  const futurePayment=paid(d);
  return '<article><b>'+esc(d.name)+'</b> · '+money(d.amount)+'<small>Vence '+esc(d.date)+
    (count>1?' · cuota '+d.seq+' de '+count:'')+(d.usd?' · USD '+d.usd+' (estimado)':'')+'</small>'+
    (futurePayment?'<p>Pago registrado para '+esc(futurePayment.date)+'</p>':
    '<details><summary>Registrar pago</summary><form onsubmit="pay(event,'+d.id+')">'+
      num('¿Cuánto pagaste? (COP)','amount',d.usd?'':d.amount,'min="1" required')+
      field('¿Cuándo pagaste?','date','date',today(),'required max="'+today()+'"')+
      '<button>Guardar pago</button></form></details>')+'</article>';
}
function obligations(){
  const b=balances();
  const monthDue=b.pending.filter(d=>d.date.startsWith(month())).reduce((s,d)=>s+d.amount,0);
  return projection(b)+'<h2>Mis pagos pendientes</h2>'+
    (b.pending.length||b.extraCard?'':'<p>Estás al día con los pagos registrados.</p>')+
    b.pending.map(scheduledItem).join('')+
    (b.extraCard?'<article><b>Tarjeta por pagar</b> · '+money(b.extraCard)+'<small>Compras que aún no tienen un pago programado.</small></article>':'')+
    '<article><b>Total pendiente · '+money(b.total)+'</b><small>Cuotas que vencen este mes · '+money(monthDue)+'</small></article>'+
    '<form onsubmit="addDue(event)"><h2>Agregar una obligación</h2>'+field('¿Qué tienes que pagar?','concept','text','','required')+
    num('¿Cuánto vale cada pago? (COP)','amount','','min="1" required')+
    currencyField('Si es en dólares, ¿cuántos USD por cuota?','usd','','min="0.01"','USD')+
    field('¿Cuándo vence el primer pago?','date','date',today(),'required')+
    num('¿Cuántos pagos mensuales son?','count',1,'min="1" max="120" required')+
    select('Tipo de pago','kind',['Gasto','Pago de tarjeta'])+categoryInput('Servicios')+'<button>Agregar a la lista</button></form>'+
    (b.posted.size?'<details><summary>Pagos realizados ('+b.posted.size+')</summary>'+list([...b.posted.values()])+'</details>':'');
}
