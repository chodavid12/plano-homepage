#!/usr/bin/env node
// 인스타그램 캐러셀 카드 생성기 — "OOO아파트 Zip · 주방편/거실편" (Liquid Glass 스타일)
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
// 스타일: --style=glass(기본, Liquid Glass) | photo(풀블리드 사진) | versus(A vs B 비교) | palette(컬러 팔레트)
//        | zip(레퍼런스형: 사진 2장 위아래 + 작은 라벨) | mua(사진 커버 + 흰 제목·태그 칩 + 명조 인용 카드). 공간에 '거실주방' 을 주면 한 집당 위 거실·아래 주방(zip 전용)
// 헤드라인: scripts/insta-notes.json (현장 no별 한 줄 소개) 우선, 없으면 마감재 컬러
// 정보형 게시물: --style=mua --post  → scripts/insta-posts/<단지>-<공간>.json 의 포인트·가이드 카드 + 카드별 2줄 설명
// 동네 단위: --region=흑석 [주방] [거실]  → "흑석 아파트" 한 세트(단지명이 흑석으로 시작 + REGION_ALIASES)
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
const SCALE = Number(flags.scale ?? 4 / 3); // 1080×1350 레이아웃을 1440×1800 으로 출력(인스타 4:5 최대 해상도)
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

/** 그 공간 사진이 있으면 세트용 항목으로, 없으면 null */
function withRoom(p, room) {
  if (SKIP.has(p.no)) return null;
  const byRoom = (r) => p.images.filter((i) => i.room === r).sort((a, b) => a.sortOrder - b.sortOrder);
  const combo = room === "거실주방"; // 레퍼런스형: 위 거실 · 아래 주방
  const imgs = byRoom(combo ? "거실" : room);
  const kitchen = combo ? byRoom("주방") : null;
  if (!imgs.length || (combo && !kitchen.length)) return null;
  return { ...p, roomImgs: imgs, kitchenImgs: kitchen };
}

function groups(projects, room) {
  const m = new Map();
  for (const p of projects) {
    const e = withRoom(p, room);
    if (!e) continue;
    const k = complexKey(p.apartment ?? p.title);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(e);
  }
  for (const list of m.values()) list.sort((a, b) => pyOf(a) - pyOf(b) || a.sortOrder - b.sortOrder);
  return m;
}

// 동네 → 단지명 접두어. 단지명이 동네로 시작하지 않는 곳(예: 흑석동 명수대현대)은 여기 적는다
const REGION_ALIASES = { 흑석: ["명수대"] };
/** 동네 단위 세트 — 현장 많은 단지부터, 단지 안에서는 평형 순 */
function regionList(projects, room, region) {
  const prefixes = [region, ...(REGION_ALIASES[region] ?? [])];
  const g = groups(projects.filter((p) => prefixes.some((x) => (p.apartment ?? "").normalize("NFC").replace(/\s/g, "").startsWith(x))), room);
  return [...g.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "ko")).flatMap(([, list]) => list);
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

// ── 템플릿 (Liquid Glass: 사진 위에 뜬 반투명 유리 패널 · 가장자리 굴절 · 림 라이트) ──
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// 고화질: INSTA_HIRES_DIR 에 노션 원본(<파일 uuid>.jpg)이 있으면 사이트용 webp(최대 1600px) 대신 사용
const HIRES = process.env.INSTA_HIRES_DIR;
let KEYMAP;
const img = (u) => {
  if (HIRES) {
    KEYMAP ??= new Map(loadSeed().flatMap((p) => p.images.map((i) => [i.imageUrl, (i.key ?? "").split("/")[2]])));
    const f = path.join(HIRES, `${KEYMAP.get(u)}.jpg`);
    if (fs.existsSync(f)) return pathToFileURL(f).href;
  }
  return pathToFileURL(path.join(ROOT, "public", u)).href;
};
// CSS mask 는 file:// 을 못 읽어서 data URI 로 넣는다
const SYMBOL = `data:image/png;base64,${fs.readFileSync(path.join(ROOT, "public/brand/symbol-white.png")).toString("base64")}`;

// 색 — 사이트 토큰 그대로
const C = { paper: "#FAF8F3", surface: "#F3EDE3", line: "#E8DECF", wood: "#9C7C52", woodDk: "#7E6340", mute: "#6E655A", ink: "#1A1714" };

const pyKo = (h) => `${pyOf(h)}평`;
const aptKo = (h) => h.apartment.normalize("NFC").replace(/아파트/g, "").replace(/\s+/g, " ").replace(/(\d+)\s*py/i, "$1평").trim();
const pad = (n) => String(n).padStart(2, "0");

/** 카드 헤드라인 — scripts/insta-notes.json 의 한 줄 소개가 우선, 없으면 대표 마감 컬러 */
const NOTES = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/insta-notes.json"), "utf8"));
let POST_NOTES = {}; // 게시물 JSON 의 notes — 같은 현장이라도 고른 사진에 맞춰 헤드라인·설명을 덮어쓴다
const noteOf = (h) => ({ ...NOTES[h.no], ...POST_NOTES[h.no] });
const headlineOf = (h, room) => noteOf(h)[room] ?? matHeadline(h, room);

/** 대표 마감 컬러 (주방=도어, 거실=마루) */
function matHeadline(h, room) {
  const m = h.materials ?? {};
  if (room === "주방") {
    const door = (m["가구재"] ?? []).filter((s) => !/하이막스|칸스톤|세라믹|인조|스톤/.test(s)).map((s) => parseMat(s).color);
    if (door.length) return door.slice(0, 2).join(" & ");
  } else if (m["마루"]?.[0]) {
    const color = parseMat(m["마루"][0]).color.replace(/^[A-Z]{1,4}\d[\w-]*\s*/, ""); // "NR32-4968 빅타일 샌드" → "빅타일 샌드"
    return `${color} 마루`;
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
@import url("https://fonts.googleapis.com/css2?family=Jost:wght@300;400&display=block");
@font-face{font-family:"Pretendard Variable";src:${pre};font-weight:45 920;font-display:block}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;overflow:hidden}
body{background:${C.paper};color:${C.ink};font-family:"Pretendard Variable",-apple-system,sans-serif;-webkit-font-smoothing:antialiased;word-break:keep-all;letter-spacing:-.01em}
.card{position:relative;width:${W}px;height:${H}px;overflow:hidden}
.ph{display:block;width:100%;height:100%;object-fit:cover}
.full{position:absolute;inset:0}
/* 앰비언트 — 사진을 크게 흐려 배경을 채운다 */
.amb{position:absolute;inset:-160px;width:calc(100% + 320px);height:calc(100% + 320px);object-fit:cover;filter:blur(60px) saturate(1.25) brightness(1.04)}
.amb-veil{position:absolute;inset:0;background:linear-gradient(180deg,rgba(250,248,243,.28),rgba(250,248,243,.12))}
.tile{position:absolute;border-radius:40px;overflow:hidden;box-shadow:0 18px 40px -18px rgba(26,23,20,.35)}

/* Liquid Glass — 굴절(backdrop SVG 필터, JS가 주입) + 틴트 + 림 라이트 + 스페큘러 */
.lg{position:absolute;border-radius:48px;isolation:isolate;
  background:linear-gradient(180deg,rgba(255,255,255,.30),rgba(250,248,243,.16));
  backdrop-filter:blur(14px) saturate(1.7);
  box-shadow:0 30px 70px -20px rgba(26,23,20,.38),0 4px 14px rgba(26,23,20,.10),
             inset 0 1.5px 1px rgba(255,255,255,.95),inset 0 -1px 1px rgba(255,255,255,.35),
             inset 0 0 24px rgba(255,255,255,.22)}
.lg::before{content:"";position:absolute;inset:0;border-radius:inherit;padding:1.6px;pointer-events:none;z-index:0;
  background:linear-gradient(140deg,rgba(255,255,255,1) 0%,rgba(255,255,255,.25) 22%,rgba(255,255,255,0) 45%,rgba(255,255,255,.05) 62%,rgba(255,255,255,.55) 88%,rgba(255,255,255,.9) 100%);
  -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude}
.lg::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;z-index:0;
  background:radial-gradient(90% 55% at 18% -5%,rgba(255,255,255,.38),rgba(255,255,255,0) 62%),
             radial-gradient(60% 40% at 92% 108%,rgba(255,255,255,.18),rgba(255,255,255,0) 70%)}
.lg>*{position:relative;z-index:1}
.lg.frost{background:linear-gradient(180deg,rgba(252,250,246,.62),rgba(250,248,243,.46))}
.pill{border-radius:999px}
.lg.pill{display:flex;align-items:center;justify-content:center;font-weight:600;letter-spacing:-.01em;color:${C.ink}}

.eyebrow{font-size:26px;font-weight:600;color:${C.woodDk};letter-spacing:-.01em}
.h1{font-weight:700;letter-spacing:-.035em;line-height:1.08}
.sub{font-weight:500;color:${C.mute};letter-spacing:-.015em}
.grad{background:linear-gradient(100deg,#C3A87F 0%,#9C7C52 55%,#7E6340 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
.center{text-align:center}
.sym{display:inline-block;background:currentColor;-webkit-mask:url("${SYMBOL}") center/contain no-repeat;mask:url("${SYMBOL}") center/contain no-repeat}
.link{color:${C.woodDk};font-weight:600}
`;
}

const page = (body) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>${css()}</style></head><body>${body}</body></html>`;
const sizesOf = (homes) => [...new Set(homes.map(pyOf))].sort((a, b) => a - b);
const ambient = (u) => `<img class="amb" src="${img(u)}"><div class="amb-veil"></div>`;
const symBtn = (pos, size = 84) => `<div class="lg pill" style="${pos};width:${size}px;height:${size}px;color:${C.ink}"><span class="sym" style="width:${Math.round(size * 0.42)}px;height:${Math.round(size * 0.42)}px"></span></div>`;


function coverCard({ name, room, homes }) {
  const sizes = sizesOf(homes);
  const bg = homes[0].hero;
  return page(`
<div class="card">
  <img class="ph full" src="${img(bg.imageUrl)}">
  <div class="lg pill" style="left:40px;top:40px;height:72px;padding:0 32px;font-size:25px">아파트 모음집 · ${esc(room)}편</div>
  ${symBtn("right:40px;top:34px")}
  <div class="lg frost center" style="left:40px;right:40px;bottom:40px;padding:58px 48px 54px">
    <div class="h1" style="font-size:${name.length > 7 ? 92 : 104}px">${esc(name)}<br><span class="grad">Zip.</span></div>
    <div class="sub" style="margin-top:22px;font-size:32px">같은 구조, ${homes.length}개의 다른 ${esc(room)}.</div>
    <div style="margin-top:30px;display:flex;justify-content:center;gap:12px">
      ${sizes.map((s) => `<div style="padding:12px 26px;border-radius:999px;background:rgba(255,255,255,.55);box-shadow:inset 0 1px 0 #fff,0 2px 8px rgba(26,23,20,.08);font-size:24px;font-weight:600">${s}평</div>`).join("")}
    </div>
  </div>
</div>`);
}

function homeCard({ room, h, i }) {
  const [a, b, c] = h.shots;
  const specs = specCols(h, room);
  const M = 32, gap = 14;
  const mainTop = M, mainH = b ? 640 : 1010;
  const thumbTop = mainTop + mainH + gap, thumbH = 380;
  const half = (W - M * 2 - gap) / 2;
  const thumbs = c
    ? `<div class="tile" style="left:${M}px;top:${thumbTop}px;width:${half}px;height:${thumbH}px"><img class="ph" src="${img(b.imageUrl)}"></div>
       <div class="tile" style="left:${M + half + gap}px;top:${thumbTop}px;width:${half}px;height:${thumbH}px"><img class="ph" src="${img(c.imageUrl)}"></div>`
    : b
      ? `<div class="tile" style="left:${M}px;right:${M}px;top:${thumbTop}px;height:${thumbH}px"><img class="ph" src="${img(b.imageUrl)}"></div>`
      : "";
  const hl = headlineOf(h, room);
  return page(`
<div class="card">
  ${ambient(a.imageUrl)}
  <div class="tile" style="left:${M}px;right:${M}px;top:${mainTop}px;height:${mainH}px"><img class="ph" src="${img(a.imageUrl)}"></div>
  ${thumbs}
  <div class="lg pill" style="left:${M + 24}px;top:${M + 24}px;height:64px;padding:0 28px;font-size:25px">${pad(i)} <span style="margin:0 10px;opacity:.35">|</span> ${esc(pyKo(h))}</div>
  ${symBtn(`right:${M + 24}px;top:${M + 24}px`, 64)}
  <div class="lg frost" style="left:${M}px;right:${M}px;bottom:${M}px;padding:40px 44px 38px">
    <div class="h1 center" style="font-size:${hl.length > 13 ? 50 : 58}px">${esc(hl)}</div>
    <div class="sub center" style="margin-top:12px;font-size:25px">${esc(aptKo(h))} ${esc(room)}</div>
    <div style="margin-top:28px;display:grid;grid-template-columns:repeat(${specs.length},1fr);gap:12px">
      ${specs.map(([k, v]) => `<div class="center" style="padding:16px 12px;border-radius:26px;background:rgba(255,255,255,.42);box-shadow:inset 0 1px 0 rgba(255,255,255,.9)">
        <div style="font-size:19px;font-weight:600;color:${C.wood}">${esc(k)}</div>
        <div style="margin-top:6px;font-size:21px;font-weight:600;line-height:1.3">${esc(v)}</div></div>`).join("")}
    </div>
  </div>
</div>`);
}

function overviewCard({ name, room, homes }) {
  const n = homes.length;
  const cols = n <= 4 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  const empty = cols * rows - n;
  const M = 32, gap = 12, top = 250;
  const tw = (W - M * 2 - gap * (cols - 1)) / cols, th = (H - top - M - gap * (rows - 1)) / rows;
  const at = (k) => ({ x: M + (k % cols) * (tw + gap), y: top + Math.floor(k / cols) * (th + gap) });
  const tiles = homes.map((h, k) => { const { x, y } = at(k); return `
    <div class="tile" style="left:${x}px;top:${y}px;width:${tw}px;height:${th}px;border-radius:30px"><img class="ph" src="${img(h.hero.imageUrl)}"></div>
    <div class="lg pill" style="left:${x + 14}px;top:${y + th - 58}px;height:44px;padding:0 18px;font-size:19px">${pad(k + 1)} · ${esc(pyKo(h))}</div>`; }).join("");
  const f = at(n);
  const filler = empty ? `<div class="lg frost" style="left:${f.x}px;top:${f.y}px;width:${tw * empty + gap * (empty - 1)}px;height:${th}px;border-radius:30px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;color:${C.wood}">
      <span class="sym" style="width:60px;height:60px"></span><div style="font-size:20px;font-weight:600;letter-spacing:.18em;color:${C.mute}">PLANO DESIGN</div></div>` : "";
  return page(`
<div class="card">
  ${ambient(homes[0].hero.imageUrl)}
  ${tiles}${filler}
  <div class="lg frost center" style="left:${M}px;right:${M}px;top:${M}px;padding:40px 40px 38px">
    <div class="eyebrow">${esc(name)}</div>
    <div class="h1" style="margin-top:12px;font-size:64px">한눈에 보는 ${n}개의 ${esc(room)}.</div>
    <div class="sub" style="margin-top:14px;font-size:26px">구조는 같아도, 마감이 공간을 바꿉니다.</div>
  </div>
</div>`);
}

function outroCard({ room, homes }) {
  const bg = homes[homes.length - 1].hero;
  return page(`
<div class="card">
  <img class="ph full" src="${img(bg.imageUrl)}">
  <div class="lg frost center" style="left:48px;right:48px;top:50%;transform:translateY(-50%);padding:64px 48px 56px">
    <span class="sym" style="width:68px;height:68px;color:${C.wood}"></span>
    <div class="h1" style="margin-top:26px;font-size:76px">우리 집 ${esc(room)}도,<br><span class="grad">플라노답게.</span></div>
    <div class="sub" style="margin-top:24px;font-size:28px;line-height:1.5">평형별 시공 사례와 자재 정보는<br>홈페이지 포트폴리오에서 모두 볼 수 있어요.</div>
    <div style="margin-top:42px;display:flex;justify-content:center;align-items:center;gap:16px">
      <div style="background:${C.ink};color:${C.paper};border-radius:999px;padding:24px 46px;font-size:27px;font-weight:600;box-shadow:inset 0 1px 0 rgba(255,255,255,.25),0 10px 24px -8px rgba(26,23,20,.5)">상담 신청하기</div>
      <div style="border-radius:999px;padding:24px 40px;font-size:27px;font-weight:600;color:${C.woodDk};background:rgba(255,255,255,.55);box-shadow:inset 0 1px 0 #fff,0 6px 18px -8px rgba(26,23,20,.3)">포트폴리오 보기 ›</div>
    </div>
    <div style="margin-top:22px;font-size:21px;color:${C.mute}">프로필 링크에서 바로 연결됩니다</div>
  </div>
</div>`);
}

/** 브라우저에서 실행 — .lg 마다 둥근 사각형 가장자리 굴절 맵을 만들어 backdrop SVG 필터로 건다 */
function applyLiquidGlass() {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("width", "0"); svg.setAttribute("height", "0"); svg.style.position = "absolute";
  document.body.appendChild(svg);
  document.querySelectorAll(".lg").forEach((el, idx) => {
    const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
    const r = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, w / 2, h / 2);
    const band = Math.max(8, Math.min(r * 0.9, 46, w / 2, h / 2));
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const ctx = cv.getContext("2d"); const im = ctx.createImageData(w, h); const d = im.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const px = x + 0.5 - w / 2, py = y + 0.5 - h / 2;
      const qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r);
      const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
      const dist = -(Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r); // 가장자리까지 거리(안쪽 +)
      let dx = 0, dy = 0;
      if (dist < band) {
        let nx, ny;
        if (qx > 0 && qy > 0) { const l = Math.hypot(ox, oy) || 1; nx = (ox / l) * Math.sign(px); ny = (oy / l) * Math.sign(py); }
        else if (qx > qy) { nx = Math.sign(px); ny = 0; } else { nx = 0; ny = Math.sign(py); }
        const t = 1 - Math.max(dist, 0) / band; const m = t * t * (3 - 2 * t); // smoothstep — 가장자리로 갈수록 강하게 휜다
        dx = -nx * m; dy = -ny * m;
      }
      const k = (y * w + x) * 4; d[k] = 128 + dx * 127; d[k + 1] = 128 + dy * 127; d[k + 2] = 128; d[k + 3] = 255;
    }
    ctx.putImageData(im, 0, 0);
    const id = `lg${idx}`;
    const blur = el.classList.contains("frost") ? 16 : 7;
    const scale = Math.min(band * 1.6, 70);
    svg.insertAdjacentHTML("beforeend", `<filter id="${id}" x="0" y="0" width="${w}" height="${h}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
      <feImage href="${cv.toDataURL()}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="map"/>
      <feGaussianBlur in="SourceGraphic" stdDeviation="${blur}" edgeMode="duplicate" result="b"/>
      <feDisplacementMap in="b" in2="map" scale="${scale}" xChannelSelector="R" yChannelSelector="G" result="r"/>
      <feColorMatrix in="r" type="saturate" values="1.6"/></filter>`);
    el.style.backdropFilter = `url(#${id})`;
  });
}

function captionText({ name, room, homes }) {
  const tag = name.replace(/\s/g, "");
  const lines = homes.map((h, i) => `${pad(i + 1)}  ${headlineOf(h, room)} — ${pyKo(h)}`);
  return `${name} Zip. ${room}편

같은 구조, ${homes.length}개의 다른 ${room}.
플라노디자인이 ${name}에서 완성한 ${room}을 한곳에 모았습니다.

${lines.join("\n")}

저장해두고, 우리 집 공사 때 꺼내보세요.
상담 신청은 프로필 링크에서.

#${tag} #${tag}인테리어 #${tag}리모델링 #아파트인테리어 #${room}인테리어 #${room === "주방" ? "주방리모델링 #키친인테리어" : "거실리모델링 #거실인테리어"} #플라노디자인 #planodesign #인테리어시공 #리모델링
`;
}

// ── 다른 스타일 (--style=photo | versus | palette) ─────────────────────
const dataImg = (u) => `data:image/webp;base64,${fs.readFileSync(path.join(ROOT, "public", u)).toString("base64")}`;
const specLine = (h, room) => specCols(h, room).map(([k, v]) => `${k} ${v}`).join("  ·  ");

/** 공통 마무리 — 페이퍼 배경 (versus·palette) */
function plainOutro({ room, homes }) {
  return page(`
<div class="card">
  <div class="center" style="position:absolute;left:60px;right:60px;top:120px">
    <span class="sym" style="width:72px;height:72px;color:${C.wood}"></span>
    <div class="h1" style="margin-top:30px;font-size:80px">우리 집 ${esc(room)}도,<br><span class="grad">플라노답게.</span></div>
    <div class="sub" style="margin-top:26px;font-size:30px;line-height:1.5">평형별 시공 사례와 자재 정보는<br>홈페이지 포트폴리오에서 모두 볼 수 있어요.</div>
    <div style="margin-top:44px;display:flex;justify-content:center;align-items:center;gap:36px">
      <div style="background:${C.ink};color:${C.paper};border-radius:999px;padding:22px 44px;font-size:27px;font-weight:600">상담 신청하기</div>
      <div class="link" style="font-size:27px">포트폴리오 보기 ›</div>
    </div>
  </div>
  <div class="tile" style="left:48px;right:48px;top:760px;bottom:48px"><img class="ph" src="${img(homes[homes.length - 1].hero.imageUrl)}"></div>
</div>`);
}

// 1) 포토 퍼스트 — 사진 한 장 풀블리드 + 최소한의 글씨
const shade = `<div class="full" style="background:linear-gradient(180deg,rgba(26,23,20,.28) 0%,rgba(26,23,20,0) 22%,rgba(26,23,20,0) 52%,rgba(26,23,20,.72) 100%)"></div>`;
const photoStyle = {
  cover: ({ name, room, homes }) => page(`
<div class="card" style="color:#fff">
  <img class="ph full" src="${img(homes[0].hero.imageUrl)}">${shade}
  <div style="position:absolute;left:64px;top:60px;font-size:25px;font-weight:600;opacity:.92">아파트 모음집 · ${esc(room)}편</div>
  <span class="sym" style="position:absolute;right:64px;top:54px;width:44px;height:44px"></span>
  <div style="position:absolute;left:64px;right:64px;bottom:72px">
    <div class="h1" style="font-size:${name.length > 7 ? 96 : 108}px">${esc(name)}<br><span style="color:#E8DECF">Zip.</span></div>
    <div style="margin-top:24px;font-size:32px;font-weight:500;opacity:.88">같은 구조, ${homes.length}개의 다른 ${esc(room)}.</div>
  </div>
</div>`),
  home: ({ room, h, i }) => page(`
<div class="card" style="color:#fff">
  <img class="ph full" src="${img(h.hero.imageUrl)}">${shade}
  <div style="position:absolute;left:64px;top:60px;font-size:25px;font-weight:600;opacity:.92">${pad(i)} · ${esc(pyKo(h))}</div>
  <div style="position:absolute;left:64px;right:64px;bottom:72px">
    <div class="h1" style="font-size:64px">${esc(headlineOf(h, room))}</div>
    <div style="margin-top:14px;font-size:28px;font-weight:500;opacity:.88">${esc(aptKo(h))} ${esc(room)}</div>
    <div style="margin-top:22px;font-size:21px;font-weight:500;opacity:.72;line-height:1.5">${esc(specLine(h, room))}</div>
  </div>
</div>`),
  overview: ({ name, room, homes }) => {
    const n = homes.length, cols = n <= 4 ? 2 : 3, rows = Math.ceil(n / cols), empty = cols * rows - n;
    const tiles = homes.map((h, k) => `<div style="position:relative;overflow:hidden"><img class="ph" src="${img(h.hero.imageUrl)}">
      <div style="position:absolute;left:18px;bottom:14px;color:#fff;font-size:21px;font-weight:600;text-shadow:0 1px 8px rgba(0,0,0,.4)">${pad(k + 1)} · ${esc(pyKo(h))}</div></div>`).join("");
    const title = `<div style="grid-column:span ${Math.max(empty, 1)};background:${C.ink};color:#fff;display:flex;flex-direction:column;justify-content:center;padding:0 44px">
      <div style="font-size:22px;font-weight:600;color:#C3A87F">${esc(name)}</div>
      <div class="h1" style="margin-top:12px;font-size:${empty > 1 ? 54 : 40}px">한눈에 보는<br>${n}개의 ${esc(room)}.</div></div>`;
    return page(`<div class="card"><div class="full" style="display:grid;grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${empty ? rows : rows + 1},1fr);gap:4px;background:${C.paper}">${tiles}${title}</div></div>`);
  },
  outro: ({ room, homes }) => page(`
<div class="card" style="color:#fff">
  <img class="ph full" src="${img(homes[homes.length - 1].hero.imageUrl)}"><div class="full" style="background:rgba(26,23,20,.55)"></div>
  <div class="center" style="position:absolute;left:60px;right:60px;top:50%;transform:translateY(-50%)">
    <span class="sym" style="width:64px;height:64px;color:#E8DECF"></span>
    <div class="h1" style="margin-top:30px;font-size:84px">우리 집 ${esc(room)}도,<br><span style="color:#E8DECF">플라노답게.</span></div>
    <div style="margin-top:30px;font-size:30px;font-weight:500;opacity:.85">상담 신청은 프로필 링크에서.</div>
  </div>
</div>`),
};

// 2) A vs B — 같은(가까운) 평형 두 집을 위아래로 붙여 댓글 투표 유도
/** 같은 평형끼리 먼저 짝짓고, 남은 집은 평형이 가까운 순서로 짝짓는다(홀수면 마지막 집을 앞 짝과 한 번 더) */
function pairsOf(homes) {
  const pairs = [], left = [];
  const by = new Map();
  for (const h of homes) { const k = pyOf(h); if (!by.has(k)) by.set(k, []); by.get(k).push(h); }
  for (const list of by.values()) {
    for (let k = 0; k + 1 < list.length; k += 2) pairs.push([list[k], list[k + 1]]);
    if (list.length % 2) left.push(list[list.length - 1]);
  }
  left.sort((a, b) => pyOf(a) - pyOf(b));
  for (let k = 0; k + 1 < left.length; k += 2) pairs.push([left[k], left[k + 1]]);
  if (left.length % 2) pairs.push([left.length > 1 ? left[left.length - 2] : homes[0], left[left.length - 1]]);
  return pairs;
}
const vsLabel = (tag, h, room, pos) => `<div class="lg pill" style="${pos};height:66px;padding:0 28px 0 12px;font-size:23px;gap:14px">
  <span style="width:44px;height:44px;border-radius:50%;background:${C.ink};color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700">${tag}</span>${esc(headlineOf(h, room))} <span style="color:${C.mute};font-weight:500">· ${esc(pyKo(h))}</span></div>`;
const versusStyle = {
  cover: ({ name, room, homes }) => page(`
<div class="card">
  <div class="center" style="position:absolute;left:60px;right:60px;top:84px">
    <div class="eyebrow">${esc(name)} Zip · ${esc(room)}편</div>
    <div class="h1" style="margin-top:20px;font-size:96px">같은 단지,<br><span class="grad">다른 ${esc(room)}.</span></div>
    <div class="sub" style="margin-top:24px;font-size:30px">둘 중 어느 쪽이 더 끌리세요?</div>
  </div>
  <div class="tile" style="left:48px;width:484px;top:560px;bottom:48px"><img class="ph" src="${img(homes[1].hero.imageUrl)}"></div>
  <div class="tile" style="right:48px;width:484px;top:560px;bottom:48px"><img class="ph" src="${img(homes[2].hero.imageUrl)}"></div>
  <div style="position:absolute;left:50%;top:${560 + (1350 - 48 - 560) / 2}px;transform:translate(-50%,-50%);width:104px;height:104px;border-radius:50%;background:${C.ink};color:#fff;display:flex;align-items:center;justify-content:center;font-size:34px;font-weight:700;box-shadow:0 0 0 10px ${C.paper}">VS</div>
</div>`),
  pair: ({ room, a, b, i, n }) => page(`
<div class="card">
  <div class="tile" style="left:0;right:0;top:0;height:667px;border-radius:0"><img class="ph" src="${img(a.hero.imageUrl)}"></div>
  <div class="tile" style="left:0;right:0;bottom:0;height:667px;border-radius:0"><img class="ph" src="${img(b.hero.imageUrl)}"></div>
  ${vsLabel("A", a, room, "left:36px;top:36px")}
  ${vsLabel("B", b, room, "left:36px;bottom:36px")}
  <div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:112px;height:112px;border-radius:50%;background:${C.paper};color:${C.ink};display:flex;align-items:center;justify-content:center;font-size:36px;font-weight:800;box-shadow:0 10px 30px rgba(26,23,20,.3)">VS</div>
  <div class="lg pill" style="right:36px;top:36px;height:66px;padding:0 24px;font-size:22px">${i} / ${n}</div>
</div>`),
  ask: ({ room, homes }) => page(`
<div class="card">
  <div class="center" style="position:absolute;left:60px;right:60px;top:200px">
    <div class="h1" style="font-size:88px">어떤 ${esc(room)}이<br><span class="grad">마음에 드세요?</span></div>
    <div class="sub" style="margin-top:30px;font-size:32px;line-height:1.5">댓글로 <b style="color:${C.ink}">A</b> 또는 <b style="color:${C.ink}">B</b>를 남겨주세요.<br>마음에 드는 ${esc(room)}의 자재 정보를 알려드릴게요.</div>
  </div>
  <div style="position:absolute;left:48px;right:48px;bottom:48px;height:520px;display:grid;grid-template-columns:repeat(${Math.min(homes.length, 4)},1fr);gap:12px">
    ${homes.slice(0, 4).map((h) => `<div class="tile" style="position:relative;border-radius:28px"><img class="ph" src="${img(h.hero.imageUrl)}"></div>`).join("")}
  </div>
</div>`),
};

// 3) 컬러 팔레트 — 사진에서 뽑은 실제 색 5개 + 자재
const swatchBox = (src, size, gap, withHex = true) => `<div class="pal" data-size="${size}" data-hex="${withHex ? 1 : 0}" style="display:flex;gap:${gap}px"><img class="pal-src" src="${src}" style="display:none"></div>`;
const paletteStyle = {
  cover: ({ name, room, homes }) => {
    const rowH = Math.floor((1350 - 490 - 48 - 10 * (homes.length - 1)) / homes.length);
    return page(`
<div class="card">
  <div class="center" style="position:absolute;left:60px;right:60px;top:84px">
    <div class="eyebrow">아파트 모음집 · ${esc(room)}편</div>
    <div class="h1" style="margin-top:18px;font-size:${name.length > 7 ? 84 : 96}px">${esc(name)} <span class="grad">Zip.</span></div>
    <div class="sub" style="margin-top:22px;font-size:30px">${homes.length}개의 ${esc(room)}, ${homes.length}개의 팔레트.</div>
    <div style="margin-top:10px;font-size:20px;font-weight:500;color:${C.mute};opacity:.8">컬러는 실제 사진에서 뽑았습니다</div>
  </div>
  <div style="position:absolute;left:48px;right:48px;top:490px;bottom:48px;display:flex;flex-direction:column;gap:10px">
    ${homes.map((h, k) => `<div style="display:flex;gap:10px;height:${rowH}px">
      <div class="tile" style="position:relative;width:${Math.round(rowH * 1.5)}px;border-radius:18px;flex:none"><img class="ph" src="${img(h.hero.imageUrl)}"></div>
      <div style="flex:1;display:flex;flex-direction:column;justify-content:center">${swatchBox(dataImg(h.hero.imageUrl), 0, 0, false).replace('style="display:flex', `style="height:${rowH}px;border-radius:18px;overflow:hidden;display:flex`)}</div>
      <div style="width:84px;flex:none;display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:600;color:${C.mute}">${pad(k + 1)}</div></div>`).join("")}
  </div>
</div>`);
  },
  home: ({ room, h, i }) => page(`
<div class="card">
  <div class="tile" style="left:0;right:0;top:0;height:800px;border-radius:0"><img class="ph" src="${img(h.hero.imageUrl)}"></div>
  <div style="position:absolute;left:64px;right:64px;top:846px">
    <div class="eyebrow" style="font-size:24px">${pad(i)} · ${esc(aptKo(h))} ${esc(room)}</div>
    <div class="h1" style="margin-top:12px;font-size:56px">${esc(headlineOf(h, room))}</div>
    <div style="margin-top:26px;font-size:19px;font-weight:600;color:${C.mute}">사진에서 뽑은 컬러</div>
    <div style="margin-top:12px">${swatchBox(dataImg(h.hero.imageUrl), 172, 14)}</div>
    <div class="sub" style="margin-top:30px;font-size:21px;line-height:1.5">${esc(specLine(h, room))}</div>
  </div>
</div>`),
};

/** 브라우저에서 실행 — .pal 의 원본 사진에서 대표색 5개(k-means)를 뽑아 스와치로 채운다 */
async function applyPalettes() {
  for (const box of document.querySelectorAll(".pal")) {
    const im = box.querySelector(".pal-src");
    await im.decode();
    const w = 96, h = Math.round((96 * im.naturalHeight) / im.naturalWidth);
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const ctx = cv.getContext("2d"); ctx.drawImage(im, 0, 0, w, h);
    const px = []; const d = ctx.getImageData(0, 0, w, h).data;
    for (let k = 0; k < d.length; k += 4) px.push([d[k], d[k + 1], d[k + 2]]);
    const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    px.sort((a, b) => lum(a) - lum(b));
    let cs = [0.08, 0.3, 0.55, 0.78, 0.96].map((q) => px[Math.floor(q * (px.length - 1))].slice());
    for (let it = 0; it < 14; it++) {
      const acc = cs.map(() => [0, 0, 0, 0]);
      for (const p of px) {
        let bi = 0, bd = 1e9;
        cs.forEach((c, j) => { const dd = (c[0] - p[0]) ** 2 + (c[1] - p[1]) ** 2 + (c[2] - p[2]) ** 2; if (dd < bd) { bd = dd; bi = j; } });
        const a = acc[bi]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++;
      }
      cs = cs.map((c, j) => (acc[j][3] ? [acc[j][0] / acc[j][3], acc[j][1] / acc[j][3], acc[j][2] / acc[j][3]] : c));
    }
    cs.sort((a, b) => lum(b) - lum(a));
    const hex = (c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();
    const size = Number(box.dataset.size), showHex = box.dataset.hex === "1";
    box.insertAdjacentHTML("beforeend", cs.map((c) => size
      ? `<div style="width:${size}px"><div style="height:${size}px;border-radius:26px;background:${hex(c)};box-shadow:inset 0 0 0 1px rgba(26,23,20,.06)"></div>${showHex ? `<div style="margin-top:12px;text-align:center;font-size:19px;font-weight:600;color:#6E655A;letter-spacing:.02em">${hex(c)}</div>` : ""}</div>`
      : `<div style="flex:1;background:${hex(c)}"></div>`).join(""));
  }
}

const STYLES = {
  glass: (ctx) => [coverCard(ctx), ...ctx.homes.map((h, i) => homeCard({ room: ctx.room, h, i: i + 1 })), overviewCard(ctx), outroCard(ctx)],
  photo: (ctx) => [photoStyle.cover(ctx), ...ctx.homes.map((h, i) => photoStyle.home({ room: ctx.room, h, i: i + 1 })), photoStyle.overview(ctx), photoStyle.outro(ctx)],
  versus: (ctx) => { const ps = pairsOf(ctx.homes); return [versusStyle.cover(ctx), ...ps.map(([a, b], i) => versusStyle.pair({ room: ctx.room, a, b, i: i + 1, n: ps.length })), versusStyle.ask(ctx), plainOutro(ctx)]; },
  palette: (ctx) => [paletteStyle.cover(ctx), ...ctx.homes.map((h, i) => paletteStyle.home({ room: ctx.room, h, i: i + 1 })), plainOutro(ctx)],
};

// 4) ZIP — 레퍼런스형: 세로 디테일 사진 커버 + 가는 장평 타이틀 / 현장마다 사진 2장 위아래 + 작은 라벨
const BRAND_SPLIT = /(삼성래미안|래미안|푸르지오|센트레빌|자이|힐스테이트|현대|롯데캐슬|브라운스톤|아너스빌|휴먼시아|하이츠빌|유앤미|아이파크|리버파크|프리우스|트윈파크|청구|삼환|금강|동양|대우|우성)/;
function splitName(name) {
  const m = name.match(BRAND_SPLIT);
  if (m && m.index > 0) return [name.slice(0, m.index), name.slice(m.index)];
  if (name.length <= 5) return [name];
  const k = Math.ceil(name.length / 2);
  return [name.slice(0, k), name.slice(k)];
}
const aptBase = (h) => h.apartment.normalize("NFC").replace(/\(.*?\)/g, "").replace(/\s*\d+\s*py/i, "").replace(/\s+/g, " ").trim();
const roomLabel = (room) => (room === "거실주방" ? "거실·주방" : room);
const zipCss = `<style>
.zt{font-weight:200;font-size:220px;line-height:1.02;letter-spacing:-.01em;transform:scaleX(.62);text-shadow:0 2px 30px rgba(26,23,20,.16)}
.zs{margin-top:26px;font-size:34px;font-weight:500;letter-spacing:.01em;text-shadow:0 1px 14px rgba(26,23,20,.22)}
.zl{font-size:31px;font-weight:300;letter-spacing:.01em;color:#fff;text-shadow:0 1px 10px rgba(26,23,20,.3)}
.zl .py{font-family:Jost,"Pretendard Variable",sans-serif;font-weight:300;letter-spacing:.06em}
</style>`;
const zipPage = (body) => page(zipCss + body);
const coverShot = (homes) => homes.flatMap((h) => h.coverPool ?? h.roomImgs).find((i) => (i.height ?? 0) > (i.width ?? 0)) ?? homes[0].hero;

const zipStyle = {
  cover: ({ name, room, homes }) => zipPage(`
<div class="card" style="color:#fff">
  <img class="ph full" src="${img(coverShot(homes).imageUrl)}"><div class="full" style="background:rgba(26,23,20,.10)"></div>
  <div class="center" style="position:absolute;left:0;right:0;top:50%;transform:translateY(-52%)">
    ${splitName(name).map((l) => `<div class="zt">${esc(l)}</div>`).join("")}
    <div class="zs">${room === "거실주방" ? "" : `${esc(room)} `}인테리어 모음 ZIP</div>
  </div>
</div>`),
  home: ({ h }) => {
    const [a, b] = h.shots;
    const half = (H - 4) / 2;
    const photos = b
      ? `<div style="position:absolute;left:0;right:0;top:0;height:${half}px"><img class="ph" src="${img(a.imageUrl)}"></div>
         <div style="position:absolute;left:0;right:0;bottom:0;height:${half}px"><img class="ph" src="${img(b.imageUrl)}"></div>`
      : `<img class="ph full" src="${img(a.imageUrl)}">`;
    return zipPage(`
<div class="card" style="background:#fff">
  ${photos}
  <div class="zl" style="position:absolute;left:76px;bottom:86px">${esc(aptBase(h))} <span style="opacity:.85">|</span> <span class="py">${pyOf(h)}PY</span></div>
</div>`);
  },
  outro: ({ room, homes }) => zipPage(`
<div class="card" style="color:#fff">
  <img class="ph full" src="${img(homes[homes.length - 1].hero.imageUrl)}"><div class="full" style="background:rgba(26,23,20,.38)"></div>
  <div class="center" style="position:absolute;left:0;right:0;top:50%;transform:translateY(-50%)">
    <span class="sym" style="width:84px;height:84px"></span>
    <div class="jost" style="margin-top:34px;font-family:Jost,sans-serif;font-weight:300;font-size:60px;letter-spacing:.32em;padding-left:.32em">PLANO DESIGN</div>
    <div class="zs" style="font-weight:400;font-size:30px">${esc(roomLabel(room))} 인테리어 상담은 프로필 링크에서</div>
  </div>
</div>`),
};

function captionZip({ name, room, homes }) {
  const tag = name.replace(/\s/g, "");
  const r = roomLabel(room);
  const lines = homes.map((h) => `· ${aptBase(h)} | ${pyOf(h)}PY`);
  return `[인테리어 모음 ZIP | ${name}${room === "거실주방" ? "" : ` ${room}`}]

오늘은 플라노디자인이 시공한 ${name} ${r} ${homes.length}곳을 모아봤어요.
같은 단지라도 마감재와 컬러에 따라 분위기가 이렇게 달라집니다.

${[...new Set(lines)].join("\n")}

저장해두고 우리 집 공사 때 꺼내보세요.
상담 신청은 프로필 링크에서.

#${tag} #${tag}인테리어 #${tag}리모델링 #아파트인테리어 #인테리어모음 #${room === "거실" ? "거실인테리어" : "주방인테리어"} #플라노디자인 #planodesign #인테리어시공 #리모델링
`;
}

STYLES.zip = (ctx) => [zipStyle.cover(ctx), ...ctx.homes.map((h) => zipStyle.home({ h })), zipStyle.outro(ctx)];

// 5) MUA — 무아공간 피드 문법: 사진 커버 + 왼쪽 아래 흰 제목 + 태그 칩 / 명조 인용 카드 / 사진 위 공지 카드
const muaCss = `<style>
@import url("https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@400;500;600&display=block");
.mb{position:absolute;left:96px;top:84px;font-size:22px;font-weight:700;letter-spacing:.04em;color:#fff;text-shadow:0 1px 8px rgba(26,23,20,.25)}
.mh{font-size:66px;font-weight:500;line-height:1.28;letter-spacing:-.03em;color:#fff;text-shadow:0 2px 18px rgba(26,23,20,.28)}
.chip{display:inline-block;margin-top:22px;padding:7px 14px;border-radius:4px;background:rgba(40,36,32,.55);color:#fff;font-size:22px;font-weight:500;letter-spacing:-.01em}
.serif{font-family:"Noto Serif KR",serif}
.mshade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(26,23,20,.18) 0%,rgba(26,23,20,0) 18%,rgba(26,23,20,0) 45%,rgba(26,23,20,.5) 100%)}
</style>`;
const muaPage = (body) => page(muaCss + body);
const BRAND = "PLANO DESIGN";

const muaHead = (name, tag) => `
  <div style="position:absolute;left:96px;right:96px;top:88px;display:flex;justify-content:space-between;font-size:18px;letter-spacing:.2em;color:${C.mute}">
    <span>${tag}</span><span>${esc(name)}</span></div>
  <div style="position:absolute;left:96px;right:96px;top:132px;height:1px;background:rgba(110,101,90,.25)"></div>`;
const muaFoot = (right = "넘겨서 보기 ›") => `
  <div style="position:absolute;left:96px;right:96px;bottom:100px;display:flex;justify-content:space-between;align-items:center;font-size:19px;color:${C.mute}">
    <span style="font-weight:700;letter-spacing:.04em">${BRAND}</span><span>${right}</span></div>`;

const muaStyle = {
  cover: ({ name, room, homes, post }) => muaPage(`
<div class="card">
  <img class="ph full" src="${img(typeof post?.cover === "string" ? post.cover : ((c) => c.shots[1] ?? c.hero)(homes.find((h) => h.no === post?.cover) ?? homes[0]).imageUrl)}"><div class="mshade"></div>
  <div class="mb">${BRAND}</div>
  <div style="position:absolute;left:96px;right:96px;bottom:170px">
    <div class="mh">${post?.coverTitle ?? `${esc(name)}<br>${esc(room)} 인테리어 ZIP`}</div>
    <div class="chip">#아파트인테리어</div>
  </div>
</div>`),
  intro: ({ name, room, homes, scope }) => muaPage(`
<div class="card" style="background:#E8DECF">
  <div style="position:absolute;left:96px;right:96px;top:88px;display:flex;justify-content:space-between;font-size:18px;letter-spacing:.2em;color:${C.mute}">
    <span>APARTMENT ZIP</span><span>${esc(name)}</span></div>
  <div style="position:absolute;left:96px;right:96px;top:132px;height:1px;background:rgba(110,101,90,.25)"></div>
  <div class="serif" style="position:absolute;left:96px;right:96px;top:300px;color:${C.ink}">
    <div style="font-size:72px;line-height:1;color:${C.wood}">“</div>
    <div style="margin-top:18px;font-size:70px;font-weight:500;line-height:1.5;letter-spacing:-.02em">같은 ${scope === "region" ? "동네" : "단지"} 안에서<br>${homes.length}개의 ${esc(room)}이<br>모두 다르게 완성됐습니다.</div>
  </div>
  <div style="position:absolute;left:96px;right:96px;bottom:170px;height:1px;background:rgba(110,101,90,.25)"></div>
  <div class="serif" style="position:absolute;left:96px;bottom:200px;font-size:24px;line-height:1.6;color:${C.mute}">${scope === "region" ? `${new Set(homes.map((h) => complexKey(h.apartment))).size}개 단지, ${sizesOf(homes)[0]}평부터 ${sizesOf(homes).at(-1)}평까지.<br>마감재와 컬러가 공간의 인상을 바꿉니다.` : sizesOf(homes).length > 1 ? `${sizesOf(homes)[0]}평부터 ${sizesOf(homes).at(-1)}평까지,<br>마감재와 조명이 공간의 인상을 바꿉니다.` : "구조는 같아도 마감재와 컬러가<br>공간의 인상을 바꿉니다."}</div>
  <div style="position:absolute;left:96px;right:96px;bottom:100px;display:flex;justify-content:space-between;align-items:center;font-size:19px;color:${C.mute}">
    <span style="font-weight:700;letter-spacing:.04em">${BRAND}</span><span>넘겨서 보기 ›</span></div>
</div>`),
  home: ({ room, h, post, i, scope }) => muaPage(`
<div class="card">
  <img class="ph full" src="${img(h.hero.imageUrl)}"><div class="mshade"${post ? ' style="background:linear-gradient(180deg,rgba(0,0,0,.18) 0%,rgba(0,0,0,0) 22%,rgba(0,0,0,0) 42%,rgba(0,0,0,.62) 100%)"' : ""}></div>
  <div class="mb">${BRAND}</div>
  ${post ? `<div style="position:absolute;right:96px;top:80px;font-size:22px;font-weight:600;color:#fff;text-shadow:0 1px 12px rgba(0,0,0,.25)">${pad(i + 1)}</div>` : ""}
  <div style="position:absolute;left:96px;right:96px;bottom:${post ? 150 : 170}px">
    <div class="mh" style="font-size:58px">${post ? esc(headlineOf(h, room)) : `${esc(aptKo(h))}<br>${esc(headlineOf(h, room))}`}</div>
    ${post && noteOf(h)[`${room}설명`] ? `<div style="margin-top:22px;font-size:27px;line-height:1.6;color:rgba(255,255,255,.92);text-shadow:0 1px 14px rgba(0,0,0,.3)">${noteOf(h)[`${room}설명`]}</div>` : ""}
    <div class="chip">${scope === "curated" ? esc(aptKo(h)) : `#${esc(pyKo(h))} ${esc(room)}`}</div>
  </div>
</div>`),
  /** 정보 카드 — 포인트 3가지 */
  points: ({ name, post }) => muaPage(`
<div class="card" style="background:#E8DECF">
  ${muaHead(name, "POINT")}
  <div class="serif" style="position:absolute;left:96px;right:96px;top:210px;font-size:56px;font-weight:500;line-height:1.42;letter-spacing:-.02em;color:${C.ink}">${post.points.title}</div>
  <div style="position:absolute;left:96px;right:96px;top:470px">
    ${post.points.items.map((it, k) => `
    <div style="display:flex;gap:34px;padding:38px 0;border-top:1px solid rgba(110,101,90,.25)">
      <div style="width:64px;font-size:30px;font-weight:600;color:${C.wood}">${pad(k + 1)}</div>
      <div style="flex:1"><div style="font-size:34px;font-weight:700;color:${C.ink}">${esc(it.t)}</div>
        <div style="margin-top:14px;font-size:25px;line-height:1.65;color:#4A433B">${it.b}</div></div>
    </div>`).join("")}
  </div>
  ${muaFoot()}
</div>`),
  /** 정보 카드 — 고르는 법(사례 사진 썸네일 포함) */
  guide: ({ name, homes, post }) => {
    const byNo = new Map(homes.map((h, i) => [h.no, { h, i }]));
    return muaPage(`
<div class="card" style="background:#E8DECF">
  ${muaHead(name, "GUIDE")}
  <div class="serif" style="position:absolute;left:96px;right:96px;top:210px;font-size:56px;font-weight:500;line-height:1.42;letter-spacing:-.02em;color:${C.ink}">${post.guide.title}</div>
  <div style="position:absolute;left:96px;right:96px;top:470px">
    ${post.guide.items.map((it) => {
      const refs = it.refs.map((n) => byNo.get(n)).filter(Boolean);
      return `
    <div style="display:flex;gap:30px;padding:30px 0;border-top:1px solid rgba(110,101,90,.25)">
      <img src="${img(refs[0].h.hero.imageUrl)}" style="width:170px;height:170px;object-fit:cover;object-position:50% 85%;flex:none">
      <div style="flex:1;min-width:0">
        <div style="display:flex;align-items:baseline;gap:14px"><span style="font-size:32px;font-weight:700;color:${C.ink}">${esc(it.t)}</span>
          <span style="font-size:21px;color:${C.wood};font-weight:600">${refs.map((r) => pad(r.i + 1)).join(" · ")}</span></div>
        <div style="margin-top:6px;font-size:21px;color:${C.mute}">${esc(it.sub)}</div>
        <div style="margin-top:12px;font-size:23px;line-height:1.6;color:#4A433B">${it.b}</div>
      </div>
    </div>`;
    }).join("")}
  </div>
  ${muaFoot("상담 신청은 프로필 링크에서")}
</div>`);
  },
  outro: ({ room, homes, scope }) => muaPage(`
<div class="card">
  <img class="ph full" src="${img(homes[homes.length - 1].hero.imageUrl)}"><div class="full" style="background:rgba(26,23,20,.22)"></div>
  <div class="center" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:640px;height:860px;background:rgba(232,222,207,.94);box-shadow:0 30px 60px -20px rgba(26,23,20,.4);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:0 60px;color:${C.ink}">
    <div style="font-size:30px;font-weight:500;letter-spacing:.02em">CONSULTING</div>
    <div class="serif" style="margin-top:60px;font-size:27px;line-height:1.9;color:#2C2823">같은 ${scope === "region" ? "동네" : "단지"}, 같은 평형이라도<br><b style="font-weight:600">우리 집만의 ${esc(room)}</b>은 다릅니다.<br><br>평형별 시공 사례와 자재 정보는<br>홈페이지 포트폴리오에서,<br>상담 신청은 프로필 링크에서.</div>
    <div style="margin-top:90px;font-size:19px;font-weight:700;letter-spacing:.04em;color:${C.mute}">${BRAND}</div>
  </div>
</div>`),
};
function captionMua({ name, room, homes, scope }) {
  const region = scope === "region";
  const tags = region
    ? [...new Set(homes.map((h) => complexKey(h.apartment)))].map((k) => `#${k}`).join(" ")
    : `#${name.replace(/\s/g, "")} #${name.replace(/\s/g, "")}인테리어`;
  const lines = homes.map((h, i) => `${pad(i + 1)}  ${aptKo(h)} — ${headlineOf(h, room)}`);
  const mats = homes.map((h, i) => `${pad(i + 1)}  ${matHeadline(h, room)}`);
  return `[${name} ${room} 인테리어 ZIP]

같은 ${region ? "동네" : "단지"} 안에서 ${homes.length}개의 ${room}이 모두 다르게 완성됐습니다.
플라노디자인이 ${name}에서 시공한 ${room}을 한곳에 모았어요.

${lines.join("\n")}

저장해두고 우리 집 공사 때 꺼내보세요.
상담 신청은 프로필 링크에서.

사용 자재 (${room === "주방" ? "도어 컬러" : "마루"})
${mats.join("\n")}

${region ? `#${name.replace(/\s/g, "")} #${name.split(" ")[0]}동인테리어 ` : ""}${tags} #아파트인테리어 #${room}인테리어 #플라노디자인 #planodesign #인테리어시공 #리모델링
`;
}

STYLES.mua = (ctx) => {
  const homes = ctx.homes.map((h, i) => muaStyle.home({ room: ctx.room, h, i, post: ctx.post, scope: ctx.scope }));
  return ctx.post
    ? [muaStyle.cover(ctx), muaStyle.points(ctx), ...homes, muaStyle.guide(ctx)]
    : [muaStyle.cover(ctx), muaStyle.intro(ctx), ...homes, muaStyle.outro(ctx)];
};

/** 정보형 게시물 캡션 — post.caption(훅·리드·요약·마무리) + 현장별 마감재 */
function captionPost({ name, room, homes, post, scope }) {
  const curated = scope === "curated";
  const c = post.caption;
  const nameTag = name.replace(/\s/g, "");
  const m = (h, k) => (h.materials?.[k]?.[0] ? parseMat(h.materials[k][0]).color.replace(/^[A-Z]{1,4}\d[\w-]*\s*/, "") : "");
  const TOP = /하이막스|칸스톤|세라믹|인조|스톤/;
  const spec = (h) => {
    if (room !== "주방") return `${m(h, "마루")} 마루 · ${m(h, "도배")}`;
    const furn = h.materials?.["가구재"] ?? [];
    const door = furn.filter((x) => !TOP.test(x)).map((x) => parseMat(x).color).join("·");
    const top = furn.filter((x) => TOP.test(x)).map((x) => parseMat(x).color)[0];
    return `도어 ${door}${top ? ` · 상판 ${top}` : ""}`;
  };
  return `${c.hook}

${c.lead}

[${c.pointsTitle ?? "이번에 비교한 세 가지"}]
${c.points.map((t, k) => `${k + 1}. ${t}`).join("\n")}

[${c.guideTitle}]
${c.guide.map((t) => `· ${t}`).join("\n")}

[현장별 마감재]
${homes.map((h, i) => `${pad(i + 1)}  ${curated ? aptKo(h) : pyKo(h)} · ${spec(h)}`).join("\n")}

${c.close}

${curated ? "" : `#${nameTag} #${nameTag}인테리어 #${nameTag}${room} `}${/^(흑석|명수대)/.test(name) ? "#흑석동인테리어 " : ""}#아파트인테리어 ${c.tags ?? `#${room}인테리어`} #플라노디자인 #planodesign #리모델링
`;
}

// ── 렌더 ──────────────────────────────────────────────
async function renderSet(browser, name, room, list, scope = "complex") {
  const postFile = path.join(ROOT, "scripts/insta-posts", `${name}-${room}.json`);
  let post = flags.post ? JSON.parse(fs.readFileSync(postFile, "utf8")) : null;
  if (post) {
    list = list.filter((p) => !(post.skip ?? []).includes(p.no));
    post = JSON.parse(JSON.stringify(post).replaceAll("{n}", String(list.length)));
    POST_NOTES = post.notes ?? {};
  }
  const homes = list.map((p) => {
    const ls = p.roomImgs.filter((i) => (i.width ?? 3) >= (i.height ?? 2)); // 가로 사진 우선
    const pool = ls.length ? ls : p.roomImgs;
    const k = PICK[p.no] ? PICK[p.no] - 1 : 0;
    const heroUrl = post?.hero?.[p.no];
    const hero = (heroUrl && p.roomImgs.find((i) => i.imageUrl === heroUrl)) || p.roomImgs[k] || pool[0];
    const rest = pool.filter((x) => x !== hero);
    if (p.kitchenImgs) {
      const kl = p.kitchenImgs.filter((i) => (i.width ?? 3) >= (i.height ?? 2));
      return { ...p, hero, shots: [hero, kl[0] ?? p.kitchenImgs[0]], coverPool: p.kitchenImgs };
    }
    return { ...p, hero, shots: [hero, ...rest].slice(0, 3) };
  });
  const style = String(flags.style ?? (room === "거실주방" ? "zip" : "glass"));
  if (!STYLES[style]) throw new Error(`--style 은 ${Object.keys(STYLES).join(" | ")} 중 하나`);
  if (room === "거실주방" && style !== "zip") throw new Error("거실주방 은 --style=zip 에서만 지원");
  const folder = `${room === "거실주방" ? "거실·주방" : room}편`;
  const dir = path.join(OUT, name, style === "glass" ? folder : `${folder}-${style}${flags.post ? "-post" : ""}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  if (post && style !== "mua") throw new Error("--post 는 --style=mua 에서만 지원");
  const cards = STYLES[style]({ name, room, homes, scope, post });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "insta-"));
  const pg = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE });
  for (const [idx, html] of cards.entries()) {
    const f = path.join(tmp, `${idx}.html`);
    fs.writeFileSync(f, html);
    await pg.goto(pathToFileURL(f).href, { waitUntil: "networkidle" });
    await pg.evaluate(() => document.fonts.ready);
    await pg.evaluate(applyPalettes);
    await pg.evaluate(applyLiquidGlass);
    await pg.waitForTimeout(150);
    await pg.screenshot({ path: path.join(dir, `${String(idx + 1).padStart(2, "0")}.jpg`), type: "jpeg", quality: 95 });
  }
  await pg.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.writeFileSync(path.join(dir, "caption.txt"), (style === "zip" ? captionZip : post ? captionPost : style === "mua" ? captionMua : captionText)({ name, room, homes, scope, post }));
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
  if (flags.set) {
    // 큐레이션: 단지와 상관없이 고른 현장만 — scripts/insta-posts/<이름>-<공간>.json 의 nos 순서대로 (--post 필수)
    const name = String(flags.set);
    const room = pos[0] ?? "주방";
    const { nos } = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/insta-posts", `${name}-${room}.json`), "utf8"));
    const list = nos.map((no) => withRoom(projects.find((p) => p.no === no) ?? { images: [] }, room) ?? (() => { throw new Error(`#${no} 에 ${room} 사진이 없습니다`); })());
    flags.post = true;
    jobs.push([name, room, list, "curated"]);
  } else if (flags.region) {
    const region = String(flags.region);
    for (const room of pos.length ? pos : ["주방"]) {
      const list = regionList(projects, room, region);
      if (!list.length) throw new Error(`'${region}' 동네에 ${room} 사진이 있는 현장이 없습니다.`);
      if (list.length > 18) console.warn(`! ${list.length}곳 — 인스타 캐러셀은 최대 20장(커버·인용·상담 포함)이라 18곳까지만 넣는다`);
      jobs.push([`${region} 아파트`, room, list.slice(0, 18), "region"]);
    }
  } else if (flags.all) {
    for (const room of rooms)
      for (const [k, list] of groups(projects, room)) if (list.length >= MIN) jobs.push([k, room, list]);
  } else {
    const [q, room = "주방"] = pos;
    if (!q) throw new Error("사용법: node scripts/insta-zip.mjs <단지명> [주방|거실|거실주방] — 또는 --list / --all");
    const g = groups(projects, room);
    const key = [...g.keys()].find((k) => k.includes(q.replace(/\s/g, "")));
    if (!key) throw new Error(`'${q}' ${room} 사진이 있는 현장이 없습니다. --list 로 확인하세요.`);
    jobs.push([key, room, g.get(key)]);
  }

  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  for (const [k, room, list, scope] of jobs) await renderSet(browser, k, room, list, scope);
  await browser.close();
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
