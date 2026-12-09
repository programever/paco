// Turns race files from races/ back into GPX: the track, plus every checkpoint as a waypoint with its km.
// Usage: node tools/race-to-gpx.mjs races/<id>.json ...   (writes races/gpx/<id>.gpx for each)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const radians = (d) => (d * Math.PI) / 180;
const haversineKm = (a, b) => {
  const q =
    Math.sin(radians(b.lat - a.lat) / 2) ** 2 +
    Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(radians(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(q));
};
const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function toGpx(race) {
  const samples = race.route.samples;
  const kmSoFar = [0];
  for (let i = 1; i < samples.length; i++) kmSoFar.push(kmSoFar[i - 1] + haversineKm(samples[i - 1], samples[i]));
  const at = (km) => samples[Math.max(0, kmSoFar.findIndex((d) => d >= km))] ?? samples[samples.length - 1];
  const point = (tag, p, inner) => `<${tag} lat="${p.lat}" lon="${p.lon}"><ele>${p.ele}</ele>${inner}</${tag}>`;
  const waypoints = race.checkpoints.map((c) => {
    const label = c.role === 'start' ? c.name : `${c.id}. ${c.name}`;
    return '  ' + point('wpt', at(c.km), `<name>${escape(label)}</name><desc>km ${Number(c.km).toFixed(1)}</desc>`);
  });
  const track = samples.map((p) => '      ' + point('trkpt', p, ''));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Paco" xmlns="http://www.topografix.com/GPX/1/1">',
    `  <metadata><name>${escape(race.name)}</name></metadata>`,
    ...waypoints,
    `  <trk><name>${escape(race.name)}</name><trkseg>`,
    ...track,
    '  </trkseg></trk>',
    '</gpx>',
    '',
  ].join('\n');
}

const folder = join('races', 'gpx');
mkdirSync(folder, { recursive: true });
for (const file of process.argv.slice(2)) {
  const out = join(folder, basename(file, '.json') + '.gpx');
  writeFileSync(out, toGpx(JSON.parse(readFileSync(file, 'utf8'))));
  console.log(out);
}
