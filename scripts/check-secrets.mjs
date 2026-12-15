import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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

const findings = [];

function inspect(file) {
  const base = path.basename(file);
  if (base === '.env' || (base.startsWith('.env.') && base !== '.env.example')) {
    findings.push({ file: path.relative(ROOT, file).replace(/\\/g, '/'), line: 0, name: '发现本地环境文件（不应提交）' });
    return;
  }
  if (SKIP_FILES.has(base)) return;
  const ext = path.extname(base);
  if (!TEXT_EXT.has(ext) && base !== '.env.example') return;
  let content;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch {
    return;
  }
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  for (const p of PATTERNS) {
    p.regex.lastIndex = 0;
    const m = p.regex.exec(content);
    if (m) {
      const line = content.slice(0, m.index).split('\n').length;
      findings.push({ file: rel, line, name: p.name, sample: m[0].slice(0, 10) + '…' });
    }
  }
}

function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(ent.name)) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full);
    else inspect(full);
  }
}

walk(ROOT);
console.log('隐私 / 密钥扫描：已检查项目文本文件（跳过 data/、node_modules、dist、.git）');
if (findings.length) {
  console.error(`发现 ${findings.length} 处需要确认的内容：`);
  for (const f of findings) {
    console.error(`  - ${f.file}${f.line ? ':' + f.line : ''} → ${f.name}${f.sample ? `（${f.sample}）` : ''}`);
  }
  process.exitCode = 1;
} else {
  console.log('未发现明显的密钥、本机用户路径或 .env 文件。');
  console.log('提醒：请再用 git status 确认 data/ 与 .env 未被跟踪。');
}
