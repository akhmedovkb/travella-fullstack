// Shared by pricing previews and checkout. Store amounts in the quote currency.
// The two deployable roots ship independently, so the parity test compares both copies.
function agentNet(retail,percent,currency){
  const scale=currency==='UZS'?1:100;
  const units=BigInt(Math.round(retail*scale));
  const fee=(units*BigInt(Math.round(percent*100))+5000n)/10000n;
  return Number(units-fee)/scale;
}
function retailPlan(cost,pax,markup,percent,currency='UZS'){
  const cents=Math.round(cost*100),scale=currency==='UZS'?1:100;
  if(!Number.isSafeInteger(cents)||cents<0||!Number.isInteger(pax)||pax<1||
     !Number.isFinite(markup)||markup<0||markup>1000||!Number.isFinite(percent)||percent<0||percent>=100||
     Number(percent.toFixed(2))!==percent||Number(markup.toFixed(2))!==markup)return null;
  const target=BigInt(cents)*BigInt(10000+Math.round(markup*100))*BigInt(scale);
  const rate=BigInt(Math.round(percent*100));
  const divisor=100n*BigInt(pax)*(10000n-rate);
  let price=(target+divisor-1n)/divisor;
  const commission=n=>(n*rate+5000n)/10000n;
  const minNet=(target+1000000n*BigInt(pax)-1n)/(1000000n*BigInt(pax));
  if(price-commission(price)<minNet)price=(minNet*10000n-5000n)/(10000n-rate)+1n;
  const totalCents=Number(price)*pax*(100/scale);
  if(!Number.isSafeInteger(totalCents))return null;
  const salePerPerson=Number(price)/scale;
  const agentPerPerson=agentNet(salePerPerson,percent,currency);
  return {salePerPerson,saleTotal:totalCents/100,commissionPerPerson:Number(commission(price))/scale,
    agentPerPerson,grossProfit:(Math.round(agentPerPerson*100)*pax-cents)/100,directProfit:(totalCents-cents)/100};
}
module.exports={retailPlan,agentNet};
