import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
// Prevent the pre-fix constructor from starting a real timer or HTTP request.
const hooks=registerHooks({resolve(specifier,context,next) {
  let source;
  if (specifier==="node-cron") source="export default { schedule() {} };";
  if (specifier.endsWith("/api/backendClient.js")) source="export const getAllAgendaPayment = next => next([]); export const getAllAgendaPayments = async () => []; export const claimReminder = async () => { throw new Error(\"inject claim\"); }; export const releaseReminder = async () => {};";
  if (source) return {url:`data:text/javascript,${encodeURIComponent(source)}`,shortCircuit:true};
  return next(specifier,context);
}});
const {default:SchedulesEveryday}=await import("../src/schedules/schedules_everyday.js");
hooks.deregister();
const { memoryReminderHistory } = await import("../test-support/reminderHistory.js");

function fixture(date, agendas, { failChat, history = memoryReminderHistory() } = {}) {
  const messages=[];
  let scheduled;
  let clock = new Date(date);
  const scheduler=new SchedulesEveryday({async sendMessage(chat,text,options) {
    if (chat===failChat) throw new Error("Disposable Telegram failure");
    messages.push({chat,text,options});
  }},{now:()=>clock,loadAgendas:async()=>agendas,
    schedule:(...args)=>{scheduled=args;},claim:history.claim,release:history.release});
  return {scheduler,messages,history,setNow:(iso)=>{clock=new Date(iso);},get scheduled(){return scheduled;}};
}
// Each sample bill gets its own id: the reminder history is keyed by bill and day.
let nextBillId = 0;
const agenda=(date,extra={})=>({id:`bill-${++nextBillId}`,date,chatId:-10,title:"Test",amount:"10.00",description:"Test",bank:"Test",pix:"fake-key",...extra});

test("cron schedules at 09:00 in America/Belem",()=>{
  const f=fixture("2026-11-04T12:00:00Z",[]);
  assert.equal(f.scheduled[0],"0 9 * * *");
  assert.equal(f.scheduled[2].timezone,"America/Belem");
});

test("reminders cross month/year and leap-day boundaries",async()=>{
  for (const [today,due] of [["2026-11-30T12:00:00Z","01/12/2026"],["2026-12-31T12:00:00Z","01/01/2027"],["2028-02-28T12:00:00Z","29/02/2028"],["2028-02-29T12:00:00Z","01/03/2028"]]) {
    const f=fixture(today,[agenda(due)]);
    await f.scheduler._checkIfNeedToNotify();
    assert.equal(f.messages.length,1);
    assert.match(f.messages[0].text,/Faltam 1 dia/);
  }
});

test("calendar date uses Belem rather than UTC and preserves 3/2/1/0 lead times",async()=>{
  const f=fixture("2026-12-01T01:00:00Z",[0,1,2,3,4].map(day=>agenda(day===0?"30/11/2026":`0${day}/12/2026`)));
  await f.scheduler._checkIfNeedToNotify();
  assert.equal(f.messages.length,4);
  assert.match(f.messages[0].text,/Hoje/);
});

test("paid and invalid bills are skipped; one failed chat does not stop others",async()=>{
  const f=fixture("2026-11-04T12:00:00Z",[
    agenda("04/11/2026",{isFullyPaid:true}),agenda("04/11/2026",{isPaid:true}),
    agenda("31/02/2026"),agenda("04/11/2026",{chatId:-20}),agenda("2026-11-04",{messageThreadId:77}),
  ],{failChat:-20});
  await f.scheduler._checkIfNeedToNotify();
  assert.equal(f.messages.length,1);
  assert.equal(f.messages[0].options.message_thread_id,77);
});

// Task 14: reminder history (agreed policy: never duplicate).
test("reruns and restarts on the same day send nothing twice; the next day sends again",async()=>{
  const records=[agenda("05/11/2026")];
  const history=memoryReminderHistory();
  const first=fixture("2026-11-04T12:00:00Z",records,{history});
  await first.scheduler._checkIfNeedToNotify(); await first.scheduler._checkIfNeedToNotify();
  assert.equal(first.messages.length,1, "a rerun on the same day is skipped");
  const restarted=fixture("2026-11-04T18:00:00Z",records,{history}); // same backend history
  await restarted.scheduler._checkIfNeedToNotify();
  assert.equal(restarted.messages.length,0, "a restart on the same day is skipped");
  restarted.setNow("2026-11-05T12:00:00Z");
  await restarted.scheduler._checkIfNeedToNotify();
  assert.equal(restarted.messages.length,1, "the due-day reminder the next day is new");
  assert.match(restarted.messages[0].text,/Hoje/);
  assert.deepEqual(history.calls.filter(([op])=>op==="claim").map(([,id,day,left])=>[id,day,left]),
    [[records[0].id,"2026-11-04",1],[records[0].id,"2026-11-04",1],[records[0].id,"2026-11-04",1],[records[0].id,"2026-11-05",0]]);
});

test("a failed send releases its claim so a later run retries and delivers once",async()=>{
  const bill=agenda("04/11/2026",{chatId:-30});
  const history=memoryReminderHistory();
  const failing=fixture("2026-11-04T12:00:00Z",[bill],{failChat:-30,history});
  await failing.scheduler._checkIfNeedToNotify();
  assert.equal(history.claimed.size,0,"the claim was released");
  const retry=fixture("2026-11-04T12:30:00Z",[bill],{history});
  await retry.scheduler._checkIfNeedToNotify(); await retry.scheduler._checkIfNeedToNotify();
  assert.equal(retry.messages.length,1);
});

test("if the backend cannot record a claim, the reminder is not sent",async()=>{
  const f=fixture("2026-11-04T12:00:00Z",[agenda("04/11/2026")],{history:memoryReminderHistory({failClaims:true})});
  await f.scheduler._checkIfNeedToNotify();
  assert.equal(f.messages.length,0);
  assert.equal(f.history.calls.some(([op])=>op==="release"),false);
});

test("if releasing after a failed send fails, the reminder is not retried that day",async()=>{
  const bill=agenda("04/11/2026",{chatId:-30});
  const history=memoryReminderHistory({failReleases:true});
  const failing=fixture("2026-11-04T12:00:00Z",[bill],{failChat:-30,history});
  await failing.scheduler._checkIfNeedToNotify();
  const later=fixture("2026-11-04T13:00:00Z",[bill],{history});
  await later.scheduler._checkIfNeedToNotify();
  assert.equal(later.messages.length,0,"the claim stayed, so nothing is resent");
});

test("startup catch-up runs only from 09:00 Belem and never duplicates the 09:00 job",async()=>{
  const records=[agenda("05/11/2026")];
  const early=fixture("2026-11-04T11:59:00Z",records); // 08:59 in Belem
  assert.equal(early.scheduler.startCatchUp(),null);
  assert.equal(early.messages.length,0);
  const late=fixture("2026-11-04T12:30:00Z",records); // 09:30 in Belem
  await late.scheduler.startCatchUp();
  assert.equal(late.messages.length,1,"today's missed reminder is sent");
  await late.scheduler._run(); // the regular job later the same day
  assert.equal(late.messages.length,1);
});

test("overlapping runs share one run instead of sending in parallel",async()=>{
  const f=fixture("2026-11-04T12:30:00Z",[agenda("05/11/2026")]);
  const [a,b]=[f.scheduler._run(),f.scheduler._run()];
  assert.equal(a,b);
  await a;
  assert.equal(f.messages.length,1);
  assert.equal(f.history.calls.filter(([op])=>op==="claim").length,1);
});

// Shutdown must not cut a reminder run short (see SchedulesEveryday.close).
function gatedScheduler() {
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  const sent=[];
  let fire;
  let destroyed=0;
  const scheduler=new SchedulesEveryday({async sendMessage(chat){sent.push(chat);}},{
    now:()=>new Date("2026-11-04T12:00:00Z"),
    // The run stays "in progress" until the test releases the gate.
    loadAgendas:async()=>{await gate;return [agenda("04/11/2026")];},
    schedule:(_expr,fn)=>{fire=fn;return {destroy(){destroyed++;}};},
    ...memoryReminderHistory(),
  });
  return {scheduler,sent,release,fire:()=>fire(),get destroyed(){return destroyed;}};
}

test("close waits for an in-progress reminder run before resolving",async()=>{
  const f=gatedScheduler();
  f.fire();
  let closed=false;
  const closing=f.scheduler.close().then(()=>{closed=true;});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.destroyed,1,"no new runs are scheduled once closing starts");
  assert.equal(closed,false,"close must not resolve while reminders are still sending");
  f.release();
  await closing;
  assert.deepEqual(f.sent,[-10],"the in-progress run finished its sends");
  assert.equal(f.scheduler.currentRun,null);
});

test("close gives up after its timeout so a hung run cannot block shutdown",async()=>{
  const f=gatedScheduler();
  f.fire();
  await f.scheduler.close({timeoutMs:10});
  assert.equal(f.sent.length,0);
  f.release();
});

test("close without a run in progress only stops future runs",async()=>{
  const f=gatedScheduler();
  await f.scheduler.close();
  assert.equal(f.destroyed,1);
  assert.equal(f.sent.length,0);
});
