"use client";

/**
 * 방문 기록(2026-12-10) — PLANO ERP › 자료실 › 포트폴리오·마케팅 › 홈페이지 대시보드로 간다.
 * 개인정보 없음: 페이지 주소(쿼리 없이)·처음 들어온 사이트(host만)·utm_source·기기(모바일/PC)·무작위 방문자/방문 번호만.
 * 상담 문의 = `data-track="consult"` 링크(상담 신청 폼 버튼) 클릭. 그때 `/consultant` 바로 앞에 본 페이지를 같이 보낸다.
 * 실제 도메인(planodesign.kr)에서만 보낸다 — 로컬 개발·미리보기 배포는 안 센다.
 * 키는 Supabase publishable 키(브라우저용, 공개돼도 되는 키). 이 키로는 기록 넣기 함수만 부를 수 있고 읽기는 못 한다.
 */
import { usePathname } from "next/navigation";
import { useEffect } from "react";

const ENDPOINT = "https://zgazhhgqfkoxvuxeorga.supabase.co/rest/v1/rpc/track_site_event";
const PUBLISHABLE_KEY = "sb_publishable_XEgR-fIZ34SM8Gq4Jx6ltQ_3guOfah2";
const SITE_KEY = "planodesign";
const HOSTS = new Set(["planodesign.kr", "www.planodesign.kr"]);
const SESSION_IDLE_MS = 30 * 60 * 1000;

const K = {
  visitor: "plano-t:v",
  session: "plano-t:s",
  last: "plano-t:last",
  beforeConsult: "plano-t:bc",
} as const;

function rid(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

function store(kind: "local" | "session"): Storage | null {
  try {
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function visitorId(): string {
  const ls = store("local");
  let v = ls?.getItem(K.visitor);
  if (!v) {
    v = rid();
    ls?.setItem(K.visitor, v);
  }
  return v;
}

/** 30분 넘게 아무것도 안 보면 새 방문. 새 방문이면 isNew. */
function session(): { id: string; isNew: boolean } {
  const ss = store("session");
  const now = Date.now();
  try {
    const raw = ss?.getItem(K.session);
    const s = raw ? (JSON.parse(raw) as { id: string; t: number }) : null;
    if (s && now - s.t < SESSION_IDLE_MS) {
      ss?.setItem(K.session, JSON.stringify({ id: s.id, t: now }));
      return { id: s.id, isNew: false };
    }
  } catch {
    /* 깨진 값이면 새로 */
  }
  const id = rid();
  ss?.setItem(K.session, JSON.stringify({ id, t: now }));
  ss?.removeItem(K.last);
  ss?.removeItem(K.beforeConsult);
  return { id, isNew: true };
}

function device(): "mobile" | "desktop" {
  return window.matchMedia("(max-width: 767px)").matches ? "mobile" : "desktop";
}

function referrerHost(): string | null {
  try {
    if (!document.referrer) return null;
    const h = new URL(document.referrer).hostname.toLowerCase();
    return HOSTS.has(h) ? null : h;
  } catch {
    return null;
  }
}

function send(body: Record<string, string | null>) {
  try {
    void fetch(ENDPOINT, {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json", apikey: PUBLISHABLE_KEY },
      body: JSON.stringify(body),
    }).catch(() => {});
  } catch {
    /* 기록 실패는 화면에 영향 없음 */
  }
}

export default function SiteTracker() {
  const pathname = usePathname();

  // 페이지 볼 때마다 1번
  useEffect(() => {
    if (!HOSTS.has(window.location.hostname) || !pathname) return;
    const s = session();
    const ss = store("session");
    const prev = ss?.getItem(K.last) ?? null;
    if (prev === pathname) return; // 같은 페이지 다시 그림
    const utm = new URLSearchParams(window.location.search).get("utm_source");
    send({
      p_site: SITE_KEY,
      p_type: "view",
      p_path: pathname,
      p_prev: prev,
      p_ref: s.isNew ? referrerHost() : null,
      p_utm: s.isNew ? utm : null,
      p_visitor: visitorId(),
      p_session: s.id,
      p_device: device(),
    });
    // 상담 안내로 들어오기 바로 앞 페이지를 기억(문의 직전 페이지)
    if (pathname === "/consultant") {
      if (prev) ss?.setItem(K.beforeConsult, prev);
      else ss?.removeItem(K.beforeConsult);
    }
    ss?.setItem(K.last, pathname);
  }, [pathname]);

  // 상담 신청 폼 버튼 클릭
  useEffect(() => {
    if (!HOSTS.has(window.location.hostname)) return;
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.('[data-track="consult"]');
      if (!a) return;
      const s = session();
      const ss = store("session");
      send({
        p_site: SITE_KEY,
        p_type: "consult",
        p_path: window.location.pathname,
        p_prev: ss?.getItem(K.beforeConsult) ?? null,
        p_ref: null,
        p_utm: null,
        p_visitor: visitorId(),
        p_session: s.id,
        p_device: device(),
      });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  return null;
}
