import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Exam } from '@note/shared';
import { listExams } from '../lib/api';
import {
  WEEKDAY_LABELS,
  addDaysKey,
  addMonths,
  dateKey,
  dayEndIso,
  dayStartIso,
  formatDate,
  formatMonthTitle,
  formatTime,
  isOverdue,
  monthGrid,
  todayKey,
  todayParts,
  weekGrid,
} from '../lib/date';
import { ExamDialog } from '../components/ExamDialog';

type ViewMode = 'month' | 'week';

interface DialogState {
  mode: 'create' | 'edit';
  exam: Exam | null;
  dateKey?: string;
}

export default function CalendarPage() {
  const queryClient = useQueryClient();
  const today = todayParts();
  const todayK = todayKey();

  const [view, setView] = useState<ViewMode>('month');
  const [cursor, setCursor] = useState({ y: today.y, m: today.m });
  const [weekAnchor, setWeekAnchor] = useState<string>(todayK);
  const [dialog, setDialog] = useState<DialogState | null>(null);

  const cells = useMemo(
    () => (view === 'month' ? monthGrid(cursor.y, cursor.m) : weekGrid(weekAnchor)),
    [view, cursor.y, cursor.m, weekAnchor],
  );

  const firstCell = cells[0];
  const lastCell = cells[cells.length - 1];
  const from = firstCell ? dayStartIso(firstCell.key) : undefined;
  const to = lastCell ? dayEndIso(lastCell.key) : undefined;

  const examsQuery = useQuery({
    queryKey: ['exams', from, to],
    queryFn: () => listExams({ from, to }),
    enabled: Boolean(from && to),
  });

  const exams = examsQuery.data?.items ?? [];

  const byDay = useMemo(() => {
    const map = new Map<string, Exam[]>();
    for (const exam of exams) {
      const key = dateKey(exam.dueAt);
      const list = map.get(key);
      if (list) list.push(exam);
      else map.set(key, [exam]);
    }
    for (const list of map.values()) list.sort((a, b) => a.dueAt.localeCompare(b.dueAt));
    return map;
  }, [exams]);

  const overdueCount = useMemo(() => exams.filter((e) => isOverdue(e.dueAt)).length, [exams]);

  function shift(delta: number): void {
    if (view === 'month') {
      setCursor((prev) => addMonths(prev.y, prev.m, delta));
    } else {
      setWeekAnchor((prev) => addDaysKey(prev, delta * 7));
    }
  }

  function goToday(): void {
    setCursor({ y: today.y, m: today.m });
    setWeekAnchor(todayK);
  }

  function openCreate(key: string): void {
    setDialog({ mode: 'create', exam: null, dateKey: key });
  }

  function openEdit(exam: Exam): void {
    setDialog({ mode: 'edit', exam });
  }

  function refresh(): void {
    void queryClient.invalidateQueries({ queryKey: ['exams'] });
  }

  const rangeTitle =
    view === 'month'
      ? formatMonthTitle(cursor.y, cursor.m)
      : firstCell && lastCell
        ? `${formatDate(`${firstCell.key}T00:00:00+08:00`)} – ${formatDate(`${lastCell.key}T00:00:00+08:00`)}`
        : '';

  return (
    <div className="calendar-page">
      <div className="cal-toolbar">
        <div className="cal-nav">
          <button type="button" className="icon-btn" onClick={() => shift(-1)} aria-label="上一段">
            ‹
          </button>
          <button type="button" className="btn btn-small" onClick={goToday}>
            今天
          </button>
          <button type="button" className="icon-btn" onClick={() => shift(1)} aria-label="下一段">
            ›
          </button>
        </div>

        <h1 className="cal-title">{rangeTitle}</h1>

        <div className="cal-actions">
          <div className="segmented" role="group" aria-label="檢視模式">
            <button
              type="button"
              className={view === 'month' ? 'is-active' : ''}
              onClick={() => setView('month')}
              aria-pressed={view === 'month'}
            >
              月
            </button>
            <button
              type="button"
              className={view === 'week' ? 'is-active' : ''}
              onClick={() => setView('week')}
              aria-pressed={view === 'week'}
            >
              週
            </button>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => openCreate(todayK)}>
            ＋ 新增
          </button>
        </div>
      </div>

      {overdueCount > 0 ? (
        <div className="cal-summary">
          本區間有 <strong>{overdueCount}</strong> 筆已逾期
        </div>
      ) : null}

      {examsQuery.isLoading ? <div className="cal-state">載入中…</div> : null}
      {examsQuery.isError ? <div className="cal-state">無法載入日曆資料，請確認後端。</div> : null}

      {view === 'month' ? (
        <div className="cal-grid">
          {WEEKDAY_LABELS.map((label) => (
            <div key={label} className="cal-weekday">
              {label}
            </div>
          ))}

          {cells.map((cell) => {
            const dayExams = byDay.get(cell.key) ?? [];
            return (
              <div
                key={cell.key}
                className={`cal-cell${cell.inMonth ? '' : ' is-out'}${cell.key === todayK ? ' is-today' : ''}`}
                onClick={() => openCreate(cell.key)}
                role="button"
                tabIndex={-1}
              >
                <div className="cal-date">
                  <span>{cell.d}</span>
                  {cell.key === todayK ? <span className="today-dot" aria-label="今天" /> : null}
                </div>

                <div className="cal-events">
                  {dayExams.slice(0, 2).map((exam) => (
                    <button
                      key={exam.id}
                      type="button"
                      className={`cal-chip${isOverdue(exam.dueAt) ? ' is-overdue' : ''}${exam.kind === 'assignment' ? ' is-assignment' : ''}`}
                      title={`${formatTime(exam.dueAt)} ${exam.title}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        openEdit(exam);
                      }}
                    >
                      <span className="chip-time">{formatTime(exam.dueAt)}</span>
                      <span className="chip-title">{exam.title}</span>
                    </button>
                  ))}
                  {dayExams.length > 2 ? <span className="cal-more">+{dayExams.length - 2}</span> : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="week-grid">
          {cells.map((cell, index) => {
            const dayExams = byDay.get(cell.key) ?? [];
            return (
              <div key={cell.key} className={`week-col${cell.key === todayK ? ' is-today' : ''}`}>
                <div className="week-col-head">
                  <span className="week-label">{WEEKDAY_LABELS[index]}</span>
                  <strong className="week-date">{cell.d}</strong>
                  <button type="button" className="icon-btn week-add" onClick={() => openCreate(cell.key)} aria-label="在這天新增">
                    ＋
                  </button>
                </div>

                <div className="week-col-body">
                  {dayExams.length === 0 ? <div className="week-empty">—</div> : null}
                  {dayExams.map((exam) => (
                    <button
                      key={exam.id}
                      type="button"
                      className={`week-event${isOverdue(exam.dueAt) ? ' is-overdue' : ''}${exam.kind === 'assignment' ? ' is-assignment' : ''}`}
                      onClick={() => openEdit(exam)}
                    >
                      <span className="week-event-time">{formatTime(exam.dueAt)}</span>
                      <span className="week-event-title">{exam.title}</span>
                      {exam.note ? <span className="week-event-note">{exam.note}</span> : null}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {dialog ? (
        <ExamDialog
          open
          exam={dialog.exam}
          defaultDateKey={dialog.dateKey}
          onClose={() => setDialog(null)}
          onSaved={refresh}
        />
      ) : null}
    </div>
  );
}
