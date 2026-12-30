// Makes src/data/bodyMap.json (which part of the 3D body belongs to which muscle) from the model's own metadata.
// node scripts/build-body-map.mjs <folder of human-muscle-rig-male-1.2.0>
import { readFileSync, writeFileSync } from 'node:fs';
const meta = JSON.parse(readFileSync(`${process.argv[2]}/human-muscle-rig.json`, 'utf8'));
const G = Object.fromEntries(meta.groups.map((g) => [g.id, g.structures])), both = (...x) => x.flatMap((b) => [`${b}_r`, `${b}_l`]);
const MAP = {
  chest: both('pectoralis_major_sternocostal', 'pectoralis_major_abdominal'), upperChest: both('pectoralis_major_clavicular'),
  frontDelts: both('deltoid_anterior'), sideDelts: both('deltoid_lateral'), rearDelts: both('deltoid_posterior'),
  biceps: both('biceps_brachii_long', 'biceps_brachii_short', 'brachialis'), triceps: G.triceps, forearms: [...G.forearm_flexors, ...G.forearm_extensors],
  lats: G.lats, upperBack: [...G.traps, ...G.upper_back], lowerBack: [...both('erector_spinae', 'thoracolumbar_fascia')],
  abs: G.abs, obliques: G.obliques, glutes: both('gluteus_maximus'), abductors: both('gluteus_medius', 'gluteus_minimus', 'tensor_fasciae_latae'),
  adductors: G.adductors, quads: G.quads, hams: G.hamstrings, calves: G.calves,
};
const S = Object.fromEntries(meta.structures.map((s) => [s.id, s]));
const muscles = {}, owner = {};
for (const [m, ids] of Object.entries(MAP)) for (const id of ids) {
  if (!S[id]) throw new Error(`no ${id}`); if (owner[id]) throw new Error(`${id} is in ${owner[id]} and ${m}`);
  owner[id] = m; (muscles[m] ??= []).push(S[id].cell);
}
for (const p of meta.patches) if (owner[p.covering]) muscles[owner[p.covering]].push(p.cell); // a patch looks like the muscle it is on
const cells = (layer) => { const l = meta.layers.find((x) => x.id === layer), r = [l.cells, ...(l.moreCells ?? [])]; return r; };
const pose = meta.poses.stand ?? meta.poses.find((p) => p.name === 'stand' || p.id === 'stand');
const round = (a) => a.map((x) => +x.toFixed(5));
writeFileSync('src/data/bodyMap.json', JSON.stringify({ model: `${meta.name} ${meta.version}`, attribution: meta.attribution, palette: meta.palette, bones: cells('bones'), connective: cells('connective'), muscles,
  stand: { root: round(pose.rootTranslation), rotations: Object.fromEntries(Object.entries(pose.rotations).map(([k, q]) => [k, round(q)])) } }) + '\n');
console.log(Object.entries(muscles).map(([k, v]) => `${k} ${v.length}`).join(', '));
