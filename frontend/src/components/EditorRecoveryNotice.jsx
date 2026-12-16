import {useTranslation} from 'react-i18next';
import {editorText} from '../utils/refusalEditorCopy';
export default function EditorRecoveryNotice({recovery}){
  const {i18n}=useTranslation();const c=editorText(i18n.language);
  if(recovery.failed && !recovery.offer)return <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm">{c.backupFailed}</p>;
  if(!recovery.offer)return null;
  return <section role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
    <h3 className="font-bold">{c.recoveryTitle}</h3>
    <time className="block mt-1 text-xs" dateTime={new Date(recovery.offer.at).toISOString()}>🕒 {c.backupTime} {new Date(recovery.offer.at).toLocaleString(i18n.language,{dateStyle:"medium",timeStyle:"short"})}</time>
    <p className="mt-1">{recovery.offer.compatible?c.recoverHint:c.conflictHint}</p>
    <div className="mt-3 flex flex-wrap gap-2">{recovery.offer.compatible&&<button type="button" onClick={recovery.restore} className="rounded-lg bg-slate-900 px-3 py-2 font-bold text-white">{c.restore}</button>}
      <button type="button" onClick={recovery.clear} className="rounded-lg border bg-white px-3 py-2">{c.keep}</button></div>
  </section>;
}
