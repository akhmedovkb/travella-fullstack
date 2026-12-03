const test=require('node:test'),assert=require('node:assert/strict');
test('client JWT remains a client when a provider has the same numeric ID',async()=>{
 const dbPath=require.resolve('../db'),jwtPath=require.resolve('jsonwebtoken'),saved=new Map([[dbPath,require.cache[dbPath]],[jwtPath,require.cache[jwtPath]]]);
 const calls=[];require.cache[dbPath]={id:dbPath,filename:dbPath,loaded:true,exports:{query:async(sql)=>{calls.push(sql);return sql.includes('to_jsonb')?{rows:[{p:{id:1,is_admin:true}}],rowCount:1}:sql.includes('SELECT 1')?{rows:[{}],rowCount:1}:{rows:[{id:1,email:'customer@example.com',name:'Customer'}],rowCount:1};}}};
 require.cache[jwtPath]={id:jwtPath,filename:jwtPath,loaded:true,exports:{verify:()=>({id:1,role:'client'})}};
 const file=require.resolve('../middleware/authenticateToken');delete require.cache[file];
 try{const req={headers:{authorization:'Bearer test'}};let passed=false;await require(file)(req,{status(){throw Error('Unexpected auth failure');}},()=>{passed=true;});assert.ok(passed);assert.equal(req.user.role,'client');assert.equal(req.user.is_admin,false);assert.equal(calls.some(s=>s.includes('to_jsonb')),false,'Do not infer provider identity for explicit client token');}
 finally{delete require.cache[file];for(const[p,v]of saved){if(v)require.cache[p]=v;else delete require.cache[p];}}
});
