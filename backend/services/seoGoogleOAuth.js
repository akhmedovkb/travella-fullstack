const crypto=require('node:crypto');
const {SearchApiError}=require('./seoSearchApis');
const SCOPE='https://www.googleapis.com/auth/webmasters.readonly';
const CALLBACK='https://travella-fullstack-production.up.railway.app/api/admin/seo/oauth/google/callback';
function createGoogleOAuth(pool,{env=process.env,request=fetch}={}){
 let ready;
 const configured=()=>!!(env.GOOGLE_SEARCH_CONSOLE_CLIENT_ID&&env.GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET&&String(env.JWT_SECRET||'').length>=16);
 function key(){if(String(env.JWT_SECRET||'').length<16)throw new SearchApiError('invalid_configuration',400);return crypto.createHash('sha256').update('travella-seo-oauth-v1\0').update(env.JWT_SECRET).digest();}
 function encrypt(value){const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key(),iv);cipher.setAAD(Buffer.from('google-search-console'));const bytes=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return [iv,cipher.getAuthTag(),bytes].map(b=>b.toString('base64url')).join('.');}
 function decrypt(value){try{const [iv,tag,bytes]=value.split('.').map(v=>Buffer.from(v,'base64url')),cipher=crypto.createDecipheriv('aes-256-gcm',key(),iv);cipher.setAAD(Buffer.from('google-search-console'));cipher.setAuthTag(tag);return Buffer.concat([cipher.update(bytes),cipher.final()]).toString('utf8');}catch{throw new SearchApiError('authorization_required',400);}}
 async function ensure(){if(!ready)ready=pool.query(`CREATE TABLE IF NOT EXISTS seo_panel_oauth_states(
   state_hash TEXT PRIMARY KEY,actor_id BIGINT NOT NULL,language TEXT NOT NULL,verifier TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL);
   CREATE TABLE IF NOT EXISTS seo_panel_oauth_credentials(provider TEXT PRIMARY KEY,encrypted_refresh_token TEXT NOT NULL,
   scope TEXT NOT NULL,actor_id BIGINT NOT NULL,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());`).catch(e=>{ready=null;throw e;});return ready;}
 async function metadata(){if(!configured())return{configured:false,authorized:false};await ensure();const r=await pool.query("SELECT scope,updated_at FROM seo_panel_oauth_credentials WHERE provider='google'");return{configured:true,authorized:!!r.rows.length,scope:r.rows[0]?.scope||null,authorizedAt:r.rows[0]?.updated_at||null};}
 async function refreshToken(){if(!configured())return null;await ensure();const r=await pool.query("SELECT encrypted_refresh_token FROM seo_panel_oauth_credentials WHERE provider='google'");return r.rows[0]?decrypt(r.rows[0].encrypted_refresh_token):null;}
 async function start(actorId,language='ru'){
  if(!configured())throw new SearchApiError('missing_credentials',400);await ensure();
  const state=crypto.randomBytes(32).toString('base64url'),verifier=crypto.randomBytes(48).toString('base64url');
  await pool.query('DELETE FROM seo_panel_oauth_states WHERE expires_at<NOW()');
  await pool.query("INSERT INTO seo_panel_oauth_states(state_hash,actor_id,language,verifier,expires_at) VALUES($1,$2,$3,$4,NOW()+INTERVAL '10 minutes')",[crypto.createHash('sha256').update(state).digest('hex'),actorId,['ru','uz','en'].includes(language)?language:'ru',encrypt(verifier)]);
  const params=new URLSearchParams({client_id:env.GOOGLE_SEARCH_CONSOLE_CLIENT_ID,redirect_uri:CALLBACK,response_type:'code',scope:SCOPE,access_type:'offline',prompt:'consent',include_granted_scopes:'false',state,code_challenge:crypto.createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'});
  return{authorizationUrl:'https://accounts.google.com/o/oauth2/v2/auth?'+params};
 }
 async function complete({state,code,error}){
  if(typeof state!=='string'||!/^[\w-]{43}$/.test(state))throw new SearchApiError('oauth_state_invalid',400);
  await ensure();const r=await pool.query('DELETE FROM seo_panel_oauth_states WHERE state_hash=$1 AND expires_at>NOW() RETURNING *',[crypto.createHash('sha256').update(state).digest('hex')]);
  const attempt=r.rows[0];if(!attempt)throw new SearchApiError('oauth_state_invalid',400);
  if(error||typeof code!=='string'||!code||code.length>4096)throw new SearchApiError('authorization_required',400);
  let response,body;try{response=await request('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:env.GOOGLE_SEARCH_CONSOLE_CLIENT_ID,client_secret:env.GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET,code,redirect_uri:CALLBACK,code_verifier:decrypt(attempt.verifier)}).toString()});body=await response.json();}catch{throw new SearchApiError('provider_unavailable');}
  if(!response.ok||!body.refresh_token)throw new SearchApiError('authorization_required',400);
  const scopes=String(body.scope||'').trim().split(/\s+/);if(scopes.length!==1||scopes[0]!==SCOPE)throw new SearchApiError('oauth_scope_invalid',400);
  await pool.query(`INSERT INTO seo_panel_oauth_credentials(provider,encrypted_refresh_token,scope,actor_id)
   VALUES('google',$1,$2,$3) ON CONFLICT(provider) DO UPDATE SET encrypted_refresh_token=EXCLUDED.encrypted_refresh_token,scope=EXCLUDED.scope,actor_id=EXCLUDED.actor_id,updated_at=NOW()`,[encrypt(body.refresh_token),SCOPE,attempt.actor_id]);
  await pool.query("INSERT INTO seo_panel_events(actor_id,action,engine,meta) VALUES($1,'oauth_connected','google',$2::jsonb)",[attempt.actor_id,JSON.stringify({scope:SCOPE})]);
  return {language:attempt.language};
 }
 return{configured,metadata,refreshToken,start,complete};
}
module.exports={createGoogleOAuth,SCOPE,CALLBACK};
