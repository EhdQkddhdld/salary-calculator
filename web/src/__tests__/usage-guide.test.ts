import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { UsageGuide } from '../components/UsageGuide';

describe('settings usage guide', () => {
  it('starts collapsed and includes the getting started topics', () => {
    const html = renderToStaticMarkup(createElement(UsageGuide, { locationSupported: true }));
    expect(html).toMatch(/^<details id="settings-usage-guide"/);
    expect(html).not.toMatch(/<details[^>]+\sopen(?:=|\s|>)/);
    for (const label of ['내 급여 설정하기', '출근·퇴근 기록하기', '홈과 기록 탭의 금액 읽기', '자동 출퇴근 · GPS', '홈 화면 위젯', '백업 · 기기 옮기기']) {
      expect(html).toContain(label);
    }
    expect(html).toContain('자동 출퇴근 설정 열기');
  });

  it('explains Android-only GPS without exposing a dead control in the browser', () => {
    const html = renderToStaticMarkup(createElement(UsageGuide, { locationSupported: false }));
    expect(html).toContain('Android 앱에서만');
    expect(html).not.toContain('자동 출퇴근 설정 열기');
  });
});
