import {useDonasBase} from '../../utils/donasNavigation';
import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {apiGet} from '../../api';
import './DonasProductLab.css';
export default function DonasBibleLinks({documentId,revision,sectionKey,disabled}){
  const base=useDonasBase();
  const [items,setItems]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(true),[next,setNext]=useState(null);
  const params=new URLSearchParams({document_id:String(documentId),bible_revision:String(revision),section_key:sectionKey});
  const url=`/api/admin/donas/rd/recipes?${params}`;
  useEffect(()=>{let alive=true;setBusy(true);setError('');setItems([]);apiGet(url,'admin').then(r=>{if(alive){setItems(r.items);setNext(r.nextBefore);}}).catch(e=>{if(alive)setError(e.message);}).finally(()=>{if(alive)setBusy(false);});return()=>{alive=false;};},[url]);
  const ingredients=[...new Map(items.flatMap(r=>r.ingredients).map(i=>[i.id,i])).values()];
  return <div className="rd-links"><h3>Связи с ингредиентами и пробными рецептурами</h3>
    {busy?<p role="status">Загрузка связей…</p>:null}{error?<p role="alert">{error}</p>:null}
    {!busy&&!error&&!items.length?<p>Для этой ревизии и раздела пока нет связанных рецептур.</p>:null}
    <ul>{items.map(r=><li key={r.id}>{disabled?<span>{r.title} · ревизия {r.revision}</span>:<Link to={`${base}/product-lab?recipe=${r.id}&revision=${r.revision}`}>{r.title} · ревизия {r.revision}</Link>}<small>Связь с продуктовой библией, ревизия {revision}</small></li>)}</ul>
    {ingredients.length?<p>Прямые связи с ингредиентами: {ingredients.map(i=>`${i.name}${i.archived?' (архив)':''}`).join(', ')}.</p>:null}
    {next?<button disabled={busy} onClick={async()=>{setBusy(true);try{const r=await apiGet(`${url}&before=${next}`,'admin');setItems(old=>[...old,...r.items]);setNext(r.nextBefore);}catch(e){setError(e.message);}finally{setBusy(false);}}}>Ещё связи</button>:null}
    {disabled?<p>Для работы со связями сначала сохраните изменения документа.</p>:<Link to={`${base}/product-lab?${params}`}>Открыть разработку рецептур для этого раздела</Link>}
  </div>;
}
