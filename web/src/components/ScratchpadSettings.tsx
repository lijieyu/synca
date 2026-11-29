import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {History,Images} from 'lucide-react';
import {api,type ScratchCopy,type ScratchCopySummary,type UnusedScratchImage} from '../api/client';
import {copyText} from '../utils/clipboard';
import {localScratchCopies} from '../utils/scratchpad';
import {OwnedMarkdownImage} from './MarkdownImage';
import {Modal} from './Modal';

function formatDate(value:string,language:string) {
  return new Intl.DateTimeFormat(language,{dateStyle:'medium',timeStyle:'medium'}).format(new Date(value));
}

export function ScratchpadSettings({account}:{account:string}) {
  const {t}=useTranslation();
  const [copies,setCopies]=useState<ScratchCopySummary[]>([]);
  const [dialog,setDialog]=useState<'copies'|'images'>();
  const [failed,setFailed]=useState(false);
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let live=true;
    api.getScratchCopyIndex(account).then(result=>{if(live){setCopies(result.copies);setFailed(false);}})
      .catch(()=>{if(live)setFailed(true);});
    return ()=>{live=false;};
  },[account,attempt]);
  return <>
    <h3>{t('scratch.title')}</h3>
    <div className="settings-links">
      {!!copies.length && <button onClick={()=>setDialog('copies')}><History size={17} aria-hidden="true"/>{t('scratch.recovery')}</button>}
      {failed && <button onClick={()=>setAttempt(n=>n+1)}>{t('scratch.retry_recovery')}</button>}
      <button onClick={()=>setDialog('images')}><Images size={17} aria-hidden="true"/>{t('scratch.unused')}</button>
    </div>
    {dialog==='copies' && !!copies.length && <RecoveryDialog account={account} copies={copies} close={()=>setDialog(undefined)}/>}
    {dialog==='images' && <UnusedImagesDialog account={account} close={()=>setDialog(undefined)}/>}
  </>;
}

function RecoveryDialog({account,copies,close}:{account:string;copies:ScratchCopySummary[];close:()=>void}) {
  const {t,i18n}=useTranslation();
  const [selected,select]=useState(copies[0].id);
  const [copy,setCopy]=useState<ScratchCopy>();
  const [status,setStatus]=useState('');
  useEffect(()=>{
    let live=true;
    api.getScratchCopy(account,selected).then(value=>{if(live)setCopy(value);})
      .catch(()=>{if(live)setStatus('scratch.read_error');});
    return ()=>{live=false;};
  },[account,selected]);
  const current=copy?.id===selected?copy:undefined;
  async function copySelected(){
    if(!current)return;
    try{await copyText(current.content);setStatus('message_bubble.copied');}
    catch{setStatus('scratch.copy_manually');}
  }
  return <Modal title={t('scratch.recovery')} message="" size="large" scrollBody className="scratch-settings-dialog"
    onCancel={close} onConfirm={()=>void copySelected()} confirmText={t('common.copy')} confirmDisabled={!current}
    cancelText={t('navigation.close')}>
    <label>{t('scratch.version')}<select value={selected} onChange={e=>{select(e.target.value);setStatus('');}}>
      {copies.map((item,i)=><option key={item.id} value={item.id}>{formatDate(item.created_at,i18n.language)} · {i+1}</option>)}
    </select></label>
    {current && <textarea readOnly aria-label={t('scratch.version_text')} value={current.content}/>}
    <p role="status">{status?t(status):!current?t('message_list.loading'):null}</p>
  </Modal>;
}

function UnusedImagesDialog({account,close}:{account:string;close:()=>void}) {
  const {t,i18n}=useTranslation();
  const [images,setImages]=useState<UnusedScratchImage[]>();
  const [selected,select]=useState('');
  const [attempt,setAttempt]=useState(0);
  const [status,setStatus]=useState('');
  const [saving,setSaving]=useState(false);
  useEffect(()=>{
    let live=true;
    api.getUnusedScratchImages(account).then(({images:items})=>{
      if(live){setImages(items);select(prior=>items.some(item=>item.id===prior)?prior:items[0]?.id??'');}
    }).catch(()=>{if(live)setStatus('scratch.read_error');});
    return ()=>{live=false;};
  },[account,attempt]);
  const current=images?.find(item=>item.id===selected);
  async function changeSchedule(){
    if(!current||saving)return;
    if(!current.cleanupAfter && localScratchCopies(localStorage,'synca:scratchpad:v1:'+account).length){
      setStatus('scratch.finish_current');return;
    }
    setSaving(true);setStatus('');
    try {
      const {cleanupAfter}=await api.setScratchImageCleanup(account,current.id,!current.cleanupAfter);
      setImages(items=>items?.map(item=>item.id===current.id?{...item,cleanupAfter}:item));
    } catch {setStatus('scratch.image_in_use');setAttempt(n=>n+1);}
    finally {setSaving(false);}
  }
  return <Modal title={t('scratch.unused')} message={current?t('scratch.cleanup_detail'):''} size="standard" scrollBody className="scratch-settings-dialog"
    onCancel={()=>{if(!saving)close();}} onConfirm={()=>void changeSchedule()} confirmText={t(current?.cleanupAfter?'scratch.cancel_cleanup':'scratch.schedule_cleanup')}
    confirmDisabled={!current||saving} hideActions={!current} cancelText={t('navigation.close')} cancelDisabled={saving} closeDisabled={saving}>
    {current && <>
      <label>{t('scratch.image_uploaded')}<select value={selected} disabled={saving} onChange={e=>{select(e.target.value);setStatus('');}}>
        {images!.map((item,i)=><option key={item.id} value={item.id}>{formatDate(item.createdAt,i18n.language)} · {i+1}</option>)}
      </select></label>
      <div className="scratch-cleanup-preview"><OwnedMarkdownImage key={current.id} node={{type:'image',url:'synca-image:'+current.id,source:t('scratch.images')}}/></div>
    </>}
    <p role="status">{status?t(status):current?.cleanupAfter?t('scratch.cleanup_date',{date:formatDate(current.cleanupAfter,i18n.language)}):!images?t('message_list.loading'):!current?t('scratch.no_unused'):null}</p>
  </Modal>;
}
