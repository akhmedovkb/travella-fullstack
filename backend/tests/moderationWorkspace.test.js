const test = require("node:test");
const assert = require("node:assert/strict");
const ui=()=>import("../../frontend/src/utils/moderationWorkspace.js");
const {previousContent}=require("../utils/moderationWorkspace");
test("audience previews never substitute internal prices for missing retail prices",async()=>{
  const {previewPrice}=await ui();
  for(const category of ["refused_tour","refused_hotel","refused_flight"]){
    const form={category,price:100,net_price:100};
    assert.equal(previewPrice(form,{price:100},"tourist"),null);
    assert.equal(previewPrice(form,{grossPrice:125},"tourist"),125);
    assert.equal(previewPrice(form,{grossPrice:125},"colleague"),100);
    assert.equal(previewPrice({category},{grossPrice:125},"colleague"),null);
  }
});
test("publication checks distinguish accommodation from flights",async()=>{
  const {extraChecks}=await ui();
  const d={grossPrice:125,netPrice:100,surchargesStatus:"none"};
  assert.deepEqual(extraChecks({category:"refused_flight"},d),[]);
  assert.equal(extraChecks({category:"refused_tour"},d).length,3);
  assert.deepEqual(extraChecks({category:"refused_hotel"},{...d,roomCategory:"Deluxe",food:"BB",checkOutDate:"2027-01-01"}),[]);
  assert.equal(extraChecks({category:"refused_flight"},{...d,proofReviewStatus:"rejected",surchargesStatus:"known"}).length,2);
});
test("rollback excludes server identity, contacts, workflow and old proofs",async()=>{
  const {previousFields}=await ui();
  const before=previousContent({id:4,status:"published",provider_id:9,title:"Old",telegram_chat_id:42});
  assert.equal(before.title,"Old");
  for(const k of ["status","provider_id","telegram_chat_id","id"])assert.ok(!(k in before));
  assert.deepEqual(previousFields({food:"BB",proofImages:["old"],proofReviewer:3},{food:"AI",proofImages:["new"]}),{food:"BB",proofImages:["new"]});
});

test("Telegram preview isolates roles and ignores stale hotel data on flights",async()=>{
  const {previewPrice}=await ui();
  const source=require("node:fs").readFileSync(require.resolve("../../frontend/src/pages/AdminModeration.jsx"),"utf8");
  const render=require("node:vm").runInNewContext(source.slice(source.indexOf("function buildTelegramPreview"),source.indexOf("function TelegramPreviewModal"))+";buildTelegramPreview",{
    previewPrice,mc:x=>x,fmt:String,isRefusedHotelCategory:x=>x==="refused_hotel",
    pickFirst:(...xs)=>xs.find(Boolean),calcNights:()=>7,yesNoValue:Boolean,hasText:Boolean
  });
  for(const category of ["refused_tour","refused_hotel","refused_flight"]){
    const form={category},d={netPrice:1100,grossPrice:1450,hotel:"OldHotel",roomCategory:"Deluxe",ticketTitle:"Flight",food:"BB",nights:7};
    const tourist=render(1,form,d,[]).text,colleague=render(1,form,d,[],"colleague").text;
    assert.match(tourist,/1450/);assert.doesNotMatch(tourist,/1100/);
    assert.match(colleague,/1100/);assert.doesNotMatch(colleague,/1450/);
    if(category==="refused_flight")assert.doesNotMatch(tourist,/OldHotel|Deluxe|ноч\.|питание|проживание/);
  }
});
