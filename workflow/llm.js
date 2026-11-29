// SNOWCHAT API Gateway 호출(로컬 러너·통합 테스트용). 키는 출력·저장하지 않는다.
// - 게이트웨이는 system 메시지를 무시하므로(문서·송은지 확인) 프롬프트를 user 메시지 하나로 보낸다.
// - 키는 저장소 루트의 .env.local / .env (커밋 금지) 에서 읽는다. 변수 이름은 agent/ 스크립트와 같다.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
for (const dir of [__dirname, ROOT]) {
  for (const fn of ['.env', '.env.local']) {
    try {
      fs.readFileSync(path.join(dir, fn), 'utf8')
        .split(/\r?\n/)
        .forEach((l) => {
          const m = l.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
          if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
        });
    } catch {
      /* 파일 없음 */
    }
  }
}

const KEY = process.env.SNOWCHAT_API_KEY || process.env.SNOW_API_KEY || '';
const BASE = (process.env.SNOWCHAT_BASE_URL || process.env.SNOW_BASE_URL || 'https://factchat-cloud.mindlogic.ai/v1/gateway').replace(/\/+$/, '');

// V-4(송은지) 권장: P2·P4 상위 모델, P3 비용 효율 모델.
const MODELS = {
  fast: process.env.MODEL_FAST || 'gpt-6-luna',
  main: process.env.MODEL_MAIN || process.env.MODEL_DEEP || 'gpt-6.1-sol',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(url, body) {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Number(process.env.TUTORLAB_TIMEOUT_MS) || 180_000),
      });
      const text = await res.text();
      if ((res.status === 429 || res.status >= 500) && attempt < 2) {
        await sleep(1500 * 2 ** attempt);
        continue;
      }
      if (!res.ok) {
        let detail = text.slice(0, 200);
        try {
          const j = JSON.parse(text);
          detail = j?.error?.message || j?.detail?.message || j?.message || detail;
        } catch {
          /* 그대로 */
        }
        const hint = res.status === 401 ? ' (API 키 확인)' : res.status === 403 ? " (챗봇이면 공유 > API 탭의 'API로 이 챗봇 호출하기'를 켜세요)" : res.status === 404 ? ' (모델 이름 또는 챗봇 ID 확인)' : '';
        throw Object.assign(new Error(`SNOWCHAT ${res.status}${hint}: ${detail}`), { status: res.status });
      }
      const data = JSON.parse(text);
      const c = data?.choices?.[0]?.message?.content;
      const out = typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => p?.text || '').join('') : '';
      if (!out.trim()) throw new Error('SNOWCHAT 응답이 비어 있습니다.');
      return out;
    } catch (e) {
      last = e;
      if (e.status && e.status < 500 && e.status !== 429) throw e;
      if (attempt < 2) await sleep(1000 * 2 ** attempt);
    }
  }
  throw last;
}

/** 모델 직접 호출 — 프롬프트 전체를 user 메시지 하나로 보낸다. */
function callModel(model, prompt) {
  if (!KEY) throw new Error('SNOWCHAT_API_KEY 가 없습니다. 저장소 루트 .env.local 에 넣거나 --mock 으로 실행하세요.');
  return post(`${BASE}/chat/completions/`, { model, messages: [{ role: 'user', content: prompt }] });
}

/** 스튜디오 챗봇 호출 — 지침은 챗봇에 있고, 이전 대화를 messages 에 모두 함께 보낸다(상태 비저장). */
function callChatbot(chatbotId, messages) {
  if (!KEY) throw new Error('SNOWCHAT_API_KEY 가 없습니다.');
  const id = String(chatbotId).trim();
  if (!/^\d{1,12}$/.test(id)) throw new Error('챗봇 ID는 스튜디오 주소(/dashboard/studio/챗봇ID)의 숫자입니다.');
  return post(`${BASE}/chatbots/${id}/chat/completions/`, { messages, stream: false });
}

/** 코드 블록·앞뒤 설명이 섞여도 첫 JSON 객체를 꺼낸다. */
function jsonOf(t) {
  t = String(t ?? '').replace(/```(?:json)?/g, '');
  const i = t.indexOf('{');
  if (i < 0) throw new Error('JSON 없음');
  let d = 0;
  let ins = false;
  let esc = false;
  for (let k = i; k < t.length; k++) {
    const c = t[k];
    if (ins) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') ins = false;
      continue;
    }
    if (c === '"') ins = true;
    else if (c === '{') d++;
    else if (c === '}' && --d === 0) {
      const s = t.slice(i, k + 1);
      try {
        return JSON.parse(s);
      } catch {
        return JSON.parse(s.replace(/,\s*([}\]])/g, '$1'));
      }
    }
  }
  throw new Error('JSON이 닫히지 않음');
}

module.exports = { callModel, callChatbot, jsonOf, MODELS, hasKey: () => !!KEY, BASE };
