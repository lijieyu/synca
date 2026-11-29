import {useEffect,useState} from 'react';
import {ArrowUp} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {api} from '../api/client';
import './UpdateNotice.css';

export interface UpdateState {phase:'idle'|'checking'|'current'|'available'|'downloading'|'ready'|'installing'|'error';version?:string;store?:boolean;migration?:boolean}

function useUpdateState() {
 const desktop=window.syncaDesktop;
 const [state,setState]=useState<UpdateState>({phase:'idle'});
 useEffect(()=>{
  if(!desktop?.updateState)return;
  let disposed=false,request=0;
  const refresh=()=>{
   const sequence=++request;
   void desktop.updateState!().then(next=>{if(!disposed&&sequence===request)setState(next);}).catch(()=>{});
  };
  const unsubscribe=desktop.subscribe('update',refresh);
  refresh();
  return ()=>{disposed=true;unsubscribe();};
 },[desktop]);
 return {desktop,state,setState};
}

// A quiet, permanent entry while a newer release is available. No home banner.
export function UpgradeLink() {
 const {t}=useTranslation();
 const {desktop,state}=useUpdateState();
 if(!desktop?.updateAction||!state.version||!['available','downloading','ready','installing','error'].includes(state.phase))return null;
 const label=t('updates.open_download',{version:state.version});
 const href=desktop.platform==='macOS'?'https://apps.apple.com/app/id6761647007':'https://synca.haerth.cn/home/#download';
 return <a className="sidebar-upgrade" href={href} target="_blank" rel="noopener noreferrer" aria-label={label} title={label}><ArrowUp size={16} aria-hidden="true"/></a>;
}

// Only mounted beside the version in About; update actions stay available here.
export function UpdateNotice() {
 const {t}=useTranslation();
 const {desktop,state,setState}=useUpdateState();
 const [blocked,setBlocked]=useState(false);
 const [pending,setPending]=useState(false);
 if(!desktop?.updateAction)return null;
 async function act(action:'check'|'download'|'install'){
  if(pending)return;
  if(action==='install'&&!api.canRestartForUpdate()){setBlocked(true);return;}
  setBlocked(false);setPending(true);
  try{setState(await desktop!.updateAction!(action));}catch{setState(previous=>({...previous,phase:'error'}));}
  finally{setPending(false);}
 }
 return <div className="update-notice">
  {state.phase!=='idle'&&<span role="status">{t(`updates.${state.phase}`,{version:state.version})}</span>}
  {state.phase==='available'&&<button disabled={pending} onClick={()=>void act('download')}>{t(state.store?'updates.store':'updates.download')}</button>}
  {state.phase==='available'&&state.migration&&!state.store&&<small>{t('updates.migration')}</small>}
  {state.phase==='ready'&&<button disabled={pending} onClick={()=>void act('install')}>{t('updates.restart')}</button>}
  {['idle','current','error'].includes(state.phase)&&<button disabled={pending} onClick={()=>void act('check')}>{t('updates.check')}</button>}
  {blocked&&<span className="update-blocked" role="alert">{t('updates.finish_edit')}</span>}
 </div>;
}
