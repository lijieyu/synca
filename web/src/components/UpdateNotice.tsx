import {useEffect,useState} from 'react';
import {ArrowUp} from 'lucide-react';
import {useTranslation} from 'react-i18next';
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
 return {desktop,state};
}

const storeURL=(platform:string)=>platform==='macOS'?'https://apps.apple.com/app/id6761647007':'https://apps.microsoft.com/detail/9PJ7VZ48QM81';
const hasUpdate=(state:UpdateState)=>Boolean(state.version)&&['available','downloading','ready','installing','error'].includes(state.phase);

function StoreUpgradeLink({platform,version}:{platform:string;version?:string}) {
 const {t}=useTranslation();
 const label=t('updates.open_store',{version});
 return <a className="store-upgrade" href={storeURL(platform)} target="_blank" rel="noopener noreferrer" aria-label={label} title={label}><ArrowUp size={16} aria-hidden="true"/></a>;
}

// No homepage banners: only a small store entry for a known newer release.
export function UpgradeLink() {
 const {desktop,state}=useUpdateState();
 if(!desktop?.updateState||!hasUpdate(state))return null;
 return <StoreUpgradeLink platform={desktop.platform} version={state.version}/>;
}

export function UpdateNotice() {
 const {t}=useTranslation();
 const {desktop,state}=useUpdateState();
 if(!desktop?.updateState)return null;
 if(hasUpdate(state))return <div className="update-notice"><StoreUpgradeLink platform={desktop.platform} version={state.version}/></div>;
 if(state.phase!=='current')return null;
 return <span className="update-current" role="status">{t('updates.latest')}</span>;
}
