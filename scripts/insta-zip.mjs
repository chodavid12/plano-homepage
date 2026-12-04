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
// 옵션: --min=3(세트 최소 현장 수) · --out=insta(출력 폴더) · --vol=1(커버 VOL 번호)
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

// ── 템플릿 ────────────────────────────────────────────
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const img = (u) => pathToFileURL(path.join(ROOT, "public", u)).href;
const LOGO = pathToFileURL(path.join(ROOT, "public/brand/logo-copper.png")).href;
const LOGO_W = pathToFileURL(path.join(ROOT, "public/brand/logo-white.png")).href;

const ROOM_EN = { 주방: "KITCHEN", 거실: "LIVING ROOM", 침실: "BEDROOM", 욕실: "BATHROOM", 현관: "ENTRANCE" };

function css() {
  const pre = process.env.PRETENDARD_WOFF2
    ? `url("${pathToFileURL(process.env.PRETENDARD_WOFF2).href}") format("woff2")`
    : `url("https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/woff2/PretendardVariable.woff2") format("woff2")`;
  return `
@import url("https://fonts.googleapis.com/css2?family=Jost:ital,wght@0,300;0,400;0,500;1,300;1,400&display=block");
@font-face{font-family:"Pretendard Variable";src:${pre};font-weight:45 920;font-display:block}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;overflow:hidden}
body{background:#FAF8F3;color:#1A1714;font-family:"Pretendard Variable",sans-serif;-webkit-font-smoothing:antialiased;word-break:keep-all}
.jost{font-family:Jost,"Pretendard Variable",sans-serif}
.card{position:relative;width:${W}px;height:${H}px;overflow:hidden}
.ph{display:block;width:100%;height:100%;object-fit:cover}
.over{font-family:Jost,sans-serif;font-size:21px;font-weight:500;letter-spacing:.28em;text-transform:uppercase;color:#7E6340}
.bar{position:absolute;left:0;right:0;top:0;height:96px;padding:0 56px;display:flex;align-items:center;justify-content:space-between}
.bar .t{font-size:22px;font-weight:600;letter-spacing:-.01em;color:#2C2823}
.bar .t em{font-family:Jost,sans-serif;font-style:italic;font-weight:400;color:#9C7C52}
.bar .n{font-family:Jost,sans-serif;font-size:21px;letter-spacing:.12em;color:#6E655A}
.rule{height:1px;background:#D6C8B2}
.g>div{min-height:0;min-width:0;overflow:hidden}
`;
}

const page = (body) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>${css()}</style></head><body>${body}</body></html>`;

function coverCard({ name, room, homes, vol }) {
  const ph = homes.slice(0, 3).map((h) => img(h.hero.imageUrl));
  const sizes = [...new Set(homes.map(pyOf))].sort((a, b) => a - b);
  return page(`
<div class="card">
  <div style="position:absolute;left:64px;right:64px;top:64px;display:flex;justify-content:space-between;align-items:flex-start">
    <div class="over">Plano Zip · Vol.${String(vol).padStart(2, "0")}</div>
    <img src="${LOGO}" style="height:96px">
  </div>
  <div style="position:absolute;left:64px;right:64px;top:170px">
    <div style="font-size:26px;font-weight:500;color:#6E655A;letter-spacing:-.01em">아파트 모음집 — ${esc(room)}편</div>
    <div style="margin-top:18px;font-size:${name.length > 7 ? 92 : 104}px;line-height:1.04;font-weight:700;letter-spacing:-.045em">${esc(name)}</div>
    <div class="jost" style="margin-top:4px;font-size:112px;line-height:1;font-weight:300;font-style:italic;color:#9C7C52;letter-spacing:-.02em">Zip.</div>
    <div style="margin-top:26px;display:flex;gap:28px;align-items:center;font-size:25px;color:#2C2823">
      <span>같은 단지, <b style="font-weight:700">${homes.length}가지 ${esc(room)}</b></span>
      <span style="width:1px;height:20px;background:#C3A87F"></span>
      <span class="jost" style="letter-spacing:.06em;color:#6E655A">${sizes.map((s) => `${s}PY`).join(" · ")}</span>
    </div>
  </div>
  <div style="position:absolute;right:64px;top:318px;text-align:right">
    <div class="jost" style="font-size:168px;line-height:.9;font-weight:300;color:#D6C8B2;letter-spacing:-.04em">${String(homes.length).padStart(2, "0")}</div>
    <div class="jost" style="margin-top:8px;font-size:18px;letter-spacing:.28em;color:#9C7C52">${ROOM_EN[room] ?? ""}S</div>
  </div>
  <div class="g" style="position:absolute;left:0;right:0;bottom:0;height:780px;display:grid;grid-template-columns:2fr 1fr;grid-template-rows:1fr 1fr;gap:8px">
    <div style="grid-row:1/3"><img class="ph" src="${ph[0]}"></div>
    <div><img class="ph" src="${ph[1] ?? ph[0]}"></div>
    <div><img class="ph" src="${ph[2] ?? ph[1] ?? ph[0]}"></div>
  </div>
</div>`);
}

function homeCard({ name, room, h, i, n }) {
  const [a, b, c] = h.shots;
  const specs = specLines(h, room);
  const photoH = H - 96 - 300;
  const photos = c
    ? `<div class="g" style="height:${photoH}px;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:${Math.round(photoH * 0.62)}px 1fr;gap:8px">
         <div style="grid-column:1/3"><img class="ph" src="${img(a.imageUrl)}"></div>
         <div><img class="ph" src="${img(b.imageUrl)}"></div>
         <div><img class="ph" src="${img(c.imageUrl)}"></div></div>`
    : b
      ? `<div class="g" style="height:${photoH}px;display:grid;grid-template-rows:${Math.round(photoH * 0.6)}px 1fr;gap:8px">
           <div><img class="ph" src="${img(a.imageUrl)}"></div><div><img class="ph" src="${img(b.imageUrl)}"></div></div>`
      : `<div style="height:${photoH}px"><img class="ph" src="${img(a.imageUrl)}"></div>`;
  return page(`
<div class="card">
  <div class="bar"><div class="t">${esc(name)} <em>Zip</em> · ${esc(room)}편</div><div class="n">${String(i).padStart(2, "0")} / ${String(n).padStart(2, "0")}</div></div>
  <div style="position:absolute;top:96px;left:0;right:0">${photos}</div>
  <div style="position:absolute;left:56px;right:56px;bottom:0;height:300px;display:flex;align-items:center;gap:44px">
    <div style="flex:none;width:200px">
      <div class="jost" style="font-size:118px;line-height:.9;font-weight:300;color:#9C7C52;letter-spacing:-.04em">${String(i).padStart(2, "0")}</div>
      <div class="jost" style="margin-top:14px;font-size:20px;letter-spacing:.2em;color:#6E655A">${pyOf(h)}PY</div>
    </div>
    <div style="width:1px;align-self:stretch;margin:62px 0;background:#D6C8B2"></div>
    <div style="flex:1;min-width:0">
      <div style="font-size:34px;font-weight:700;letter-spacing:-.03em">${esc(h.apartment.replace(/\s+/g, " ").trim())}</div>
      <div style="margin-top:16px;display:grid;grid-template-columns:auto 1fr;column-gap:20px;row-gap:9px;font-size:22px;line-height:1.35">
        ${specs.map(([k, v]) => `<div style="color:#9C7C52;font-weight:600">${esc(k)}</div><div style="color:#2C2823">${esc(v)}</div>`).join("")}
      </div>
      <div class="jost" style="margin-top:16px;font-size:18px;letter-spacing:.08em;color:#6E655A">planodesign.kr/portfolio/${h.no}</div>
    </div>
  </div>
</div>`);
}

function overviewCard({ name, room, homes }) {
  const n = homes.length;
  const cols = n <= 4 ? 2 : n <= 9 ? 3 : 4;
  const rows = Math.ceil(n / cols);
  const tiles = homes
    .map(
      (h, i) => `<div style="position:relative;overflow:hidden">
        <img class="ph" src="${img(h.hero.imageUrl)}">
        <div style="position:absolute;left:0;right:0;bottom:0;padding:34px 16px 12px;background:linear-gradient(transparent,rgba(26,23,20,.62));color:#fff;display:flex;justify-content:space-between;align-items:baseline">
          <span class="jost" style="font-size:30px;font-weight:300">${String(i + 1).padStart(2, "0")}</span>
          <span class="jost" style="font-size:17px;letter-spacing:.14em">${pyOf(h)}PY</span></div></div>`,
    )
    .join("");
  const empty = cols * rows - n;
  const filler = empty
    ? `<div style="grid-column:span ${empty};background:#F3EDE3;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:14px">
         <img src="${LOGO}" style="height:${empty > 1 ? 120 : 96}px">
         <div class="jost" style="font-size:17px;letter-spacing:.2em;color:#7E6340">PLANODESIGN.KR</div></div>`
    : "";
  return page(`
<div class="card">
  <div style="position:absolute;left:64px;right:64px;top:72px">
    <div class="over">${ROOM_EN[room] ?? room} · All in one</div>
    <div style="margin-top:20px;font-size:58px;line-height:1.15;font-weight:700;letter-spacing:-.04em">한눈에 보는<br>${esc(name)} ${esc(room)}</div>
    <div style="margin-top:16px;font-size:24px;color:#6E655A">같은 구조에서도, 사는 사람에 따라 이렇게 달라집니다.</div>
  </div>
  <div style="position:absolute;left:40px;right:40px;top:400px;bottom:40px;display:grid;grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr);gap:8px" class="g">${tiles}${filler}</div>
</div>`);
}

function outroCard({ name, room, homes }) {
  const bg = img((homes[homes.length - 1].shots[1] ?? homes[0].hero).imageUrl);
  return page(`
<div class="card" style="background:#1A1714">
  <img class="ph" src="${bg}" style="position:absolute;inset:0;opacity:.42;filter:saturate(.85)">
  <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(26,23,20,.25),rgba(26,23,20,.82))"></div>
  <div style="position:absolute;left:72px;right:72px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center;color:#fff">
    <img src="${LOGO_W}" style="height:120px;align-self:flex-start;margin-bottom:72px">
    <div style="font-size:64px;line-height:1.2;font-weight:700;letter-spacing:-.04em">우리 집 ${esc(room)}은<br>어떤 모습이 될까요?</div>
    <div style="margin-top:34px;font-size:27px;line-height:1.6;color:rgba(255,255,255,.82)">${esc(name)} 외 ${esc(room)}·평형별 시공 사례는<br>홈페이지 포트폴리오에서 모두 보실 수 있어요.</div>
    <div style="margin-top:64px;display:flex;flex-direction:column;gap:18px;font-size:25px">
      <div style="display:flex;gap:22px;align-items:baseline"><span class="jost" style="width:150px;font-size:19px;letter-spacing:.24em;color:#C3A87F">PORTFOLIO</span><span class="jost" style="letter-spacing:.04em">planodesign.kr/portfolio</span></div>
      <div style="display:flex;gap:22px;align-items:baseline"><span class="jost" style="width:150px;font-size:19px;letter-spacing:.24em;color:#C3A87F">CONSULT</span><span>프로필 링크에서 상담 신청</span></div>
    </div>
    <div style="margin-top:72px;display:inline-flex;align-self:flex-start;border:1px solid rgba(255,255,255,.55);padding:16px 30px;font-size:22px;letter-spacing:-.01em">저장해두고 우리 집 공사 때 꺼내보세요</div>
  </div>
</div>`);
}

function captionText({ name, room, homes }) {
  const tag = name.replace(/\s/g, "");
  const lines = homes.map((h, i) => `${String(i + 1).padStart(2, "0")} ${h.apartment.replace(/\s+/g, " ")} → planodesign.kr/portfolio/${h.no}`);
  return `[${name} Zip · ${room}편]

같은 단지, ${homes.length}가지 ${room}.
플라노디자인이 ${name}에서 작업한 ${room}을 한 번에 모았습니다.
구조는 같아도 마감재와 컬러에 따라 분위기가 이렇게 달라져요.

${lines.join("\n")}

📌 저장해두고 우리 집 공사 때 비교해보세요
상담 신청은 프로필 링크에서.

#${tag} #${tag}인테리어 #${tag}리모델링 #아파트인테리어 #${room}인테리어 #${room === "주방" ? "주방리모델링 #키친인테리어" : "거실리모델링 #거실꾸미기"} #플라노디자인 #planodesign #인테리어시공 #리모델링
`;
}

// ── 렌더 ──────────────────────────────────────────────
async function renderSet(browser, name, room, list, vol) {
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
    coverCard({ name, room, homes, vol }),
    ...homes.map((h, i) => homeCard({ name, room, h, i: i + 1, n: homes.length })),
    overviewCard({ name, room, homes }),
    outroCard({ name, room, homes }),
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
  const vols = new Map();
  for (const [k, room, list] of jobs) {
    if (!vols.has(k)) vols.set(k, Number(flags.vol ?? 0) || vols.size + 1);
    await renderSet(browser, k, room, list, vols.get(k));
  }
  await browser.close();
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
