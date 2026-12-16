import {Node,mergeAttributes} from '@tiptap/core';

export const EntityReference=Node.create({
 name:'entityReference',group:'inline',inline:true,atom:true,selectable:true,
 addAttributes(){return{refId:{default:null},label:{default:''}}},
 renderText({node}){return node.attrs.label||'Lore reference'},
 parseHTML(){return[{tag:'span[data-mythweave-entity]'}]},
 renderHTML({HTMLAttributes}){return['span',mergeAttributes(HTMLAttributes,{'data-mythweave-entity':'true',class:'editor-reference'}),`↗ ${HTMLAttributes.label||'Lore reference'}`]}
});
export const SceneReference=Node.create({
 name:'sceneReference',group:'inline',inline:true,atom:true,selectable:true,
 addAttributes(){return{refId:{default:null},label:{default:''}}},
 renderText({node}){return node.attrs.label||'Scene reference'},
 parseHTML(){return[{tag:'span[data-mythweave-scene]'}]},
 renderHTML({HTMLAttributes}){return['span',mergeAttributes(HTMLAttributes,{'data-mythweave-scene':'true',class:'editor-reference scene-reference'}),`§ ${HTMLAttributes.label||'Scene reference'}`]}
});
