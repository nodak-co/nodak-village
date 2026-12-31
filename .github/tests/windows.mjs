// 이 프로세스를 윈도우로 보이게 한다. 노드는 셸을 cmd.exe 로 띄운다(fake-village.mjs 가 만드는 가짜)
Object.defineProperty(process, 'platform', { value: 'win32' });
