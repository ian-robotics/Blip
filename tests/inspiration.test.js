import test from 'node:test';
import assert from 'node:assert/strict';
import { initInspiration } from '../js/ui/inspiration.js';
import { localInspirations } from '../js/services/inspiration.js';

function harness(t, request) {
  const previousDocument = globalThis.document;
  const previousNow = Date.now;
  const nodes = new Map();
  globalThis.document = Object.assign(new EventTarget(), {
    getElementById(id) {
      if (!nodes.has(id)) {
        const classes = new Set();
        nodes.set(id, Object.assign(new EventTarget(), {
          hidden: true,
          classList: {
            add: name => classes.add(name),
            remove: (...names) => names.forEach(name => classes.delete(name))
          },
          style: {},
          dataset: {},
          setAttribute(name, value) { this[name] = value; },
          querySelector: () => null,
          querySelectorAll: () => []
        }));
      }
      return nodes.get(id);
    }
  });
  let now = 100000;
  Date.now = () => now;
  t.after(() => { globalThis.document = previousDocument; Date.now = previousNow; });
  let id = 0;
  const jobs = new Map();
  const schedule = (fn, delay) => { jobs.set(++id, {fn, at:now+delay}); return id; };
  const advance = ms => {
    const end = now + ms;
    while (true) {
      const next = [...jobs].filter(([,job]) => job.at <= end).sort((a,b)=>a[1].at-b[1].at)[0];
      if (!next) break;
      now = next[1].at;
      jobs.delete(next[0]);
      next[1].fn();
    }
    now = end;
  };
  let state = {day:2, tasks:[], history:[]};
  const listeners = [];
  let added = 0;
  const store = {
    getState:()=>state,
    subscribe:fn=>listeners.push(fn),
    addTasks(tasks) { added += tasks.length; state.tasks.push(...tasks); listeners.forEach(fn=>fn(state,[])); }
  };
  let allowed = true;
  const ui = initInspiration(store, {request, schedule, cancel:id=>jobs.delete(id),
    canShow:()=>allowed, onOpen(){}, notify(){} });
  return {advance, ui, nodes, get added(){return added;}, get state(){return state;},
    allow:value=>{allowed=value;},
    skip() {state={...state,day:state.day+1,tasks:[]};listeners.forEach(fn=>fn(state,[{type:'day-advanced'}]));},
    reset() {listeners.forEach(fn=>fn(state,[{type:'reset'}]));}};
}
const suggestion = title => ({title,time:'',prio:'normal',kind:'inspiration',message:`Add ${title}?`,source:'groq'});

test('notifications appear after 7 and 14 seconds; clicking creates a task only once', async t => {
  const h = harness(t, async()=>[suggestion('First'),suggestion('Second')]);
  h.ui.start(h.state);
  await Promise.resolve();
  h.advance(6999);
  assert.equal(h.nodes.get('inspirationNotice').hidden,true);
  h.advance(1);
  assert.equal(h.nodes.get('inspirationMessage').textContent,'Add First?');
  h.nodes.get('inspirationAccept').onclick();
  h.nodes.get('inspirationAccept').onclick();
  assert.equal(h.added,1);
  h.advance(7000);
  assert.equal(h.nodes.get('inspirationMessage').textContent,'Add Second?');
});

test('skipping aborts old requests and resets both notification timers', async t => {
  const requests = [];
  const h = harness(t, (state,signal)=>new Promise(resolve=>requests.push({resolve,signal})));
  h.ui.start(h.state);
  h.advance(4000);
  h.skip();
  assert.equal(requests[0].signal.aborted,true);
  requests[0].resolve([suggestion('Stale')]);
  requests[1].resolve([suggestion('New day')]);
  await Promise.resolve();
  h.advance(6999);
  assert.equal(h.nodes.get('inspirationNotice').hidden,true);
  h.advance(1);
  assert.equal(h.nodes.get('inspirationMessage').textContent,'Add New day?');
  h.reset();
  h.advance(20000);
  assert.equal(h.nodes.get('inspirationNotice').hidden,true);
});

test('blocking dialogs defer notifications and existing reminders never duplicate tasks', async t => {
  const h = harness(t, async()=>[]);
  h.state.tasks.push({title:'Review notes',time:'',prio:'normal',scheduledDay:2,done:false});
  h.allow(false);
  h.ui.start(h.state);
  await Promise.resolve();
  h.advance(8000);
  assert.equal(h.nodes.get('inspirationNotice').hidden,true);
  h.allow(true);
  h.advance(1000);
  assert.equal(h.nodes.get('inspirationAccept').textContent,'✓ Got it');
  h.nodes.get('inspirationAccept').onclick();
  assert.equal(h.added,0);
});

test('local routines require completions on distinct days and exclude current tasks', () => {
  const task = {title:'Water plants',done:true};
  const state = {day:3,tasks:[],history:[{day:1,tasks:[task]},{day:2,tasks:[task]}]};
  assert.equal(localInspirations(state)[0].kind,'pattern');
  state.tasks.push({...task,done:false,scheduledDay:3});
  const result = localInspirations(state);
  assert.equal(result[0].kind,'reminder');
  assert.equal(result.filter(item=>item.title===task.title).length,1);
});

test('acknowledging a planning notice closes it without creating a task', async t => {
  const h = harness(t, async()=>[suggestion("Plan tmr's tasks")]);
  h.ui.start(h.state);
  await Promise.resolve();
  h.advance(7000);
  assert.equal(h.nodes.get('inspirationAccept').textContent,'✓ Got it');
  h.nodes.get('inspirationAccept').onclick();
  assert.equal(h.added,0);
  assert.equal(h.nodes.get('inspirationNotice').hidden,false);
  h.advance(220);
  assert.equal(h.nodes.get('inspirationNotice').hidden,true);
});

test('same-day restarts reuse Groq results and stop at three notifications', async t => {
  let requests = 0;
  const h = harness(t, async()=>{requests++;return [suggestion('First'),suggestion('Second')];});
  h.ui.start(h.state);
  await Promise.resolve();
  h.advance(14000);
  h.ui.start(h.state);
  h.advance(7000);
  assert.equal(h.nodes.get('inspirationNotice').hidden,false);
  assert.equal(h.nodes.get('inspirationMessage').textContent,'Add First?');
  h.nodes.get('inspirationDismiss').onclick();
  h.advance(2000);
  assert.equal(h.nodes.get('inspirationMessage').textContent,'Add Second?');
  h.nodes.get('inspirationDismiss').onclick();
  h.advance(5000);
  assert.equal(h.nodes.get('inspirationType').textContent,'Heads-up');
  h.nodes.get('inspirationDismiss').onclick();
  h.ui.start(h.state);
  h.advance(21000);
  assert.equal(h.nodes.get('inspirationNotice').hidden,true);
  assert.equal(requests,1);
});

test('only concrete Groq inspiration can create tasks; reminders and patterns are dismiss-only', async t => {
  const h = harness(t, async()=>[{...suggestion('Review notes'),kind:'reminder'},
    {...suggestion('Water plants'),kind:'pattern'}]);
  h.state.tasks.push({title:'Review notes',time:'',prio:'normal',scheduledDay:2,done:false});
  h.ui.start(h.state);
  await Promise.resolve();
  for (let i=0;i<2;i++) {
    h.advance(7000);
    assert.equal(h.nodes.get('inspirationAccept').textContent,'✓ Got it');
    h.nodes.get('inspirationAccept').onclick();
    assert.equal(h.added,0);
  }
});

test('empty days prioritize Groq task inspirations and display a third at 21 seconds', async t => {
  const h = harness(t, async()=>[
    {...suggestion('Planning notice'), kind:'notice'}, suggestion('Review lecture notes'), suggestion('Practice vocabulary')
  ]);
  h.state.tasks.push({title:'Future task',scheduledDay:5,done:false});
  h.ui.start(h.state);
  await Promise.resolve();
  h.advance(7000);
  assert.equal(h.nodes.get('inspirationMessage').textContent,'Add Review lecture notes?');
  assert.equal(h.nodes.get('inspirationAccept').textContent,'✓ Add task');
  h.nodes.get('inspirationDismiss').onclick();
  h.advance(7000);
  assert.equal(h.nodes.get('inspirationMessage').textContent,'Add Practice vocabulary?');
  h.nodes.get('inspirationDismiss').onclick();
  h.advance(6999);
  assert.equal(h.nodes.get('inspirationMessage').textContent,'Add Practice vocabulary?');
  h.advance(1);
  assert.equal(h.nodes.get('inspirationMessage').textContent,'Add Planning notice?');
  assert.equal(h.nodes.get('inspirationAccept').textContent,'✓ Got it');
});

test('from Day 3 the first notice is an exact historical task even with current tasks', async t => {
  const h = harness(t, async()=>[
    {...suggestion('Reminder'),kind:'reminder'}, suggestion('Related but different'), suggestion('Study chapter 2')
  ]);
  h.state.day=3;
  h.state.tasks.push({title:'Reminder',done:false,scheduledDay:3});
  h.state.history=[{day:1,tasks:[{title:'Study chapter 2',done:false}]}];
  h.ui.start(h.state);
  await Promise.resolve();
  h.advance(7000);
  assert.equal(h.nodes.get('inspirationMessage').textContent,'Add Study chapter 2?');
  assert.equal(h.nodes.get('inspirationAccept').textContent,'✓ Add task');
});

test('Day 3 waits for Groq so a local notice cannot displace the historical first slot', async t => {
  let resolve;
  const h = harness(t, ()=>new Promise(done=>{resolve=done;}));
  h.state.day=3;
  h.state.history=[{day:2,tasks:[{title:'Read lecture notes',done:false}]}];
  h.ui.start(h.state);
  h.advance(8000);
  assert.equal(h.nodes.get('inspirationNotice').hidden,true);
  resolve([suggestion('Read lecture notes')]);
  await Promise.resolve();
  h.advance(1000);
  assert.equal(h.nodes.get('inspirationMessage').textContent,'Add Read lecture notes?');
});
