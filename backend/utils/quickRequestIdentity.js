async function resolveRequestClientId(db, user) {
  const id=Number(user?.id),role=String(user?.role||'').toLowerCase();
  if(!Number.isSafeInteger(id)||id<=0)return null;
  if(role==='client'){
    const result=await db.query('SELECT id FROM clients WHERE id=$1',[id]);
    return result.rows[0]?.id||null;
  }
  if(role!=='provider')return null;
  const result=await db.query('SELECT id,name,email,phone,social FROM providers WHERE id=$1',[id]);
  const provider=result.rows[0];if(!provider)return null;
  const email=String(provider.email||'').trim().toLowerCase()||null;
  const phone=String(provider.phone||'').trim()||null;
  const find=()=>db.query(`SELECT id FROM clients WHERE ($1::text IS NOT NULL AND lower(email)=$1) OR ($2::text IS NOT NULL AND phone=$2) ORDER BY CASE WHEN lower(email)=$1 THEN 0 ELSE 1 END,id LIMIT 1`,[email,phone]);
  const existing=await find();if(existing.rowCount)return existing.rows[0].id;
  try{
    const created=await db.query('INSERT INTO clients(name,email,phone,telegram,password_hash) VALUES($1,$2,$3,$4,$5) RETURNING id',[provider.name||`Provider #${id}`,email,phone,provider.social||null,'__no_login__']);
    return created.rows[0].id;
  }catch(error){if(error.code==='23505'){const matched=await find();if(matched.rowCount)return matched.rows[0].id;}throw error;}
}
module.exports={resolveRequestClientId};
