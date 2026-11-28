// Exact rational arithmetic; rounded only when displaying a result (6 decimals).
const crypto=require('node:crypto');
function gcd(a,b){while(b){const next=a%b;a=b;b=next;}return a<0n?-a:a;}
class Fraction {
  constructor(n,d=1n){const g=gcd(n,d);this.n=n/g;this.d=d/g;}
  static from(value){const [i,f='']=String(value).split('.');return new Fraction(BigInt(i+f),10n**BigInt(f.length));}
  add(v){return new Fraction(this.n*v.d+v.n*this.d,this.d*v.d);}
  mul(v){return new Fraction(this.n*v.n,this.d*v.d);}
  div(v){if(!v.n)throw new Error('Division by zero');return new Fraction(this.n*v.d,this.d*v.n);}
  fixed(){const scaled=(this.n*1000000n+this.d/2n)/this.d;return `${scaled/1000000n}.${String(scaled%1000000n).padStart(6,'0')}`;}
}
const Z=()=>new Fraction(0n);
const unit={g:['mass',1],kg:['mass',1000],ml:['volume',1],l:['volume',1000],pcs:['count',1]};
function convert(qty,from,to){if(!unit[from]||!unit[to]||unit[from][0]!==unit[to][0])return null;return Fraction.from(qty).mul(Fraction.from(unit[from][1])).div(Fraction.from(unit[to][1]));}
async function calculate(client,recipeId,revision,portion){
  const blockers=[];const graph=[];const prices=new Map();const cache=new Map();let visited=0;
  const block=(path,code,message)=>blockers.push({path,code,message});
  async function visit(id,rev,path,stack=[]){
    const key=`${id}:${rev}`;
    if(stack.includes(key)){block(path,'cycle','Цикл вложенных рецептур');return null;}
    if(stack.length>=12||++visited>300){block(path,'limit','Слишком сложная вложенная рецептура');return null;}
    if(cache.has(key))return cache.get(key);
    const {rows}=await client.query('SELECT * FROM donas_rd_recipe_versions WHERE recipe_id=$1 AND revision=$2',[id,rev]);
    const recipe=rows[0];
    if(!recipe){block(path,'missing_recipe','Версия рецептуры не найдена');return null;}
    const components=(await client.query('SELECT * FROM donas_rd_recipe_components WHERE recipe_id=$1 AND revision=$2 ORDER BY line_no',[id,rev])).rows;
    graph.push({recipe_id:String(id),revision:rev,title:recipe.title,status:recipe.status,document_id:recipe.document_id,bible_revision:recipe.bible_revision,section_key:recipe.section_key,output_qty:recipe.output_qty,output_unit:recipe.output_unit,output_confirmed:recipe.output_confirmed,components});
    if(!recipe.output_confirmed||!recipe.output_qty)block(path,'unknown_yield','Укажите и подтвердите фактический выход партии');
    let batch=Z();
    for(const row of components){
      const rowPath=`${path} / ${row.label}`;
      if(!row.qty){block(rowPath,'unknown_quantity','Не указано количество');continue;}
      if(row.ingredient_id){
        const ingredient=(await client.query('SELECT id,slug,name,unit,pack_size,pack_price,is_active,is_archived,updated_at FROM donas_ingredients WHERE id=$1',[row.ingredient_id])).rows[0];
        if(!ingredient||ingredient.slug!=='donas-dosas'){block(rowPath,'missing_ingredient','Ингредиент не найден в Dona’s');continue;}
        prices.set(String(ingredient.id),ingredient);
        if(!ingredient.is_active||ingredient.is_archived){block(rowPath,'inactive_ingredient','Ингредиент неактивен или архивирован');continue;}
        if(!(Number(ingredient.pack_size)>0)||!(Number(ingredient.pack_price)>0)){block(rowPath,'missing_price','Требуются положительные цена и размер упаковки');continue;}
        const amount=convert(row.qty,row.unit,ingredient.unit);
        if(!amount){block(rowPath,'unit_mismatch','Нельзя перевести единицы без подтверждённого коэффициента');continue;}
        batch=batch.add(amount.mul(Fraction.from(ingredient.pack_price)).div(Fraction.from(ingredient.pack_size)));
      }else if(row.child_recipe_id){
        const child=await visit(row.child_recipe_id,row.child_revision,rowPath,[...stack,key]);
        if(!child)continue;
        const amount=convert(row.qty,row.unit,child.output_unit);
        if(!amount){block(rowPath,'unit_mismatch','Единица полуфабриката не совпадает с единицей его выхода');continue;}
        batch=batch.add(amount.mul(child.unit_cost));
      }else block(rowPath,'unresolved','Сопоставьте компонент с Ingredients или версией полуфабриката');
    }
    if(!recipe.output_confirmed||!recipe.output_qty)return null;
    const result={...recipe,batch_cost:batch,unit_cost:batch.div(Fraction.from(recipe.output_qty))};cache.set(key,result);return result;
  }
  const root=await visit(recipeId,revision,'Рецептура');
  let amount=null;
  if(root){amount=convert(portion.portion_qty,portion.portion_unit,root.output_unit);if(!amount)block('Порция','unit_mismatch','Единица порции несовместима с выходом');}
  const complete=blockers.length===0&&!!root&&!!amount;
  const portionCost=complete?root.unit_cost.mul(amount):null;
  const result={formula_version:1,currency:'UZS',preliminary:true,recipe_id:String(recipeId),revision:Number(revision),...portion,complete,blockers,recipes:graph,ingredient_prices:[...prices.values()].sort((a,b)=>Number(a.id)-Number(b.id)),batch_cost:complete?root.batch_cost.fixed():null,cost_per_output_unit:complete?root.unit_cost.fixed():null,portion_cost:portionCost?.fixed()??null,cost_percent:complete&&Number(portion.selling_price)>0?portionCost.div(Fraction.from(portion.selling_price)).mul(Fraction.from(100)).fixed():null};
  return {...result,fingerprint:crypto.createHash('sha256').update(JSON.stringify(result)).digest('hex')};
}
module.exports={Fraction,convert,calculate};
