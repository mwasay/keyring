// Builds peeps/busts.json: black and white Open Peeps busts (CC0 art by Pablo Stanley,
// MIT code from github.com/opeepsfun/open-peeps). Usage: node scripts/peeps.mjs <open-peeps lib dir>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const L = process.argv[2];
const bodies = 'BlazerBlackTee ButtonShirt Coffee Explaining GymShirt Hoodie Jacket PoloSweater ShirtCoat SportyTee StripedTee Tee TeeArmsCrossed Turtleneck'.split(' ');
const heads = 'Afro Bangs BantuKnots Beanie Bun Cornrows DreadsOne FlatTop GrayShort Hijab LongAfro LongBangs LongCurly LongHair MediumBangs MediumStraight Mohawk Pomp ShortOne ShortThree Turban Twists Wavy NoHairTwo'.split(' ');
const faces = 'Calm Smile BigSmile Cheeky Awe Driven Cute SmileTeeth Solemn Explaining Serious EyesClosed'.split(' ');
const acc = 'Glasses GlassesTwo GlassesFour Sunglasses Eyepatch'.split(' ');
const beards = 'Goatee FullMedium MustacheThin Chin'.split(' ');
const parts = [['body/effigy', bodies], ['head', heads], ['face', faces], ['accessory', acc], ['beard', beards]];
const imports = [], map = [];
for (const [d, names] of parts) for (const n of names) {
  const v = (d + '_' + n).replace('/', '_');
  imports.push(`import ${v} from '${L}/${d}/${n}';`); map.push(`'${d}/${n}':${v}`);
}
const effigy = readFileSync(`${L}/Effigy.tsx`, 'utf8').replace(/require\(`\.\/(\w+(?:\/\w+)?)\/\$\{(\w+)\.type\}`\)\?\.default/g, 'R(`$1/${$2.type}`)');
const N = 16, cast = [];
for (let i = 0; i < N; i++) {
  const c = { body: { type: bodies[i % bodies.length], options: { skinColor: '#fff', topColor: i % 5 === 2 ? '#000' : '#fff' } },
    head: { type: heads[(i * 7) % heads.length], options: { skinColor: '#fff' } }, face: { type: faces[(i * 5) % faces.length], options: {} } };
  if (i % 4 === 1) c.accessory = { type: acc[i % acc.length], options: {} };
  if (i % 6 === 3) c.beard = { type: beards[i % beards.length], options: {} };
  cast.push(c);
}
writeFileSync('peeps-entry.tsx', `${imports.join('\n')}\nconst M:any={${map.join(',')}};const R=(k:string)=>M[k];\n${effigy}
import {renderToStaticMarkup} from 'react-dom/server';
process.stdout.write(JSON.stringify(${JSON.stringify(cast)}.map((c:any)=>renderToStaticMarkup(React.createElement(Effigy,c)))));`);
execFileSync('npx', ['esbuild', 'peeps-entry.tsx', '--bundle', '--platform=node', '--outfile=/tmp/peeps-gen.cjs', '--log-level=error'], { stdio: 'inherit' });
const svgs = JSON.parse(execFileSync('node', ['/tmp/peeps-gen.cjs'], { maxBuffer: 64 << 20 }).toString())
  .map(s => s.replace(/ width="[^"]*px" height="[^"]*px"/, '').replace(/ id="[^"]*"/g, '')
    .replace(/fill="(?!#000"|#fff"|none")[^"]*"/gi, 'fill="#fff"')
    .replace(/-?\d*\.\d+/g, m => String(Math.round(+m))).replace(/(\d) -/g, '$1-'));
mkdirSync('peeps', { recursive: true });
writeFileSync('peeps/busts.json', JSON.stringify(svgs));
console.log(svgs.length, 'busts', JSON.stringify(svgs).length, 'bytes');
