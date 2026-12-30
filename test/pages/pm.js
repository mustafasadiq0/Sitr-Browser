// Stand-in chat box with ProseMirror, the editor library family used by ChatGPT and Claude.
import {EditorState} from 'prosemirror-state';import {EditorView} from 'prosemirror-view';import {schema} from 'prosemirror-schema-basic';import {keymap} from 'prosemirror-keymap';import {baseKeymap} from 'prosemirror-commands';
const ed=document.getElementById('ed');
const text=v=>{const o=[];v.state.doc.forEach(n=>o.push(n.textBetween(0,n.content.size,'\n','\n')));return o.join('\n')};
const send=()=>{const t=text(v);if(t.trim()){window.sent.push(t);v.dispatch(v.state.tr.delete(0,v.state.doc.content.size))}return true};
const v=new EditorView(ed,{state:EditorState.create({schema,plugins:[keymap({Enter:send}),keymap(baseKeymap)]}),handlePaste(_,e){window.pasted.push(e.clipboardData.getData('text/plain'));return false}});
document.getElementById('s').addEventListener('click',send);
