import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {History} from 'lucide-react';
import {api,type ScratchCopy,type ScratchCopySummary} from '../api/client';
import {copyText} from '../utils/clipboard';
import {Modal} from './Modal';

function formatDate(value:string,language:string) {
  return new Intl.DateTimeFormat(language,{dateStyle:'medium',timeStyle:'medium'}).format(new Date(value));
}

export function ScratchpadSettings({account}:{account:string}) {
  const {t}=useTranslation();
  const [copies,setCopies]=useState<ScratchCopySummary[]>([]);
  const [dialog,setDialog]=useState<'copies'>();
  const [failed,setFailed]=useState(false);
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let live=true;
    api.getScratchCopyIndex(account).then(result=>{if(live){setCopies(result.copies);setFailed(false);}})
      .catch(()=>{if(live)setFailed(true);});
    return ()=>{live=false;};
  },[account,attempt]);
  if(!copies.length&&!failed)return null;
  return <>
    <h3>{t('scratch.title')}</h3>
    <div className="settings-links">
      {!!copies.length && <button onClick={()=>setDialog('copies')}><History size={17} aria-hidden="true"/>{t('scratch.recovery')}</button>}
      {failed && <button onClick={()=>setAttempt(n=>n+1)}>{t('scratch.retry_recovery')}</button>}
    </div>
    {dialog==='copies' && !!copies.length && <RecoveryDialog account={account} copies={copies} close={()=>setDialog(undefined)}/>}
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
