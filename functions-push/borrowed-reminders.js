'use strict';
const {createHash} = require('node:crypto');
const {notificationText}=require('./alert-channels');

// Schedule once at 9 a.m. in the zone where the reader entered the return date.
function reminderTime(book) {
  if (!book?.borrowed || !/^\d{4}-\d{2}-\d{2}$/.test(book.returnDueDate || '')) return null;
  const target = Date.parse(book.returnDueDate+'T09:00:00Z');
  if (!Number.isFinite(target) || new Date(target).toISOString().slice(0,10)!==book.returnDueDate) return null;
  try {
    const clock = new Intl.DateTimeFormat('en-GB',{timeZone:book.returnDueZone||'UTC',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    let utc = target;
    for(let i=0;i<3;i++) {
      const part = Object.fromEntries(clock.formatToParts(utc).map(p=>[p.type,p.value]));
      const local = Date.UTC(+part.year,+part.month-1,+part.day,+part.hour,+part.minute);
      if(local===target) return utc;
      utc += target-local;
    }
  } catch { /* Older imports may contain an unsupported time zone. */ }
  return null;
}
function borrowedReminders({db,deliverAlert,now=Date.now}) {
  const queue=db.collection('borrowedBookReminderQueueV1');
  async function bookEvent(event) {
    const {uid,bookId}=event.params, before=event.data.before.data(), after=event.data.after.data();
    if(before?.borrowed===after?.borrowed && before?.returnDueDate===after?.returnDueDate && before?.returnDueZone===after?.returnDueZone) return;
    if(!before?.returnDueDate && !after?.returnDueDate) return;
    const job=queue.doc(createHash('sha256').update(uid+'/'+bookId).digest('hex'));
    await db.runTransaction(async tx=>{
      const book=(await tx.get(db.doc('users/'+uid+'/books/'+bookId))).data();
      const dueAt=reminderTime(book);
      if(dueAt===null || dueAt+15*3600000<=now()) tx.delete(job);
      else tx.set(job,{uid,bookId,date:book.returnDueDate,dueAt});
    });
  }
  async function flush() {
    const pending=await queue.where('dueAt','<=',now()).orderBy('dueAt').limit(100).get();
    const process=async job=>{
      const {uid,bookId,date,dueAt}=job.data();
      const book=(await db.doc('users/'+uid+'/books/'+bookId).get()).data();
      if(reminderTime(book)===dueAt && book.returnDueDate===date && now()<dueAt+15*3600000) {
        const title=notificationText(book.title);await deliverAlert({uid,kind:'borrowedDue',eventId:bookId+'/'+date,body:title?'“'+title+'” is due today.':undefined,route:{bookId}});
      }
      await db.runTransaction(async tx=>{
        const latest=await tx.get(job.ref);
        if(latest.exists && latest.updateTime.isEqual(job.updateTime)) tx.delete(job.ref);
      });
    };
    for(let i=0;i<pending.docs.length;i+=10){
      const results=await Promise.allSettled(pending.docs.slice(i,i+10).map(process));
      for(const result of results) if(result.status==='rejected') console.error('Borrowed-book reminder will retry.');
    }
  }
  return {bookEvent,flush};
}
module.exports={borrowedReminders,reminderTime};
