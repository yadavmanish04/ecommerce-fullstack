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
    : warn('ADMIN_PASSWORD is weak. Use 12+ characters before deploying');
}

// 3. Code mein asli secret to nahi likha?
try {
  const hits = sh('git grep -nIE "rzp_live_|mongodb\\+srv://[A-Za-z0-9_.-]+:[A-Za-z0-9%_.-]+@" -- . ":!.env.example"');
  bad(`Possible real secrets in tracked files:\n${hits}`);
} catch (e) {
  e.status === 1 ? ok('No obvious secrets in tracked files') : warn('git grep could not run');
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