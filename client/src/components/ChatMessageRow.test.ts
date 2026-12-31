import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const dir = path.dirname(fileURLToPath(import.meta.url));

function extractFunctionBody(source: string, signature: string): string {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, `未找到函数签名: ${signature}`);
  const arrowBrace = source.indexOf('=> {', start);
  const fnBrace = source.indexOf(') {', start);
  const openBrace = arrowBrace >= 0 && (fnBrace < 0 || arrowBrace < fnBrace)
    ? arrowBrace + 3
    : (fnBrace >= 0 ? fnBrace + 2 : -1);
  assert.ok(openBrace >= 0, `未找到函数体起始: ${signature}`);
  let depth = 0;
  let end = -1;
  for (let i = openBrace; i < source.length; i += 1) {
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
  return source.slice(openBrace + 1, end);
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

test('新消息采用 rAF 物理弹簧入场（不依赖 CSS 动画类），且虚拟列表重排槽位前会等待入场动画结束', () => {
  const rowSrc = readFileSync(path.join(dir, 'ChatMessageRow.tsx'), 'utf8');
  assert.match(rowSrc, /animateAppleChatBubble\(/);
  assert.match(rowSrc, /onEnterAnimationEndRef\.current\?\.\(renderKey\)/);
  assert.doesNotMatch(
    rowSrc,
    /om-chat-msg-in--me|om-chat-msg-in--other/,
    'ChatMessageRow 不应挂载会因 DOM 槽位移动而重播的 CSS 入场动画类',
  );

  const listSrc = readFileSync(path.join(dir, 'ChatMessageList.tsx'), 'utf8');
  const syncBody = extractFunctionBody(listSrc, 'const syncVisualDomOrder = () =>');
  assert.match(
    syncBody,
    /freshMessageKeysRef\.current\.size > 0/,
    'syncVisualDomOrder 必须在 freshMessageKeysRef 非空时延迟重排 DOM，保持飞行期间树结构稳定',
  );
  assert.match(listSrc, /streamLiftRef\.current\?\.interrupt\(\)/, '用户滚动/触控必须能随时打断消息流上托弹簧');
  const rowMeasureBody = extractFunctionBody(listSrc, 'const VirtualChatRow = memo(function VirtualChatRow(');
  assert.doesNotMatch(
    rowMeasureBody,
    /\.scrollHeight\b/,
    'VirtualChatRow 测高必须使用 offsetHeight，禁止读取会把子元素 transform 位移算进去的 scrollHeight',
  );
  assert.doesNotMatch(
    rowSrc,
    /\{!isOptimistic\s*&&\s*\(\s*<div/,
    '乐观发送期间不得卸载操作列导致回执时气泡变窄二次折行，必须保留占位宽度',
  );
  assert.doesNotMatch(
    listSrc,
    /skipIfCached/,
    'VirtualChatRow 首次挂载必须注册共享 ResizeObserver，禁止因命中首帧缓存而跳过监听导致后续行高增长被裁切',
  );
});

test('ChatInputBar 普通发送延迟展示发送中提示，避免快速 ACK 时底栏高度瞬时跳动', () => {
  const inputSrc = readFileSync(path.join(dir, 'ChatInputBar.tsx'), 'utf8');
  const beginBody = extractFunctionBody(inputSrc, 'const beginSendProgress = useCallback(');
  const timerPos = beginBody.indexOf('window.setTimeout(');
  const sendingPos = beginBody.indexOf("setSendProgress('sending')");
  assert.ok(timerPos >= 0, 'beginSendProgress 应使用定时器延迟进入 sending 提示态');
  assert.ok(
    sendingPos > timerPos,
    'beginSendProgress 只能在定时器回调内进入 sending 态，避免快速发送时底栏瞬时撑高',
  );
});
