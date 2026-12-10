#!/usr/bin/env node
// 인스타그램 "마감재 데이터" 카드 — 모음집(사진 풀블리드)과 다른 에디토리얼·데이터형 레이아웃
//
//   node scripts/insta-mat.mjs                      # scripts/insta-posts/마감재 TOP3.json → insta/마감재 TOP3/
//   node scripts/insta-mat.mjs --post="파일이름"      # 다른 내용 파일
//
// 숫자(몇 곳에서 썼는지)는 seed.ts 에서 직접 센다 — JSON 에는 자재를 찾는 정규식(match)만 적는다.
// 사진: "no:공간:순번"(예 "65:주방:3", 순번은 노션 정렬 기준 1부터). 텍스처: { photo, zoom, x, y } — x·y 는 확대 중심(%).
// 고화질: INSTA_HIRES_DIR(노션 원본 <uuid>.jpg) 이 있으면 우선 사용. 폰트: PRETENDARD_WOFF2.

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const W = 1080;
const H = 1350;
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith("--")).map((a) => { const [k, v] = a.slice(2).split("="); return [k, v ?? true]; }));
const NAME = String(flags.post ?? "마감재 TOP3");
const POST = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/insta-posts", `${NAME}.json`), "utf8"));
const SCALE = Number(flags.scale ?? 4 / 3);

function loadSeed() {
  let s = fs.readFileSync(path.join(ROOT, "src/lib/seed.ts"), "utf8");
  s = s.slice(s.indexOf("= [") + 2);
  s = s.slice(0, s.lastIndexOf("]") + 1);
  return JSON.parse(s);
}
const P = loadSeed();
const byNo = new Map(P.map((p) => [p.no, p]));
const HIRES = process.env.INSTA_HIRES_DIR;

/** "65:주방:3" → { p, img } */
function photo(ref) {
  const [no, room, k] = ref.split(":");
  const p = byNo.get(Number(no));
  if (!p) throw new Error(`현장 #${no} 없음`);
  const list = p.images.filter((i) => i.room === room).sort((a, b) => a.sortOrder - b.sortOrder);
  const im = list[Number(k) - 1];
  if (!im) throw new Error(`#${no} ${room} ${k}번째 사진 없음`);
  return { p, im };
}
function src(ref) {
  const { im } = photo(ref);
  const uuid = (im.key ?? "").split("/")[2];
  const f = HIRES && path.join(HIRES, `${uuid}.jpg`);
  if (f && fs.existsSync(f)) return pathToFileURL(f).href;
  if (HIRES) console.warn(`  · 저해상도 사용: ${ref}`);
  return pathToFileURL(path.join(ROOT, "public", im.imageUrl)).href;
}
const aptKo = (p) => p.apartment.normalize("NFC").replace(/아파트/g, "").replace(/\(.*?\)/g, "").replace(/\s+/g, " ").replace(/(\d+)\s*py/i, "$1평").trim();
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const pad = (n) => String(n).padStart(2, "0");

// ── 데이터: 자재별 사용 현장 수 ────────────────────────
const stats = POST.items.map((it) => {
  const re = new RegExp(it.match);
  const recorded = P.filter((p) => (p.materials?.[it.category] ?? []).length);
  const used = recorded.filter((p) => p.materials[it.category].some((x) => re.test(x.replace(/\s/g, ""))));
  return { ...it, used: used.length, total: recorded.length, nos: used.map((p) => p.no) };
});
const allThree = P.filter((p) => stats.every((s) => s.nos.includes(p.no)));
const TOTAL = Math.max(...stats.map((s) => s.total));

// ── 스타일 ────────────────────────────────────────────
const C = { paper: "#EFE8DD", paper2: "#F7F3EC", ink: "#1A1714", mute: "#6E655A", wood: "#9C7C52", line: "rgba(110,101,90,.22)" };
const pre = process.env.PRETENDARD_WOFF2
  ? `url("${pathToFileURL(process.env.PRETENDARD_WOFF2).href}") format("woff2")`
  : `url("https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/woff2/PretendardVariable.woff2") format("woff2")`;
const css = `
@import url("https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@400;500;600&family=Jost:wght@300;400;500&display=block");
@font-face{font-family:"Pretendard Variable";src:${pre};font-weight:45 920;font-display:block}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;overflow:hidden}
body{background:${C.paper};color:${C.ink};font-family:"Pretendard Variable",sans-serif;-webkit-font-smoothing:antialiased;word-break:keep-all;letter-spacing:-.01em}
.card{position:relative;width:${W}px;height:${H}px;overflow:hidden}
.abs{position:absolute}
.serif{font-family:"Noto Serif KR",serif;letter-spacing:-.02em}
.jost{font-family:Jost,sans-serif}
.ph{display:block;width:100%;height:100%;object-fit:cover}
.tex{background-repeat:no-repeat}
.top{left:96px;right:96px;top:88px;display:flex;justify-content:space-between;font-size:18px;letter-spacing:.2em;color:${C.mute}}
.rule{left:96px;right:96px;height:1px;background:${C.line}}
.foot{left:96px;right:96px;bottom:100px;display:flex;justify-content:space-between;align-items:center;font-size:19px;color:${C.mute}}
.chip{display:inline-block;padding:7px 14px;border-radius:4px;background:rgba(40,36,32,.55);color:#fff;font-size:20px;font-weight:500}
`;
const page = (body, bg = C.paper) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>${css}</style></head><body style="background:${bg}"><div class="card">${body}</div></body></html>`;
const head = (l, r = "PLANO MATERIAL DATA") => `<div class="abs top"><span>${l}</span><span>${r}</span></div><div class="abs rule" style="top:132px"></div>`;
const foot = (r = "넘겨서 보기 ›") => `<div class="abs foot"><span style="font-weight:700;letter-spacing:.04em">PLANO DESIGN</span><span>${r}</span></div>`;
/** 텍스처 확대 — 사진 일부를 확대해 자재 결을 보여준다 */
const tex = (t, style) => `<div class="abs" style="${style};overflow:hidden"><img class="ph" src="${src(t.photo)}" style="object-position:${t.x}% ${t.y}%;transform:scale(${t.zoom});transform-origin:${t.x}% ${t.y}%"></div>`;

// ── 카드 ──────────────────────────────────────────────
const cards = [];
const isTop = (label) => stats.find((s) => label.includes(s.name));
/** 사진 위 핫스팟 — 점 + 라벨. side "l" 이면 라벨을 점 왼쪽에 둔다. TOP3 자재는 짙은 라벨 */
const spot = (l) => {
  const top = isTop(l.text);
  const pill = `<span style="padding:10px 18px;border-radius:999px;font-size:23px;font-weight:600;white-space:nowrap;${top ? `background:${C.ink};color:#fff` : "background:rgba(250,248,243,.94);color:" + C.ink};box-shadow:0 6px 18px -6px rgba(0,0,0,.35)">${esc(l.text)}</span>`;
  const dot = `<span style="flex:none;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 0 0 7px rgba(255,255,255,.38),0 2px 8px rgba(0,0,0,.3)"></span>`;
  return l.side === "l"
    ? `<div class="abs" style="right:${W - l.x - 9}px;top:${l.y - 22}px;display:flex;align-items:center;gap:12px">${pill}${dot}</div>`
    : `<div class="abs" style="left:${l.x - 9}px;top:${l.y - 22}px;display:flex;align-items:center;gap:12px">${dot}${pill}</div>`;
};
const shade = `<div class="abs" style="inset:0;background:linear-gradient(180deg,rgba(0,0,0,.22) 0%,rgba(0,0,0,0) 16%,rgba(0,0,0,0) 62%,rgba(0,0,0,.6) 100%)"></div>`;
const logo = `<div class="abs" style="left:96px;top:84px;font-size:22px;font-weight:700;letter-spacing:.04em;color:#fff;text-shadow:0 1px 10px rgba(0,0,0,.25)">PLANO DESIGN</div>`;
const photoCard = (sp, bottom, corner = "") => page(`
  <img class="abs ph" style="inset:0;width:100%;height:100%;object-position:${sp.pos ?? "50% 50%"}" src="${src(sp.photo)}">
  ${shade}${logo}
  ${corner ? `<div class="abs" style="right:96px;top:80px;font-size:22px;font-weight:600;color:#fff;text-shadow:0 1px 10px rgba(0,0,0,.25)">${corner}</div>` : ""}
  ${sp.labels.map(spot).join("")}
  <div class="abs" style="left:96px;right:96px;bottom:140px;color:#fff">${bottom}</div>`);

if (POST.spots) {
  // 1. 커버
  const cv = POST.cover;
  cards.push(photoCard(cv, `<div style="font-size:62px;font-weight:500;line-height:1.28;letter-spacing:-.03em;text-shadow:0 2px 18px rgba(0,0,0,.3)">${cv.title.replace("{total}", TOTAL)}</div>`));
  // 2. 순위 — 숫자만 크게
  cards.push(page(`
  ${head("RANKING")}
  <div class="abs serif" style="left:96px;right:96px;top:210px;font-size:56px;font-weight:500;line-height:1.42">${POST.overview.title.replace("{total}", TOTAL)}</div>
  <div class="abs" style="left:96px;right:96px;top:480px">
    ${stats.map((s, i) => `
    <div style="display:flex;align-items:center;gap:30px;padding:30px 0;border-top:1px solid ${C.line}">
      ${tex(s.texture, "position:relative;flex:none;width:150px;height:150px")}
      <div style="flex:1"><div style="font-size:22px;color:${C.wood};font-weight:600">${esc(s.label)}</div>
        <div style="margin-top:6px;font-size:38px;font-weight:700">${esc(s.name)}</div></div>
      <div style="text-align:right;white-space:nowrap"><span class="jost" style="font-size:80px;line-height:1">${s.used}</span><span style="font-size:26px;color:${C.mute}"> / ${s.total}곳</span></div>
    </div>`).join("")}
  </div>
  ${foot()}`));
  // 3~. 집마다 핫스팟
  POST.spots.forEach((sp, i) => {
    const { p } = photo(sp.photo);
    cards.push(photoCard(sp, `<div style="font-size:50px;font-weight:600;letter-spacing:-.03em;text-shadow:0 2px 16px rgba(0,0,0,.3)">${esc(aptKo(p))}</div>`, `${pad(i + 1)} / ${pad(POST.spots.length)}`));
  });
  // 끝. 조합 요약 + 상담
  cards.push(page(`
  ${head("SUMMARY")}
  <div class="abs serif" style="left:96px;right:96px;top:210px;font-size:56px;font-weight:500;line-height:1.42">${POST.end.title.replace("{n}", allThree.length)}</div>
  <div class="abs" style="left:96px;right:96px;top:470px;display:flex;gap:16px">
    ${stats.map((s) => `<div style="flex:1">${tex(s.texture, "position:relative;width:100%;height:420px")}
      <div style="margin-top:18px;font-size:20px;color:${C.wood};font-weight:600">${esc(s.label)}</div>
      <div style="margin-top:4px;font-size:27px;font-weight:700">${esc(s.name)}</div></div>`).join("")}
  </div>
  <div class="abs" style="left:96px;right:96px;top:1080px;font-size:27px;line-height:1.6;color:#3A342D">${POST.end.sub}</div>
  ${foot("상담 신청은 프로필 링크에서")}`, C.paper2));
} else {

// 1. 커버 — 텍스처 3단
cards.push(page(`
  <div class="abs" style="left:96px;top:84px;font-size:22px;font-weight:700;letter-spacing:.04em">PLANO DESIGN</div>
  <div class="abs serif" style="left:96px;right:96px;top:170px;font-size:74px;font-weight:500;line-height:1.32">${POST.cover.title.replace("{total}", TOTAL)}</div>
  <div class="abs" style="left:96px;top:520px;font-size:26px;color:${C.mute};line-height:1.6">${POST.cover.sub.replace("{total}", TOTAL)}</div>
  ${stats.map((s, i) => {
    const x = 96 + i * (288 + 12);
    return `${tex(s.texture, `left:${x}px;top:660px;width:288px;height:470px`)}
    <div class="abs" style="left:${x}px;top:1150px;width:288px">
      <div style="font-size:18px;color:${C.wood};font-weight:600;letter-spacing:.06em">${pad(i + 1)} · ${esc(s.label)}</div>
      <div style="margin-top:6px;font-size:22px;font-weight:700">${esc(s.name)}</div></div>`;
  }).join("")}
`));

// 2. 한눈에 — 막대 데이터
cards.push(page(`
  ${head("RANKING")}
  <div class="abs serif" style="left:96px;right:96px;top:210px;font-size:56px;font-weight:500;line-height:1.42">${POST.overview.title.replace("{total}", TOTAL)}</div>
  <div class="abs" style="left:96px;right:96px;top:420px">
    ${stats.map((s, i) => `
    <div style="padding:32px 0;border-top:1px solid ${C.line}">
      <div style="display:flex;align-items:baseline;justify-content:space-between">
        <div><span style="font-size:22px;color:${C.wood};font-weight:600">${pad(i + 1)} ${esc(s.label)}</span>
          <div style="margin-top:8px;font-size:36px;font-weight:700">${esc(s.name)}</div></div>
        <div style="text-align:right"><span class="jost" style="font-size:76px;font-weight:400;line-height:1">${s.used}</span><span style="font-size:28px;font-weight:600;margin-left:4px">곳</span></div>
      </div>
      <div style="margin-top:22px;height:10px;border-radius:5px;background:rgba(110,101,90,.14)"><div style="width:${(s.used / s.total) * 100}%;height:100%;border-radius:5px;background:${C.wood}"></div></div>
      <div style="margin-top:12px;font-size:20px;color:${C.mute}">${esc(s.label)} 자재 기록이 있는 ${s.total}곳 중 ${s.used}곳 · ${Math.round((s.used / s.total) * 100)}%</div>
    </div>`).join("")}
  </div>
  ${foot()}
`));

// 3~8. 자재마다 데이터 카드 + 사진 카드
stats.forEach((s, i) => {
  cards.push(page(`
  ${head(`${pad(i + 1)} · ${s.label.toUpperCase?.() ?? s.label}`, s.en)}
  ${tex(s.detail ?? s.texture, `left:96px;right:96px;top:176px;height:440px`)}
  <div class="abs" style="left:96px;right:96px;top:650px">
    <div style="font-size:22px;color:${C.wood};font-weight:600">${pad(i + 1)} ${esc(s.label)}</div>
    <div class="serif" style="margin-top:10px;font-size:64px;font-weight:500">${esc(s.name)}</div>
    <div style="margin-top:8px;font-size:21px;color:${C.mute}">${esc(s.brand)}</div>
    <div style="margin-top:30px;display:flex;align-items:center;gap:28px">
      <div><span class="jost" style="font-size:96px;line-height:1">${s.used}</span><span style="font-size:30px;font-weight:600;margin-left:4px">곳</span></div>
      <div style="font-size:23px;line-height:1.6;color:#4A433B">${esc(s.label)} 자재 기록이 있는<br>${s.total}곳 중 ${Math.round((s.used / s.total) * 100)}%가 선택</div>
    </div>
    <div style="margin-top:28px;padding-top:26px;border-top:1px solid ${C.line};font-size:25px;line-height:1.65;color:#3A342D">${s.why}</div>
  </div>
  ${foot()}
`, C.paper2));

  const [a, b, c] = s.photos.map(photo);
  cards.push(page(`
  <div class="abs" style="left:0;right:0;top:0;height:760px"><img class="ph" src="${src(s.photos[0])}" style="object-position:${s.focus?.[0] ?? "50% 50%"}"></div>
  <div class="abs" style="left:96px;top:684px"><span class="chip">${esc(aptKo(a.p))}</span></div>
  <div class="abs" style="left:96px;top:800px;width:436px;height:300px"><img class="ph" src="${src(s.photos[1])}" style="object-position:${s.focus?.[1] ?? "50% 50%"}"></div>
  <div class="abs" style="right:96px;top:800px;width:436px;height:300px"><img class="ph" src="${src(s.photos[2])}" style="object-position:${s.focus?.[2] ?? "50% 50%"}"></div>
  <div class="abs" style="left:96px;top:1110px;width:436px;font-size:19px;color:${C.mute}">${esc(aptKo(b.p))}</div>
  <div class="abs" style="right:96px;top:1110px;width:436px;font-size:19px;color:${C.mute}">${esc(aptKo(c.p))}</div>
  <div class="abs" style="left:96px;right:96px;top:1160px;font-size:23px;line-height:1.5"><b style="color:${C.wood}">${esc(s.name)}</b> · ${s.tip}</div>
  <div class="abs" style="left:96px;top:84px;font-size:22px;font-weight:700;letter-spacing:.04em;color:#fff;text-shadow:0 1px 10px rgba(0,0,0,.25)">PLANO DESIGN</div>
  <div class="abs" style="right:96px;top:80px;font-size:22px;font-weight:600;color:#fff;text-shadow:0 1px 10px rgba(0,0,0,.25)">${pad(i + 1)} ${esc(s.label)}</div>
`, C.paper));
});

// 9. 세 가지를 한 집에
const combo = photo(POST.combo.photo);
cards.push(page(`
  <img class="abs ph" style="inset:0;width:100%;height:100%;object-position:${POST.combo.focus ?? "50% 50%"}" src="${src(POST.combo.photo)}">
  <div class="abs" style="inset:0;background:linear-gradient(180deg,rgba(0,0,0,.2) 0%,rgba(0,0,0,0) 20%,rgba(0,0,0,0) 48%,rgba(0,0,0,.62) 100%)"></div>
  <div class="abs" style="left:96px;top:84px;font-size:22px;font-weight:700;letter-spacing:.04em;color:#fff">PLANO DESIGN</div>
  ${POST.combo.labels.map((l, i) => `<div class="abs" style="left:${l.x}px;top:${l.y}px;display:flex;align-items:center;gap:10px">
    <span style="width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 0 0 6px rgba(255,255,255,.35)"></span>
    <span style="padding:9px 16px;border-radius:999px;background:rgba(250,248,243,.92);font-size:21px;font-weight:600">${esc(stats[i].label)} · ${esc(stats[i].name)}</span></div>`).join("")}
  <div class="abs" style="left:96px;right:96px;bottom:150px;color:#fff">
    <div style="font-size:58px;font-weight:500;line-height:1.28;letter-spacing:-.03em;text-shadow:0 2px 18px rgba(0,0,0,.28)">${POST.combo.title.replace("{n}", allThree.length)}</div>
    <div style="margin-top:22px;font-size:27px;line-height:1.6;color:rgba(255,255,255,.92)">${POST.combo.sub}</div>
    <div style="margin-top:22px"><span class="chip">${esc(aptKo(combo.p))}</span></div>
  </div>
  <div class="abs" style="left:96px;right:96px;bottom:84px;display:flex;justify-content:flex-end;font-size:19px;color:rgba(255,255,255,.85)">상담 신청은 프로필 링크에서</div>
`));

}

// ── 캡션 ──────────────────────────────────────────────
const c = POST.caption;
const caption = `${c.hook.replace("{total}", TOTAL)}

${c.lead.replace("{total}", TOTAL)}

${stats.map((s, i) => `${pad(i + 1)} ${s.label} — ${s.name} (${s.brand})
${s.total}곳 중 ${s.used}곳에서 선택. ${c.why[i]}`).join("\n\n")}

세 가지를 한 집에 모두 쓴 현장도 ${allThree.length}곳이에요.
${c.close}

${c.tags}
`;

// ── 렌더 ──────────────────────────────────────────────
const dir = path.join(ROOT, "insta", NAME);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const { chromium } = require("playwright");
const browser = await chromium.launch();
const pg = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "insta-mat-"));
for (const [i, html] of cards.entries()) {
  const f = path.join(tmp, `${i}.html`);
  fs.writeFileSync(f, html);
  await pg.goto(pathToFileURL(f).href, { waitUntil: "networkidle" });
  await pg.evaluate(() => document.fonts.ready);
  await pg.waitForTimeout(150);
  await pg.screenshot({ path: path.join(dir, `${pad(i + 1)}.jpg`), type: "jpeg", quality: 95 });
}
await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
fs.writeFileSync(path.join(dir, "caption.txt"), caption);
console.log(stats.map((s) => `${s.label} ${s.name}: ${s.used}/${s.total}`).join(" · "), `· 세 가지 모두 ${allThree.length}곳(${allThree.map((p) => p.no).join(",")})`);
console.log(`✓ ${NAME} — ${cards.length}장 → ${path.relative(ROOT, dir)}`);
