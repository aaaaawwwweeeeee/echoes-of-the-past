import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let gitDir = '';
try {
  gitDir = execFileSync('git', ['rev-parse', '--git-dir'], { cwd: ROOT, encoding: 'utf8' }).trim();
} catch {
  console.log('未检测到 Git 仓库，跳过安装 Git 钩子（下载 zip 包运行时不需要钩子）。');
  process.exit(0);
}

const hooksDir = path.resolve(ROOT, gitDir, 'hooks');
fs.mkdirSync(hooksDir, { recursive: true });

const HOOKS = {
  'pre-commit': `#!/bin/sh
# 某年今日的你：提交前自动检查，禁止把本地日记、SQLite 数据库、.env、API Key 提交进 Git
node scripts/check-secrets.mjs --staged || exit 1
`,
  'pre-push': `#!/bin/sh
# 某年今日的你：推送前再次检查工作区、已跟踪文件与 Git 历史，防止隐私数据被推送
node scripts/check-secrets.mjs || exit 1
`,
};

for (const [name, content] of Object.entries(HOOKS)) {
  const file = path.join(hooksDir, name);
  // 不覆盖用户自己写的非本脚本钩子
  if (fs.existsSync(file)) {
    const old = fs.readFileSync(file, 'utf8');
    if (!old.includes('scripts/check-secrets.mjs')) {
      const backup = `${file}.local-backup`;
      fs.copyFileSync(file, backup);
      console.log(`检测到已有自定义 ${name} 钩子，已备份为 ${path.basename(backup)}`);
    }
  }
  fs.writeFileSync(file, content.replace(/\r?\n/g, '\n'), 'utf8');
  try {
    fs.chmodSync(file, 0o755);
  } catch {
    /* Windows 上忽略 chmod */
  }
  console.log(`已安装 Git 钩子：${name}`);
}
console.log('之后每次 git commit / git push 都会自动运行隐私与密钥检查。');
