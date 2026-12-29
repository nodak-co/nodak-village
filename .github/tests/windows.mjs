// 이 프로세스를 윈도우로 보이게 한다. 노드는 셸을 cmd.exe 로 띄운다(fake-bin/cmd.exe)
Object.defineProperty(process, 'platform', { value: 'win32' });
