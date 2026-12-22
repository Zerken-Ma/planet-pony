// Only share the pending request for a single immutable source batch and language.
// Keep failures retryable. A late response is never used as a fallback for a different row.
const translationJobs = new Map();
async function translatedAt(send, entry, target) {
 const {batch,revision,index,caption}=entry;
 if (!String(caption||'').trim() || !target) throw Error('文案为空');
 const grouped=!!(batch&&revision&&Number.isInteger(index)&&index>=0);
 const id=JSON.stringify(grouped?[batch,revision,target]:[caption,target]);
 const run=async()=>{
   const value=await send(grouped?'/api/copy/translate':'/api/copy/translate-one',
        grouped?{batch_id:batch,target}:{caption,target});
   if (!value.ok||value.target!==target||!Array.isArray(value.captions)||
       (grouped&&(batch!==value.batch_id||value.revision!==revision)))throw Error('译文与原文不一致，请重试');
   return value;
 };
 if(!translationJobs.has(id)) translationJobs.set(id,run().finally(()=>translationJobs.delete(id)));
 const response=await translationJobs.get(id),out=response.captions[grouped?index:0];
 if(typeof out!=='string'||!out.trim())throw Error('缺少这条文案的译文');
 return {state:'ready',caption:out.trim(),cached:!!response.cached};
}
