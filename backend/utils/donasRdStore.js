const V=require('./donasRdValidation');
const {calculate,convert}=require('./donasRdCost');
function createStore(pool){
  async function tx(run,readOnly=false){
    const client=await pool.connect();
    try{await client.query(readOnly?'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY':'BEGIN');const result=await run(client);await client.query('COMMIT');return result;}
    catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
  }
  async function bible(client,source){
    const {rows}=await client.query(`SELECT v.* FROM donas_knowledge_versions v JOIN donas_knowledge_documents d ON d.id=v.document_id
      WHERE v.document_id=$1 AND v.revision=$2 AND d.kind='product-bible' AND d.slug='donas-dosas'`,[source.document_id,source.bible_revision]);
    if(!rows[0]||!rows[0].sections.some(s=>s.key===source.section_key))throw V.invalid('Ревизия или раздел Product Bible не найдены',404);
    return rows[0];
  }
  async function head(client,id,lock=false){
    const row=(await client.query(`SELECT * FROM donas_rd_recipes WHERE id=$1 AND slug='donas-dosas'${lock?' FOR UPDATE':''}`,[id])).rows[0];
    if(!row)throw V.invalid('R&D рецептура не найдена',404);return row;
  }
  async function detail(client,id,revision){
    const h=await head(client,id);
    const row=(await client.query('SELECT * FROM donas_rd_recipe_versions WHERE recipe_id=$1 AND revision=$2',[id,revision??h.current_revision])).rows[0];
    if(!row)throw V.invalid('Версия рецептуры не найдена',404);
    const components=(await client.query(`SELECT c.*,i.name AS ingredient_name,i.unit AS ingredient_unit,i.is_active,i.is_archived,
      child.title AS child_title,child.output_unit AS child_output_unit,child.status AS child_status
      FROM donas_rd_recipe_components c LEFT JOIN donas_ingredients i ON i.id=c.ingredient_id
      LEFT JOIN donas_rd_recipe_versions child ON child.recipe_id=c.child_recipe_id AND child.revision=c.child_revision
      WHERE c.recipe_id=$1 AND c.revision=$2 ORDER BY c.line_no`,[id,row.revision])).rows;
    return {...row,product_key:h.product_key,current_revision:h.current_revision,components};
  }
  async function checkComponents(client,version,recipeId){
    for(const row of version.components){
      if(row.ingredient_id){
        const ingredient=(await client.query("SELECT id,unit,is_active,is_archived FROM donas_ingredients WHERE id=$1 AND slug='donas-dosas'",[row.ingredient_id])).rows[0];
        if(!ingredient)throw V.invalid(`Ингредиент «${row.label}» не найден`);
        if(version.status==='approved'&&(!ingredient.is_active||ingredient.is_archived))throw V.invalid('Нельзя утвердить рецептуру с архивным ингредиентом');
        if(version.status==='approved'&&!convert(row.qty,row.unit,ingredient.unit))throw V.invalid('Несовместимые единицы ингредиента');
      }
      if(row.child_recipe_id){
        if(String(row.child_recipe_id)===String(recipeId))throw V.invalid('Рецептура не может включать собственные версии');
        const child=await detail(client,row.child_recipe_id,row.child_revision);
        if(version.status==='approved'&&child.status!=='approved')throw V.invalid('Сначала утвердите вложенные рецептуры');
        if(version.status==='approved'&&!convert(row.qty,row.unit,child.output_unit))throw V.invalid('Несовместимые единицы полуфабриката');
      }
    }
  }
  async function append(client,h,version,actor){
    const source=await bible(client,version);
    if(version.menu_item_id&&!(await client.query('SELECT id FROM donas_menu_items WHERE id=$1',[version.menu_item_id])).rows.length)throw V.invalid('Блюдо меню для сопоставления не найдено',404);
    if(version.status==='approved'&&source.status!=='approved')throw V.invalid('Для утверждения рецептуры требуется утверждённая ревизия Product Bible');
    await checkComponents(client,version,h.id);
    const revision=h.current_revision+1;
    const values=[h.id,revision,version.document_id,version.bible_revision,version.section_key,version.title,version.status,version.output_qty,version.output_unit,version.output_confirmed,version.change_note,String(actor),version.menu_item_id];
    await client.query(`INSERT INTO donas_rd_recipe_versions
      (recipe_id,revision,document_id,bible_revision,section_key,title,status,output_qty,output_unit,output_confirmed,change_note,actor_id,menu_item_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,values);
    for(let i=0;i<version.components.length;i++){
      const c=version.components[i];
      await client.query(`INSERT INTO donas_rd_recipe_components(recipe_id,revision,line_no,ingredient_id,child_recipe_id,child_revision,label,qty,unit)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[h.id,revision,i+1,c.ingredient_id,c.child_recipe_id,c.child_revision,c.label,c.qty,c.unit]);
    }
    await client.query('UPDATE donas_rd_recipes SET current_revision=$1 WHERE id=$2',[revision,h.id]);
    return detail(client,h.id,revision);
  }
  return {
    async sources(){
      return (await pool.query(`SELECT v.document_id,v.revision,v.edition,v.title,v.status,v.sections,d.current_revision
        FROM donas_knowledge_versions v JOIN donas_knowledge_documents d ON d.id=v.document_id
        WHERE d.kind='product-bible' AND d.slug='donas-dosas' ORDER BY v.revision DESC LIMIT 100`)).rows;
    },
    async ingredients(){
      return (await pool.query(`SELECT id,name,unit,pack_size,pack_price,is_active,is_archived,updated_at
        FROM donas_ingredients WHERE slug='donas-dosas' ORDER BY name,id`)).rows;
    },
    async menuItems(){return (await pool.query('SELECT id,name,category,is_active,price,sell_price FROM donas_menu_items ORDER BY name,id')).rows;},
    async existingRecipe(id){return tx(async c=>{
      const item=(await c.query('SELECT id,name,category,is_active,price,sell_price FROM donas_menu_items WHERE id=$1',[id])).rows[0];
      if(!item)throw V.invalid('Блюдо меню не найдено',404);
      const components=(await c.query(`SELECT c.ingredient_id,c.qty,c.unit,i.name,i.unit AS ingredient_unit,i.pack_size,i.pack_price
        FROM donas_menu_item_components c LEFT JOIN donas_ingredients i ON i.id=c.ingredient_id AND i.slug='donas-dosas'
        WHERE c.menu_item_id=$1 ORDER BY c.id`,[id])).rows;
      const latest_cogs=(await c.query('SELECT id,total_cost,created_at FROM donas_cogs WHERE menu_item_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1',[id])).rows[0]||null;
      return {item,components,latest_cogs};
    },true);},
    async list(filter={}){
      const params=[filter.document_id??null,filter.bible_revision??null,filter.section_key??null,filter.before??null];
      return (await pool.query(`SELECT r.id,r.product_key,r.current_revision,v.revision,v.title,v.status,v.document_id,v.bible_revision,v.section_key,v.output_qty,v.output_unit,v.output_confirmed,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'archived',i.is_archived))
          FROM donas_rd_recipe_components c JOIN donas_ingredients i ON i.id=c.ingredient_id
          WHERE c.recipe_id=r.id AND c.revision=v.revision),'[]'::jsonb) AS ingredients
        FROM donas_rd_recipes r JOIN LATERAL (SELECT * FROM donas_rd_recipe_versions v
          WHERE v.recipe_id=r.id AND ($1::bigint IS NULL OR v.document_id=$1) AND ($2::integer IS NULL OR v.bible_revision=$2)
          AND ($3::text IS NULL OR v.section_key=$3) ORDER BY v.revision DESC LIMIT 1) v ON true
        WHERE r.slug='donas-dosas' AND ($4::bigint IS NULL OR r.id<$4) ORDER BY r.id DESC LIMIT 50`,params)).rows;
    },
    async get(id,revision){return tx(c=>detail(c,id,revision),true);},
    async history(id,before){await head(pool,id);return (await pool.query(`SELECT revision,title,status,document_id,bible_revision,section_key,change_note,actor_id,created_at
      FROM donas_rd_recipe_versions WHERE recipe_id=$1 AND ($2::integer IS NULL OR revision<$2) ORDER BY revision DESC LIMIT 50`,[id,before??null])).rows;},
    async create(body,actor){
      const version=V.version(body,true);
      return tx(async c=>{
        const result=await c.query("INSERT INTO donas_rd_recipes(slug,product_key) VALUES ('donas-dosas',$1) ON CONFLICT (slug,product_key) DO NOTHING RETURNING *",[version.product_key]);
        if(!result.rows[0])throw V.invalid('Ключ продукта уже занят; откройте существующую рецептуру',409);
        return append(c,result.rows[0],version,actor);
      });
    },
    async save(id,body,actor){
      const version=V.version(body);
      return tx(async c=>{
        const h=await head(c,id,true);
        if(h.current_revision!==version.expectedRevision)throw V.invalid('Рецептура изменена другим пользователем. Загрузите актуальную версию.',409);
        const old=await detail(c,id,h.current_revision);
        if(old.status==='approved'&&version.status!=='draft')throw V.invalid('Из утверждённой рецептуры сначала создайте Draft',409);
        return append(c,h,version,actor);
      });
    },
    async preview(id,revision,body){
      const portion=V.portion(body);
      return tx(async c=>{await detail(c,id,revision);return calculate(c,id,revision,portion);},true);
    },
    async saveCalculation(id,revision,body,actor){
      const portion=V.portion(body);
      if(typeof body.expected_fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(body.expected_fingerprint))throw V.invalid('Сначала выполните предварительный расчёт');
      // A consistent graph/price snapshot, also when price editing happens concurrently.
      const client=await pool.connect();
      try{
        await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');await detail(client,id,revision);
        const calculation=await calculate(client,id,revision,portion);
        if(!calculation.complete)throw V.invalid('Расчёт неполный: устраните замечания перед сохранением');
        if(calculation.fingerprint!==body.expected_fingerprint)throw V.invalid('Цены или исходные данные изменились. Повторите расчёт.',409);
        let saved=(await client.query(`INSERT INTO donas_rd_cogs_previews(recipe_id,revision,fingerprint,snapshot,actor_id)
          VALUES ($1,$2,$3,$4::jsonb,$5) ON CONFLICT (recipe_id,revision,fingerprint) DO NOTHING RETURNING *`,[id,revision,calculation.fingerprint,JSON.stringify(calculation),String(actor)])).rows[0];
        if(!saved)saved=(await client.query('SELECT * FROM donas_rd_cogs_previews WHERE recipe_id=$1 AND revision=$2 AND fingerprint=$3',[id,revision,calculation.fingerprint])).rows[0];
        await client.query('COMMIT');return saved;
      }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
    },
    async calculations(id,revision,before){
      await head(pool,id);
      return (await pool.query(`SELECT * FROM donas_rd_cogs_previews WHERE recipe_id=$1 AND revision=$2
        AND ($3::bigint IS NULL OR id<$3) ORDER BY id DESC LIMIT 30`,[id,revision,before??null])).rows;
    },
  };
}
module.exports={createStore};
