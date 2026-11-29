import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { IconSearch } from "./icons";

export interface CommandItem {
  id: string;
  label: string;
  /** Group heading shown above the item. */
  group: string;
  icon: ReactNode;
  /** Secondary line inside the item. */
  meta?: string;
  /** Right-aligned hint, e.g. the target section. */
  hint?: string;
  /** Extra words that should match the query. */
  keywords?: string;
  run: () => void;
}

/**
 * Global command palette (⌘K / Ctrl+K).
 * Filters the command list, keeps the groups in insertion order and
 * fully drives itself from the keyboard.
 */
export function CommandPalette({
  open,
  onClose,
  items,
}: {
  open: boolean;
  onClose: () => void;
  items: CommandItem[];
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((item) =>
      `${item.label} ${item.meta ?? ""} ${item.hint ?? ""} ${item.group} ${item.keywords ?? ""}`
        .toLowerCase()
        .includes(needle),
    );
  }, [items, query]);

  useEffect(() => {
    setActive((index) => (index >= filtered.length ? 0 : index));
  }, [filtered.length]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-command-index="${active}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!open) return null;

  const groups: { label: string; items: CommandItem[] }[] = [];
  for (const item of filtered) {
    const last = groups[groups.length - 1];
    if (last && last.label === item.group) last.items.push(item);
    else groups.push({ label: item.group, items: [item] });
  }

  const choose = (item: CommandItem) => {
    onClose();
    item.run();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => (filtered.length ? (index + 1) % filtered.length : 0));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (filtered.length ? (index - 1 + filtered.length) % filtered.length : 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = filtered[active];
      if (item) choose(item);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  let cursor = -1;

  return (
    <div className="palette-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="palette__search">
          <IconSearch size={16} />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => { setQuery(event.target.value); setActive(0); }}
            onKeyDown={onKeyDown}
            placeholder="Search events, tasks and pages…"
            spellCheck={false}
            aria-label="Search commands"
            aria-controls="command-results"
            aria-activedescendant={filtered[active] ? `command-${filtered[active].id}` : undefined}
          />
          <kbd>esc</kbd>
        </div>

        <div className="palette__results" id="command-results" ref={listRef} role="listbox" aria-label="Commands">
          {filtered.length === 0 && <p className="palette__empty">No matches for “{query}”.</p>}
          {groups.map((group) => (
            <div className="palette__group" key={group.label}>
              <p className="palette__label">{group.label}</p>
              {group.items.map((item) => {
                cursor += 1;
                const index = cursor;
                return (
                  <button
                    key={item.id}
                    id={`command-${item.id}`}
                    data-command-index={index}
                    role="option"
                    aria-selected={index === active}
                    className={`palette__item ${index === active ? "palette__item--active" : ""}`}
                    onMouseMove={() => setActive(index)}
                    onClick={() => choose(item)}
                    type="button"
                  >
                    <span className="palette__item-icon">{item.icon}</span>
                    <span className="palette__item-text">
                      <span className="palette__item-title">{item.label}</span>
                      {item.meta && <span className="palette__item-meta">{item.meta}</span>}
                    </span>
                    {item.hint && <span className="palette__item-hint">{item.hint}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="palette__footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
          <span><kbd>↵</kbd> open</span>
          <span><kbd>esc</kbd> close</span>
        </div>
      </div>
    </div>
  );
}
