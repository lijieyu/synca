import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {MarkdownEditor} from '../src/components/MarkdownEditor';
import '../src/i18n';import '../src/index.css';import '../src/calm.css';import '../src/components/Scratchpad.css';
function Fixture(){
 const [value,setValue]=useState('你好 Synca 2026!'),[changes,setChanges]=useState(0);
 return <main className="calm-main" style={{height:'100vh',display:'flex',flexDirection:'column'}}>
 <header style={{padding:24,borderBottom:'1px solid var(--border-color)',display:'flex',gap:20,alignItems:'center'}}><h1>便笺</h1><input aria-label="Outside editor"/><button onClick={()=>setValue(Array.from({length:80},(_,i)=>`第 ${i+1} 行内容`).join('\n\n'))}>Long note</button><output data-changes={changes}>{changes}</output></header>
 <section className="scratchpad"><div className="scratch-content"><MarkdownEditor showStatistics value={value} onChange={text=>{setValue(text);setChanges(n=>n+1);}} onImages={async()=>[]} onError={console.error} label="便笺内容" placeholder="记录想法，整理思路。"/></div></section></main>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
