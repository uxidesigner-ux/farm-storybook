// Jira API 토큰을 macOS 키체인에 저장한다. 입력은 화면에 표시하지 않고, 토큰 형식이 맞을 때만 저장한다.
//   npm run jira:token
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const SERVICE = 'farm-storybook-jira';
const configPath = path.join(process.cwd(), 'config/jira.json');
const email = process.env.JIRA_EMAIL || (fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, 'utf8')).email : '');
if (process.platform !== 'darwin') { console.error('macOS 키체인 전용입니다. 다른 환경에서는 JIRA_API_TOKEN 환경 변수를 쓰세요.'); process.exit(1); }
if (!email || email.includes('<')) { console.error('config/jira.json에 email을 먼저 적으세요.'); process.exit(1); }
if (!process.stdin.isTTY) { console.error('터미널에서 직접 실행해야 합니다.'); process.exit(1); }

function ask(prompt) {
  return new Promise((resolve) => {
    process.stdout.write(prompt);
    const stdin = process.stdin;
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
    let value = '';
    const done = (result) => { stdin.setRawMode(false); stdin.pause(); stdin.removeListener('data', onData); process.stdout.write('\n'); resolve(result); };
    const onData = (chunk) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') return done(value);
        if (char === '\u0003') { process.stdout.write('\n취소했습니다.\n'); process.exit(130); }
        if (char === '\u007f' || char === '\b') { value = value.slice(0, -1); continue; }
        value += char;
      }
      process.stdout.write(`\r${prompt}${'•'.repeat(Math.min(value.length, 40))}${value.length > 40 ? ` (${value.length}자)` : ''}`);
    };
    stdin.on('data', onData);
  });
}

console.log(`계정 ${email}의 Jira API 토큰을 붙여 넣고 Enter를 누르세요. 입력한 글자는 표시되지 않습니다.`);
const token = (await ask('토큰: ')).trim();
if (!token.startsWith('ATATT') || token.length < 150 || /\s/.test(token)) {
  console.error(`토큰 형식이 아닙니다(${token.length}자${token.startsWith('ATATT') ? '' : ', ATATT로 시작하지 않음'}). 저장하지 않았습니다. id.atlassian.com에서 "Create API token"으로 만든 값을 복사해 다시 실행하세요.`);
  process.exit(1);
}
execFileSync('security', ['add-generic-password', '-s', SERVICE, '-a', email, '-U', '-w', token], { stdio: 'ignore' });
console.log(`저장했습니다 (${token.length}자). npm run jira:check로 연결을 확인하세요.`);
