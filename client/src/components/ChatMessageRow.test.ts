import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const dir = path.dirname(fileURLToPath(import.meta.url));

function extractFunctionBody(source: string, signature: string): string {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, `未找到函数签名: ${signature}`);
  const openBrace = source.indexOf(') {', start);
  assert.ok(openBrace >= 0, `未找到函数体起始: ${signature}`);
  let depth = 0;
  let end = -1;
  for (let i = openBrace + 2; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  assert.ok(end > openBrace, `未能完整截取函数体: ${signature}`);
  return source.slice(openBrace + 3, end);
}

test('虚拟列表槽位复用的 ChatMessageRow 所有 React Hook 均位于条件 return 之前', () => {
  const src = readFileSync(path.join(dir, 'ChatMessageRow.tsx'), 'utf8');
  const body = extractFunctionBody(src, 'function ChatMessageRow(');
  const firstEarlyReturn = body.indexOf("if (msg.kind === 'welcome')");
  assert.ok(firstEarlyReturn > 0, '应存在 welcome 条件分支');
  const afterEarlyReturn = body.slice(firstEarlyReturn);
  const hookAfterReturn = afterEarlyReturn.match(
    /\b(useState|useEffect|useLayoutEffect|useCallback|useMemo|useRef|useId|useRoomStore|useAudioStore|usePureModeStore)\s*\(/,
  );
  assert.equal(
    hookAfterReturn,
    null,
    `ChatMessageRow 条件 return 后不允许出现 Hook（否则虚拟列表槽位复用触发 React #300/#310），发现: ${hookAfterReturn?.[0]}`,
  );
});
