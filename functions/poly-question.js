'use strict';
// One ordering, rich-media projection and grading path for both editions.
// Never return a key or a bank document reference when issuing a question.
const {randomInt, randomUUID}=require('node:crypto');
const {signature}=require('./poly-science');

function issue(q,h,mode,meta) {
  const token=randomUUID();
  // CER training choices have a strong position bias. Shuffle those,
  // retaining order on re-open. Authored bank choices may cross-reference
  // one another and must keep their original labels.
  const order=q.options.map((_,n)=>n);
  if(q.id.startsWith('tcg:')){
    if(h.pending?.id===q.id && h.pending.order) order.splice(0,order.length,...h.pending.order);
    else for(let n=order.length-1;n>0;n--){
      const k=randomInt(n+1);
      [order[n],order[k]]=[order[k],order[n]];
    }
  }
  h.pending={id:q.id,signature:signature(q),order,token,mode,...meta};
  // A /cer bank question also carries its diagrams, tables and picture
  // options (poly-cer-rich.js); stem and options stay plain for older pages.
  return {question:{token,mode,move:meta.move,topic:q.topic,stem:q.stem,options:order.map(n=>q.options[n]),
    ...(q.rich?{rich:{parts:q.rich.parts,options:order.map(n=>q.rich.options[n]),...(q.rich.grid?{grid:{head:q.rich.grid.head,rows:order.map(n=>q.rich.grid.rows[n])}}:{})}}:{})}};
}

function grade(q,h,choice,fail) {
  const p=h.pending, mode=p.mode;
  if (!Number.isInteger(choice) || choice<0 || choice>=q.options.length)
    fail(400,'invalid_choice','Choose one answer.');
  delete h.pending;
  h.recent=[...h.recent.filter(id=>id!==q.id),q.id].slice(-20);
  const correct=p.order[choice]===q.answer;
  // After the answer the page may mark the right choice: key is its place on
  // screen. A bank answer is named by its number too, since it can be a picture.
  const key=p.order.indexOf(q.answer);
  const solution=q.rich?'Option '+(key+1)+(q.options[q.answer]&&q.options[q.answer]!=='('+(q.answer+1)+')'?': '+q.options[q.answer]:''):q.options[q.answer];
  return {mode,correct,solution,key,explain:q.explain||'',hits:[],drops:[]};
}

module.exports={issue,grade};
