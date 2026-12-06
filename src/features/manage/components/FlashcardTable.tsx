import React, { useState } from "react";
import { ArrowUp, ArrowDown, ArrowUpDown } from "lucide-react";
import { cn } from "../../../lib/utils";
import { FlashcardRow } from "./FlashcardRow";
import type { Flashcard } from "../../../types";
import { TableVirtuoso } from "react-virtuoso";
import { useRowScrollSnap } from "../useRowScrollSnap";

type SortField = "level" | "date_added";
type SortOrder = "asc" | "desc";

interface FlashcardTableProps {
  cards: Flashcard[];
  scrollResetKey: string;
  audioStatus: Record<number, boolean>;
  playingId: number | null;
  highlightId?: number | null;
  isSearching: boolean;
  sortField: SortField;
  sortOrder: SortOrder;
  onToggleSort: (field: SortField) => void;
  onPlayAudio: (cardId: number, text: string) => Promise<void>;
  onDeleteAudio: (cardId: number, text: string) => Promise<void>;
  onDelete: (cardId: number) => Promise<void>;
  onSave: (
    cardId: number,
    data: { hanzi: string; pinyin?: string; meaning?: string },
  ) => Promise<void>;
}

const VirtuosoTableComponents = {
  Table: (props: any) => <table {...props} className="flashcard-table w-full text-left table-fixed select-none" />,
  TableBody: React.forwardRef<HTMLTableSectionElement, any>((props, ref) => <tbody {...props} ref={ref} />),
  TableRow: (props: any) => <tr {...props} className="flashcard-row" />,
};

export function FlashcardTable({
  cards,
  scrollResetKey,
  audioStatus,
  playingId,
  highlightId,
  isSearching,
  sortField,
  sortOrder,
  onToggleSort,
  onPlayAudio,
  onDeleteAudio,
  onDelete,
  onSave,
}: FlashcardTableProps) {
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const setScrollerRef = React.useCallback(
    (ref: HTMLElement | Window | null) => {
      setScroller(ref instanceof HTMLElement ? ref : null);
    },
    [],
  );
  useRowScrollSnap(scroller, scrollResetKey);

  const getSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3.5 h-3.5 inline ml-1 text-zinc-500 dark:text-zinc-400" />;
    }
    return sortOrder === "asc" ? (
      <ArrowUp className="w-3.5 h-3.5 inline ml-1 text-accent" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 inline ml-1 text-accent" />
    );
  };

  return (
    <div
      className={cn("flex-1 overflow-y-auto scroll-smooth-gpu scrollbar-thin min-h-0 pr-1 transition-opacity duration-200 mt-2", isSearching && "opacity-60 pointer-events-none")}
    >
      <TableVirtuoso
        className="h-full w-full"
        scrollerRef={setScrollerRef}
        data={cards}
        fixedHeaderContent={() => (
          <tr className="relative z-10 bg-white dark:bg-zinc-900">
            <th className="bg-white dark:bg-zinc-900 py-3.5 px-1 font-semibold text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400 w-14 text-center">
            </th>
            <th className="bg-white dark:bg-zinc-900 py-3.5 px-4 font-semibold text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400 w-[30%]">
              Chữ Hán / Pinyin
            </th>
            <th className="bg-white dark:bg-zinc-900 py-3.5 px-4 font-semibold text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400 w-[40%]">
              Nghĩa tiếng Việt
            </th>
            <th
              className="bg-white dark:bg-zinc-900 py-3.5 px-2 font-semibold text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400 cursor-pointer select-none hover:text-accent dark:hover:text-accent-light transition-colors duration-200 w-32 text-center"
              onClick={() => onToggleSort("level")}
            >
              Cấp độ{getSortIcon("level")}
            </th>
            <th
              className="bg-white dark:bg-zinc-900 py-3.5 px-2 font-semibold text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400 cursor-pointer select-none hover:text-accent dark:hover:text-accent-light transition-colors duration-200 w-36 text-center hidden xl:table-cell"
              onClick={() => onToggleSort("date_added")}
            >
              Ngày thêm{getSortIcon("date_added")}
            </th>
            <th className="bg-white dark:bg-zinc-900 py-3.5 px-2 font-semibold text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400 w-36 text-center">
              Thao tác
            </th>
          </tr>
        )}
        components={VirtuosoTableComponents}
        itemContent={(_index, card) => (
          <FlashcardRow
            key={card.id}
            card={card}
            hasAudio={audioStatus[card.id] === true}
            isGenerating={playingId === card.id}
            highlight={card.id === highlightId}
            onPlayAudio={onPlayAudio}
            onDeleteAudio={onDeleteAudio}
            onDelete={onDelete}
            onSave={onSave}
          />
        )}
      />
    </div>
  );
}
