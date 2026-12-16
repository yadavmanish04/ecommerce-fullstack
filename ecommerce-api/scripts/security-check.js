const fs = require('fs');
const { execSync } = require('child_process');
require('dotenv').config({ quiet: true });

let failures = 0;
const ok = (m) => console.log(`✅ ${m}`);
const bad = (m) => {
  failures++;
  console.log(`❌ ${m}`);
};
const warn = (m) => console.log(`⚠️  ${m}`);

const sh = (cmd) => execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const succeeds = (cmd) => {
  try {
    sh(cmd);
    return true;
  } catch {
    return false;
  }
};

// 1. .env git se bahar hai?
succeeds('git check-ignore -q .env') ? ok('.env is git-ignored') : bad('.env is NOT git-ignored. Add it to .gitignore');
succeeds('git ls-files --error-unmatch .env')
  ? bad('.env is tracked by git! Remove it with: git rm --cached .env  (and rotate every secret in it)')
  : ok('.env is not tracked by git');

try {
  const history = sh('git log --all --oneline -- .env').trim();
  history
    ? bad(`.env exists in git history:\n${history}\n   Rotate every secret that was in it.`)
    : ok('.env never appears in git history');
} catch {
  warn('Could not read git history (is this a git repo?)');
}

// 2. Secrets mazboot hain?
const jwt = process.env.JWT_SECRET || '';
jwt.length >= 32 && !/put_a_long|change_?me/i.test(jwt)
  ? ok('JWT_SECRET is long and not a placeholder')
  : bad('JWT_SECRET is missing, short (<32) or a placeholder');

const adminPw = process.env.ADMIN_PASSWORD || '';
if (adminPw) {
  adminPw.length >= 12 && !/changeme/i.test(adminPw)
    ? ok('ADMIN_PASSWORD looks strong')
    : warn('ADMIN_PASSWORD is weak. Use 12+ characters, then run: npm run seed:admin -- --reset-password');
}

// 3. Git mein jo files hain (GitHub par jayengi) unme asli secret to nahi?
// Ye file apna pattern rakhti hai, aur .env.example / lockfile mein dummy values hoti hain
const SCAN_SKIP = new Set(['.env.example', 'package-lock.json', 'scripts/security-check.js']);
const SECRET_PATTERN = /rzp_live_[A-Za-z0-9]{6,}|mongodb(?:\+srv)?:\/\/([^\s:@/'"]+):([^\s@/'"]+)@/g;
// user:pass, USERNAME:PASSWORD, <db_password> jaisi dummy values asli secret nahi hain
const PLACEHOLDER_PASSWORD = /^(pass(word)?|your_?password|db_?pass(word)?|x+|changeme|<[^>]*>|\$\{[^}]*\})$/i;

function findSecrets() {
  const found = [];
  const files = sh('git ls-files -z').split('\0').filter(Boolean);

  for (const file of files) {
    if (SCAN_SKIP.has(file)) continue;

    let text;
    try {
      if (fs.statSync(file).size > 1_000_000) continue;
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue; // file hat gayi ya padhi nahi gayi
    }
    if (text.includes('\0')) continue; // binary

    text.split('\n').forEach((line, i) => {
      for (const m of line.matchAll(SECRET_PATTERN)) {
        const password = m[2]; // rzp_live_ wale match mein ye undefined hota hai
        if (password !== undefined && PLACEHOLDER_PASSWORD.test(password)) continue;
        found.push(`${file}:${i + 1}`);
      }
    });
  }
  return found;
}

try {
  const found = findSecrets();
  found.length
    ? bad(`Possible real secrets in tracked files (file:line):\n   ${found.join('\n   ')}`)
    : ok('No obvious secrets in tracked files');
} catch {
  warn('Secret scan could not run (is this a git repo?)');
}

// 4. Production dependencies mein badi vulnerability?
try {
  let raw;
  try {
    raw = sh('npm audit --omit=dev --json');
  } catch (e) {
    raw = e.stdout; // vulnerability milne par npm non-zero se nikalta hai, par JSON deta hai
  }
  const v = JSON.parse(raw).metadata.vulnerabilities;
  const serious = (v.high || 0) + (v.critical || 0);
  serious
    ? bad(`npm audit: ${v.critical} critical, ${v.high} high. Run: npm audit`)
    : ok(`npm audit (production deps): no high/critical (moderate ${v.moderate || 0}, low ${v.low || 0})`);
} catch {
  warn('npm audit could not run (offline?)');
}

console.log(failures ? `\n${failures} problem(s) found` : '\nAll checks passed');
process.exit(failures ? 1 : 0);