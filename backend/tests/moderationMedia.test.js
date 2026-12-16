const test=require("node:test");
const assert=require("node:assert/strict");
const {compactQueue,findImage}=require("../utils/moderationMedia");
test("queue compaction preserves source and resolves only an exact image in the selected service",()=>{
 const proof="data:image/jpeg;base64,"+"A".repeat(3000000);
 const row={id:42,images:["https://example.org/a.jpg"],details:{proofImages:[proof],images:JSON.stringify([proof])}};
 const data=compactQueue({items:[row],counts:{pending:1}});
 assert.ok(JSON.stringify(data).length<500);
 const ref=data.items[0].details.proofImages[0];
 assert.match(ref,/^queue-image:42:[0-9a-f]{64}$/);
 assert.equal(JSON.parse(data.items[0].details.images)[0],ref);
 assert.equal(findImage(row,ref.split(":")[2]),proof);
 assert.equal(findImage({id:43,images:[]},ref.split(":")[2]),null);
 assert.equal(row.details.proofImages[0],proof);
 assert.deepEqual(data.items[0].images,row.images);
});