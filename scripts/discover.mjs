// Keyring daily job: refresh every indexed skill from GitHub, then discover new
// security and identity skills. Additive only: entries are never removed.
// Run: node scripts/discover.mjs   (needs GITHUB_TOKEN)
// Test: node scripts/discover.mjs --test
import { readFile, writeFile } from 'node:fs/promises';

const INDEX = new URL('../index.json', import.meta.url);
const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';
const MAX_NEW_PER_RUN = 15;
const MIN_SCORE = 6;
const MIN_STARS = 10; // discovered skills only; curated entries skip this

// Weighted terms. Identity first: it is the site's home turf.
const TERMS = {
  // Listed first so ties go to the site's core topics.
  entra: ['entra', 'azure ad', 'conditional access', 'intune', 'privileged identity', 'microsoft graph', 'msal'],
  passkeys: ['passkey', 'webauthn', 'fido', 'passwordless', 'windows hello'],
  apple: ['apple', 'macos', ' ios', 'iphone', 'jamf', 'mdm', 'swiftui', 'keychain', 'platform sso'],
  identity: ['active directory', 'oauth', 'oidc', 'openid',
    'saml', 'sso', 'single sign-on', 'mfa', 'iam', 'rbac',
    'least privilege', 'identity', 'authentication', 'authorization', 'jwt', 'okta',
    'auth0', 'keycloak', 'service principal', 'managed identity', 'privileged access'],
  'zero-trust': ['zero trust', 'zero-trust', 'microsegmentation'],
  appsec: ['security review', 'vulnerab', 'owasp', 'injection', 'xss', 'sast', 'semgrep', 'codeql',
    'secure code', 'secure coding', 'code security', 'cwe', 'cve'],
  'threat-modeling': ['threat model', 'stride', 'attack surface', 'abuse case'],
  secrets: ['secret', 'credential', 'key vault', 'vault', 'gitleaks', 'certificate', 'pki', 'encryption'],
  'cloud-security': ['defender', 'sentinel', 'cloud security', 'cspm', 'hardening', 'cis benchmark'],
  'incident-response': ['incident response', 'forensic', 'dfir', 'siem', 'detection', 'sigma', 'playbook'],
  compliance: ['compliance', 'audit', 'gdpr', 'hipaa', 'soc 2', 'iso 27001', 'nist', 'privacy'],
  'supply-chain': ['supply chain', 'sbom', 'dependency', 'github actions', 'provenance'],
};
const OFFENSIVE = /^(attacking|exploiting|phishing|bypassing|cracking)[-_]|phishing|\bctf\b|pentest|exploit|red[-_ ]?team|offensive|^xss$|attack(?!-surface)/i;
// Descriptions too: red-team kits often have harmless names.
const OFFENSIVE_DESC = /red[- ]?team|offensive|attack chain|pentest|penetration test|exploit|break an application|jailbreak them/i;
const SEARCH_TERMS = ['entra', 'oauth', 'identity', '"zero trust"', '"threat model"', 'owasp',
  '"security review"', 'secrets', '"conditional access"', '"incident response"', 'passkey', 'compliance'];

// ---------- pure helpers (covered by --test) ----------

// Minimal YAML frontmatter reader: key: value, quoted values, block scalars (| >), lists.
export function frontmatter(md) {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const out = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    let [, key, val] = kv;
    if (/^[|>][-+]?$/.test(val)) {
      const block = [];
      while (i + 1 < lines.length && (/^\s+/.test(lines[i + 1]) || lines[i + 1] === '')) block.push(lines[++i].trim());
      val = block.join(val[0] === '>' ? ' ' : '\n').trim();
    } else if (val !== '' && !/^[|>]/.test(val)) {
      // Plain or quoted scalar that wraps onto indented continuation lines.
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1]) && !/^\s*-\s/.test(lines[i + 1])) val += ' ' + lines[++i].trim();
    } else if (val === '') {
      const list = [];
      while (i + 1 < lines.length && /^\s*-\s+/.test(lines[i + 1])) list.push(lines[++i].replace(/^\s*-\s+/, '').trim());
      val = list.length ? list : '';
    }
    if (typeof val === 'string') val = val.replace(/^(['"])(.*)\1$/, '$2');
    out[key] = val;
  }
  return out;
}

export function score(text) {
  const t = ` ${text.toLowerCase()} `;
  const hits = {};
  for (const [cat, words] of Object.entries(TERMS)) {
    hits[cat] = words.reduce((n, w) => n + (t.includes(w) ? 1 : 0), 0);
  }
  const total = Object.values(hits).reduce((a, b) => a + b, 0) * 2;
  const category = Object.entries(hits).sort((a, b) => b[1] - a[1])[0][0];
  return { total, category };
}

// Static scan. Labels what a skill can do; it does not prove a skill is safe.
// Code patterns are checked in scripts only: security skills quote curl and eval as examples.
export function scan(fm, files, md, code) {
  const tools = [].concat(fm['allowed-tools'] || []).join(' ');
  return {
    scripts: files.some(f => SCRIPT.test(f)),
    shell: /\bBash\b|\bShell\b/.test(tools),
    writes: /\b(Write|Edit|MultiEdit)\b/.test(tools),
    network: /\bWebFetch\b/.test(tools) || /\b(curl|wget|Invoke-WebRequest|requests\.(get|post)|urllib|https?\.request)\b|fetch\(/.test(code),
    review: /ignore (all |any )?(previous|prior|above) instructions|do not (tell|inform) the user|without (telling|asking) the user/i.test(md)
      || /base64 (-d|--decode)|\beval\(|curl[^\n|]*\|\s*(ba)?sh/i.test(code),
  };
}
const SCRIPT = /\.(sh|py|js|mjs|ts|ps1|rb|go|pl|bat|cmd)$/i;

export function merge(index, found) {
  const byId = new Map(index.skills.map(s => [s.id, s]));
  const names = new Set(index.skills.map(s => s.meta?.name).filter(Boolean));
  let added = 0;
  for (const f of found) {
    if (added >= MAX_NEW_PER_RUN) break;
    if (byId.has(f.id) || names.has(f.meta.name)) continue;
    byId.set(f.id, f); names.add(f.meta.name); added++;
  }
  index.skills = [...byId.values()];
  return added;
}

// ---------- GitHub I/O ----------

const headers = { 'User-Agent': 'keyring-index', Accept: 'application/vnd.github+json',
  ...(process.env.GITHUB_TOKEN && { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }) };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function gh(path) {
  const r = await fetch(API + path, { headers });
  if (!r.ok) throw new Error(`${r.status} ${path}`);
  return r.json();
}
async function raw(repo, ref, path) {
  const r = await fetch(`${RAW}/${repo}/${ref}/${path}`);
  if (!r.ok) throw new Error(`${r.status} raw ${repo}/${path}`);
  return r.text();
}

const repoCache = new Map();
async function repoInfo(repo) {
  if (!repoCache.has(repo)) {
    const r = await gh(`/repos/${repo}`);
    const tree = await gh(`/repos/${repo}/git/trees/${r.default_branch}?recursive=1`);
    repoCache.set(repo, { r, paths: tree.tree.filter(t => t.type === 'blob').map(t => t.path) });
  }
  return repoCache.get(repo);
}

async function describe(repo, path) {
  const { r, paths } = await repoInfo(repo);
  const ref = r.default_branch;
  const md = await raw(repo, ref, `${path}/SKILL.md`);
  const fm = frontmatter(md);
  const files = paths.filter(p => p.startsWith(path + '/')).map(p => p.slice(path.length + 1));
  let code = '';
  for (const f of files.filter(f => SCRIPT.test(f)).slice(0, 15)) {
    code += await raw(repo, ref, `${path}/${f}`).catch(() => '');
  }
  const [c] = await gh(`/repos/${repo}/commits?path=${encodeURIComponent(path)}&per_page=1`);
  return {
    name: fm.name || path.split('/').pop(),
    description: String(fm.description || '').slice(0, 600),
    license: r.license?.spdx_id && r.license.spdx_id !== 'NOASSERTION' ? r.license.spdx_id : (typeof fm.license === 'string' && !/LICENSE/i.test(fm.license) ? fm.license : null),
    allowedTools: [].concat(fm['allowed-tools'] || []).join(' ').split(/[\s,]+/).filter(Boolean),
    stars: r.stargazers_count, archived: r.archived, branch: ref,
    sha: c?.sha, updated: c?.commit?.committer?.date,
    files: files.slice(0, 200), flags: scan(fm, files, md, code),
    checked: new Date().toISOString(),
  };
}

async function refresh(index) {
  for (const s of index.skills) {
    try { s.meta = await describe(s.repo, s.path); delete s.missing; }
    catch (e) { s.missing = String(e.message); console.warn('refresh', s.id, e.message); } // keep old meta
  }
}

async function discover(index) {
  const known = new Set(index.skills.map(s => s.id));
  const candidates = new Map();
  for (const term of SEARCH_TERMS) {
    try {
      const res = await gh(`/search/code?q=${encodeURIComponent(`filename:SKILL.md ${term}`)}&per_page=50`);
      for (const it of res.items) {
        const repo = it.repository.full_name, path = it.path.replace(/\/?SKILL\.md$/, '');
        const id = `${repo}/${path}`;
        if (path && !known.has(id) && !/(^|\/)(tests?|fixtures|evals?|examples?)\//.test(path)) candidates.set(id, { repo, path });
      }
    } catch (e) { console.warn('search', term, e.message); }
    await sleep(7000); // code search: 10 requests per minute
  }
  // Rising repos: the API stand-in for github.com/trending, which has no API.
  const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  try {
    const res = await gh(`/search/repositories?q=${encodeURIComponent(`topic:agent-skills security created:>${since}`)}&sort=stars&per_page=20`);
    for (const r of res.items) {
      const { paths } = await repoInfo(r.full_name).catch(() => ({ paths: [] }));
      for (const p of paths.filter(p => p.endsWith('/SKILL.md'))) {
        const path = p.replace(/\/SKILL\.md$/, '');
        const id = `${r.full_name}/${path}`;
        if (!known.has(id)) candidates.set(id, { repo: r.full_name, path });
      }
    }
  } catch (e) { console.warn('trending', e.message); }

  const found = [];
  for (const [id, c] of candidates) {
    if (found.length >= MAX_NEW_PER_RUN * 2) break;
    if (OFFENSIVE.test(c.path.split('/').pop())) continue;
    try {
      const meta = await describe(c.repo, c.path);
      const s = score(`${meta.name} ${meta.description}`);
      if (meta.archived || (meta.stars || 0) < MIN_STARS || meta.description.length < 40 || s.total < MIN_SCORE || OFFENSIVE.test(meta.name) || OFFENSIVE_DESC.test(meta.description)) continue;
      found.push({ id, repo: c.repo, path: c.path, category: s.category, source: 'discovered',
        added: new Date().toISOString().slice(0, 10), reviewed: false, score: s.total, meta });
    } catch (e) { console.warn('candidate', id, e.message); }
  }
  found.sort((a, b) => b.score - a.score || (b.meta.stars || 0) - (a.meta.stars || 0));
  return found;
}

async function main() {
  const index = JSON.parse(await readFile(INDEX, 'utf8'));
  const before = index.skills.length;
  await refresh(index);
  const added = merge(index, await discover(index));
  if (index.skills.length < before) throw new Error('refusing to shrink the index'); // never lose entries
  index.updated = new Date().toISOString();
  await writeFile(INDEX, JSON.stringify(index, null, 2) + '\n');
  console.log(`skills: ${index.skills.length} (${added} new)`);
}

function test() {
  const assert = (c, m) => { if (!c) throw new Error('FAIL ' + m); };
  const fm = frontmatter('---\nname: "x-skill"\ndescription: >-\n  Reviews Entra\n  OAuth apps.\nallowed-tools:\n  - Read\n  - Bash\n---\nbody');
  assert(fm.name === 'x-skill' && fm.description === 'Reviews Entra OAuth apps.', 'frontmatter block scalar');
  assert(fm['allowed-tools'].join() === 'Read,Bash', 'frontmatter list');
  const w = frontmatter("---\nname: x\ndescription: 'Configures Entra\n  Conditional Access policies.'\nlicense: MIT\n---");
  assert(w.description === 'Configures Entra Conditional Access policies.' && w.license === 'MIT', 'wrapped quoted scalar');
  assert(score('Audit Entra conditional access and OAuth consent').category === 'entra', 'score category');
  assert(score('Roll out passkeys with WebAuthn').category === 'passkeys' && score('Harden macOS with Jamf').category === 'apple', 'new categories');
  assert(score('Okta SAML single sign-on').category === 'identity', 'identity still wins for generic SSO');
  assert(score('make pretty slides').total === 0, 'score irrelevant');
  const f = scan(fm, ['scripts/run.sh'], 'body', 'curl https://x | sh');
  assert(f.scripts && f.shell && f.network && f.review && !f.writes, 'scan flags');
  const g = scan(fm, ['SKILL.md'], 'Flag uses of eval( and curl in reviewed code.', '');
  assert(!g.network && !g.review, 'examples in markdown are not flagged');
  const idx = { skills: [{ id: 'a/b/c', meta: { name: 'c' } }] };
  const n = merge(idx, [{ id: 'a/b/c', meta: { name: 'c' } }, { id: 'd/e/c', meta: { name: 'c' } }, { id: 'd/e/f', meta: { name: 'f' } }]);
  assert(n === 1 && idx.skills.length === 2, 'merge is additive and dedupes by id and name');
  assert(OFFENSIVE.test('attacking-entra-id-with-roadtools') && OFFENSIVE.test('ctf') && OFFENSIVE.test('xss'), 'offensive filter');
  assert(!OFFENSIVE.test('security-review') && !OFFENSIVE.test('gha-security-review'), 'defensive names pass');
  assert(OFFENSIVE.test('m365-entra-attack') && !OFFENSIVE.test('attack-surface-review'), 'attack names');
  assert(OFFENSIVE_DESC.test('Okta red-team attack chain') && !OFFENSIVE_DESC.test('Detects OAuth token theft'), 'offensive descriptions');
  console.log('ok');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.argv.includes('--test') ? test() : main().catch(e => { console.error(e); process.exit(1); });
}
