import type { Metadata } from "next";
import Image from "next/image";
import ProcessStepper from "@/components/consultant/ProcessStepper";

const CONSULT_FORM_URL =
  "https://planodesign.notion.site/1f2b42808b588041a20de7f53366e88d?pvs=105";

// 지점 — 네이버 플레이스 공유 링크(naver.me 단축)
const BRANCHES = [
  { name: "흑석점", map: "https://naver.me/xGIEU2nU" },
  { name: "마포점", map: "https://naver.me/5dhBC6qL" },
];

export const metadata: Metadata = {
  title: "CONSULTANT",
  description: "플라노디자인 상담 신청 — 상담부터 준공·사후관리까지 4단계 프로세스로 함께합니다.",
};

export default function ConsultantPage() {
  return (
    <div className="container-site py-20 md:py-28">
      <header className="mx-auto max-w-2xl animate-fade-up text-center">
        <p className="overline">Consultant</p>
        <h1 className="mt-4 text-3xl md:text-4xl">상담 신청</h1>
        <p className="mt-5 font-light leading-relaxed text-ink-700/70">
          상담부터 준공, 사후관리까지 —{" "}
          <br className="hidden sm:block" />
          플라노디자인은 아래 4단계로 함께합니다.
        </p>
      </header>

      {/* 프로세스 */}
      <section className="mt-14 md:mt-20">
        <ProcessStepper />
      </section>

      {/* 상담 신청 — 잡지풍 이미지 밴드(사진 위 스크림 + 흰 텍스트). 노션 폼 연결 */}
      {/* 컨테이너 패딩을 상쇄해 좌우로 넓게(풀블리드 느낌) */}
      <section className="relative mt-20 -mx-3 overflow-hidden sm:-mx-5 md:mt-24">
        <Image
          src="/consult.jpg"
          alt=""
          fill
          sizes="100vw"
          className="object-cover"
        />
        {/* 스크림 — 사진을 눌러 텍스트 가독성 확보(잡지 표지 어법) */}
        <div className="absolute inset-0 bg-ink-900/55" aria-hidden="true" />
        <div className="absolute inset-0 bg-gradient-to-t from-ink-900/70 via-transparent to-ink-900/20" aria-hidden="true" />

        <div className="relative z-10 mx-auto flex max-w-xl flex-col items-center px-6 py-24 text-center md:py-32">
          <p className="overline text-wood-400">Get in touch</p>
          {/* globals 가 h2 에 ink-900 강제 → 어두운 배경이라 text-white 명시 */}
          <h2 className="mt-3 text-2xl text-white drop-shadow-sm md:text-3xl">지금 상담 신청하기</h2>
          <p className="mt-4 text-sm font-light leading-relaxed text-white/75">
            아래 버튼을 눌러 상담 신청서를 작성해 주세요.
            <br className="hidden sm:block" />
            담당자가 확인 후 연락드립니다.
          </p>
          <a
            href={CONSULT_FORM_URL}
            data-track="consult"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-light mt-9 min-w-[240px]"
          >
            상담 신청하기
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={1.6}>
              <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </a>
        </div>
      </section>

      {/* 찾아오시는 길 — 관심이 생긴 뒤 확인하는 위치·안심 정보. CTA 다음, 푸터 CONTACT 위 */}
      <section className="mx-auto mt-20 max-w-2xl border-t border-sand-200 pt-16 md:mt-24 md:pt-20">
        <div className="text-center">
          <p className="overline">Visit us</p>
          <h2 className="mt-3 text-2xl md:text-3xl">찾아오시는 길</h2>
          <p className="mt-4 text-sm font-light leading-relaxed text-ink-700/70">
            상담은 흑석·마포 두 지점에서 진행됩니다.{" "}
            <br className="hidden sm:block" />
            가까운 지점의 위치를 지도에서 확인해 보세요.
          </p>
        </div>

        <div className="mt-10 grid gap-4 sm:grid-cols-2">
          {BRANCHES.map((b) => (
            <a
              key={b.name}
              href={b.map}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center justify-between border border-sand-300 px-6 py-5 transition-colors hover:border-ink-800 hover:bg-sand-100"
            >
              <span className="flex items-center gap-3">
                <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-wood-500" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
                  <path d="M12 21s-6-5.2-6-10a6 6 0 1112 0c0 4.8-6 10-6 10z" strokeLinejoin="round" />
                  <circle cx="12" cy="11" r="2.2" />
                </svg>
                <span className="block text-base font-medium text-ink-900">{b.name}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-xs uppercase tracking-[0.12em] text-ink-700/70 transition-colors group-hover:text-ink-900">
                네이버 지도
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 transition-transform duration-300 group-hover:translate-x-0.5" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden="true">
                  <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
