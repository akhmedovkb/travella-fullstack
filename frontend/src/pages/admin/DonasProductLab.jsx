import {donasLabel} from '../../utils/donasLabels';
import {useDonasBase,useDonasShellLeaveGuard} from '../../utils/donasNavigation';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiGet, apiPost } from '../../api';
import './DonasKnowledge.css';
import './DonasProductLab.css';

const API='/api/admin/donas/rd';
const STATUS={draft:"Черновик",rd:"Разработка",approved:"Утверждено"};
const UNITS=['g','kg','ml','l','pcs'];
const cleanRow=()=>({ingredient_id:null,child_recipe_id:null,child_revision:null,source_type:'unresolved',label:'Новый компонент',qty:'',unit:'g'});
const clone=value=>JSON.parse(JSON.stringify(value));
const money=value=>Number(value).toLocaleString('ru-RU',{maximumFractionDigits:6});
function Calculation({data}){
  if(!data)return null;
  if(!data.complete)return <div role="alert" className="dk-error"><strong>Расчёт неполный</strong><ul>{data.blockers.map((b,i)=><li key={i}>{b.path}: {b.message}</li>)}</ul></div>;
  return <div className="rd-calculation">
    <p><strong>Предварительная себестоимость · сум</strong></p>
    <div className="rd-totals"><p>Партия: <strong>{money(data.batch_cost)} сум</strong></p><p>Порция {data.portion_qty} {donasLabel(data.portion_unit)}: <strong>{money(data.portion_cost)} сум</strong></p>{data.cost_percent!==null?<p>Доля в тестовой цене: <strong>{money(data.cost_percent)}%</strong></p>:null}</div>
    <p>Стоимость за единицу выхода: {money(data.cost_per_output_unit)} сум. Версия формулы: {data.formula_version}.</p>
    <details><summary>Зафиксированные цены ингредиентов</summary><div className="dk-table"><table role="table" data-mobile-cards="true"><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Ингредиент</th><th role="columnheader" scope="col">Размер упаковки</th><th role="columnheader" scope="col">Цена, сум</th></tr></thead><tbody role="rowgroup">{data.ingredient_prices.map(i=><tr role="row" key={i.id}><td role="cell" data-label="Ингредиент">{i.name}</td><td role="cell" data-label="Размер упаковки">{i.pack_size} {donasLabel(i.unit)}</td><td role="cell" data-label="Цена, сум">{money(i.pack_price)}</td></tr>)}</tbody></table></div></details>
    <details><summary>Рецептуры и подтверждённый выход</summary><ul>{data.recipes.map(r=><li key={`${r.recipe_id}:${r.revision}`}>{r.title} · ревизия {r.revision} · {r.output_qty} {donasLabel(r.output_unit)} · Библия {r.bible_revision}</li>)}</ul></details>
  </div>;
}

export default function DonasProductLab(){
  const base=useDonasBase();
  const [query,setQuery]=useSearchParams();
  const [sources,setSources]=useState([]),[ingredients,setIngredients]=useState([]),[recipes,setRecipes]=useState([]);
  const [menuItems,setMenuItems]=useState([]),[existing,setExisting]=useState(null),[existingError,setExistingError]=useState('');
  const [nextRecipe,setNextRecipe]=useState(null),[history,setHistory]=useState([]),[nextHistory,setNextHistory]=useState(null);
  const [current,setCurrent]=useState(null),[form,setForm]=useState(null),[editing,setEditing]=useState(false),[dirty,setDirty]=useState(false);
  useDonasShellLeaveGuard(dirty);
  const [busy,setBusy]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [params,setParams]=useState({portion_qty:'1',portion_unit:'g',selling_price:''});
  const [preview,setPreview]=useState(null),[calculations,setCalculations]=useState([]),[nextCalculation,setNextCalculation]=useState(null),[historicalCalc,setHistoricalCalc]=useState(null);
  async function request(run){setBusy(true);setError('');try{await run();}catch(e){setError(e.message||'Не удалось выполнить операцию');}finally{setBusy(false);}}
  async function refreshRecipes(){const result=await apiGet(`${API}/recipes`,'admin');setRecipes(result.items);setNextRecipe(result.nextBefore);}
  async function open(id,revision){
    const [result,h]=await Promise.all([apiGet(`${API}/recipes/${id}${revision?`?revision=${revision}`:''}`,'admin'),apiGet(`${API}/recipes/${id}/history`,'admin')]);
    const recipe=result.recipe;const c=await apiGet(`${API}/recipes/${id}/versions/${recipe.revision}/calculations`,'admin');
    setCurrent(recipe);setForm({...clone(recipe),change_note:''});setHistory(h.items);setNextHistory(h.nextBefore);setEditing(false);setDirty(false);setCalculations(c.items);setNextCalculation(c.nextBefore);setPreview(null);setHistoricalCalc(null);
    setParams({portion_qty:'1',portion_unit:recipe.output_unit,selling_price:''});
    setQuery(previous=>{const next=new URLSearchParams(previous);next.set('recipe',String(id));next.set('revision',String(recipe.revision));return next;},{replace:true});
  }
  useEffect(()=>{
    let alive=true;
    Promise.all([apiGet(`${API}/sources`,'admin'),apiGet(`${API}/ingredients`,'admin'),apiGet(`${API}/recipes`,'admin'),apiGet(`${API}/menu-items`,'admin')]).then(async([s,i,r,m])=>{
      if(!alive)return;setSources(s.items);setIngredients(i.items);setRecipes(r.items);setNextRecipe(r.nextBefore);setMenuItems(m.items);
      if(query.get('recipe'))await open(query.get('recipe'),query.get('revision'));
    }).catch(e=>{if(alive)setError(e.message);}).finally(()=>{if(alive)setBusy(false);});
    return()=>{alive=false;};
  },[]);
  useEffect(()=>{let alive=true;setExisting(null);setExistingError('');if(form?.menu_item_id)apiGet(`${API}/menu-items/${form.menu_item_id}/recipe`,'admin').then(r=>{if(alive)setExisting(r.existing);}).catch(e=>{if(alive)setExistingError(e.message);});return()=>{alive=false;};},[form?.menu_item_id]);
  useEffect(()=>{if(!dirty)return;const warn=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty]);
  function leave(){return !dirty||window.confirm('Есть несохранённая рецептура. Продолжить без сохранения?');}
  function change(values){setForm(f=>({...f,...values}));setDirty(true);setNotice('');setPreview(null);setHistoricalCalc(null);}
  function rowChange(index,values){change({components:form.components.map((r,i)=>i===index?{...r,...values}:r)});}
  function newRecipe(){
    if(!leave())return;
    const source=sources.find(s=>String(s.document_id)===query.get('document_id')&&String(s.revision)===query.get('bible_revision'))||sources[0];
    if(!source){setError("Сначала создайте продуктовую библию");return;}
    const section=source.sections.find(s=>s.key===query.get('section_key'))||source.sections[0];
    setCurrent(null);setForm({product_key:'',document_id:source.document_id,bible_revision:source.revision,section_key:section.key,title:'',status:'draft',output_qty:'',output_unit:'g',output_confirmed:false,components:[cleanRow()],change_note:''});
    setEditing(true);setDirty(false);setPreview(null);setHistoricalCalc(null);setHistory([]);setCalculations([]);setNotice('');
    setQuery(previous=>{const next=new URLSearchParams(previous);next.delete('recipe');next.delete('revision');return next;},{replace:true});
  }
  function newVersion(){setForm({...clone(current),status:'draft',change_note:'',expectedRevision:current.current_revision});setEditing(true);setDirty(false);setPreview(null);setHistoricalCalc(null);setNotice('');}
  async function save(){await request(async()=>{
    const body={...form,expectedRevision:current?.current_revision};
    const result=await apiPost(current?`${API}/recipes/${current.recipe_id}/versions`:`${API}/recipes`,body,'admin');
    await refreshRecipes();await open(result.recipe.recipe_id,result.recipe.revision);setNotice(`Рецептура сохранена: ревизия ${result.recipe.revision}`);
  });}
  async function calculate(){await request(async()=>{const r=await apiPost(`${API}/recipes/${current.recipe_id}/versions/${current.revision}/preview`,params,'admin');setPreview(r.calculation);setHistoricalCalc(null);});}
  async function saveCalculation(){await request(async()=>{
    const r=await apiPost(`${API}/recipes/${current.recipe_id}/versions/${current.revision}/calculations`,{...params,expected_fingerprint:preview.fingerprint},'admin');
    setHistoricalCalc(r.saved);setPreview(null);const c=await apiGet(`${API}/recipes/${current.recipe_id}/versions/${current.revision}/calculations`,'admin');setCalculations(c.items);setNextCalculation(c.nextBefore);setNotice(`Предварительный расчёт #${r.saved.id} сохранён отдельно от финансов`);
  });}
  const source=sources.find(s=>String(s.document_id)===String(form?.document_id)&&s.revision===Number(form?.bible_revision));
  const activeSourceValue=form?`${form.document_id}:${form.bible_revision}`:'';
  const sectionTitle=source?.sections.find(s=>s.key===form?.section_key)?.title||form?.section_key;
  return <main className="dk rd" aria-busy={busy}>
    <header className="dk-header"><p className="dk-eyebrow">DONA’S TIKKA · РАЗРАБОТКА РЕЦЕПТУР</p><h1>Разработка рецептур и предварительная себестоимость</h1><nav aria-label="Разделы бизнеса"><Link to={`${base}/product-bible`} onClick={e=>{if(!leave())e.preventDefault();}}>Продуктовая библия</Link><Link to={`${base}/menu/ingredients`} onClick={e=>{if(!leave())e.preventDefault();}}>Ингредиенты</Link></nav></header>
    <p className="dk-notice">Здесь находятся пробные рецептуры и расчёты. Сохранение и утверждение не меняют действующее меню, продажи, склад или финансы. В расчётах используются текущие цены упаковок ингредиентов, а не фактическая себестоимость продаж.</p>
    {error?<p role="alert" className="dk-error">{error}</p>:null}{notice?<p role="status" className="dk-success">{notice}</p>:null}
    <div className="rd-layout"><aside className="dk-card"><h2>Продукты в разработке</h2><button className="dk-primary" disabled={busy||!sources.length} onClick={newRecipe}>Новая рецептура в разработке</button>
      <ul className="rd-list">{recipes.map(r=><li key={r.id}><button disabled={busy} onClick={()=>{if(leave())request(()=>open(r.id));}}>{r.title}<small>{r.product_key} · ревизия {r.revision} · {STATUS[r.status]}</small></button></li>)}</ul>
      {nextRecipe?<button disabled={busy} onClick={()=>request(async()=>{const r=await apiGet(`${API}/recipes?before=${nextRecipe}`,'admin');setRecipes(old=>[...old,...r.items]);setNextRecipe(r.nextBefore);})}>Ещё продукты</button>:null}
      {!busy&&!recipes.length?<p>Начните с сопоставления продукта и ингредиентов. Неизвестные количества можно оставить пустыми.</p>:null}
    </aside><div className="dk-main">
    {!form?<section className="dk-card"><h2>Свяжите продукт с продуктовой библией</h2><p>Выберите продукт или создайте рецептуру. Каждая версия закрепляется за определённой ревизией и разделом продуктовой библии.</p>{busy?<p role="status">Загрузка…</p>:null}</section>:<>
      <section className="dk-card"><h2>{current?form.title||current.title:'Новая рецептура'}</h2>
        {current?<p className="dk-meta">{current.product_key} · просматривается ревизия {current.revision} · текущая {current.current_revision} · {STATUS[current.status]}</p>:null}
        {!editing?<><p>Источник: продуктовая библия, ревизия {current.bible_revision}, раздел «{sectionTitle}». Выход партии: {current.output_qty?money(current.output_qty):'не указан'} {donasLabel(current.output_unit)} · {current.output_confirmed?'подтверждён':'не подтверждён'}.</p><button disabled={busy} onClick={newVersion}>Создать черновик новой версии</button></>:null}
        {editing?<fieldset disabled={busy} className="rd-form"><legend>Версия рецептуры</legend>
          {!current?<label className="dk-field">Ключ продукта<input value={form.product_key} maxLength={80} onChange={e=>change({product_key:e.target.value})} placeholder="Например: tikka-original" /></label>:null}
          <label className="dk-field">Название рецептуры<input value={form.title} maxLength={200} onChange={e=>change({title:e.target.value})} /></label>
          <label className="dk-field">Ревизия продуктовой библии<select aria-label="Ревизия продуктовой библии" value={activeSourceValue} onChange={e=>{const [document_id,bible_revision]=e.target.value.split(':');const s=sources.find(v=>String(v.document_id)===document_id&&String(v.revision)===bible_revision);change({document_id,bible_revision:Number(bible_revision),section_key:s.sections[0].key});}}>
            {!source?<option value={activeSourceValue}>Сохранённый источник: ревизия {form.bible_revision}</option>:null}
            {sources.map(s=><option key={`${s.document_id}:${s.revision}`} value={`${s.document_id}:${s.revision}`}>Библия {s.edition} · ревизия {s.revision} · {STATUS[s.status]}</option>)}
          </select></label>
          <label className="dk-field">Раздел продуктовой библии<select aria-label="Раздел продуктовой библии" value={form.section_key} onChange={e=>change({section_key:e.target.value})}>{(source?.sections||[{key:form.section_key,title:form.section_key}]).map(s=><option key={s.key} value={s.key}>{s.title}</option>)}</select></label>
          <label className="dk-field">Сопоставление с действующим блюдом<select aria-label="Сопоставление с действующим блюдом" value={form.menu_item_id||''} onChange={e=>change({menu_item_id:e.target.value||null})}><option value="">Новый продукт — без связи с действующим меню</option>{menuItems.map(m=><option key={m.id} value={m.id}>{m.name}{m.is_active?'':' · неактивно'}</option>)}</select></label>
          <div className="rd-fields"><label className="dk-field">Статус рецептуры<select aria-label="Статус рецептуры" value={form.status} onChange={e=>change({status:e.target.value})}>{Object.entries(STATUS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
          <label className="dk-field">Выход партии<input inputMode="decimal" value={form.output_qty??''} onChange={e=>change({output_qty:e.target.value,output_confirmed:false})} placeholder="Неизвестен — оставьте пустым" /></label>
          <label className="dk-field">Единица выхода<select aria-label="Единица выхода" value={form.output_unit} onChange={e=>change({output_unit:e.target.value,output_confirmed:false})}>{['g','ml','pcs'].map(u=><option value={u} key={u}>{donasLabel(u)}</option>)}</select></label></div>
          <label className="rd-check"><input type="checkbox" checked={form.output_confirmed} onChange={e=>change({output_confirmed:e.target.checked})} /> Фактический выход измерен и подтверждён</label>
        </fieldset>:null}
      </section>
      {existingError?<p role="alert" className="dk-error">{existingError}</p>:null}
      {existing?<section className="dk-card"><h2>Действующее блюдо: {existing.item.name}</h2><p>Только просмотр. Пробные рецептуры не меняют этот состав.</p><div className="dk-table"><table role="table" data-mobile-cards="true"><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Ингредиент</th><th role="columnheader" scope="col">Количество в действующем рецепте</th></tr></thead><tbody role="rowgroup">{existing.components.map((c,i)=><tr role="row" key={i}><td role="cell" data-label="Ингредиент">{c.name||`Ингредиент #${c.ingredient_id}`}</td><td role="cell" data-label="Количество в действующем рецепте">{c.qty} {donasLabel(c.unit)}</td></tr>)}</tbody></table></div><p>{existing.latest_cogs?`Последняя сохранённая себестоимость действующего блюда: ${money(existing.latest_cogs.total_cost)} сум (снимок #${existing.latest_cogs.id}).`:"У действующего блюда нет сохранённого расчёта себестоимости."}</p></section>:null}
      <section className="dk-card"><h2>Компоненты и связи с ингредиентами</h2>
        {form.components.map((row,index)=>{
          const type=row.source_type||(row.ingredient_id?'ingredient':row.child_recipe_id?'recipe':'unresolved');
          return <div className="rd-component" key={index}>
            <h3>Компонент {index+1}: {row.label}</h3>
            {editing?<fieldset disabled={busy} className="rd-form">
              <label className="dk-field">Название компонента {index+1}<input maxLength={200} value={row.label} onChange={e=>rowChange(index,{label:e.target.value})} /></label>
              <label className="dk-field">Источник компонента {index+1}<select aria-label={`Источник компонента ${index+1}`} value={type} onChange={e=>{
                rowChange(index,{source_type:e.target.value,ingredient_id:null,child_recipe_id:null,child_revision:null});
              }}><option value="unresolved">Не сопоставлен</option><option value="ingredient" disabled={!ingredients.length}>Ингредиенты</option><option value="recipe" disabled={!recipes.some(r=>String(r.id)!==String(current?.recipe_id))}>Полуфабрикат в разработке</option></select></label>
              {type==='ingredient'?<label className="dk-field">Ингредиент {index+1}<select aria-label={`Ингредиент ${index+1}`} value={row.ingredient_id||''} onChange={e=>{const i=ingredients.find(i=>String(i.id)===e.target.value);rowChange(index,i?{ingredient_id:e.target.value,label:i.name,unit:i.unit}:{ingredient_id:null});}}><option value="">Выберите ингредиент вручную</option>{ingredients.map(i=><option key={i.id} value={i.id}>{i.name} · {donasLabel(i.unit)}{i.is_archived||!i.is_active?' · архив/неактивен':''}</option>)}</select></label>:null}
              {type==='recipe'?<div className="rd-fields"><label className="dk-field">Полуфабрикат {index+1}<select aria-label={`Полуфабрикат ${index+1}`} value={row.child_recipe_id||''} onChange={e=>{const r=recipes.find(r=>String(r.id)===e.target.value);rowChange(index,r?{child_recipe_id:r.id,child_revision:r.revision,label:r.title,unit:r.output_unit}:{child_recipe_id:null,child_revision:null});}}><option value="">Выберите полуфабрикат</option>
                {!recipes.some(r=>String(r.id)===String(row.child_recipe_id))?<option value={row.child_recipe_id}>{row.child_title||row.label}</option>:null}{recipes.filter(r=>String(r.id)!==String(current?.recipe_id)).map(r=><option key={r.id} value={r.id}>{r.title}</option>)}
              </select></label><label className="dk-field">Ревизия полуфабриката {index+1}<input type="number" min="1" step="1" value={row.child_revision||''} onChange={e=>rowChange(index,{child_revision:e.target.value})} /></label></div>:null}
              <div className="rd-fields"><label className="dk-field">Количество {index+1}<input inputMode="decimal" value={row.qty??''} onChange={e=>rowChange(index,{qty:e.target.value})} placeholder="Неизвестно — оставьте пустым" /></label><label className="dk-field">Единица {index+1}<select aria-label={`Единица ${index+1}`} value={row.unit} onChange={e=>rowChange(index,{unit:e.target.value})}>{UNITS.map(u=><option value={u} key={u}>{donasLabel(u)}</option>)}</select></label></div>
              <button disabled={busy||form.components.length===1} onClick={()=>change({components:form.components.filter((_,i)=>i!==index)})}>Убрать компонент {index+1}</button>
            </fieldset>:<p>{row.qty||'Количество не задано'} {donasLabel(row.unit)} · {row.ingredient_id?`${row.ingredient_name||row.label} (Ингредиент №${row.ingredient_id})`:row.child_recipe_id?`${row.child_title||row.label} · ревизия ${row.child_revision}`:'Связь ещё не выбрана'}{row.is_archived?' · архив':''}</p>}
          </div>;
        })}
        {editing?<><button disabled={busy||form.components.length>=80} onClick={()=>change({components:[...form.components,cleanRow()]})}>Добавить компонент</button><label className="dk-field">Что изменилось в рецептуре?<input maxLength={1000} value={form.change_note} onChange={e=>change({change_note:e.target.value})} /></label><div className="dk-actions"><button className="dk-primary" disabled={busy||!form.change_note.trim()} onClick={save}>Сохранить версию рецептуры</button><button disabled={busy} onClick={()=>{if(leave()){if(current){setForm({...clone(current),change_note:''});setEditing(false);setDirty(false);}else{setForm(null);setDirty(false);}}}}>Отменить редактирование</button></div></>:null}
      </section>
      {current&&!editing?<section className="dk-card"><h2>Предварительная себестоимость</h2><p>Расчёт использует сохранённую ревизию {current.revision}. Потери учтены через подтверждённый выход партии.</p><fieldset disabled={busy} className="rd-form"><div className="rd-fields">
        <label className="dk-field">Размер порции<input inputMode="decimal" value={params.portion_qty} onChange={e=>{setParams(p=>({...p,portion_qty:e.target.value}));setPreview(null);setHistoricalCalc(null);}} /></label>
        <label className="dk-field">Единица порции<select aria-label="Единица порции" value={params.portion_unit} onChange={e=>{setParams(p=>({...p,portion_unit:e.target.value}));setPreview(null);setHistoricalCalc(null);}}>{UNITS.map(u=><option value={u} key={u}>{donasLabel(u)}</option>)}</select></label>
        <label className="dk-field">Тестовая цена, сум<input inputMode="decimal" value={params.selling_price} onChange={e=>{setParams(p=>({...p,selling_price:e.target.value}));setPreview(null);setHistoricalCalc(null);}} placeholder="Необязательно" /></label></div></fieldset>
        <div className="dk-actions"><button disabled={busy} onClick={calculate}>Рассчитать предварительную себестоимость</button>{preview?.complete?<button className="dk-primary" disabled={busy} onClick={saveCalculation}>Сохранить пробный расчёт</button>:null}</div>
        {historicalCalc?<p className="dk-meta">Сохранённый расчёт #{historicalCalc.id} · {new Date(historicalCalc.created_at).toLocaleString('ru-RU',{timeZone:'Asia/Tashkent'})}. Цены зафиксированы на момент расчёта.</p>:null}
        <Calculation data={historicalCalc?.snapshot||preview} />
        <h3>Сохранённые расчёты этой ревизии</h3><ul className="rd-list">{calculations.map(c=><li key={c.id}><button disabled={busy} onClick={()=>{setHistoricalCalc(c);setPreview(null);}}>Расчёт #{c.id} · {money(c.snapshot.portion_cost)} сум / {c.snapshot.portion_qty} {donasLabel(c.snapshot.portion_unit)}</button></li>)}</ul>
        {nextCalculation?<button disabled={busy} onClick={()=>request(async()=>{const r=await apiGet(`${API}/recipes/${current.recipe_id}/versions/${current.revision}/calculations?before=${nextCalculation}`,'admin');setCalculations(old=>[...old,...r.items]);setNextCalculation(r.nextBefore);})}>Ещё расчёты</button>:null}
      </section>:null}
      {current?<section className="dk-card"><h2>История рецептуры</h2><ul className="rd-list">{history.map(h=><li key={h.revision}><button disabled={busy} onClick={()=>{if(leave())request(()=>open(current.recipe_id,h.revision));}}>Ревизия {h.revision} · {STATUS[h.status]} · Библия {h.bible_revision}</button><p>{h.change_note}</p></li>)}</ul>{nextHistory?<button disabled={busy} onClick={()=>request(async()=>{const h=await apiGet(`${API}/recipes/${current.recipe_id}/history?before=${nextHistory}`,'admin');setHistory(old=>[...old,...h.items]);setNextHistory(h.nextBefore);})}>Ещё версии</button>:null}</section>:null}
    </>}
    </div></div>
  </main>;
}
