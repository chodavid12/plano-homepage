#!/usr/bin/env node
// 인스타그램 "마감재 조합" 카드 — 예쁜 컷 위주로, 집마다 어떤 자재를 어디에 썼는지 + 왜 어울리는지 한 줄
//
//   node scripts/insta-combo.mjs                    # scripts/insta-posts/마감재 조합.json → insta/마감재 조합/
//   node scripts/insta-combo.mjs --post="파일이름"
//
// 비교형: cover.split 로 좌우 반반 커버, endKicker 로 끝 카드 행 제목만 따로.
// 정보형으로도 쓴다: 카드에 kicker(예 "TIP 01 · 거실")를 주면 단지명 자리에 들어간다.
// 집 카드: 위 1080×1050 사진(핫스팟 라벨) + 아래 종이 띠(라벨 지점 확대 스와치 + 조합 포인트).
// 사진: "no:공간:순번"(노션 정렬 기준 1부터), pos = object-position. 라벨 x·y 는 사진 영역(1080×1050) 기준 px.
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
const PH = 1050; // 집 카드 사진 높이
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith("--")).map((a) => { const [k, v] = a.slice(2).split("="); return [k, v ?? true]; }));
const NAME = String(flags.post ?? "마감재 조합");
const POST = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/insta-posts", `${NAME}.json`), "utf8"));
const SCALE = Number(flags.scale ?? 4 / 3);

let seed = fs.readFileSync(path.join(ROOT, "src/lib/seed.ts"), "utf8");
seed = JSON.parse(seed.slice(seed.indexOf("= [") + 2, seed.lastIndexOf("]") + 1));
const byNo = new Map(seed.map((p) => [p.no, p]));
const HIRES = process.env.INSTA_HIRES_DIR;

function photo(ref) {
  const [no, room, k] = ref.split(":");
  const p = byNo.get(Number(no));
  if (!p) throw new Error(`현장 #${no} 없음`);
  const im = p.images.filter((i) => i.room === room).sort((a, b) => a.sortOrder - b.sortOrder)[Number(k) - 1];
  if (!im) throw new Error(`#${no} ${room} ${k}번째 사진 없음`);
  const uuid = (im.key ?? "").split("/")[2];
  const f = HIRES && path.join(HIRES, `${uuid}.jpg`);
  if (f && fs.existsSync(f)) return { p, src: pathToFileURL(f).href };
  if (HIRES) console.warn(`  · 저해상도 사용: ${ref}`);
  return { p, src: pathToFileURL(path.join(ROOT, "public", im.imageUrl)).href };
}
const aptKo = (p) => p.apartment.normalize("NFC").replace(/아파트/g, "").replace(/\(.*?\)/g, "").replace(/\s+/g, " ").replace(/(\d+)\s*py/i, "$1평").trim();
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const pad = (n) => String(n).padStart(2, "0");
const N = POST.homes.length;
const fill = (s) => String(s).replace(/\{n\}/g, N);

const C = { paper: "#EFE8DD", ink: "#1A1714", mute: "#6E655A", wood: "#9C7C52", line: "rgba(110,101,90,.22)" };
const pre = process.env.PRETENDARD_WOFF2
  ? `url("${pathToFileURL(process.env.PRETENDARD_WOFF2).href}") format("woff2")`
  : `url("https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/woff2/PretendardVariable.woff2") format("woff2")`;
const css = `
@import url("https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@400;500&family=Jost:wght@300;400&display=block");
@font-face{font-family:"Pretendard Variable";src:${pre};font-weight:45 920;font-display:block}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;overflow:hidden}
body{background:${C.paper};color:${C.ink};font-family:"Pretendard Variable",sans-serif;-webkit-font-smoothing:antialiased;word-break:keep-all;letter-spacing:-.01em}
.card{position:relative;width:${W}px;height:${H}px;overflow:hidden}
.abs{position:absolute}
.serif{font-family:"Noto Serif KR",serif;letter-spacing:-.02em}
.jost{font-family:Jost,sans-serif}
.ph{display:block;width:100%;height:100%;object-fit:cover}
`;
const page = (body) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>${css}</style></head><body><div class="card">${body}</div></body></html>`;

/** 사진 위 핫스팟 — 점 + 라벨. side "l" 이면 라벨을 점 왼쪽에 */
const spot = (l) => {
  const pill = `<span style="padding:10px 18px;border-radius:999px;font-size:23px;font-weight:600;white-space:nowrap;background:rgba(250,248,243,.94);color:${C.ink};box-shadow:0 6px 18px -6px rgba(0,0,0,.35)">${esc(l.text)}</span>`;
  const dot = `<span style="flex:none;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 0 0 7px rgba(255,255,255,.38),0 2px 8px rgba(0,0,0,.3)"></span>`;
  return l.side === "l"
    ? `<div class="abs" style="right:${W - l.x - 9}px;top:${l.y - 22}px;display:flex;align-items:center;gap:12px">${pill}${dot}</div>`
    : `<div class="abs" style="left:${l.x - 9}px;top:${l.y - 22}px;display:flex;align-items:center;gap:12px">${dot}${pill}</div>`;
};
/** 라벨 지점을 확대한 동그란 스와치 — 사진 영역과 같은 cover 박스를 z배로 키워 (x,y) 를 가운데로 */
const swatch = (src, pos, l0, d = 92, z = 3) => { const l = { x: l0.sx ?? l0.x, y: l0.sy ?? l0.y }; return `<div style="position:relative;flex:none;width:${d}px;height:${d}px;border-radius:50%;overflow:hidden;box-shadow:0 0 0 3px ${C.paper},0 4px 14px -4px rgba(0,0,0,.35)">
  <img style="position:absolute;left:${d / 2 - l.x * z}px;top:${d / 2 - l.y * z}px;width:${W * z}px;height:${PH * z}px;object-fit:cover;object-position:${pos}" src="${src}"></div>`; };
const swatches = (src, pos, labels, d, max = 4) => `<div style="flex:none;display:flex;width:${max * d - (max - 1) * 14}px">${labels.filter((l) => l.sw !== false).map((l, i) => `<div style="margin-left:${i ? -14 : 0}px">${swatch(src, pos, l, d)}</div>`).join("")}</div>`;

/** band:"number" 이면 스와치 대신 큰 번호(정보형 TIP 게시물용) */
const NUM = POST.band === "number";
/** 스와치 칸 폭 = 이 게시물에서 스와치가 가장 많은 집 기준(칸 폭을 맞춰 글 시작 위치 정렬) */
const MAXSW = Math.max(1, ...POST.homes.map((h) => h.labels.filter((l) => l.sw !== false).length));
const num = (i, size, w) => `<div class="jost" style="flex:none;width:${w}px;font-size:${size}px;font-weight:300;line-height:1;color:${C.wood}">${pad(i + 1)}</div>`;

const cards = [];
// 1. 커버 — 사진 풀블리드 + 제목
{
  const cv = POST.cover;
  // split: [{photo,pos,tag}, {…}] 이면 좌우 반반 비교 커버
  const bg = cv.split
    ? cv.split.map((c, i) => `<div class="abs" style="top:0;bottom:0;left:${i * W / 2}px;width:${W / 2}px;overflow:hidden">
      <img class="ph" style="object-position:${c.pos}" src="${photo(c.photo).src}">
      <div class="abs" style="left:0;right:0;top:170px;text-align:center"><span style="padding:10px 22px;border-radius:999px;font-size:24px;font-weight:600;background:rgba(250,248,243,.94);color:${C.ink}">${esc(c.tag)}</span></div></div>`).join("")
      + `<div class="abs" style="left:${W / 2 - 2}px;top:0;bottom:0;width:4px;background:#fff"></div>`
    : `<img class="abs ph" style="inset:0;object-position:${cv.pos}" src="${photo(cv.photo).src}">`;
  cards.push(page(`
  ${bg}
  <div class="abs" style="inset:0;background:linear-gradient(180deg,rgba(0,0,0,.2) 0%,rgba(0,0,0,0) 18%,rgba(0,0,0,0) 52%,rgba(0,0,0,.62) 100%)"></div>
  <div class="abs" style="left:96px;top:84px;font-size:22px;font-weight:700;letter-spacing:.04em;color:#fff">PLANO DESIGN</div>
  <div class="abs" style="left:96px;right:96px;bottom:150px;color:#fff;text-shadow:0 2px 18px rgba(0,0,0,.3)">
    <div style="font-size:24px;font-weight:500;letter-spacing:.02em;opacity:.9">${esc(fill(cv.sub))}</div>
    <div style="margin-top:18px;font-size:66px;font-weight:500;line-height:1.26;letter-spacing:-.03em">${fill(cv.title)}</div>
  </div>
  <div class="abs" style="right:96px;bottom:100px;font-size:20px;color:#fff;opacity:.85">넘겨서 보기 ›</div>`));
}
// 2~. 집마다 — 사진 + 라벨 / 종이 띠에 스와치 + 조합 포인트
const homes = POST.homes.map((h) => ({ ...h, ...photo(h.photo) }));
homes.forEach((h, i) => {
  cards.push(page(`
  <div class="abs" style="left:0;top:0;width:${W}px;height:${PH}px;overflow:hidden">
    <img class="ph" style="object-position:${h.pos}" src="${h.src}">
    <div class="abs" style="inset:0;background:linear-gradient(180deg,rgba(0,0,0,.2) 0%,rgba(0,0,0,0) 16%)"></div>
    <div class="abs" style="left:96px;top:84px;font-size:22px;font-weight:700;letter-spacing:.04em;color:#fff">PLANO DESIGN</div>
    <div class="abs" style="right:96px;top:80px;font-size:22px;font-weight:600;color:#fff;text-shadow:0 1px 10px rgba(0,0,0,.45)">${pad(i + 1)} / ${pad(N)}</div>
    ${h.labels.map(spot).join("")}
  </div>
  <div class="abs" style="left:96px;right:96px;top:${PH}px;height:${H - PH}px;display:flex;align-items:center;gap:40px">
    ${NUM ? num(i, 120, 330) : swatches(h.src, h.pos, h.labels, 92, Math.min(4, MAXSW))}
    <div style="flex:1;min-width:0">
      <div style="font-size:20px;font-weight:600;color:${C.wood}">${esc(h.kicker ?? aptKo(h.p))}</div>
      <div style="margin-top:10px;font-size:29px;font-weight:600;line-height:1.42;letter-spacing:-.025em">${h.point}</div>
    </div>
  </div>`));
});
// 끝. 조합 모아보기 — 저장용
cards.push(page(`
  <div class="abs" style="left:96px;right:96px;top:88px;display:flex;justify-content:space-between;font-size:18px;letter-spacing:.2em;color:${C.mute}"><span>${esc(POST.end.over ?? "COMBINATION")}</span><span>PLANO DESIGN</span></div>
  <div class="abs" style="left:96px;right:96px;top:132px;height:1px;background:${C.line}"></div>
  <div class="abs serif" style="left:96px;right:96px;top:190px;font-size:50px;font-weight:500;line-height:1.4">${fill(POST.end.title)}</div>
  <div class="abs" style="left:96px;right:96px;top:400px">
    ${homes.map((h) => `
    <div style="display:flex;align-items:center;gap:30px;padding:${N <= 2 ? 44 : 20}px 0;border-top:1px solid ${C.line}">
      ${NUM ? num(homes.indexOf(h), 64, 176) : swatches(h.src, h.pos, h.labels.slice(0, 3), N <= 2 ? 120 : 68, Math.min(3, MAXSW))}
      <div style="flex:1"><div style="font-size:${N <= 2 ? 20 : 18}px;color:${C.mute}">${esc(h.endKicker ?? h.kicker ?? aptKo(h.p))}</div>
        <div style="margin-top:4px;font-size:${N <= 2 ? 36 : 27}px;font-weight:700">${esc(h.short)}</div>
        ${h.tip ? `<div style="margin-top:8px;font-size:23px;color:${C.mute}">${esc(h.tip)}</div>` : ""}</div>
    </div>`).join("")}
  </div>
  <div class="abs" style="left:96px;right:96px;bottom:100px;display:flex;justify-content:space-between;font-size:19px;color:${C.mute}"><span style="font-weight:700;letter-spacing:.04em">PLANO DESIGN</span><span>${esc(POST.end.foot)}</span></div>`));

// ── 게시글 ────────────────────────────────────────────
const cp = POST.caption;
const caption = [
  fill(cp.hook), "", fill(cp.lead), "",
  ...homes.map((h, i) => `${pad(i + 1)} ${h.kicker ?? aptKo(h.p)}\n${h.labels.map((l) => `· ${l.text.replace(" · ", ": ")}`).join("\n")}\n→ ${h.point.replace(/<br>/g, " ")}`).join("\n\n").split("\n"),
  "", cp.close, "", cp.tags,
].join("\n");

// ── 렌더 ──────────────────────────────────────────────
const dir = path.join(ROOT, "insta", NAME);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const { chromium } = require("playwright");
const browser = await chromium.launch();
const pg = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "insta-combo-"));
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
fs.writeFileSync(path.join(dir, "caption.txt"), caption + "\n");
console.log(`✓ ${NAME} — ${cards.length}장 → ${path.relative(ROOT, dir)}`);
