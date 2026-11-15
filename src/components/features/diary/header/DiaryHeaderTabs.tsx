import { CalendarDays, LayoutGrid, StickyNote } from 'lucide-react';
import type React from 'react';
import { HorizontalScrollStrip } from '@/components/common/HorizontalScrollStrip';
import type { DiaryActiveTab } from '@/domain/diary/diaryActiveTab';
import { isDayTab } from '@/domain/diary/diaryActiveTab';
import { dayTitleTone, resolveDayColor } from '../dayColors';
import './diaryHeaderTabs.css';

interface DiaryHeaderTabsProps {
  days: Date[];
  activeTab: DiaryActiveTab;
  setActiveTab: (tab: DiaryActiveTab) => void;
  tabsContainerRef: React.MutableRefObject<HTMLDivElement | null>;
  /** Stessa mappa delle intestazioni: chiave = dayIndex del calendario. */
  dayStyles?: Record<number, string>;
}

function headerTabClass(active: boolean, size: 'all' | 'day' | 'notes'): string {
  const sizeClass =
    size === 'all'
      ? 'diary-header-tab--all'
      : size === 'notes'
        ? 'diary-header-tab--notes'
        : 'diary-header-tab--day';
  const stateClass = active ? 'diary-header-tab--active' : 'diary-header-tab--inactive';
  return `diary-header-tab ${sizeClass} ${stateClass}`;
}

type DayTabVars = React.CSSProperties & {
  '--diary-day-bg': string;
  '--diary-day-fg': string;
  '--diary-day-deep': string;
};

function DayTabButton({
  index,
  active,
  background,
  foreground,
  deep,
  onSelect,
}: {
  index: number;
  active: boolean;
  background: string;
  foreground: string;
  deep: string;
  onSelect: (index: number) => void;
}) {
  const dayVars: DayTabVars = {
    '--diary-day-bg': background,
    '--diary-day-fg': foreground,
    '--diary-day-deep': deep,
  };

  return (
    <button
      type="button"
      onClick={() => onSelect(index)}
      aria-pressed={active}
      className={headerTabClass(active, 'day')}
      style={dayVars}
    >
      <span className="diary-header-tab__icon-well" aria-hidden>
        <CalendarDays className="diary-header-tab__icon" />
      </span>
      <span className="diary-header-tab__label">DAY {index + 1}</span>
    </button>
  );
}

export const DiaryHeaderTabs: React.FC<DiaryHeaderTabsProps> = ({
  days,
  activeTab,
  setActiveTab,
  tabsContainerRef,
  dayStyles,
}) => {
  return (
    <div className="flex items-center gap-1 mt-1 pt-1 border-t border-slate-800/50 min-w-0">
      <button
        type="button"
        onClick={() => setActiveTab('all')}
        aria-pressed={activeTab === 'all'}
        className={headerTabClass(activeTab === 'all', 'all')}
      >
        <span className="diary-header-tab__icon-well" aria-hidden>
          <LayoutGrid className="diary-header-tab__icon" />
        </span>
        <span className="diary-header-tab__label">ALL</span>
      </button>

      <div className="w-px h-4 bg-slate-700 mx-1 shrink-0" />

      <div className="flex-1 min-w-0 flex items-center">
        <HorizontalScrollStrip
          className="flex-1 min-w-0 w-full"
          scrollClassName="flex-nowrap"
          scrollRef={tabsContainerRef}
          ariaLabel="Giorni del viaggio"
          arrowClassName="diary-header-tab-scroll-arrow"
          disableArrowsAtBounds
        >
          {days.map((day, index) => {
            const dayColor = resolveDayColor(dayStyles?.[index]);
            const dayTone = dayTitleTone(dayColor);
            return (
              <DayTabButton
                key={day.getTime()}
                index={index}
                active={isDayTab(activeTab) && activeTab === index}
                background={dayTone.background}
                foreground={dayTone.foreground}
                deep={dayColor.hexDeep}
                onSelect={setActiveTab}
              />
            );
          })}
        </HorizontalScrollStrip>
      </div>

      <button
        type="button"
        onClick={() => setActiveTab('notes')}
        aria-pressed={activeTab === 'notes'}
        className={`${headerTabClass(activeTab === 'notes', 'notes')} ml-1`}
      >
        <span className="diary-header-tab__icon-well" aria-hidden>
          <StickyNote className="diary-header-tab__icon" />
        </span>
        <span className="diary-header-tab__label">NOTE</span>
      </button>
    </div>
  );
};
