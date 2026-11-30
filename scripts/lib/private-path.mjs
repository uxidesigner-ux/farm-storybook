// 전체 작업 기록의 비공개 경로. 공개 저장소에 남기지 않도록 환경 변수 또는 커밋하지 않는 파일에서 읽는다.
//   JOURNAL_PATH=...      배포 workflow는 저장소 비밀값(secrets.JOURNAL_PATH)으로 넣는다.
//   .journal-path         로컬 빌드용(.gitignore). 없으면 개발용 기본값 journal을 쓴다.
// 주소를 아는 사람은 누구나 열 수 있다. 인증이 아니라 진입 경로를 숨기는 방식이다.
import fs from 'node:fs';
import path from 'node:path';

export const DEV_JOURNAL_PATH = 'journal';
export function journalPath(root = process.cwd()) {
  const file = path.join(root, '.journal-path');
  const value = (process.env.JOURNAL_PATH || (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '') || DEV_JOURNAL_PATH).trim();
  if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(value) || ['operations', 'showcase', 'assets', 'downloads'].includes(value)) throw new Error('작업 기록 경로는 영문 소문자·숫자·하이픈 3~64자이며 다른 공간 이름과 겹치면 안 됩니다.');
  if (process.env.REQUIRE_PRIVATE_JOURNAL === '1' && (value === DEV_JOURNAL_PATH || value.length < 16)) throw new Error('배포에는 16자 이상의 비공개 작업 기록 경로가 필요합니다. 저장소 비밀값 JOURNAL_PATH를 설정하세요.');
  return value;
}
