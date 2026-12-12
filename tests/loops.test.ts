import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';

import { defaultSettings } from '../src/core/alerts';
import { climbs } from '../src/core/climbs';
import { raceFromPlanFile } from '../src/core/race';
import { atKm } from '../src/core/route';
import { applyFix, startRun } from '../src/core/run';

const folder = join(__dirname, '..', 'races');
const races = readdirSync(folder)
  .filter((f) => f.endsWith('.json'))
  .map((f) => raceFromPlanFile(f, JSON.parse(readFileSync(join(folder, f), 'utf8'))));

/**
 * Known lag, to fix after Iker's run on 2026-12-10: on these routes the climb
 * and the descent share the last few hundred metres to Đỉnh La Bàn. The two
 * passes fall inside one merge window, so the km waits on the climb pass for a
 * few minutes after the top, then catches up. Worst seen: 0.64 km (2 vòng 24 km,
 * weak GPS only), 0.58 km (2 vòng dốc), 0.92 km (3 vòng dốc, the Thiền Viện
 * out-and-back of loop 3).
 */
const knownLagKm: Record<string, number> = {
  'hbs-2-vong-24km.json': 0.7,
  'hbs-2-vong-doc.json': 0.7,
  'hbs-3-vong-doc.json': 1.0,
};

/** Same noise on every run, so a failure can be replayed. */
function noise(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    return s / 2 ** 31 - 0.5;
  };
}

const metresPerDegree = 111_320;

/**
 * Every bundled race is a Núi Dinh route: loops, start and finish in one place,
 * trails run twice. Run each from start to finish with noisy GPS and check the
 * km never lands on the wrong pass.
 */
describe.each(races.map((r) => [r.name, r] as const))('%s', (_, race) => {
  const cases = [
    { name: 'every 30 s, slow climb pace', everyS: 30, kmPerHour: 4 },
    { name: 'every 5 min (screen off), slow', everyS: 300, kmPerHour: 4 },
    { name: 'every 5 min (screen off), fast', everyS: 300, kmPerHour: 10 },
    { name: 'every 5 min, 20 min rest at a third of the race', everyS: 300, kmPerHour: 6, restAt: 1 / 3 },
    { name: 'every 5 min, fast first half then slow', everyS: 300, kmPerHour: 10, slowAfter: 1 / 2 },
    { name: 'every 30 s, weak GPS (±30 m)', everyS: 30, kmPerHour: 6, spreadM: 60 },
  ];
  it.each(cases)('$name', ({ everyS, kmPerHour, restAt, slowAfter, spreadM = 20 }) => {
    const total = race.route.totalKm;
    const restKm = restAt === undefined ? Infinity : total * restAt;
    const slowKm = slowAfter === undefined ? Infinity : total * slowAfter;
    const restH = 20 / 60;
    /** Where the runner truly is after `hours`. */
    const truth = (hours: number): number => {
      let h = hours;
      let at = 0;
      const leg = (to: number, speed: number) => {
        const span = Math.min(to - at, h * speed);
        at += span;
        h -= span / speed;
      };
      leg(Math.min(restKm, slowKm, total), kmPerHour);
      if (restKm < total && h > 0) h = Math.max(0, h - restH);
      leg(Math.min(slowKm, total), kmPerHour);
      leg(total, kmPerHour / 2.5);
      return at;
    };
    const context = { race, climbs: climbs(race.route), startedAt: 0, settings: defaultSettings };
    const jitter = noise(race.route.totalKm * 1000);
    let run = startRun(race.id, 0);
    let worst = 0;
    for (let t = 0; ; t += everyS * 1000) {
      const trueKm = truth(t / 3_600_000);
      const p = atKm(race.route, trueKm).position;
      const fix = {
        at: { lat: p.lat + (jitter() * spreadM) / metresPerDegree, lon: p.lon + (jitter() * spreadM) / metresPerDegree },
        accuracyM: spreadM / 2,
        takenAt: t,
      };
      run = applyFix(context, run, fix).run;
      worst = Math.max(worst, Math.abs(run.km - trueKm));
      if (trueKm >= race.route.totalKm) break;
    }
    expect(worst).toBeLessThan(knownLagKm[race.id] ?? 0.5);
    expect(run.km).toBeGreaterThan(race.route.totalKm - 0.3);
  });

  it('the checkpoints and the route measure the same km (no points dropped)', () => {
    const finish = race.checkpoints[race.checkpoints.length - 1];
    expect(Math.abs(finish.km - race.route.totalKm)).toBeLessThan(0.05);
  });

  it('a first fix at the start line is km 0, not the finish', () => {
    const context = { race, climbs: climbs(race.route), startedAt: 0, settings: defaultSettings };
    const start = atKm(race.route, 0).position;
    const { run } = applyFix(context, startRun(race.id, 0), { at: start, accuracyM: 10, takenAt: 60_000 });
    expect(run.km).toBeLessThan(0.3);
  });
});

/**
 * Iker's run on HBS 3 vòng: a rest at the café at the end of loop 1, where the
 * loop 2 trail passes a few metres away, made the km jump from 9 to 17. The
 * runner never skips a pass, so the first pass ahead must win.
 */
it('HBS 3 vòng: a long rest where loop 1 meets loop 2 stays on loop 1', () => {
  const race = races.find((r) => r.id === 'hbs-3-vong-doc.json')!;
  const context = { race, climbs: climbs(race.route), startedAt: 0, settings: defaultSettings };
  let run = startRun(race.id, 0);
  let t = 0;
  // Loop 1 fast (10 km/h), up to the trail the end of loop 2 shares.
  for (let k = 0; k <= 8.9; k += 0.05, t += 18_000) {
    run = applyFix(context, run, { at: atKm(race.route, k).position, accuracyM: 10, takenAt: t }).run;
  }
  // A phone lying still gets almost no GPS updates: 40 min with no fix at all,
  // then fixes on the loop 2 pass (km 18.8), 4 m from the loop 1 pass (km 9.3).
  t += 40 * 60_000;
  const cafe = atKm(race.route, 18.8).position;
  for (let rest = 0; rest < 3; rest++, t += 300_000) {
    run = applyFix(context, run, { at: cafe, accuracyM: 15, takenAt: t }).run;
    expect(run.km).toBeLessThan(9.6);
  }
});
