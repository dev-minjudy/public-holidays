// 자체 점검: node scripts/update-kr.test.mjs (네트워크·키 없이 응답 해석만 확인)
import assert from 'node:assert/strict';
import { parseMonth, fetchYear } from './update-kr.mjs';

const ok = items => ({ response: { header: { resultCode: '00', resultMsg: 'NORMAL SERVICE.' }, body: { items, totalCount: 0 } } });
const item = (locdate, dateName, isHoliday = 'Y') => ({ dateKind: '01', dateName, isHoliday, locdate, seq: 1 });

// 여러 건(배열) / 1건(객체) / 0건("")
assert.deepEqual(parseMonth(ok({ item: [item(20270501, '노동절'), item(20270503, '대체공휴일(노동절)')] }), 2027, 5),
  [{ date: '2027-05-01', name: '노동절' }, { date: '2027-05-03', name: '대체공휴일(노동절)' }]);
assert.deepEqual(parseMonth(ok({ item: item(20270606, '현충일') }), 2027, 6), [{ date: '2027-06-06', name: '현충일' }]);
assert.deepEqual(parseMonth(ok(''), 2027, 4), []);
assert.deepEqual(parseMonth(ok({ item: item(20270101, '기념일', 'N') }), 2027, 1), [], '휴일 아닌 날은 뺌');

// 오류 응답·엉뚱한 날짜는 실패
assert.throws(() => parseMonth({ response: { header: { resultCode: '30', resultMsg: 'SERVICE KEY IS NOT REGISTERED ERROR.' } } }, 2027, 1));
assert.throws(() => parseMonth({ OpenAPI_ServiceResponse: {} }, 2027, 1));
assert.throws(() => parseMonth(ok({ item: item(20260501, '노동절') }), 2027, 5), '다른 달 날짜');

// fetchYear: 12회 호출, 키 인코딩, 한 달이라도 오류면 throw
const urls = [];
globalThis.fetch = async url => {
  urls.push(url);
  const m = Number(new URL(url).searchParams.get('solMonth'));
  return { ok: true, text: async () => JSON.stringify(ok(m === 1 ? { item: item(20270101, '1월1일') } : '')) };
};
assert.deepEqual(await fetchYear(2027, 'a+b/c=='), [{ date: '2027-01-01', name: '1월1일' }]);
assert.equal(urls.length, 12);
assert.ok(urls[0].includes('serviceKey=a%2Bb%2Fc%3D%3D') && urls[0].includes('_type=json'), '디코딩 키는 인코딩해서 보냄');
urls.length = 0;
await fetchYear(2027, 'a%2Bb');
assert.ok(urls[0].includes('serviceKey=a%2Bb&'), '인코딩 키는 그대로');

globalThis.fetch = async () => ({ ok: false, status: 500, text: async () => '' });
await assert.rejects(fetchYear(2027, 'k'));
globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '<OpenAPI_ServiceResponse>…' });
await assert.rejects(fetchYear(2027, 'k'), /JSON 아님/);

console.log('update-kr.test: OK');
