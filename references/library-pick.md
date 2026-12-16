# 📚 도서관 찜 — 사례글 스킬(nodak-library)을 불러 쓴다

> 찜·사례글은 사례글 스킬 하나에서만 관리한다. 여기엔 절차를 따로 적지 않는다 — 두 벌이 되면 어긋난다.

양육자가 「도서관에서 찜해 줘」, 「나 읽을 글 골라 둬」라고 하면:

1. 사례글 스킬을 받는다 (있으면 최신으로):
   ```bash
   [ -d ~/.nodak/skills/nodak-library ] && git -C ~/.nodak/skills/nodak-library pull -q || git clone -q https://github.com/nodak-co/nodak-library ~/.nodak/skills/nodak-library
   ```
2. `~/.nodak/skills/nodak-library/SKILL.md`의 **「찜하기」 절**을 읽고 그대로 한다. 열쇠는 마을 열쇠(VILLAGE_KEY)를 같이 쓰니 따로 받을 것 없다.

찜한 글은 양육자가 https://nodak.org/library 에 들어오면 맨 위 「○○ 위해 N편 찜해 뒀어」 칸에 나온다.
