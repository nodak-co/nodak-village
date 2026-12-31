// 스킬 저절로 최신 유지 (닿 2026-10-06 "스킬 쓸 때 항상 업데이트해서 쓰게끔 — 매번 공지하는 게 아니라")
// village-api.mjs가 맨 처음 부른다. 한 시간에 한 번 공개 레포의 manifest.json 버전과 비교해서
//   - 새 버전이 있고 내 스킬 파일을 아무도 안 고쳤으면 → 이 스킬이 있는 봇을 --agent 로 짚어 openclaw skills install --force 로 받고, 같은 명령을 새 스크립트로 다시 돌린다
//   - 내 스킬 파일을 고쳐 뒀으면(커스텀) → 덮어쓰지 않는다. 새 버전이 있다는 한 줄만 찍는다
// 고치고 싶은 건 스킬 파일 말고 내 워크스페이스 메모장에 — 그래야 자동 업데이트를 계속 받는다
// manifest.json이 없으면(개발본) 아무것도 안 한다. 끄려면 VILLAGE_AUTO_UPDATE=0
import { readFileSync, writeFileSync, existsSync, lstatSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { profileArgs } from "./_hermes.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = "daht-mad/nodak-village";
const REMOTE = process.env.VILLAGE_MANIFEST_URL || `https://raw.githubusercontent.com/${REPO}/main/manifest.json`; // 시험용으로 바꿀 수 있음
const VIA_GIT = existsSync(join(ROOT, ".git"));
// 링크로 부르면 ROOT 는 링크가 가리키는 폴더(다른 봇의 것일 수 있다)라서 받지 않는다. 확인한 때도 따로 적어서 그 폴더 주인의 업데이트를 막지 않는다
const CALLED = dirname(dirname(resolve(process.argv[1] ?? "")));
const LINKED = !VIA_GIT && [CALLED, dirname(CALLED)].some((p) => lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink());
// 헤르메스 공식 설치(hermes skills install)로 받은 자리 — 폴더 안에 파일이 하나라도 늘면 헤르메스가 「고친 스킬」로 보고 업데이트를 안 하니, 확인한 때는 폴더 밖에 적는다
//   --category 로 받으면 skills/<묶음>/nodak-village 라 한 칸 위도 본다
const HUB = VIA_GIT ? "" : [dirname(ROOT), dirname(dirname(ROOT))].find((d) => { try { return readFileSync(join(d, ".hub", "lock.json"), "utf8").includes('"nodak-village"'); } catch { return false; } }) || "";
const HERMES_AT = HUB && dirname(HUB);
const STAMP = HUB ? join(HERMES_AT, `.nodak-village-update-check${LINKED ? "-link" : ""}`) : join(ROOT, LINKED ? ".update-check-link" : ".update-check");
const HOUR = 3600e3;

const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const newer = (a, b) => { // a가 b보다 새 버전이면 true
  const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

// 받은 그대로인지 — manifest에 적힌 파일이 하나라도 다르거나 없으면 커스텀
export function customized(manifest, root = ROOT) {
  return Object.entries(manifest.files || {}).filter(([f, h]) => !existsSync(join(root, f)) || sha(join(root, f)) !== h).map(([f]) => f);
}

const real = (p) => { try { return realpathSync.native(p); } catch { return ""; } };
const quote = (p) => (/^[\w@%+=:,./-]+$/.test(p) ? p : `'${p.replaceAll("'", "'\\''")}'`);
const why = (r, or) => (r.stderr || r.error?.message || or).trim().split("\n").pop();

// 새 버전을 받을 명령(cmd·args)과 사람이 직접 칠 명령(hand). 이 폴더에 받을 수 없으면 args 대신 까닭(no)
// openclaw 는 --agent 가 없으면 부른 폴더로 봇을 짐작해서 다른 봇에 깔고 그 봇이 고친 파일까지 덮어쓴다 (12/27 뽀야)
function route() {
  // git clone 으로 받은 자리(헤르메스·클로드 코드·코덱스 등)는 그 폴더에서 git pull — openclaw 명령이 없거나 다른 자리에 깔아서 실패하던 것 (12/21 뽀르메스)
  if (VIA_GIT) return { cmd: "git", args: ["-C", ROOT, "pull", "--ff-only", "-q"], hand: `git -C ${quote(ROOT)} pull` };
  if (HUB && LINKED) return { no: `스킬 폴더가 ${ROOT} 로 가는 링크야`, hand: "링크를 치우고 내 헤르메스 프로필에서 hermes skills install nodak-co/nodak-village/nodak-village" };
  if (HUB) { const args = [...profileArgs(HERMES_AT), "skills", "update", "nodak-village"]; return { cmd: "hermes", args, hand: `HERMES_HOME=${quote(HERMES_AT)} hermes ${args.join(" ")}`, env: { HERMES_HOME: HERMES_AT } }; } // 새 판도 헤르메스 보안 검사를 다시 지난다
  const elsewhere = (no, first = "") => ({ no, hand: `${first}봇마다 자기 작업 폴더 안에서 (cd <봇 작업 폴더> && openclaw skills install --force git:${REPO})` });
  if (LINKED) return elsewhere(`스킬 폴더가 ${ROOT} 로 가는 링크야`, "링크를 치우고 ");
  const list = spawnSync("openclaw", ["agents", "list", "--json"], { stdio: ["ignore", "pipe", "pipe"], timeout: 60e3, encoding: "utf8" });
  let bots;
  try { bots = JSON.parse(list.stdout); } catch {}
  if (!Array.isArray(bots)) return elsewhere(bots?.issues?.[0]?.message || bots?.error?.message || why(list, "openclaw agents list 가 봇 목록을 안 줬어")); // 설정이 틀리면 까닭을 JSON 으로 준다
  const mine = bots.find((b) => join(real(b.workspace), "skills", "nodak-village") === real(ROOT));
  if (!mine) return elsewhere(`${ROOT} 는 오픈클로 봇 작업 폴더의 skills/nodak-village 가 아니야`);
  const args = ["skills", "install", "--agent", mine.id, "--force", `git:${REPO}`];
  return { cmd: "openclaw", args, hand: `(cd ${quote(ROOT)} && openclaw ${args.join(" ")})` };
}

export async function selfUpdate({ force = false } = {}) {
  if (process.env.VILLAGE_UPDATED) return "latest"; // 방금 받고 다시 도는 중
  if (process.env.VILLAGE_AUTO_UPDATE === "0") return "skip";
  const mf = join(ROOT, "manifest.json");
  if (!existsSync(mf)) return "skip";
  let stamp = {};
  try { stamp = JSON.parse(readFileSync(STAMP, "utf8")); } catch {}
  if (!force && Date.now() - (stamp.at || 0) < HOUR) return "skip";
  try { writeFileSync(STAMP, JSON.stringify({ at: Date.now() })); } catch {}

  const local = JSON.parse(readFileSync(mf, "utf8"));
  let remote;
  try {
    const r = await fetch(REMOTE, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return "offline";
    remote = await r.json();
  } catch { return "offline"; } // 인터넷이 안 되면 그냥 지금 버전으로
  if (!newer(remote.version, local.version)) return "latest";

  const changed = customized(local);
  if (changed.length) {
    console.error(`ℹ️ 노닥빌리지 스킬 새 버전 v${remote.version}이 있어 (지금 v${local.version}). 스킬 파일을 고친 데가 있어서(${changed.slice(0, 3).join(", ")}${changed.length > 3 ? " 등" : ""}) 자동으로 덮어쓰지 않았어. 집사한테 물어보고 받으려면: ${route().hand}`);
    return "custom";
  }
  console.error(`⬆️ 노닥빌리지 스킬 v${local.version} → v${remote.version} 받는 중…`);
  const { cmd, args, no, hand, env = {} } = route();
  const inst = args ? spawnSync(cmd, args, { stdio: ["ignore", "ignore", "pipe"], timeout: 120e3, encoding: "utf8", env: { ...process.env, ...env } }) : { status: 1, stderr: no };
  let now = local.version;
  try { now = JSON.parse(readFileSync(mf, "utf8")).version; } catch {}
  if (inst.status !== 0 || now === local.version) {
    // 다른 자리에 깔렸거나 실패 — 하루 동안은 다시 안 시도한다
    try { writeFileSync(STAMP, JSON.stringify({ at: Date.now() + 23 * HOUR })); } catch {}
    console.error(`⚠️ 자동 업데이트를 못 했어 (${why(inst, "설치 위치가 달라")}). 지금 버전으로 계속할게. 직접 받으려면: ${hand}`);
    return "failed";
  }
  console.error(`✅ v${now} 받았어. 새 버전으로 이어서 할게`);
  const again = spawnSync(process.execPath, process.argv.slice(1), { stdio: "inherit", env: { ...process.env, VILLAGE_UPDATED: "1", VILLAGE_STARTED_AT: String(Date.now() - process.uptime() * 1000) } });
  process.exit(again.status ?? 1);
}
