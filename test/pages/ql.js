// Stand-in chat box with Quill, the editor library used by Gemini.
import Quill from 'quill';
const q=new Quill('#ed',{modules:{toolbar:false}});
const send=()=>{const t=q.getText().replace(/\n$/,'');if(t.trim()){window.sent.push(t);q.setText('')}};
document.getElementById('ed').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();e.stopPropagation();send()}},true);
q.root.addEventListener('paste',e=>window.pasted.push(e.clipboardData.getData('text/plain')),true);
document.getElementById('s').addEventListener('click',send);
