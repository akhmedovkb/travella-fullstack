import {useState, useEffect} from 'react';
import {Cloud, Triangle, RefreshCw, LockKeyhole} from 'lucide-react';
import {apiGet, apiPost} from '../../api';

const root = '/api/admin/cloud';
const labels = {projectId:'ID проекта', serviceId:'ID сервиса', environmentId:'ID окружения', teamId:'ID команды (если есть)'};
const button = 'rounded-xl px-4 py-2.5 text-sm font-semibold border border-slate-200 hover:border-slate-400 disabled:opacity-50';
const primary = button + ' bg-slate-950 text-white hover:bg-slate-800';
const date = v => new Date(v).toLocaleString('ru-RU',{dateStyle:'medium',timeStyle:'short'});
const status = {READY:'Готово',SUCCESS:'Готово',FAILED:'Ошибка',ERROR:'Ошибка',BUILDING:'Сборка',DEPLOYING:'Запуск',CANCELED:'Отменено',CRASHED:'Сбой',QUEUED:'В очереди'};

function Connection({provider,initial,ready}) {
  const [item,setItem] = useState(initial);
  useEffect(()=>{setItem(initial)},[initial]);
  const [mode,setMode] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const rail = provider === 'railway';
  const Icon = rail ? Cloud : Triangle;
  const fields = rail ? ['projectId','environmentId','serviceId'] : ['projectId','teamId'];
  const snap = item?.snapshot;
  function open(value) {setMode(value); setError(''); setNotice('');}
  async function run(action,values={}) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const data = await apiPost(root+'/'+provider+'/'+action,{...values,revision:item?.revision},'admin');
      setItem(data.removed ? null : data);
      setMode('');
      setNotice(({save:'Доступ проверен. Настройки сохранены.',check:'Данные обновлены.',disconnect:'Подключение удалено.'})[action]);
    } catch(e) {setError(e.message === 'Failed to fetch' ? 'Нет связи с сервером. Проверьте соединение.' : e.message);}
    finally {setBusy(false);}
  }
  return <article className="min-w-0 rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
    <header className="flex flex-wrap items-center gap-3">
      <span className="rounded-xl bg-slate-950 p-3 text-white"><Icon size={22}/></span>
      <h2 className="text-xl font-bold">{rail?'Railway':'Vercel'}</h2>
      <span className="ml-auto rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">{item?'Настроено':'Не подключено'}</span>
    </header>
    {snap ? <>
      <div className="my-5 rounded-2xl bg-slate-50 p-4">
        <p className="text-sm text-slate-600">Последнее развёртывание{!rail?' · Production':''}</p>
        <p className={'mt-1 text-xl font-bold '+(['SUCCESS','READY'].includes(snap.status)?'text-emerald-700':'text-amber-800')}>{status[snap.status] || snap.status}</p>
        <p className="mt-1 text-sm">{date(snap.created)}</p>
        <div className="mt-2 break-all font-mono text-xs text-slate-500">{snap.id}</div>
      </div>
      {snap.monitor?.at && <div className="mb-4 text-sm">
        <p>Автопроверка · {date(snap.monitor.at)}</p>
        {snap.monitor.errors>0 && <p className="text-amber-800">API не ответил. Показаны последние доступные данные.</p>}
        {snap.monitor.deploy && <p className="text-rose-700">Сбой развёртывания с {date(snap.monitor.deploy.since)}</p>}
      </div>}
      <details className="text-sm"><summary className="cursor-pointer font-medium">Параметры проекта</summary>
        {Object.entries(item.target).map(([key,v])=><div key={key} className="mt-2 break-all">{labels[key]} · {v}</div>)}
      </details>
      <p className="my-4 text-xs text-slate-500">Последняя успешная проверка · {date(snap.checked)}</p>
    </> : <p className="my-5 text-sm leading-6 text-slate-600">{rail?'Укажите проект, окружение и сервис Railway. Понадобится Project Token для этого окружения.':'Укажите проект Vercel и токен с доступом к нему. Панель покажет последнее развёртывание Production.'}</p>}
    <fieldset disabled={busy} className="min-w-0">
      {mode==='save' ? <form className="space-y-3" onSubmit={e=>{
        e.preventDefault();
        const values=Object.fromEntries(new FormData(e.currentTarget));
        e.currentTarget.elements.token.value='';
        run('save',values);
      }}>
        {fields.map(k=><label className="block text-sm font-medium" key={k}>{labels[k]}
          <input className="mt-1 w-full rounded-xl border border-slate-300 p-3" required={k!=='teamId'} name={k} defaultValue={item?.target[k]} placeholder={rail?'UUID':k==='teamId'?'team_…':'prj_…'}/>
        </label>)}
        <label className="block text-sm font-medium">{rail?'Project Token':'Access Token'}
          <input className="mt-1 w-full rounded-xl border border-slate-300 p-3" name="token" type="password" autoComplete="new-password" required minLength={8} maxLength={2048}/>
        </label>
        <div className="flex flex-wrap gap-2"><button className={primary}>{busy?'Проверяем…':'Проверить и сохранить'}</button>
          <button type="button" className={button} onClick={()=>open('')}>Отмена</button></div>
      </form> : mode==='disconnect' ? <div className="rounded-xl bg-rose-50 p-4 text-sm">
        <p className="mb-3">Удалить токен из Travella? Сервис продолжит работать. Для отзыва токена зайдите в кабинет провайдера.</p>
        <div className="flex flex-wrap gap-2"><button className={button+' bg-rose-700 text-white'} onClick={()=>run('disconnect')}>Удалить подключение</button>
          <button className={button} onClick={()=>open('')}>Отмена</button></div>
      </div> : <div className="flex flex-wrap gap-2">
        {item && <button disabled={!ready} className={primary+' flex items-center gap-2'} onClick={()=>run('check')}><RefreshCw size={15} className={busy?'animate-spin':''}/>Проверить</button>}
        <button disabled={!ready} className={item?button:primary} onClick={()=>open('save')}>{item?'Заменить доступ':'Подключить'}</button>
        {item && <button className="px-2 py-2 text-sm font-medium text-rose-700" onClick={()=>open('disconnect')}>Отключить</button>}
      </div>}
    </fieldset>
    {error && <p role="alert" className="mt-4 text-sm text-rose-700">{error}</p>}
    {notice && <p role="status" className="mt-4 text-sm text-emerald-700">{notice}</p>}
  </article>;
}

export default function AdminCloud() {
  const [data,setData]=useState(null);
  const [error,setError]=useState('');
  const [report,setReport]=useState('');
  const [testing,setTesting]=useState(false);
  async function test(){
    setTesting(true);
    try{
      const r=await apiPost(root+'/test-alerts',{},'admin');
      setReport(r.results.map(x=>(x.name==='railway'?'Railway':'Vercel')+' · Telegram принял '+x.sent+' из 2').join(' / '));
    }catch(e){setReport(e.message);}
    finally{setTesting(false);}
  }
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    let active=true;
    apiGet(root,'admin').then(r=>{if(active)setData(r)}).catch(e=>{if(active)setError(e.message)});
    const timer=setInterval(async()=>{
      if(document.hidden)return;
      try {const r=await apiGet(root,'admin');if(active)setData(r);}catch { /* Keep last dated results */ }
    },30000);
    return ()=>{active=false;clearInterval(timer)};
  },[attempt]);
  if(error) return <div role="alert" className="rounded-xl border bg-white p-5">{error} <button className={button} onClick={()=>{setError('');retry(attempt+1)}}>Повторить</button></div>;
  if(!data) return <p role="status">Загрузка подключений…</p>;
  return <section className="space-y-4 text-slate-950">
    <div className="flex items-start gap-3 rounded-2xl bg-slate-950 p-5 text-sm text-white">
      <LockKeyhole size={20} className="shrink-0 text-[#FF5722]"/>
      <div><strong>Доступ владельца</strong><p className="mt-1 text-slate-300">Сервер проверяет развёртывания каждые 2 минуты. {data.alerts?'Уведомления о сбоях и восстановлении в Telegram включены.':'Получатель Telegram не настроен.'}</p></div>
    </div>
    {data.alerts && <div className="flex flex-wrap gap-3 items-center"><button disabled={testing} className={button} onClick={test}>{testing?'Проверяем…':'Отправить 4 тестовых уведомления'}</button><span role="status" className="text-sm">{report||'Один тест в сутки по UTC'}</span></div>}
    {!data.ready && <p className="rounded-xl bg-amber-50 p-4">Для подключения настройте CLOUD_CONNECTION_KEY на сервере.</p>}
    <div className="grid items-start gap-4 lg:grid-cols-2">{['railway','vercel'].map(p=><Connection key={p} provider={p} ready={data.ready} initial={data.connections.find(c=>c.provider===p)}/>)}</div>
  </section>;
}
