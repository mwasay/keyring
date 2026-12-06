// Builds peeps/busts.json: black and white Open Peeps (CC0 art by Pablo Stanley,
// MIT code from github.com/opeepsfun/open-peeps). Busts for the crowd's front rows,
// full standing bodies for the people further away. Usage: node scripts/peeps.mjs <open-peeps lib dir>
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const L = process.argv[2];
const names = d => readdirSync(`${L}/${d}`).filter(f => f.endsWith('.tsx')).map(f => f.slice(0, -4)).sort();
const skip = /Mask|Monster|Cyclops|Rage|Angry|Fang|Killer|Hazardous|Doc|Color(Bun|Medium)|FullColor|HatHip/;
const pick = d => names(d).filter(n => !skip.test(n));
const P = { effigy: pick('body/effigy'), standing: pick('body/standing'), head: pick('head'), face: pick('face'), accessory: pick('accessory'), beard: pick('beard') };
let seed = 7; const rnd = n => (seed = (seed * 16807) % 2147483647) % n;
const imports = [], map = [];
for (const [d, list] of [['body/effigy', P.effigy], ['body/standing', P.standing], ['head', P.head], ['face', P.face], ['accessory', P.accessory], ['beard', P.beard]])
  for (const n of list) { const v = (d + '_' + n).replace('/', '_'); imports.push(`import ${v} from '${L}/${d}/${n}';`); map.push(`'${d}/${n}':${v}`); }
const src = readFileSync(`${L}/Effigy.tsx`, 'utf8').replace(/require\(`\.\/(\w+(?:\/\w+)?)\/\$\{(\w+)\.type\}`\)\?\.default/g, 'R(`$1/${$2.type}`)');
// Full body: same head rig, standing body shifted under it, taller view box. Both start at y 60.
// Extra headroom so tall hair (afros, buns, mohawks) is not cut flat by the frame.
const bust = src.replace(/viewBox='[^']*'/, "viewBox='184 60 940 1280'");
const standing = src.replace(/export const Effigy/, 'export const Standing')
  .replace(/viewBox='[^']*'/, "viewBox='82 60 1450 3067'").replace("translate(147, 639) scale(1 1)", "translate(-168, 577) scale(1 1)")
  .replace('R(`body/effigy/${body.type}`)', 'R(`body/standing/${body.type}`)');
const cast = (kind, n) => Array.from({ length: n }, (_, i) => {
  const c = { kind, body: { type: (kind === 'bust' ? P.effigy : P.standing)[i % (kind === 'bust' ? P.effigy : P.standing).length], options: { skinColor: '#fff', topColor: rnd(4) ? '#fff' : '#000', pantsColor: rnd(3) ? '#000' : '#fff' } },
    head: { type: P.head[rnd(P.head.length)], options: { skinColor: '#fff' } }, face: { type: P.face[rnd(P.face.length)], options: {} } };
  if (!rnd(3)) c.accessory = { type: P.accessory[rnd(P.accessory.length)], options: {} };
  if (!rnd(5)) c.beard = { type: P.beard[rnd(P.beard.length)], options: {} };
  return c;
});
const list = [...cast('bust', 20), ...cast('full', 22)];
for (const [file, code] of [['peeps-bust.tsx', bust], ['peeps-full.tsx', standing]]) {
  const comp = file.includes('bust') ? 'Effigy' : 'Standing', kind = file.includes('bust') ? 'bust' : 'full';
  writeFileSync(file, `${imports.join('\n')}\nconst M:any={${map.join(',')}};const R=(k:string)=>M[k];\n${code}
import {renderToStaticMarkup} from 'react-dom/server';
process.stdout.write(JSON.stringify(${JSON.stringify(list.filter(c => c.kind === kind))}.map((c:any)=>renderToStaticMarkup(React.createElement(${comp},c)))));`);
  execFileSync('npx', ['esbuild', file, '--bundle', '--platform=node', `--outfile=/tmp/${file}.cjs`, '--log-level=error'], { stdio: 'inherit' });
}
const run = f => JSON.parse(execFileSync('node', [`/tmp/${f}.cjs`], { maxBuffer: 64 << 20 }).toString());
const svgs = [...run('peeps-bust.tsx'), ...run('peeps-full.tsx')]
  .map(s => s.replace(/ width="[^"]*px" height="[^"]*px"/, '').replace(/ id="[^"]*"/g, '')
    .replace(/fill="(?!#000"|#fff"|none")[^"]*"/gi, 'fill="#fff"')
    .replace(/-?\d*\.\d+/g, m => String(Math.round(+m))).replace(/(\d) -/g, '$1-'));
mkdirSync('peeps', { recursive: true });
writeFileSync('peeps/busts.json', JSON.stringify(svgs));
console.log(svgs.length, 'figures', JSON.stringify(svgs).length, 'bytes');
