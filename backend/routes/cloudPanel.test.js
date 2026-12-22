const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const crypto = require("node:crypto");
const { createRouter, probe, seal, unseal } = require("./cloudPanel");

test("ciphertext bound to provider",()=>{
  const key=crypto.randomBytes(32);
  const blob=seal(key,"railway","secret");
  assert.equal(unseal(key,"railway",blob),"secret");
  assert.throws(()=>unseal(key,"vercel",blob));
});

test("Railway uses project token and read query",async()=>{
  const d=await probe("railway",{}, "sample",async(url,options)=>{
    assert.equal(options.headers["Project-Access-Token"],"sample");
    assert.doesNotMatch(options.body,/mutation/);
    return Response.json({data:{deployments:{edges:[{node:{id:"demo",status:"FAILED",createdAt:123}}]}}});
  });
  assert.equal(d.status,"FAILED");
});

test("owner only, no secret exposure, failed rotation, stale removal and disconnect",async t=>{
  let row, role="client", id=5;
  const env={JWT_SECRET:"fixture",CLOUD_OWNER_ID:"5",CLOUD_CONNECTION_KEY:crypto.randomBytes(32).toString("base64")};
  const db={async query(sql,args){
    if(sql.startsWith("SELECT 1")) return {rows:[{}]};
    if(sql.startsWith("CREATE")) return {};
    if(sql.startsWith("SELECT *")) return {rows:row?[row]:[]};
    if(sql.startsWith("DELETE")){row=null; return {rowCount:1};}
    if(args){
      const [provider,target,sealed,snapshot,revision]=args;
      row={provider,target,sealed,snapshot,revision};
    }
    assert.doesNotMatch(sql.split("RETURNING ").pop(),/sealed/);
    return {rows:row?[{...row,sealed:undefined}]:[]};
  }};
  const app=express();
  app.use(express.json(),createRouter(db,(req,res,next)=>{req.user={role,id,is_admin:true};next()},env,async(url,opts)=>{
    assert.match(url,/target=production/);
    if(opts.headers.Authorization!=="Bearer sampletoken")return new Response(null,{status:401});
    return Response.json({deployments:[{uid:"dpl_sample",state:"READY",created:1}]});
  }));
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>server.close());
  await new Promise(r=>server.once("listening",r));
  const call=(path="",body)=>fetch("http://127.0.0.1:"+server.address().port+"/"+path,{
    headers:{authorization:"Bearer admin","content-type":"application/json"},
    method:body?"POST":"GET",body:JSON.stringify(body)
  });
  assert.equal((await call()).status,403);
  role="provider";id=6;
  assert.equal((await call()).status,403);
  id=5;
  const body={projectId:"prj_test",token:"sampletoken"};
  const saved=await (await call("vercel/save",body)).json();
  assert.equal(saved.snapshot.status,"READY");
  assert.doesNotMatch(JSON.stringify(saved)+JSON.stringify(row),/sampletoken/);
  assert.doesNotMatch(await (await call()).text(),/sealed|sampletoken/);
  const revision=saved.revision;
  assert.equal((await call("vercel/save",{...body,revision,token:"wrongtoken"})).status,400);
  assert.equal((await call("vercel/check",{revision})).status,200);
  assert.equal((await call("vercel/disconnect",{revision})).status,409);
  assert.equal((await call("vercel/disconnect",{revision:row.revision})).status,200);
  assert.equal(row,null);
});
