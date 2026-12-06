import React from 'react';
import { BOARD_THEMES, type BoardThemeId } from './boardThemes';

interface BoardThemePickerProps {
  value: BoardThemeId;
  onChange: (theme: BoardThemeId) => void;
}

const THEME_ORDER: BoardThemeId[] = ['walnut', 'sage', 'slate'];

export const BoardThemePicker: React.FC<BoardThemePickerProps> = ({ value, onChange }) => {
  return (
    <div
      className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-stone-50 p-1"
      role="group"
      aria-label="Board theme"
    >
      {THEME_ORDER.map((id) => {
        const t = BOARD_THEMES[id];
        const active = value === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            title={`${t.label} board theme`}
            aria-label={`${t.label} board theme`}
            aria-pressed={active}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
              active
                ? 'bg-white text-stone-900 shadow-xs ring-1 ring-stone-200'
                : 'text-stone-500 hover:text-stone-800'
            }`}
          >
            <span className="flex h-3 w-3 overflow-hidden rounded-xs ring-1 ring-black/20">
              <span className="h-full w-1/2" style={{ backgroundColor: t.lightSquare }} />
              <span className="h-full w-1/2" style={{ backgroundColor: t.darkSquare }} />
            </span>
            <span className="hidden sm:inline">{t.label}</span>
          </button>
        );
      })}
    </div>
  );
};
