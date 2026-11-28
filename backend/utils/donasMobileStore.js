const crypto=require('node:crypto'),V=require('./donasMobileValidation');
const draftProducts=require('../data/donasMobileDrafts.json');
const STATES=['new','accepted','preparing','ready','completed','cancelled'];
const NEXT={new:['accepted','cancelled'],accepted:['preparing','cancelled'],preparing:['ready','cancelled'],ready:['completed','cancelled'],completed:[],cancelled:[]};
function createStore(pool,{now=()=>new Date()}={}){
  async function tx(run,readOnly=false){const c=await pool.connect();try{await c.query(readOnly?'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY':'BEGIN');const r=await run(c);await c.query('COMMIT');return r;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
  async function setting(c,lock=false){const s=(await c.query(`SELECT * FROM donas_mobile_settings WHERE id=1${lock?' FOR SHARE':''}`)).rows[0];if(!s)throw V.invalid('Точка ещё не настроена',503,'setup_required');return s;}
  async function product(c,id,lock=false){const p=(await c.query(`SELECT * FROM donas_mobile_products WHERE id=$1${lock?' FOR SHARE':''}`,[id])).rows[0];if(!p)throw V.invalid('Блюдо не найдено',404,'not_found');return p;}
  async function guest(c,token){
    if(typeof token!=='string'||!/^[a-zA-Z0-9_-]{43}$/.test(token))throw V.invalid('Нужна сессия покупателя',401,'guest_required');
    const g=(await c.query('SELECT id FROM donas_mobile_guests WHERE token_hash=$1 AND expires_at>$2',[V.digest(token),now()])).rows[0];if(!g)throw V.invalid('Сессия покупателя истекла',401,'guest_expired');return g;
  }
  function cleanOrder(row,kind){
    return{id:row.id,number:row.order_number,status:row.status,revision:row.revision,total:row.total,customer_name:row.customer_name,
      ...(kind!=='kitchen'?{customer_phone:row.customer_phone}:{}),kitchen_note:row.kitchen_note,pickup_address:row.pickup_address,pickup_phone:row.pickup_phone,
      estimated_pickup_at:row.estimated_pickup_at,public_reason:row.public_reason,created_at:row.created_at,updated_at:row.updated_at};
  }
  async function orderDetail(c,row,kind='customer'){
    const items=(await c.query('SELECT title,selected_options,quantity,unit_price,line_total FROM donas_mobile_order_items WHERE order_id=$1 ORDER BY line_no',[row.id])).rows;
    const events=(await c.query('SELECT from_status,to_status,public_reason,created_at FROM donas_mobile_order_events WHERE order_id=$1 ORDER BY id',[row.id])).rows;
    return{...cleanOrder(row,kind),items,events};
  }
  async function event(c,row,from,to,kind,actor,reason=''){await c.query('INSERT INTO donas_mobile_order_events(order_id,from_status,to_status,actor_kind,actor_id,public_reason) VALUES($1,$2,$3,$4,$5,$6)',[row.id,from,to,kind,String(actor),reason]);}
  return{
    async staffAccess(providerId){
      // is_moderator is absent in the verified production schema; optional flags are read from JSON.
      const p=(await pool.query("SELECT id,name,is_admin,COALESCE((to_jsonb(p)->>'is_moderator')::boolean,false) AS is_moderator,to_jsonb(p)->>'account_status' AS account_status FROM providers p WHERE id=$1",[providerId])).rows[0];if(!p||['blocked','suspended','deleted','disabled'].includes(p.account_status))throw V.invalid('Доступ только для команды DONA’S TIKKA',403,'staff_only');
      const assigned=(await pool.query('SELECT role FROM donas_mobile_staff WHERE provider_id=$1 AND enabled=true',[p.id])).rows[0];
      const role=p.is_admin||p.is_moderator?'owner':assigned?.role;
      if(!role)throw V.invalid('Вам пока не назначен доступ к DONA’S TIKKA',403,'staff_only');
      return{id:String(p.id),name:p.name,role};
    },
    async limit(key,max,seconds=60){
      const timestamp=now();const bucket=`${key}:${Math.floor(timestamp.getTime()/(seconds*1000))}`;
      const row=(await pool.query(`INSERT INTO donas_mobile_rate_limits(bucket,hits,expires_at) VALUES($1,1,$2)
        ON CONFLICT(bucket) DO UPDATE SET hits=donas_mobile_rate_limits.hits+1 RETURNING hits`,[bucket,new Date(timestamp.getTime()+seconds*2000)])).rows[0];
      // Bounded cleanup touches only this module's short-lived counters.
      await pool.query('DELETE FROM donas_mobile_rate_limits WHERE expires_at<$1',[timestamp]);
      if(row.hits>max)throw V.invalid('Слишком много запросов. Попробуйте чуть позже.',429,'rate_limited');
    },
    async catalog(){return tx(async c=>{const s=await setting(c);const rows=(await c.query('SELECT * FROM donas_mobile_products WHERE is_published=true ORDER BY sort_order,id')).rows;
      return{business:{city:s.city,pickup_address:s.pickup_address,pickup_phone:s.pickup_phone,hours:s.hours,public_note:s.public_note,accepting_orders:s.accepting_orders,can_order:V.openNow(s,now()),timezone:'Asia/Tashkent'},products:rows.map(V.publicProduct),server_time:now().toISOString()};},true);},
    async getSettings(){return setting(pool);},
    async updateSettings(body){const values=V.settings(body);const revision=V.integer(body.expected_revision,'Версия',1,2147483647);return tx(async c=>{
      const current=(await c.query('SELECT * FROM donas_mobile_settings WHERE id=1 FOR UPDATE')).rows[0];if(current.revision!==revision)throw V.invalid('Настройки уже изменились. Обновите страницу.',409,'stale_revision');
      return(await c.query(`UPDATE donas_mobile_settings SET accepting_orders=$1,city=$2,pickup_address=$3,pickup_phone=$4,hours=$5::jsonb,prep_minutes=$6,public_note=$7,revision=revision+1,updated_at=now() WHERE id=1 RETURNING *`,[values.accepting_orders,values.city,values.pickup_address,values.pickup_phone,JSON.stringify(values.hours),values.prep_minutes,values.public_note])).rows[0];
    });},
    async products(){return(await pool.query('SELECT * FROM donas_mobile_products ORDER BY sort_order,id')).rows;},
    async createProduct(body){const p=V.product(body);return(await pool.query(`INSERT INTO donas_mobile_products(product_key,title,description,category,portion,image_url,allergens,base_price,options,is_published,is_available,sort_order,internal_note)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13) RETURNING *`,['item-'+crypto.randomUUID(),p.title,p.description,p.category,p.portion,p.image_url,p.allergens,p.base_price,JSON.stringify(p.options),p.is_published,p.is_available,p.sort_order,p.internal_note])).rows[0];},
    async updateProduct(id,body){const p=V.product(body);const expected=V.integer(body.expected_revision,'Версия блюда',1,2147483647);return tx(async c=>{
      const current=(await c.query('SELECT * FROM donas_mobile_products WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!current)throw V.invalid('Блюдо не найдено',404,'not_found');if(current.revision!==expected)throw V.invalid('Блюдо уже изменилось. Откройте актуальную версию.',409,'stale_revision');
      return(await c.query(`UPDATE donas_mobile_products SET title=$2,description=$3,category=$4,portion=$5,image_url=$6,allergens=$7,base_price=$8,options=$9::jsonb,is_published=$10,is_available=$11,sort_order=$12,internal_note=$13,revision=revision+1,updated_at=now() WHERE id=$1 RETURNING *`,[id,p.title,p.description,p.category,p.portion,p.image_url,p.allergens,p.base_price,JSON.stringify(p.options),p.is_published,p.is_available,p.sort_order,p.internal_note])).rows[0];
    });},
    async seedDrafts(){return tx(async c=>{
      for(let i=0;i<draftProducts.length;i++){const p=draftProducts[i];
        const options=p.key==='tikka-mix'||p.key==='tikka-family'?[]:[{key:'flavor',title:'Вкус Tikka',required:true,multiple:false,choices:[['original','Original'],['malai','Malai'],['green','Green'],['fire','Fire']].map(([key,label])=>({key,label,price_delta:0,is_available:true}))},{key:'sauce',title:'Фирменный соус',required:true,multiple:false,choices:[['mint','Mint Chutney'],['garlic','Creamy Garlic'],['signature','Tikka Signature'],['fire','Fire Sauce']].map(([key,label])=>({key,label,price_delta:0,is_available:true}))}];
        await c.query(`INSERT INTO donas_mobile_products(product_key,title,description,category,portion,base_price,options,sort_order,internal_note)
          VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9) ON CONFLICT(product_key) DO NOTHING`,[p.key,p.title,p.description,p.category,p.portion,p.price,JSON.stringify(options),i,'Черновик из Product Bible. Цены, граммовки, варианты и состав требуют проверки перед публикацией.']);
      }return(await c.query('SELECT * FROM donas_mobile_products ORDER BY sort_order,id')).rows;
    });},
    async createGuest(){const token=crypto.randomBytes(32).toString('base64url');const expires=new Date(now().getTime()+90*86400000);await pool.query('INSERT INTO donas_mobile_guests(token_hash,expires_at) VALUES($1,$2)',[V.digest(token),expires]);return{token,expires_at:expires.toISOString()};},
    async createOrder(token,body){const input=V.order(body);const requestHash=V.digest(input);return tx(async c=>{
      const g=await guest(c,token);
      // Serialize this customer's retries, including retries following a lost response.
      await c.query('SELECT id FROM donas_mobile_guests WHERE id=$1 FOR UPDATE',[g.id]);
      const old=(await c.query('SELECT * FROM donas_mobile_orders WHERE guest_id=$1 AND request_id=$2',[g.id,input.request_id])).rows[0];
      if(old){if(old.request_hash!==requestHash)throw V.invalid('Этот запрос уже создал другой заказ. Откройте историю.',409,'request_reused');return orderDetail(c,old);}
      const s=await setting(c,true);if(!V.openNow(s,now()))throw V.invalid('Приём заказов сейчас закрыт. Мы сообщим об открытии в меню.',409,'ordering_closed');
      const ids=[...new Set(input.items.map(i=>i.product_id))].sort((a,b)=>BigInt(a)<BigInt(b)?-1:1);const products=new Map();
      // Lock in deterministic order so a price/availability change cannot race checkout.
      for(const id of ids)products.set(id,await product(c,id,true));
      const items=input.items.map(i=>V.priceItem(products.get(i.product_id),i));const total=items.reduce((sum,i)=>sum+i.line_total,0);
      if(total>10000000)throw V.invalid('Сумма заказа превышает лимит. Разделите заказ или свяжитесь с точкой.');
      const row=(await c.query(`INSERT INTO donas_mobile_orders(id,guest_id,request_id,request_hash,customer_name,customer_phone,kitchen_note,total,pickup_address,pickup_phone,prep_minutes)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,[crypto.randomUUID(),g.id,input.request_id,requestHash,input.customer_name,input.customer_phone,input.kitchen_note,total,s.pickup_address,s.pickup_phone,s.prep_minutes])).rows[0];
      for(let index=0;index<items.length;index++){const i=items[index];await c.query(`INSERT INTO donas_mobile_order_items(order_id,line_no,product_id,product_revision,title,selected_options,quantity,unit_price,line_total)
        VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9)`,[row.id,index+1,i.product_id,i.product_revision,i.title,JSON.stringify(i.selected_options),i.quantity,i.unit_price,i.line_total]);}
      await event(c,row,null,'new','customer',g.id);return orderDetail(c,row);
    });},
    async customerOrders(token,before){return tx(async c=>{const g=await guest(c,token);const rows=(await c.query(`SELECT * FROM donas_mobile_orders WHERE guest_id=$1 AND ($2::bigint IS NULL OR order_number<$2) ORDER BY order_number DESC LIMIT 30`,[g.id,before??null])).rows;return Promise.all(rows.map(r=>orderDetail(c,r)));},true);},
    async customerOrder(token,id,byRequest=false){return tx(async c=>{const g=await guest(c,token);const row=(await c.query(`SELECT * FROM donas_mobile_orders WHERE guest_id=$1 AND ${byRequest?'request_id':'id'}=$2`,[g.id,id])).rows[0];if(!row)throw V.invalid('Заказ не найден на этом устройстве',404,'not_found');return orderDetail(c,row);},true);},
    async customerCancel(token,id,expected){return tx(async c=>{const g=await guest(c,token);const row=(await c.query('SELECT * FROM donas_mobile_orders WHERE id=$1 AND guest_id=$2 FOR UPDATE',[id,g.id])).rows[0];if(!row)throw V.invalid('Заказ не найден',404,'not_found');if(row.revision!==expected||row.status!=='new')throw V.invalid('Заказ уже принят командой. Свяжитесь с точкой.',409,'stale_revision');
      const next=(await c.query("UPDATE donas_mobile_orders SET status='cancelled',revision=revision+1,public_reason='Отменён покупателем',updated_at=now() WHERE id=$1 RETURNING *",[id])).rows[0];await event(c,row,'new','cancelled','customer',g.id,'Отменён покупателем');return orderDetail(c,next);
    });},
    async staffOrders(role,filter='active',before){if(!['active','all',...STATES].includes(filter))throw V.invalid('Неизвестный статус');return tx(async c=>{const rows=(await c.query(`SELECT * FROM donas_mobile_orders WHERE ($1='all' OR ($1='active' AND status NOT IN('completed','cancelled')) OR status=$1) AND ($2::bigint IS NULL OR order_number<$2) ORDER BY order_number DESC LIMIT 50`,[filter,before??null])).rows;
      const counts=(await c.query('SELECT status,count(*)::integer AS count FROM donas_mobile_orders GROUP BY status')).rows;return{items:await Promise.all(rows.map(r=>orderDetail(c,r,role))),counts};},true);},
    async changeStatus(staff,id,body){const expected=V.integer(body.expected_revision,'Версия заказа',1,2147483647);const to=body.status;if(!STATES.includes(to))throw V.invalid('Неизвестный статус');const reason=V.text(body.public_reason??'','Причина отмены',500,true);if(to==='cancelled'&&!reason)throw V.invalid('Укажите причину отмены для покупателя');if(staff.role==='kitchen'&&!['preparing','ready'].includes(to))throw V.invalid('Для этого действия нужен менеджер',403,'forbidden');
      return tx(async c=>{const row=(await c.query('SELECT * FROM donas_mobile_orders WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!row)throw V.invalid('Заказ не найден',404,'not_found');if(row.revision!==expected||!NEXT[row.status].includes(to))throw V.invalid('Статус заказа уже изменился. Обновите очередь.',409,'stale_revision');
        const eta=to==='accepted'?new Date(now().getTime()+V.integer(body.eta_minutes??row.prep_minutes,'Ожидание',5,180)*60000):row.estimated_pickup_at;
        const next=(await c.query('UPDATE donas_mobile_orders SET status=$2,revision=revision+1,estimated_pickup_at=$3,public_reason=$4,updated_at=now() WHERE id=$1 RETURNING *',[id,to,eta,to==='cancelled'?reason:row.public_reason])).rows[0];await event(c,row,row.status,to,staff.role,staff.id,to==='cancelled'?reason:'');return orderDetail(c,next,staff.role);
      });
    },
    async staffList(){return(await pool.query('SELECT s.provider_id,s.role,s.enabled,p.name,p.email FROM donas_mobile_staff s JOIN providers p ON p.id=s.provider_id ORDER BY p.name')).rows;},
    async findStaff(email){const value=V.text(email,'Email сотрудника',254).toLowerCase();if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value))throw V.invalid('Введите email сотрудника');const rows=(await pool.query('SELECT id,name,email FROM providers WHERE lower(email)=$1 LIMIT 2',[value])).rows;if(rows.length!==1)throw V.invalid('Не найден единственный аккаунт с таким email. Проверьте адрес.',404,'not_found');return rows[0];},
    async assignStaff(actor,body){const providerId=V.id(body.provider_id);if(!['manager','kitchen'].includes(body.role)||typeof body.enabled!=='boolean')throw V.invalid('Выберите роль и доступ');return tx(async c=>{
      const target=(await c.query('SELECT id FROM providers WHERE id=$1',[providerId])).rows[0];if(!target)throw V.invalid('Аккаунт команды не найден. Сначала зарегистрируйте его в системе.',404,'not_found');
      const old=(await c.query('SELECT role FROM donas_mobile_staff WHERE provider_id=$1 FOR UPDATE',[providerId])).rows[0];
      const row=(await c.query(`INSERT INTO donas_mobile_staff(provider_id,role,enabled,assigned_by) VALUES($1,$2,$3,$4)
      ON CONFLICT(provider_id) DO UPDATE SET role=EXCLUDED.role,enabled=EXCLUDED.enabled,assigned_by=EXCLUDED.assigned_by,updated_at=now() RETURNING provider_id,role,enabled`,[providerId,body.role,body.enabled,String(actor)])).rows[0];
      await c.query('INSERT INTO donas_mobile_staff_events(provider_id,previous_role,assigned_role,enabled,actor_id) VALUES($1,$2,$3,$4,$5)',[providerId,old?.role??null,body.role,body.enabled,String(actor)]);return row;
    });},
  };
}
module.exports={createStore,STATES};
