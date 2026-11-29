import { test, after } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { sdkFixture } from "../test-support/sdkFixture.js";

const originalFetch=globalThis.fetch;
process.env.BOT_TOKEN="999:fixture-token";
process.env.BOT_API_TOKEN="fixture-service-token-".repeat(3);
process.env.BACKEND_URL="http://backend.invalid";
process.env.LOG="false";
const {createTelegramIntegration}=await import("../src/integration.js");
const {runBot}=await import("../src/lifecycle.js");
const {memoryReminderHistory}=await import("../test-support/reminderHistory.js");
after(()=>{globalThis.fetch=originalFetch;});

for (const signal of ["SIGINT","SIGTERM"]) {
  test(`${signal} stops real polling, destroys the scheduler and removes signal listeners`,async()=>{
    let pollStarted;
    const started=new Promise(resolve=>{pollStarted=resolve;});
    const f=sdkFixture(createTelegramIntegration,{telegramOverride:async(method,_params,init)=>{
      if (method!=="getUpdates") return;
      pollStarted();
      return new Promise((_resolve,reject)=>{
        const abort=()=>reject(new DOMException("Fixture shutdown","AbortError"));
        if (init.signal.aborted) abort();
        else init.signal.addEventListener("abort",abort,{once:true});
      });
    }});
    const signals=new EventEmitter();
    let schedules=0;
    let destroyed=0;
    let catchUps=0;
    const running=runBot(f,{signals,createSchedule:client=>{
      assert.equal(client,f.client);schedules++;
      return {startCatchUp(){catchUps++;},async close(){destroyed++;}};
    }});
    await started;
    assert.equal(f.bot.isRunning(),true);
    assert.equal(schedules,1);
    assert.equal(catchUps,1,"startup runs today's reminder catch-up once");
    signals.emit(signal);
    await running;
    assert.equal(f.bot.isRunning(),false);
    assert.equal(destroyed,1);
    assert.equal(signals.listenerCount("SIGINT"),0);
    assert.equal(signals.listenerCount("SIGTERM"),0);
    assert.equal(f.flows.entries.size,0);
    assert.equal(f.telegramCalls.some(c=>c.method==="close"),false);
  });
}

test("fatal real SDK polling rejection tears down resources and propagates",async()=>{
  const f=sdkFixture(createTelegramIntegration,{telegramOverride:async method=>{
    if (method==="getUpdates") return Response.json({ok:false,error_code:401,description:"Fixture unauthorized"},{status:401});
  }});
  const signals=new EventEmitter();let destroyed=0;
  await assert.rejects(runBot(f,{signals,createSchedule:()=>({async close(){destroyed++;}})}),{errorCode:401});
  assert.equal(destroyed,1);
  assert.equal(f.bot.isRunning(),false);
  assert.equal(signals.listenerCount("SIGTERM"),0);
});

test("real CLI entrypoint exits nonzero on fatal polling and redacts SDK error text",async()=>{
  const entry=fileURLToPath(new URL("../src/server.js",import.meta.url));
  const script=`
    process.env.BOT_TOKEN="999:fixture-never-log-token";
    process.env.BOT_API_TOKEN="fixture-service-token-".repeat(3);
    process.env.LOG="false";
    globalThis.fetch=async url=>{
      const method=new URL(url).pathname.split("/").at(-1);
      if(method==="getMe") return Response.json({ok:true,result:{id:999,is_bot:true,first_name:"Fixture",username:"fixture_bot"}});
      if(method==="getUpdates") return Response.json({ok:false,error_code:401,description:"fixture-never-log-token"},{status:401});
      throw new Error("Unexpected external request");
    };
    process.argv[1]=${JSON.stringify(entry)};
    await import(${JSON.stringify(new URL("../src/server.js",import.meta.url).href)});
  `;
  const childEnvironment = { ...process.env };
  delete childEnvironment.NODE_TEST_CONTEXT;
  await assert.rejects(promisify(execFile)(process.execPath,["--input-type=module","--eval",script],{timeout:5000,env:childEnvironment}),error=>{
    assert.equal(error.code,1);
    assert.equal(error.killed,false);
    assert.match(error.stderr,/Telegram bot stopped/);
    assert.doesNotMatch(error.stderr,/fixture-never-log-token|https:\/\/api.telegram.org/);
    return true;
  });
});

test("SIGTERM during a reminder run waits for its sends before closing the bot",async()=>{
  const {default:SchedulesEveryday}=await import("../src/schedules/schedules_everyday.js");
  let pollStarted;
  const started=new Promise(resolve=>{pollStarted=resolve;});
  const f=sdkFixture(createTelegramIntegration,{telegramOverride:async(method,_params,init)=>{
    if (method!=="getUpdates") return;
    pollStarted();
    return new Promise((_resolve,reject)=>{
      const abort=()=>reject(new DOMException("Fixture shutdown","AbortError"));
      if (init.signal.aborted) abort();
      else init.signal.addEventListener("abort",abort,{once:true});
    });
  }});
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  let fire;
  const reminderSends=[];
  const signals=new EventEmitter();
  let settled=false;
  const running=runBot(f,{signals,createSchedule:client=>new SchedulesEveryday({
    // Record sends that go through the real client facade.
    sendMessage:(...args)=>{reminderSends.push(args[0]);return client.sendMessage(...args);},
  },{
    now:()=>new Date("2026-11-04T12:00:00Z"),
    // 12:00 UTC is 09:00 in Belem, so startup catch-up begins this same run;
    // the history makes the later fire() share it instead of sending twice.
    ...memoryReminderHistory(),
    loadAgendas:async()=>{await gate;return [{id:"bill-1",date:"04/11/2026",chatId:-10,title:"Test",amount:"10.00",description:"Test",bank:"Test",pix:"fake-key"}];},
    schedule:(_expr,fn)=>{fire=fn;return {destroy(){}};},
  })}).finally(()=>{settled=true;});
  await started;
  fire();
  signals.emit("SIGTERM");
  await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(settled,false,"shutdown waits for the reminder run");
  release();
  await running;
  assert.equal(reminderSends.length,1,"the reminder was sent before teardown completed");
  assert.equal(f.telegramCalls.filter(c=>c.method==="sendMessage").length,1);
});
