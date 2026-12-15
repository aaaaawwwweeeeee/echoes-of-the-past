import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STAGED = process.argv.includes('--staged');
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'data', '.codebuddy', '.claude', '.idea', 'coverage']);
const SKIP_FILES = new Set(['package-lock.json', 'check-secrets.mjs']);
const TEXT_EXT = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json', '.md', '.css', '.html',
  '.yml', '.yaml', '.txt', '.bat', '.sh', '.command', '.example',
]);
const PATTERNS = [
  { name: 'API Key（sk- 开头）', regex: /\bsk-[A-Za-z0-9_-]{16,}\b/g },
  {
    name: '疑似硬编码密钥/令牌',
    regex: /(?:api[_-]?key|secret|token|password)\s*[:=]\s*["'][A-Za-z0-9_\-.]{16,}["']/gi,
  },
  { name: '私钥文件内容', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g },
  { name: '含本机用户目录的绝对路径', regex: /(?:[A-Za-z]:\\Users\\|\/home\/[A-Za-z0-9._-]+\/|\/Users\/[A-Za-z0-9._-]+\/)/g },
];

function git(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}

/** 隐私 / 本地文件：data/、.env、数据库、备份、settings.json、依赖与构建产物 */
function isForbiddenPath(rawPath) {
  const f = String(rawPath || '').replace(/\\/g, '/').replace(/^\.\//, '').trim();
  if (!f) return false;
  if (f === '.env.example') return false;
  if (f === '.env' || f.startsWith('.env.') || f.endsWith('/.env')) return true;
  if (/(^|\/)data\//.test(f)) return true;
  if (/(^|\/)settings\.json$/.test(f)) return true;
  if (/\.(db|sqlite|sqlite3|bak|log)$/i.test(f) || /\.db-(wal|shm|journal)$/i.test(f)) return true;
  if (/(^|\/)node_modules\//.test(f) || /(^|\/)dist\//.test(f)) return true;
  return false;
}

function scanContent(relFile, content, findings) {
  for (const p of PATTERNS) {
    p.regex.lastIndex = 0;
    const m = p.regex.exec(content);
    if (m) {
      const line = content.slice(0, m.index).split('\n').length;
      findings.push({ file: relFile, line, name: p.name, sample: m[0].slice(0, 10) + '…' });
    }
  }
}

const findings = [];

function report(title) {
  console.log(title);
  if (findings.length) {
    console.error(`发现 ${findings.length} 处需要处理的内容：`);
    for (const f of findings) {
      console.error(`  - ${f.file}${f.line ? ':' + f.line : ''} → ${f.name}${f.sample ? `（${f.sample}）` : ''}`);
    }
    console.error('\n已阻止。请确认这些内容不能进入 Git；如已暂存，可用 git restore --staged <文件> 取消暂存。');
    process.exitCode = 1;
  }
}

if (STAGED) {
  // ---- pre-commit：只检查本次暂存的文件 ----
  const out = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR']);
  const files = (out || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const f of files) {
    if (isForbiddenPath(f)) {
      findings.push({ file: f, line: 0, name: '禁止提交的本地隐私文件（已暂存）' });
      continue;
    }
    const base = path.basename(f);
    if (SKIP_FILES.has(base)) continue;
    const ext = path.extname(base);
    if (!TEXT_EXT.has(ext) && base !== '.env.example') continue;
    let content = '';
    try {
      content = execFileSync('git', ['show', `:${f}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
    } catch {
      const full = path.join(ROOT, f);
      if (fs.existsSync(full)) content = fs.readFileSync(full, 'utf8');
    }
    scanContent(f, content, findings);
  }
  report(`隐私 / 密钥扫描（暂存区，共 ${files.length} 个文件）：`);
  if (!findings.length) {
    console.log('通过：暂存区里没有 data/、数据库、.env、密钥或本机路径。');
  }
} else {
  // ---- 全量检查：工作区文本 + Git 已跟踪文件 + Git 历史 ----
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIRS.has(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
        continue;
      }
      const base = path.basename(full);
      if (base === '.env' || (base.startsWith('.env.') && base !== '.env.example')) {
        findings.push({ file: path.relative(ROOT, full).replace(/\\/g, '/'), line: 0, name: '发现本地环境文件（不应提交）' });
        continue;
      }
      if (SKIP_FILES.has(base)) continue;
      const ext = path.extname(base);
      if (!TEXT_EXT.has(ext) && base !== '.env.example') continue;
      let content;
      try {
        content = fs.readFileSync(full, 'utf8');
      } catch {
        continue;
      }
      scanContent(path.relative(ROOT, full).replace(/\\/g, '/'), content, findings);
    }
  };
  walk(ROOT);

  const tracked = git(['ls-files']);
  if (tracked !== null) {
    const seen = new Set();
    for (const f of tracked.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
      if (isForbiddenPath(f) && !seen.has('tracked:' + f)) {
        seen.add('tracked:' + f);
        findings.push({ file: f, line: 0, name: '已被 Git 跟踪的本地隐私文件' });
      }
    }
    const history = git(['rev-list', '--objects', '--all']) || '';
    for (const line of history.split(/\r?\n/)) {
      const idx = line.indexOf(' ');
      if (idx === -1) continue;
      const p = line.slice(idx + 1).trim();
      const key = 'history:' + p;
      if (isForbiddenPath(p) && !seen.has(key)) {
        seen.add(key);
        findings.push({ file: p, line: 0, name: '曾出现在 Git 历史中的本地隐私文件（需要清理历史）' });
      }
    }
  }

  report('隐私 / 密钥扫描：已检查项目文本文件、Git 跟踪列表与提交历史（跳过 data/、node_modules、dist、.git）');
  if (!findings.length) {
    console.log('通过：未发现密钥、本机用户路径、.env，且 data/、数据库与 settings.json 均未被 Git 跟踪或提交。');
  }
}
