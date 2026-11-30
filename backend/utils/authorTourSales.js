const {fail,line,isoDate,money}=require('./authorTourProject');
const isAuthorOrder=o=>o?.order_type==='author_tour_booking';
const activeSql="(status IN ('paid','refund_requested','payment_review') OR (status IN ('requested','awaiting_payment') AND hold_until>NOW()))";
function date(v){const s=line(v,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s)fail('Valid date required');return s;}
function departureInput(b,snapshot,today=new Date().toISOString().slice(0,10)){
 const start=date(b.start_date),until=date(b.sales_until),capacity=Number(b.capacity),rate=snapshot.currency==='UZS'?1:Number(b.uzs_rate);
 if(start<today||until<today||until>start||until>isoDate(snapshot.valid_until))fail('Sales deadline must be current and within the published tariff validity');
 if(!Number.isInteger(capacity)||capacity<1||capacity>Number(snapshot.pax))fail('Capacity must not exceed the quoted group size');
 if(!Number.isFinite(rate)||rate<=0||rate>1e7)fail('Explicit UZS exchange rate required');
 const terms=line(b.terms,10000);if(terms.length<20)fail('Describe inclusions, cancellation and confirmation conditions');
 if(b.confirmed!==true)fail('Confirm the departure price and supplier availability');
 const price=money(snapshot.price),unit=money(price*rate);if(!price||!unit||!Number.isSafeInteger(Math.round(unit*capacity*100)))fail('Invalid sale price');
 return {start,until,capacity,rate,unit,terms,bank:line(b.bank_details,5000)};
}
function travelersInput(b){
 const pax=Number(b.pax);if(!Number.isInteger(pax)||pax<1||pax>500||!Array.isArray(b.travelers)||b.travelers.length!==pax)fail('Provide one traveler name for each guest');
 const travelers=b.travelers.map(x=>line(typeof x==='string'?x:x.name,160));if(travelers.some(x=>x.length<3))fail('Traveler full names required');
 const contact=line(b.contact,300);if(contact.length<5)fail('Agent contact required');
 if(b.accept_terms!==true)fail('Accept the departure conditions');return {pax,travelers,contact,note:line(b.note,3000)};
}
function paymentConfig(env=process.env){const merchant=env.PAYME_MERCHANT_ID||env.PAYME_CHECKOUT_ID;const login=env.PAYME_MERCHANT_LOGIN||env.PAYME_LOGIN,key=env.PAYME_MERCHANT_KEY||env.PAYME_KEY;return {payme:!!(merchant&&login&&key)};}
function payUrl(id,amount,redirect,env=process.env){if(!paymentConfig(env).payme){const e=new Error('Payme merchant credentials are not configured');e.status=503;throw e;}const raw=`m=${env.PAYME_MERCHANT_ID||env.PAYME_CHECKOUT_ID};ac.order_id=${id};a=${amount};c=${redirect}`;return `${String(env.PAYME_CHECKOUT_URL||'https://checkout.paycom.uz').replace(/\/+$/,'')}/${Buffer.from(raw).toString('base64')}`;}
async function payable(db,o){if(!isAuthorOrder(o))return true;if(!o.author_tour_booking_id)return false;const r=await db.query("SELECT id FROM author_tour_sales_bookings WHERE id=$1 AND status='awaiting_payment' AND hold_until>NOW() AND round(total_uzs*100)=$2 FOR UPDATE",[o.author_tour_booking_id,o.amount_tiyin||o.amount]);return r.rowCount>0;}
async function paid(db,o){if(!isAuthorOrder(o))return;const r=await db.query("UPDATE author_tour_sales_bookings SET status='paid',paid_at=COALESCE(paid_at,NOW()),updated_at=NOW() WHERE id=$1 AND status='awaiting_payment' AND hold_until>NOW() RETURNING id",[o.author_tour_booking_id]);if(!r.rowCount)throw Error('ORDER_EXPIRED');await db.query("INSERT INTO author_tour_sales_events(booking_id,event,details) VALUES($1,'payme_paid',$2::jsonb)",[o.author_tour_booking_id,JSON.stringify({order_id:o.id})]);}
async function cancelled(db,o,refunded){if(!isAuthorOrder(o))return;await db.query(`UPDATE author_tour_sales_bookings SET status=$2,updated_at=NOW() WHERE id=$1 AND status IN (${refunded?"'paid','refund_requested'":"'awaiting_payment'"})`,[o.author_tour_booking_id,refunded?'refunded':'payment_cancelled']);await db.query("INSERT INTO author_tour_sales_events(booking_id,event,details) VALUES($1,$2,$3::jsonb)",[o.author_tour_booking_id,refunded?'payme_refunded':'payme_cancelled',JSON.stringify({order_id:o.id})]);}
module.exports={isAuthorOrder,activeSql,departureInput,travelersInput,paymentConfig,payUrl,payable,paid,cancelled};
