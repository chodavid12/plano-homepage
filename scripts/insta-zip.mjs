#!/usr/bin/env node
// 인스타그램 캐러셀 카드 생성기 — "OOO아파트 Zip · 주방편/거실편"
//
// 같은 단지에서 시공한 여러 현장의 같은 공간(주방/거실…)을 한 세트로 묶어
// 1080×1350(4:5) JPG 카드로 렌더한다. 사진·자재 정보는 src/lib/seed.ts(노션 동기화본)만 읽는다.
//
//   node scripts/insta-zip.mjs --list                 # 묶을 수 있는 단지 목록
//   node scripts/insta-zip.mjs 흑석한강푸르지오 주방     # 한 세트
//   node scripts/insta-zip.mjs --all                  # 3곳 이상인 단지 × 주방·거실 전부
//
// 옵션: --min=3(세트 최소 현장 수) · --out=insta(출력 폴더)
// 현장 제외: --skip=59        (예: 사진이 다른 현장과 중복된 경우)
// 사진 교체: --pick=64:3,15:2  → 현장 64 는 해당 공간 3번째 사진을 메인으로
// 요구: playwright(require 가능해야 함). 폰트 오프라인 사용 시 PRETENDARD_WOFF2=/path/PretendardVariable.woff2

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const W = 1080;
const H = 1350;

// ── 인자 ──────────────────────────────────────────────
const argv = process.argv.slice(2);
const flags = Object.fromEntries(
  argv.filter((a) => a.startsWith("--")).map((a) => {
    const [k, v] = a.slice(2).split("=");
    return [k, v ?? true];
  }),
);
const pos = argv.filter((a) => !a.startsWith("--"));
const MIN = Number(flags.min ?? 3);
const OUT = path.resolve(ROOT, flags.out ?? "insta");
const SKIP = new Set(String(flags.skip ?? "").split(",").filter(Boolean).map(Number));
const PICK = Object.fromEntries(
  String(flags.pick ?? "")
    .split(",")
    .filter(Boolean)
    .map((s) => s.split(":").map(Number)),
);

// ── 데이터 ────────────────────────────────────────────
function loadSeed() {
  let s = fs.readFileSync(path.join(ROOT, "src/lib/seed.ts"), "utf8");
  s = s.slice(s.indexOf("= [") + 2);
  s = s.slice(0, s.lastIndexOf("]") + 1);
  return JSON.parse(s);
}

/** "흑석한강센트레빌2차 33py" → "흑석한강센트레빌" — 차수·평형·'아파트'·괄호 제거 */
function complexKey(apt) {
  return apt
    .normalize("NFC")
    .replace(/\(.*?\)/g, "")
    .replace(/\d+\s*py/gi, "")
    .replace(/\d+차/g, "")
    .replace(/아파트/g, "")
    .replace(/\s+/g, "")
    .replace(/^흑석센트레빌/, "흑석한강센트레빌") // 같은 단지 표기 통일
    .trim();
}

const pyOf = (p) => Number((p.areaSupply ?? p.apartment ?? "").match(/(\d+)\s*py/i)?.[1] ?? 0);

function groups(projects, room) {
  const m = new Map();
  for (const p of projects) {
    if (SKIP.has(p.no)) continue;
    const imgs = p.images.filter((i) => i.room === room);
    if (!imgs.length) continue;
    const k = complexKey(p.apartment ?? p.title);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push({ ...p, roomImgs: imgs.sort((a, b) => a.sortOrder - b.sortOrder) });
  }
  for (const list of m.values()) list.sort((a, b) => pyOf(a) - pyOf(b) || a.sortOrder - b.sortOrder);
  return m;
}

// ── 자재 문구 ─────────────────────────────────────────
// "올고다마루 |로카(기본사이즈)| 세인트 베이지" → { brand, product, color }
function parseMat(s) {
  const parts = s.split("|").map((x) => x.trim().replace(/\(기본사이즈\)/, ""));
  if (parts.length >= 3) return { brand: parts[0], product: parts[1], color: parts.slice(2).join(" ").trim() };
  if (parts.length === 2) return { brand: parts[0], product: "", color: parts[1] };
  return { brand: "", product: "", color: parts[0] };
}
const isCode = (t) => /^[A-Z]{0,4}\d[\d-]*$/.test(t.replace(/\s/g, ""));
function matLabel(s, { keepProduct = true } = {}) {
  const { brand, product, color } = parseMat(s);
  const prod = keepProduct && product && !isCode(product) ? ` ${product}` : "";
  return `${brand}${prod}${color ? ` · ${color}` : ""}`.trim();
}

/** 같은 브랜드끼리 묶기: ["한솔 | 포그그레이","한솔 | 도브화이트"] → "한솔 포그그레이 · 도브화이트" */
function brandJoin(list) {
  const by = new Map();
  for (const x of list) {
    const { brand, color } = parseMat(x);
    if (!by.has(brand)) by.set(brand, []);
    by.get(brand).push(color);
  }
  return [...by].map(([b, cs]) => `${b} ${cs.join(" · ")}`.trim()).join(" / ");
}

function specLines(p, room) {
  const m = p.materials ?? {};
  const lines = [];
  if (room === "주방") {
    const furn = m["가구재"] ?? [];
    const top = furn.filter((s) => /하이막스|칸스톤|세라믹|인조|스톤/.test(s));
    const door = furn.filter((s) => !top.includes(s));
    if (door.length) lines.push(["도어", brandJoin(door)]);
    if (top.length) lines.push(["상판", brandJoin(top)]);
    if (m["마루"]?.[0]) lines.push(["바닥", matLabel(m["마루"][0])]);
  } else {
    if (m["마루"]?.[0]) lines.push(["바닥", matLabel(m["마루"][0])]);
    if (m["도배"]?.[0]) lines.push(["벽지", matLabel(m["도배"][0], { keepProduct: false })]);
    const furn = (m["가구재"] ?? []).filter((s) => !/하이막스|칸스톤/.test(s));
    if (furn.length) lines.push(["가구", brandJoin(furn)]);
  }
  return lines;
}

// ── 템플릿 (Apple 톤: 가운데 정렬 · 굵은 헤드라인 · 넓은 여백 · 둥근 타일) ──
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const img = (u) => pathToFileURL(path.join(ROOT, "public", u)).href;
// CSS mask 는 file:// 을 못 읽어서 data URI 로 넣는다
const SYMBOL = `data:image/png;base64,${fs.readFileSync(path.join(ROOT, "public/brand/symbol-white.png")).toString("base64")}`;

// 색 — 사이트 토큰 그대로
const C = { paper: "#FAF8F3", surface: "#F3EDE3", line: "#E8DECF", wood: "#9C7C52", woodDk: "#7E6340", mute: "#6E655A", ink: "#1A1714" };

const pyKo = (h) => `${pyOf(h)}평`;
const aptKo = (h) => h.apartment.replace(/\s+/g, " ").replace(/(\d+)\s*py/i, "$1평").trim();
const pad = (n) => String(n).padStart(2, "0");

/** 카드 헤드라인 — 그 집의 대표 마감 컬러 (주방=도어, 거실=마루) */
function headlineOf(h, room) {
  const m = h.materials ?? {};
  if (room === "주방") {
    const door = (m["가구재"] ?? []).filter((s) => !/하이막스|칸스톤|세라믹|인조|스톤/.test(s)).map((s) => parseMat(s).color);
    if (door.length) return door.slice(0, 2).join(" & ");
  } else if (m["마루"]?.[0]) {
    return `${parseMat(m["마루"][0]).color} 마루`;
  }
  return `${pyKo(h)} ${room}`;
}

/** 하단 스펙 3칸 — 브랜드 + 컬러만 짧게 */
function specCols(h, room) {
  const m = h.materials ?? {};
  const short = (s) => { const { brand, color } = parseMat(s); return `${brand} ${color}`.trim(); };
  const furn = m["가구재"] ?? [];
  const top = furn.filter((s) => /하이막스|칸스톤|세라믹|인조|스톤/.test(s));
  const door = furn.filter((s) => !top.includes(s));
  const cols = room === "주방"
    ? [["도어", door.length ? brandJoin(door) : ""], ["상판", top[0] ? short(top[0]) : ""], ["바닥", m["마루"]?.[0] ? short(m["마루"][0]) : ""]]
    : [["바닥", m["마루"]?.[0] ? short(m["마루"][0]) : ""], ["벽지", m["도배"]?.[0] ? short(m["도배"][0]) : ""], ["가구", door.length ? brandJoin(door) : ""]];
  return cols.filter(([, v]) => v);
}

function css() {
  const pre = process.env.PRETENDARD_WOFF2
    ? `url("${pathToFileURL(process.env.PRETENDARD_WOFF2).href}") format("woff2")`
    : `url("https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/woff2/PretendardVariable.woff2") format("woff2")`;
  return `
@font-face{font-family:"Pretendard Variable";src:${pre};font-weight:45 920;font-display:block}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;overflow:hidden}
body{background:${C.paper};color:${C.ink};font-family:"Pretendard Variable",-apple-system,sans-serif;-webkit-font-smoothing:antialiased;word-break:keep-all;letter-spacing:-.01em}
.card{position:relative;width:${W}px;height:${H}px;overflow:hidden}
.ph{display:block;width:100%;height:100%;object-fit:cover}
.tile{border-radius:32px;overflow:hidden;min-height:0;min-width:0;background:${C.surface}}
.eyebrow{font-size:28px;font-weight:600;color:${C.wood};letter-spacing:-.01em}
.h1{font-weight:700;letter-spacing:-.035em;line-height:1.08}
.sub{font-weight:500;color:${C.mute};letter-spacing:-.015em}
.grad{background:linear-gradient(100deg,#C3A87F 0%,#9C7C52 55%,#7E6340 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
.center{text-align:center}
.glass{background:rgba(250,248,243,.72);backdrop-filter:blur(18px) saturate(1.4);-webkit-backdrop-filter:blur(18px) saturate(1.4);color:${C.ink};border-radius:999px;font-weight:600;letter-spacing:-.01em}
.sym{display:inline-block;background:currentColor;-webkit-mask:url("${SYMBOL}") center/contain no-repeat;mask:url("${SYMBOL}") center/contain no-repeat}
.link{color:${C.woodDk};font-weight:500}
`;
}

const page = (body) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>${css()}</style></head><body>${body}</body></html>`;
const sizesOf = (homes) => [...new Set(homes.map(pyOf))].sort((a, b) => a - b);

function coverCard({ name, room, homes }) {
  const sizes = sizesOf(homes);
  return page(`
<div class="card">
  <div class="center" style="position:absolute;left:60px;right:60px;top:96px">
    <div class="eyebrow">아파트 모음집 · ${esc(room)}편</div>
    <div class="h1" style="margin-top:22px;font-size:${name.length > 7 ? 100 : 112}px">${esc(name)}<br><span class="grad">Zip.</span></div>
    <div class="sub" style="margin-top:26px;font-size:34px">같은 구조, ${homes.length}개의 다른 ${esc(room)}.</div>
  </div>
  <div class="tile" style="position:absolute;left:48px;right:48px;top:520px;bottom:48px">
    <img class="ph" src="${img(homes[0].hero.imageUrl)}">
    <div class="glass" style="position:absolute;left:28px;bottom:28px;padding:14px 24px;font-size:24px">${sizes.join(" · ")}평</div>
    <div style="position:absolute;right:28px;bottom:28px;width:64px;height:64px;border-radius:50%;background:rgba(250,248,243,.72);backdrop-filter:blur(18px);display:flex;align-items:center;justify-content:center;color:${C.ink}"><span class="sym" style="width:30px;height:30px"></span></div>
  </div>
</div>`);
}

function homeCard({ room, h, i }) {
  const [a, b, c] = h.shots;
  const specs = specCols(h, room);
  const top = 318, bottom = 200, gap = 12;
  const areaH = H - top - bottom;
  const bigH = c || b ? Math.round(areaH * 0.62) : areaH;
  const photos = c
    ? `<div class="tile" style="grid-column:1/3"><img class="ph" src="${img(a.imageUrl)}"></div>
       <div class="tile"><img class="ph" src="${img(b.imageUrl)}"></div><div class="tile"><img class="ph" src="${img(c.imageUrl)}"></div>`
    : b
      ? `<div class="tile" style="grid-column:1/3"><img class="ph" src="${img(a.imageUrl)}"></div><div class="tile" style="grid-column:1/3"><img class="ph" src="${img(b.imageUrl)}"></div>`
      : `<div class="tile" style="grid-column:1/3"><img class="ph" src="${img(a.imageUrl)}"></div>`;
  const hl = headlineOf(h, room);
  return page(`
<div class="card">
  <div class="center" style="position:absolute;left:60px;right:60px;top:72px">
    <div class="eyebrow">${pad(i)} · ${esc(pyKo(h))}</div>
    <div class="h1" style="margin-top:16px;font-size:${hl.length > 13 ? 56 : 66}px">${esc(hl)}</div>
    <div class="sub" style="margin-top:16px;font-size:28px">${esc(aptKo(h))} ${esc(room)}</div>
    <div class="link" style="margin-top:12px;font-size:23px">planodesign.kr/portfolio/${h.no} ›</div>
  </div>
  <div style="position:absolute;left:48px;right:48px;top:${top}px;height:${areaH}px;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:${b ? `${bigH}px 1fr` : "1fr"};gap:${gap}px">${photos}</div>
  <div style="position:absolute;left:48px;right:48px;bottom:56px;height:${bottom - 96}px;display:grid;grid-template-columns:repeat(${specs.length},1fr)">
    ${specs.map(([k, v], j) => `<div class="center" style="padding:0 18px;${j ? `border-left:1px solid ${C.line};` : ""}">
      <div style="font-size:20px;font-weight:500;color:${C.mute}">${esc(k)}</div>
      <div style="margin-top:10px;font-size:23px;font-weight:600;line-height:1.3">${esc(v)}</div></div>`).join("")}
  </div>
</div>`);
}

function overviewCard({ name, room, homes }) {
  const n = homes.length;
  const cols = n <= 4 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  const empty = cols * rows - n;
  const tiles = homes.map((h, i) => `<div class="tile" style="position:relative;border-radius:24px">
      <img class="ph" src="${img(h.hero.imageUrl)}">
      <div class="glass" style="position:absolute;left:14px;bottom:14px;padding:8px 16px;font-size:19px">${pad(i + 1)} · ${esc(pyKo(h))}</div></div>`).join("");
  const filler = empty
    ? `<div class="tile" style="grid-column:span ${empty};border-radius:24px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;color:${C.wood}">
        <span class="sym" style="width:64px;height:64px"></span>
        <div style="font-size:21px;font-weight:600;color:${C.mute}">planodesign.kr</div></div>`
    : "";
  return page(`
<div class="card">
  <div class="center" style="position:absolute;left:60px;right:60px;top:96px">
    <div class="eyebrow">${esc(name)}</div>
    <div class="h1" style="margin-top:18px;font-size:76px">한눈에 보는<br>${n}개의 ${esc(room)}.</div>
    <div class="sub" style="margin-top:22px;font-size:30px">구조는 같아도, 마감이 공간을 바꿉니다.</div>
  </div>
  <div style="position:absolute;left:48px;right:48px;top:480px;bottom:48px;display:grid;grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr);gap:12px">${tiles}${filler}</div>
</div>`);
}

function outroCard({ room, homes }) {
  const last = homes[homes.length - 1];
  const bg = (last.shots[1] ?? last.hero).imageUrl;
  return page(`
<div class="card">
  <div class="center" style="position:absolute;left:60px;right:60px;top:110px;color:${C.ink}">
    <span class="sym" style="width:72px;height:72px;color:${C.wood}"></span>
    <div class="h1" style="margin-top:30px;font-size:80px">우리 집 ${esc(room)}도,<br><span class="grad">플라노답게.</span></div>
    <div class="sub" style="margin-top:26px;font-size:30px;line-height:1.5">평형별 시공 사례와 자재 정보는<br>홈페이지 포트폴리오에서 모두 볼 수 있어요.</div>
    <div style="margin-top:44px;display:flex;justify-content:center;align-items:center;gap:36px">
      <div style="background:${C.ink};color:${C.paper};border-radius:999px;padding:22px 44px;font-size:27px;font-weight:600">상담 신청하기</div>
      <div class="link" style="font-size:27px;font-weight:600">포트폴리오 보기 ›</div>
    </div>
    <div style="margin-top:22px;font-size:21px;color:${C.mute}">프로필 링크에서 바로 연결됩니다</div>
  </div>
  <div class="tile" style="position:absolute;left:48px;right:48px;top:740px;bottom:48px"><img class="ph" src="${img(bg)}"></div>
</div>`);
}

function captionText({ name, room, homes }) {
  const tag = name.replace(/\s/g, "");
  const lines = homes.map((h, i) => `${pad(i + 1)}  ${headlineOf(h, room)} — ${pyKo(h)}  planodesign.kr/portfolio/${h.no}`);
  return `${name} Zip. ${room}편

같은 구조, ${homes.length}개의 다른 ${room}.
플라노디자인이 ${name}에서 완성한 ${room}을 한곳에 모았습니다.

${lines.join("\n")}

저장해두고, 우리 집 공사 때 꺼내보세요.
상담 신청은 프로필 링크에서.

#${tag} #${tag}인테리어 #${tag}리모델링 #아파트인테리어 #${room}인테리어 #${room === "주방" ? "주방리모델링 #키친인테리어" : "거실리모델링 #거실인테리어"} #플라노디자인 #planodesign #인테리어시공 #리모델링
`;
}

// ── 렌더 ──────────────────────────────────────────────
async function renderSet(browser, name, room, list) {
  const homes = list.map((p) => {
    const ls = p.roomImgs.filter((i) => (i.width ?? 3) >= (i.height ?? 2)); // 가로 사진 우선
    const pool = ls.length ? ls : p.roomImgs;
    const k = PICK[p.no] ? PICK[p.no] - 1 : 0;
    const hero = p.roomImgs[k] ?? pool[0];
    const rest = pool.filter((x) => x !== hero);
    return { ...p, hero, shots: [hero, ...rest].slice(0, 3) };
  });
  const dir = path.join(OUT, name, `${room}편`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  const cards = [
    coverCard({ name, room, homes }),
    ...homes.map((h, i) => homeCard({ room, h, i: i + 1 })),
    overviewCard({ name, room, homes }),
    outroCard({ room, homes }),
  ];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "insta-"));
  const pg = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  for (const [idx, html] of cards.entries()) {
    const f = path.join(tmp, `${idx}.html`);
    fs.writeFileSync(f, html);
    await pg.goto(pathToFileURL(f).href, { waitUntil: "networkidle" });
    await pg.evaluate(() => document.fonts.ready);
    await pg.screenshot({ path: path.join(dir, `${String(idx + 1).padStart(2, "0")}.jpg`), type: "jpeg", quality: 92 });
  }
  await pg.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.writeFileSync(path.join(dir, "caption.txt"), captionText({ name, room, homes }));
  console.log(`✓ ${name} Zip · ${room}편 — ${cards.length}장 → ${path.relative(ROOT, dir)}`);
}

async function main() {
  const projects = loadSeed();
  const rooms = ["주방", "거실"];

  if (flags.list) {
    for (const room of rooms) {
      console.log(`\n[${room}]`);
      for (const [k, list] of [...groups(projects, room)].sort((a, b) => b[1].length - a[1].length))
        if (list.length >= 2) console.log(`  ${k} — ${list.length}곳 (${list.map((p) => `#${p.no} ${pyOf(p)}py`).join(", ")})`);
    }
    return;
  }

  const jobs = [];
  if (flags.all) {
    for (const room of rooms)
      for (const [k, list] of groups(projects, room)) if (list.length >= MIN) jobs.push([k, room, list]);
  } else {
    const [q, room = "주방"] = pos;
    if (!q) throw new Error("사용법: node scripts/insta-zip.mjs <단지명> [주방|거실] — 또는 --list / --all");
    const g = groups(projects, room);
    const key = [...g.keys()].find((k) => k.includes(q.replace(/\s/g, "")));
    if (!key) throw new Error(`'${q}' ${room} 사진이 있는 현장이 없습니다. --list 로 확인하세요.`);
    jobs.push([key, room, g.get(key)]);
  }

  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  for (const [k, room, list] of jobs) await renderSet(browser, k, room, list);
  await browser.close();
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
