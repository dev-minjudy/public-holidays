// 한국 공휴일 파일(kr/<연도>.json) 만들기: KASI_API_KEY=... node scripts/update-kr.mjs
// 한국천문연구원 특일정보 API(getRestDeInfo)를 월별로 불러 올해·내년 파일을 만든다.
// 응답이 이상하면 아무 파일도 쓰지 않고 실패 종료한다(잘못된 자료 배포 방지).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const API = 'https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo';
export const SOURCE = '한국천문연구원 특일정보 API (공공데이터포털)';

// API 응답 한 달치 → [{date, name}]. 형식이 다르면 throw.
export function parseMonth(json, year, month) {
  const header = json?.response?.header;
  if (header?.resultCode !== '00') throw new Error(`${year}-${month} 오류 응답: ${header?.resultCode} ${header?.resultMsg}`);
  const items = json.response.body?.items;
  // 0건이면 items가 "", 1건이면 item이 배열이 아닌 객체로 온다
  const list = items === '' || items == null ? [] : [].concat(items.item ?? []);
  const prefix = `${year}${String(month).padStart(2, '0')}`;
  return list
    .filter(i => i.isHoliday === 'Y')
    .map(i => {
      const d = String(i.locdate);
      if (!/^\d{8}$/.test(d) || !d.startsWith(prefix) || !i.dateName) throw new Error(`${year}-${month} 이상한 항목: ${JSON.stringify(i)}`);
      return { date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`, name: String(i.dateName).trim() };
    });
}

export async function fetchYear(year, key) {
  // 공공데이터포털 '인코딩' 키(%가 들어 있음)는 그대로, '디코딩' 키는 인코딩해서 보낸다
  const serviceKey = key.includes('%') ? key : encodeURIComponent(key);
  const holidays = [];
  // shortcut: solMonth 없이 1년치를 받을 수 있는지 확인 못 해 월별 12회 호출, 확인되면 1회로 줄여도 됨
  for (let month = 1; month <= 12; month++) {
    const url = `${API}?serviceKey=${serviceKey}&solYear=${year}&solMonth=${String(month).padStart(2, '0')}&numOfRows=100&_type=json`;
    const res = await fetch(url);
    const text = await res.text();
    if (!res.ok) throw new Error(`${year}-${month} HTTP ${res.status}`);
    let json;
    try { json = JSON.parse(text); } catch { throw new Error(`${year}-${month} JSON 아님: ${text.slice(0, 200)}`); }
    holidays.push(...parseMonth(json, year, month));
  }
  return holidays.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

const fileOf = (root, year) => new URL(`kr/${year}.json`, root);
const readOld = file => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };

async function main() {
  const key = process.env.KASI_API_KEY;
  if (!key) throw new Error('KASI_API_KEY 환경 변수가 없습니다');
  const root = new URL('../', import.meta.url);
  const thisYear = new Date(Date.now() + 9 * 3600e3).getUTCFullYear(); // 한국 시간 기준 연도

  // 모두 받고 검사한 뒤에만 쓴다 (한 해라도 오류면 아무것도 안 바뀜)
  const results = [];
  for (const year of [thisYear, thisYear + 1]) {
    const holidays = await fetchYear(year, key);
    if (holidays.length === 0) {
      if (year === thisYear) throw new Error(`${year}년 공휴일이 0건 — 응답 이상으로 보고 중단`);
      console.log(`${year}년 자료 아직 없음 — 건너뜀`); // 내년 자료는 보통 그해 중반에 공개
      continue;
    }
    results.push({ year, holidays });
  }

  mkdirSync(new URL('kr/', root), { recursive: true });
  for (const { year, holidays } of results) {
    const file = fileOf(root, year);
    const old = readOld(file);
    // 첫 파일(응답 사본으로 만든 것)은 API에서 처음 받을 때 source만 바뀌어도 한 번 다시 쓴다
    if (old && old.source === SOURCE && JSON.stringify(old.holidays) === JSON.stringify(holidays)) {
      console.log(`${year}: 변경 없음 (${holidays.length}건)`);
      continue; // updatedAt도 그대로 → 바뀐 게 없으면 커밋도 안 생김
    }
    const data = { country: 'KR', year, updatedAt: new Date().toISOString(), source: SOURCE, holidays };
    writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
    console.log(`${year}: 갱신 (${old?.holidays?.length ?? 0}건 → ${holidays.length}건)`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(e => { console.error('실패:', e.message); process.exit(1); });
}
