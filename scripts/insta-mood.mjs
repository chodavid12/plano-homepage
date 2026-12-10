#!/usr/bin/env node
// 인스타그램 "감성 한 장" — 정보형 게시물 사이에 끼울 단일 사진 게시물(글자 거의 없음)
//
//   node scripts/insta-mood.mjs                     # scripts/insta-posts/감성 한 장.json → insta/감성 한 장/
//   node scripts/insta-mood.mjs --post="파일이름"
//
// 사진: "no:공간:순번"(노션 정렬 기준 1부터), pos = object-position(4:5 크롭 위치).
// 사진마다 01.jpg, 02.jpg … 와 게시글.txt(사진별 본문 + 해시태그)를 만든다.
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
const NAME = String(flags.post ?? "감성 한 장");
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
const ROOM = { Entrance: "현관", Bedroom: "침실", Bathroom: "욕실", Kitchen: "주방", "Living Room": "거실" };

const pre = process.env.PRETENDARD_WOFF2
  ? `url("${pathToFileURL(process.env.PRETENDARD_WOFF2).href}") format("woff2")`
  : `url("https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/woff2/PretendardVariable.woff2") format("woff2")`;
const css = `
@import url("https://fonts.googleapis.com/css2?family=Jost:wght@300;400&display=block");
@font-face{font-family:"Pretendard Variable";src:${pre};font-weight:45 920;font-display:block}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;overflow:hidden;background:#111}
body{font-family:"Pretendard Variable",sans-serif;-webkit-font-smoothing:antialiased}
.abs{position:absolute}
`;
/** 사진 풀블리드 + 하단에 아주 작은 공간·단지 한 줄. 그 외 글자 없음 */
const card = (s, p, src) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>${css}</style></head><body>
  <img class="abs" style="inset:0;width:100%;height:100%;object-fit:cover;object-position:${s.pos ?? "50% 50%"}" src="${src}">
  <div class="abs" style="left:0;right:0;bottom:0;height:300px;background:linear-gradient(180deg,rgba(0,0,0,0),rgba(0,0,0,.34))"></div>
  <div class="abs" style="left:96px;right:96px;bottom:92px;display:flex;justify-content:space-between;align-items:baseline;color:#fff;text-shadow:0 1px 12px rgba(0,0,0,.3)">
    <span style="font-family:Jost,sans-serif;font-weight:300;font-size:24px;letter-spacing:.22em;text-transform:uppercase">${esc(s.space)}</span>
    <span style="font-size:21px;font-weight:500;letter-spacing:.02em;opacity:.92">${esc(aptKo(p))}</span>
  </div>
</body></html>`;

const dir = path.join(ROOT, "insta", NAME);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const { chromium } = require("playwright");
const browser = await chromium.launch();
const pg = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "insta-mood-"));
const texts = [];
for (const [i, s] of POST.shots.entries()) {
  const { p, src } = photo(s.photo);
  const f = path.join(tmp, `${i}.html`);
  fs.writeFileSync(f, card(s, p, src));
  await pg.goto(pathToFileURL(f).href, { waitUntil: "networkidle" });
  await pg.evaluate(() => document.fonts.ready);
  await pg.waitForTimeout(150);
  await pg.screenshot({ path: path.join(dir, `${pad(i + 1)}.jpg`), type: "jpeg", quality: 95 });
  texts.push(`[${pad(i + 1)}.jpg] ${aptKo(p)} · ${ROOM[s.space] ?? s.space}\n\n${s.line}\n\n${s.body}\n\n📍 ${aptKo(p)} ${ROOM[s.space] ?? ""}\n\n${s.tags} ${POST.tags}`);
}
await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
fs.writeFileSync(path.join(dir, "게시글.txt"), `감성 한 장 — 사진 1장씩 따로 올리는 게시물입니다.\n정보형 게시물 사이사이에 하나씩 끼워 올리세요.\n\n${texts.join("\n\n────────────\n\n")}\n`);
console.log(`✓ ${NAME} — ${POST.shots.length}장 → ${path.relative(ROOT, dir)}`);
