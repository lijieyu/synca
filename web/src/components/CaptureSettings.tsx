import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
export function CaptureSettings(){
 const {t}=useTranslation();const [shortcut,setShortcut]=useState(window.syncaDesktop?.platform==='macOS'?'Alt+Q':'CommandOrControl+Shift+A'),[error,setError]=useState(false),[busy,setBusy]=useState(false);
 const desktop=window.syncaDesktop;
 useEffect(()=>{void desktop?.captureSettings?.().then(value=>{setShortcut(value.shortcut);setError(value.error);}).catch(()=>setError(true));},[desktop]);
 if(!desktop?.captureShortcut)return null;
 const key=(event:React.KeyboardEvent<HTMLButtonElement>)=>{
  if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229||event.repeat||['Tab','Escape'].includes(event.key))return;event.preventDefault();const letter=event.altKey&&/^(Key[A-Z]|Digit[0-9])$/.test(event.code)?event.code.slice(-1):event.key.toUpperCase();if(busy||!/^[A-Z0-9]$/.test(letter)||!(event.metaKey||event.ctrlKey||event.altKey))return;
  const keys=[...(event.metaKey?['Command']:[]),...(event.ctrlKey?['Control']:[]),...(event.altKey?['Alt']:[]),...(event.shiftKey?['Shift']:[]),letter].join('+');
  setBusy(true);void desktop.captureShortcut!(keys).then(value=>{setShortcut(value.shortcut);setError(value.error);}).catch(()=>setError(true)).finally(()=>setBusy(false));
 };
 const mac=desktop.platform==='macOS';
 const display=shortcut.replace('CommandOrControl',mac?'Command':'Control').split('+').map(part=>({Command:mac?'⌘':'Meta',Control:mac?'⌃':'Ctrl',Alt:mac?'⌥':'Alt',Shift:mac?'⇧':'Shift'}[part]||part));
 return <div className="settings-shortcut-row capture-shortcut-row"><dt>{t('capture.title')}</dt><dd><button type="button" className="capture-shortcut-input shortcut-keys" onKeyDown={key} data-capture-shortcut aria-label={`${t('capture.shortcut')} ${shortcut}`} title={t('capture.help')} disabled={busy}>{display.map((part,index)=><kbd key={index} aria-hidden="true">{part}</kbd>)}</button>{error&&<span className="capture-shortcut-error" role="alert">{t('capture.conflict')}</span>}</dd></div>;
}
