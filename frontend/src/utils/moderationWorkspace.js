export function previewPrice(form,details,audience) {
  const pick = (...values) => values.find(v=>v!=null && String(v).trim()!=="");
  const value=audience==="colleague"
    ? pick(details.netPrice,details.net_price,details.priceNet,details.price_net,form.net_price)
    : pick(details.grossPrice,details.gross_price,form.gross_price,...(form.category?.startsWith("refused_")?[]:[details.price,form.price]));
  return Number(String(value).replace(/\s/g,"").replace(",","."))>0 ? value : null;
}

export function extraChecks(form,d) {
  if(!["refused_tour","refused_hotel","refused_flight"].includes(form.category))return [];
  const missing=[];
  const stay=form.category!=="refused_flight";
  if(stay&&!String(d.roomCategory||d.roomType||d.accommodationCategory||"").trim())missing.push("Уточните тип номера");
  if(stay&&!String(d.food||d.mealPlan||d.meals||"").trim())missing.push("Уточните питание");
  if(stay&&!(d.checkOut||d.checkOutDate||d.returnFlightDate||d.endFlightDate||d.endDate))missing.push("Уточните дату окончания");
  if(!previewPrice(form,d,"colleague"))missing.push("Проверьте цену для коллег");
  if(!previewPrice(form,d,"tourist"))missing.push("Проверьте цену для туристов");
  if(!["none","known"].includes(d.surchargesStatus)||
    (d.surchargesStatus==="known"&&(!Array.isArray(d.surcharges)||!d.surcharges.length)))missing.push("Уточните доплаты");
  if(d.proofReviewStatus==="rejected")missing.push("Подтверждение отклонено");
  return missing;
}

export function previousFields(previous, current) {
  const details={...previous};
  for(const key of new Set([...Object.keys(details),...Object.keys(current)])){
    if(/proof|moderation|verification|telegram|provider|^_/i.test(key)){
      delete details[key];
      if(Object.hasOwn(current,key))details[key]=current[key];
    }
  }
  return details;
}
