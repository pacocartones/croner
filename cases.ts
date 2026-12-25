// Seeded random jobs on a virtual clock: what the methods announce, against when the job really runs
import { Cron } from "./src/croner.ts";
const RealDate = Date;
let now = 0, id = 0;
let timers: { id: number; due: number; f: () => void }[] = [];
globalThis.Date = new Proxy(RealDate, {
  construct: (t, a, n) => Reflect.construct(t, a.length ? a : [now], n),
  get: (t, p, r) => p === "now" ? () => now : Reflect.get(t, p, r),
}) as DateConstructor;
globalThis.setTimeout = ((f: () => void, ms = 0) => {
  timers.push({ id: ++id, due: now + Math.max(0, ms), f });
  return id;
}) as unknown as typeof setTimeout;
globalThis.clearTimeout = ((x: number) => {
  timers = timers.filter((t) => t.id !== x);
}) as unknown as typeof clearTimeout;
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const iso = (d: Date | number | null | undefined) => d === null || d === undefined ? "none" : new RealDate(d).toISOString().slice(0, 19);
let seed = 1;
const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = <T>(a: T[]): T => a[Math.floor(rnd() * a.length)];
let sum = 0;
const hash = (s: string) => { for (let i = 0; i < s.length; i++) sum = (Math.imul(sum, 31) + s.charCodeAt(i)) | 0; };

type Plan = { pattern: string; opts: Record<string, unknown>; from: number; until: number; ask: number; triggers: number[]; pause?: [number, number]; late: (n: number) => number; inside?: boolean };
async function play(p: Plan) {
  now = p.from; timers = [];
  const ran: number[] = [], inside: [number, string][] = [];
  let said: string[] = [], one = "", iter = "", dated = "", back = "", running = false, live = 0;
  const job: Cron = new Cron(p.pattern, p.opts, (self: Cron) => {
    ran.push(now);
    if (p.inside) inside.push([ran.length, iso(self.nextRun())]);
  });
  const todo: { due: number; f: () => void }[] = p.triggers.map((due) => ({ due, f: () => { job.trigger(); live = ran.length; } }));
  if (p.pause) { todo.push({ due: p.pause[0], f: () => { job.pause(); } }, { due: p.pause[1], f: () => { job.resume(); } }); }
  let before = 0;
  todo.push({ due: p.ask, f: () => {
    before = ran.length;
    one = iso(job.nextRun());
    said = job.nextRuns(3).map(iso);
    const it = job.enumerate();
    iter = [it.next().value, it.next().value, it.next().value].filter(Boolean).map((d) => iso(d as Date)).join();
    const ms = job.msToNext();
    if (iso(ms === null ? null : now + ms) !== one) one += "!ms";
    dated = iso(job.nextRun(new RealDate(now))) + job.nextRuns(2, new RealDate(now)).map(iso).join();
    back = job.previousRuns(2).map(iso).join();
    running = job.isRunning();
  } });
  let n = 0;
  for (let i = 0; i < 12000 && ran.length < before + 4 + (p.inside ? 12 : 40); i++) {
    const next = [...timers, ...todo].sort((a, b) => a.due - b.due)[0];
    if (!next || next.due > p.until) break;
    now = Math.max(now, next.due);
    const t = todo.indexOf(next as never);
    if (t >= 0) todo.splice(t, 1);
    else { timers.splice(timers.indexOf(next as never), 1); now += p.late(n++); }
    next.f();
    await settle();
  }
  job.stop();
  const real = ran.slice(before, before + 3).map((t) => iso(Math.floor(t / 1000) * 1000));
  return { ran, real, said, one, iter, dated, back, running, inside };
}
function plan(kind: string): Plan {
  const zone = pick<Record<string, unknown>>([{ timezone: "UTC" }, { timezone: "Europe/Stockholm" }, { timezone: "America/New_York" }, { timezone: "Asia/Kolkata" }, { timezone: "Australia/Lord_Howe" }, { utcOffset: -210 }]);
  const day = pick([[2026, 2, 28], [2026, 9, 24], [2026, 2, 7], [2026, 9, 31], [2026, 3, 4], [2026, 9, 3], [2026, 0, 14], [2026, 11, 30]]);
  const from = RealDate.UTC(day[0], day[1], day[2], 20, 0, 0) + Math.floor(rnd() * 3600_000);
  const [pattern, interval] = pick<[string, number]>([
    ["* * * * * *", pick([3, 7, 60, 3600])], ["*/10 * * * * *", pick([10, 25, 60])], ["* * * * *", pick([60, 150, 3600])],
    ["*/20 * * * *", pick([1200, 3000, 3600])], ["0 * * * *", pick([3600, 5400, 7200])], ["30 0-3 * * *", pick([3600, 7200])], ["0,30 1,2,3 * * *", pick([1800, 5400])],
  ]);
  const unit = interval * 1000;
  const at = () => from + Math.floor(rnd() * unit * 5);
  const opts: Record<string, unknown> = { ...zone, interval, startAt: new RealDate(from + Math.floor((rnd() * 3 - 2) * unit)) };
  const triggers = Array.from({ length: kind === "no trigger" ? 0 : 1 + Math.floor(rnd() * 3) }, at);
  const ask = kind === "no trigger" ? at() : Math.max(...triggers) + 1 + Math.floor(rnd() * unit * (rnd() < 0.5 ? 0.2 : 2));
  let late: (n: number) => number = () => 0;
  const p: Plan = { pattern, opts, from, until: from + 86400_000 * 4, ask, triggers, late };
  if (kind === "stopAt") opts.stopAt = new RealDate(from + Math.floor((2 + rnd() * 6) * unit));
  if (kind === "maxRuns") opts.maxRuns = 1 + Math.floor(rnd() * 6);
  if (kind === "dayOffset") opts.dayOffset = pick([-1, 1]);
  if (kind === "paused") { const a = at(); p.pause = [a, a + Math.floor(rnd() * (p.ask - a > 0 ? p.ask - a : 1))]; if (p.pause[1] >= p.ask) p.ask = p.pause[1] + 1; }
  return p;
}
for (const kind of ["no trigger", "trigger", "stopAt", "maxRuns", "dayOffset", "paused"]) {
  seed = 2026; sum = 0;
  let total = 0, cut = 0, wrong = 0, sched = 0, dates = 0, other = 0; const show: string[] = [];
  for (let i = 0; i < 100; i++) {
    const p = plan(kind);
    let r;
    try { r = await play(p); } catch (e) { show.push("error " + (e as Error).message); continue; }
    total++;
    sum = 0; hash(r.ran.join()); sched = (Math.imul(sched, 33) + sum) | 0;
    sum = 0; hash(r.dated + r.back); dates = (Math.imul(dates, 33) + sum) | 0;
    if (r.one !== (r.said[0] ?? "none") || r.iter !== r.said.join()) other++;
    if (r.real.length < r.said.length && r.real.length > 0 && r.said.slice(0, r.real.length).join() === r.real.join()) cut++;
    else if (r.said.join() !== r.real.join()) {
      wrong++;
      if (show.length < 3) show.push(`{${p.pattern} ${JSON.stringify(p.opts)} trig ${p.triggers.map(iso)} pause ${p.pause?.map(iso)} ask ${iso(p.ask)} said ${r.said} ran ${r.real}}`);
    }
  }
  console.log(`random, ${kind}\t${wrong} of ${total} wrong; ${cut} right but the simulation ended before the third run; runs ${sched}; dated and previousRuns ${dates}; methods disagree ${other}; ${show.join(" ")}`);
}
const T = RealDate.UTC(2026, 0, 5, 9);
// The example of the text, with a function, and the same job with stopAt and with a clock that goes back
const F = { interval: 14 * 86400, startAt: "2026-01-02T09:00:00Z", timezone: "UTC" };
const day = (d: number, h: number) => RealDate.UTC(2026, 0, d, h);
for (const [name, more, back] of [["example", {}, 0], ["example, stopAt 29 January", { stopAt: "2026-01-29T12:00:00Z" }, 0], ["example, stopAt 28 January", { stopAt: "2026-01-28T00:00:00Z" }, 0], ["example, clock back a day", {}, 86400_000]] as [string, Record<string, unknown>, number][]) {
  now = day(15, 11); timers = [];
  const ran: string[] = [], seen: string[] = [];
  const job = new Cron("0 9 * * FRI", { ...F, ...more }, () => { ran.push(iso(now)); });
  now = day(15, 12); job.trigger(); await settle();
  now -= back;
  const look = (when: string) => seen.push(`${when} nextRun ${iso(job.nextRun())} isRunning ${job.isRunning()}`);
  look("after trigger");
  let a = false, b = false;
  while (timers.length && now < day(31, 0)) {
    const t = timers.sort((x, y) => x.due - y.due).shift()!;
    now = Math.max(now, t.due); t.f(); await settle();
    if (!a && now > day(15, 13)) { a = true; look("15 January 13:00"); }
    if (!b && now > day(16, 10)) { b = true; look("16 January 10:00"); }
  }
  if (!b) look("at the end");
  console.log(`${name}\t${seen.join("; ")}; ran ${ran.join(" ")}`);
  job.stop();
}
// A job without a function, a job that never ran, and the last allowed run
now = T + 100_000; timers = [];
const O = { interval: 3600, startAt: new RealDate(T), timezone: "UTC" };
const bare = new Cron("*/20 * * * *", O);
console.log(`never ran\t${bare.nextRuns(3).map(iso)} ${bare.msToNext()}`);
await bare.trigger();
console.log(`no function, triggered\t${bare.nextRuns(3).map(iso)} isRunning ${bare.isRunning()} previousRuns ${bare.previousRuns(2).map(iso)}`);
const last = new Cron("*/20 * * * *", { ...O, maxRuns: 1 });
await last.trigger();
console.log(`maxRuns 1, triggered\t${last.nextRuns(3).map(iso)} left ${last.runsLeft()}`);
const gone = new Cron("*/20 * * * *", O, () => {});
await gone.trigger(); gone.stop();
console.log(`stopped after a trigger\t${iso(gone.nextRun())} ${gone.msToNext()}`);
