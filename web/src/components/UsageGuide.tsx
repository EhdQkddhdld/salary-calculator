import { useRef, type ReactNode } from 'react';
import { ArrowDown, BookOpen, ChevronDown } from 'lucide-react';

const summaryClass = 'flex cursor-pointer list-none items-center justify-between gap-2 marker:content-none [&::-webkit-details-marker]:hidden';

export function UsageGuide({ locationSupported }: { locationSupported: boolean }) {
  const guide = useRef<HTMLDetailsElement>(null);

  const goToLocation = () => {
    const section = document.getElementById('settings-location');
    const heading = document.getElementById('settings-location-title');
    if (!section) return;
    if (guide.current) guide.current.open = false;
    heading?.focus({ preventScroll: true });
    section.scrollIntoView({ block: 'start' });
  };

  return (
    <details ref={guide} id="settings-usage-guide" className="group/guide rounded-2xl bg-[var(--bg)] ring-1 ring-white/10">
      <summary className={`${summaryClass} min-h-12 rounded-2xl px-4 py-3 text-sm font-bold text-slate-100`}>
        <span className="flex min-w-0 items-center gap-2">
          <BookOpen className="h-4 w-4 shrink-0 text-sky-300" aria-hidden="true" />
          사용 가이드
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open/guide:rotate-180" aria-hidden="true" />
      </summary>

      <div className="space-y-3 border-t border-white/8 px-4 pb-4 pt-3">
        <h2 className="text-sm font-bold text-sky-200">처음이라면 이것부터</h2>
        <ol className="list-decimal space-y-2.5 pl-5 text-sm marker:font-bold marker:text-sky-300">
          <li>
            <h3 className="app-wrap text-sm font-semibold text-slate-100">내 급여 설정하기</h3>
            <p className="app-help mt-0.5">아래 <strong>급여산출기</strong> 탭에서 계약 연봉과 분할 횟수를 입력하고 계산해요. 예상 설정으로 시작하거나, 월급명세서를 입력해 비교한 뒤 저장할 수 있어요.</p>
          </li>
          <li>
            <h3 className="app-wrap text-sm font-semibold text-slate-100">출근·퇴근 기록하기</h3>
            <p className="app-help mt-0.5"><strong>홈</strong>에서 출근과 퇴근을 눌러 기록해요. 빠뜨린 날은 <strong>기록 → 근무 기록 수동 추가</strong>에서 입력할 수 있어요.</p>
          </li>
          <li>
            <h3 className="app-wrap text-sm font-semibold text-slate-100">홈과 기록 탭의 금액 읽기</h3>
            <p className="app-help mt-1">세전·세후를 바꾸면 홈·기록·급여산출기의 대표 금액에 같은 보기 기준이 적용돼요. 명세서 실제 금액은 바뀌지 않아요.</p>
            <p className="app-help mt-0.5"><strong>홈</strong>은 근무일 기본급과 수당으로 계산한 정산 누적 예상 실수령액, <strong>기록</strong>은 실제 일한 시간의 기본급과 수당에서 예상 공제를 뺀 환산액이에요.</p>
            <p className="app-help mt-1">예를 들어 하루 4시간만 일한 기록이 있다면, 기록 탭은 그 4시간을 기준으로 계산해요. 홈과 기준이 달라 두 금액이 같을 필요는 없어요.</p>
          </li>
        </ol>

        <GuideTopic title="자동 출퇴근 · GPS">
          <p className="app-help">Android 앱에서만 쓸 수 있고, 기본은 꺼져 있어요. 원하지 않으면 홈에서 수동으로 기록하면 돼요.</p>
          <ol className="app-help list-decimal space-y-1 pl-5 marker:font-semibold marker:text-sky-300">
            <li><strong>권한 허용:</strong> 정밀 위치를 켜고 위치 접근을 ‘항상 허용’으로, 출퇴근 질문을 받으려면 알림도 허용해요.</li>
            <li><strong>회사 위치 등록:</strong> 회사에 도착했을 때 ‘현재 위치로 회사 등록’을 눌러요.</li>
            <li><strong>동작 방식 선택:</strong> 출근을 자동으로 기록할지, 출근과 퇴근을 둘 다 알림으로 확인할지 골라요.</li>
            <li><strong>자동 출퇴근 켜기:</strong> 스위치를 켜고, 원하면 ‘퇴근 선택 알림 미리 테스트하기’로 확인해요.</li>
          </ol>
          {locationSupported && (
            <button type="button" onClick={goToLocation} className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/25">
              자동 출퇴근 설정 열기
              <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          )}
        </GuideTopic>

        <GuideTopic title="홈 화면 위젯">
          <p className="app-help">Android 홈의 빈 곳을 길게 눌러 위젯 목록에서 월급계산기를 추가해요. 4×1 · 2×2 · 4×2 크기 조절 지원이고, 앱을 열지 않고 출퇴근할 수 있어요.</p>
        </GuideTopic>

        <GuideTopic title="백업 · 기기 옮기기">
          <p className="app-help">설정의 <strong>백업 · 기기 옮기기</strong>에서 <strong>백업 파일 저장</strong>을 눌러요. 새 기기에서 <strong>백업 파일 불러오기</strong>로 복원하면 기존 기록을 백업 내용으로 바꾸니, 필요한 기록은 먼저 저장해 두세요.</p>
        </GuideTopic>
      </div>
    </details>
  );
}

function GuideTopic({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group/topic rounded-xl bg-[var(--surface)] ring-1 ring-white/8">
      <summary className={`${summaryClass} min-h-11 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-100`}>
        <span className="app-wrap">{title}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-open/topic:rotate-180" aria-hidden="true" />
      </summary>
      <div className="space-y-2 border-t border-white/8 px-3 pb-3 pt-2.5">{children}</div>
    </details>
  );
}
