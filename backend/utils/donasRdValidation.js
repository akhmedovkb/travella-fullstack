const { invalid } = require('./donasKnowledgeValidation');
const UNITS=['g','kg','ml','l','pcs'];
function id(value,name='ID') {
  if(!/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value))) throw invalid(`Некорректный ${name}`);
  return String(value);
}
function decimal(value,name,optional=false,zero=false) {
  if(optional && (value==='' || value==null))return null;
  const s=String(value);
  if(!/^\d{1,9}(\.\d{1,6})?$/.test(s) || (!zero && Number(s)<=0))throw invalid(`Укажите ${name}: ${zero?'неотрицательное':'положительное'} число, до 6 знаков после точки`);
  return s;
}
function text(value,name,max) {
  if(typeof value!=='string'||!value.trim()||value.length>max)throw invalid(`Некорректное поле: ${name}`);
  return value.trim();
}
function source(body) {
  const revision=Number(id(body.bible_revision,'ревизия Bible'));if(revision>2147483647)throw invalid('Некорректная ревизия Bible');
  return {document_id:id(body.document_id,'документ'),bible_revision:revision,section_key:text(body.section_key,'раздел Bible',80)};
}
function version(body,creating=false) {
  if(!body || typeof body!=='object')throw invalid('Требуется рецептура');
  const status=body.status;
  if(!['draft','rd','approved'].includes(status))throw invalid('Некорректный статус рецептуры');
  if(!UNITS.includes(body.output_unit)||['kg','l'].includes(body.output_unit))throw invalid('Выход задаётся в g, ml или pcs');
  if(typeof body.output_confirmed!=='boolean')throw invalid('Подтвердите состояние выхода');
  if(!Array.isArray(body.components)||!body.components.length||body.components.length>80)throw invalid('Требуется от 1 до 80 компонентов');
  const components=body.components.map((row,index)=>{
    if(!row||!UNITS.includes(row.unit))throw invalid(`Некорректная единица в строке ${index+1}`);
    const ingredient_id=row.ingredient_id==null||row.ingredient_id===''?null:id(row.ingredient_id,'ингредиент');
    const child_recipe_id=row.child_recipe_id==null||row.child_recipe_id===''?null:id(row.child_recipe_id,'полуфабрикат');
    const child_revision=row.child_revision==null||row.child_revision===''?null:Number(id(row.child_revision,'версия полуфабриката'));
    if(child_revision>2147483647)throw invalid('Некорректная ревизия полуфабриката');
    if(ingredient_id&&child_recipe_id || !!child_recipe_id!==!!child_revision)throw invalid('Выберите ингредиент или точную версию полуфабриката');
    return {ingredient_id,child_recipe_id,child_revision,label:text(row.label,'название компонента',200),qty:decimal(row.qty,'количество',true),unit:row.unit};
  });
  const result={...source(body),title:text(body.title,'название',200),status,output_qty:decimal(body.output_qty,'выход партии',true),output_unit:body.output_unit,output_confirmed:body.output_confirmed,change_note:text(body.change_note,'описание изменений',1000),components};
  result.menu_item_id=body.menu_item_id==null||body.menu_item_id===''?null:id(body.menu_item_id,'блюдо меню');
  if(result.output_confirmed&&!result.output_qty)throw invalid('Подтверждённый выход должен быть указан');
  if(status==='approved'&&(!result.output_confirmed||components.some(c=>!c.qty||!c.ingredient_id&&!c.child_recipe_id)))throw invalid('Для утверждения заполните все компоненты и подтвердите выход');
  if(creating){result.product_key=text(body.product_key,'ключ продукта',80);if(!/^[a-z0-9][a-z0-9-]{0,79}$/.test(result.product_key))throw invalid('Ключ продукта: латиница, цифры и дефис');}
  else {result.expectedRevision=Number(id(body.expectedRevision,'текущая ревизия'));if(result.expectedRevision>2147483647)throw invalid('Некорректная текущая ревизия');}
  return result;
}
function portion(body) {
  if(!body||!UNITS.includes(body.portion_unit))throw invalid('Укажите единицу порции');
  return {portion_qty:decimal(body.portion_qty,'размер порции'),portion_unit:body.portion_unit,selling_price:decimal(body.selling_price,'тестовую цену',true,true)};
}
module.exports={id,version,portion,invalid};
