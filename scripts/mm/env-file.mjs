// .env 를 헤르메스(python-dotenv)·오픈클로와 똑같이 읽을 수 있는 줄만 다룬다 — switch.mjs·connect.mjs 가 같이 쓴다.
// 프로그램마다 다르게 읽을 수 있는 줄(export, 줄 끝 메모, 두 번 적힘, 띄어쓰기, 여러 줄 값)은 짐작해서 읽거나 고치지 않는다. 이름만 알려 주고 부르는 쪽이 멈춘다
const PLAIN = /^([A-Za-z_]\w*)=(?:(["'])(?:(?!\2|\\|\$\{).)*\2|(?!["'`])(?:(?!\s#|\$\{).)*)$/;

/** names(정규식 글자)에 맞는 칸 가운데 그대로 믿고 읽을 수 없는 것들의 이름 */
export function oddKeys(text, names) {
  const seen = new Set(), odd = new Set(), asked = new RegExp(`^(?:${names})$`), hidden = new RegExp(`(${names})["']?\\s*[=:]`, 'g');
  if (text.includes('\0')) return ['(글자를 못 읽음)'];
  for (const raw of text.split(/\r\n|\n|\r/)) {
    const line = raw.trimEnd(), key = line.match(PLAIN)?.[1];
    if (/^\s*#/.test(line)) continue;
    if (key) {
      if (asked.test(key) && seen.has(key)) odd.add(key);
      seen.add(key);
      continue;
    }
    for (const [, name] of line.matchAll(hidden)) odd.add(name);
    const open = line.match(/^\s*(?:export\s+)?([^\s=#]+)\s*=\s*(["'])((?:\\.|(?!\2).)*)$/); // 따옴표가 그 줄에서 안 닫힘: 아래 줄들이 값인지 칸인지 모른다
    if (open) odd.add(open[1]);
  }
  return [...odd];
}
