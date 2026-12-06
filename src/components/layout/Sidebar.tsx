import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cn } from "../../lib/utils";
import { RippleButton } from "../ui/Ripple";
import { useAppStore, useUiStore } from "../../stores";
import { BookOpen, Layers, BarChart3, Notebook, Book, Eye, EyeOff, Trash2, Sun, Moon, GitMerge, Cloud } from "lucide-react";
import type { TabId } from "../../types";

const tabs: { id: TabId; label: string; icon: typeof BookOpen }[] = [
  { id: "review", label: "Ôn tập", icon: BookOpen },
  { id: "manage", label: "Quản lý", icon: Layers },
  { id: "dashboard", label: "Thống kê", icon: BarChart3 },
  { id: "grammar", label: "Ngữ pháp", icon: Notebook },
  { id: "dictionary", label: "Từ điển", icon: Book },
  { id: "decomposition", label: "Chiết tự", icon: GitMerge },
  { id: "trash", label: "Thùng rác", icon: Trash2 },
];

function RailButton({
  label,
  isActive,
  onClick,
  staticMarker = false,
  buttonRef,
  children,
}: {
  label: string;
  isActive?: boolean;
  onClick: () => void;
  /** Nút nằm ngoài nhóm tab (ví dụ Đồng bộ) vẫn tự vẽ vạch đánh dấu. */
  staticMarker?: boolean;
  buttonRef?: (element: HTMLButtonElement | null) => void;
  children: React.ReactNode;
}) {
  return (
    <RippleButton
      ref={buttonRef}
      onClick={onClick}
      aria-label={label}
      className={cn(
        "group relative w-11 h-11 rounded-xl flex items-center justify-center transition-colors duration-200 cursor-pointer",
        // hover:z-50 giữ tooltip nổi trên các lớp nội dung (canvas z-10/20/30).
        // Không translate cả nút: vùng bấm dịch chuyển sẽ làm con trỏ ở mép
        // dưới vào/ra liên tục, khiến icon và tooltip nhấp nháy.
        "hover:z-50 focus-visible:z-50",
        isActive
          ? "bg-zinc-800 text-white shadow-[0_4px_16px_rgba(0,0,0,0.25)]"
          : "text-zinc-500 hover:bg-zinc-800/60 hover:text-zinc-200"
      )}
    >
      {isActive && staticMarker && (
        <span className="absolute -left-[13px] top-1/2 -translate-y-1/2 w-1 h-6 rounded-full bg-cyan-400" />
      )}
      <span className="flex items-center justify-center transition-transform duration-200 group-hover:-translate-y-0.5 group-active:scale-95">
        {children}
      </span>
      <span className="pointer-events-none absolute left-full ml-3 top-1/2 -translate-y-1/2 whitespace-nowrap text-sm font-medium px-2.5 py-1.5 rounded-lg bg-zinc-800 text-zinc-100 border border-zinc-700/60 shadow-lg opacity-0 translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150 z-50">
        {label}
      </span>
    </RippleButton>
  );
}

export function Sidebar() {
  const { activeTab, setActiveTab, syncOpen, setSyncOpen } = useAppStore();
  const { hoverEnabled, toggleHover, theme, setTheme } = useUiStore();

  const navRef = useRef<HTMLElement | null>(null);
  const tabButtons = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>(
    {},
  );
  const [markerTop, setMarkerTop] = useState<number | null>(null);

  // Đo lại nút đang chọn để vạch xanh trượt tới đúng tâm icon thay vì
  // biến mất rồi hiện ở nút mới.
  const updateMarker = useCallback(() => {
    const nav = navRef.current;
    const button = tabButtons.current[activeTab];
    if (!nav || !button) return;

    const navBox = nav.getBoundingClientRect();
    const buttonBox = button.getBoundingClientRect();
    setMarkerTop(buttonBox.top - navBox.top + buttonBox.height / 2);
  }, [activeTab]);

  useLayoutEffect(() => {
    updateMarker();
  }, [updateMarker]);

  useEffect(() => {
    window.addEventListener("resize", updateMarker);
    return () => window.removeEventListener("resize", updateMarker);
  }, [updateMarker]);

  return (
    <aside className="w-[76px] flex flex-col items-center border-r bg-zinc-900 border-zinc-800 py-4 gap-1 shrink-0">
      <div
        lang="zh-CN"
        className="w-11 h-11 rounded-xl bg-accent text-white flex items-center justify-center text-xl font-bold select-none shrink-0 font-hanzi"
        title="Learn Chinese — 学中文"
      >
        中
      </div>

      <nav
        ref={navRef}
        className="relative flex-1 flex flex-col items-center gap-1 mt-4"
      >
        <span
          aria-hidden="true"
          className="sidebar-marker pointer-events-none absolute -left-[13px] h-6 w-1 -translate-y-1/2 rounded-full bg-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.45)] transition-[top] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
          style={{
            top: markerTop ?? 0,
            opacity: markerTop === null ? 0 : 1,
          }}
        />
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <RailButton
              key={tab.id}
              label={tab.label}
              isActive={isActive}
              buttonRef={(element) => {
                tabButtons.current[tab.id] = element;
              }}
              onClick={() => setActiveTab(tab.id)}
            >
              <Icon className={cn("w-5 h-5 transition-colors", isActive ? "text-accent-light" : "")} />
            </RailButton>
          );
        })}
      </nav>

      <div className="flex flex-col items-center gap-1 pt-3 border-t border-zinc-800 w-full">
        <RailButton
          label="Đồng bộ điện thoại"
          isActive={syncOpen}
          staticMarker
          onClick={() => setSyncOpen(true)}
        >
          <Cloud className={cn("w-5 h-5", syncOpen ? "text-accent-light" : "")} />
        </RailButton>

        <RailButton
          label={theme === "dark" ? "Chế độ tối" : "Chế độ sáng"}
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
        >
          {theme === "dark" ? (
            <Sun className="w-5 h-5 text-amber-400" />
          ) : (
            <Moon className="w-5 h-5 text-zinc-500" />
          )}
        </RailButton>

        <RailButton
          label="Tra từ khi di chuột"
          isActive={hoverEnabled}
          onClick={toggleHover}
        >
          <span className="relative">
            {hoverEnabled ? (
              <Eye className="w-5 h-5 text-emerald-400" />
            ) : (
              <EyeOff className="w-5 h-5 text-zinc-500" />
            )}
            <span
              className={cn(
                "absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full border border-zinc-900",
                hoverEnabled ? "bg-emerald-400" : "bg-zinc-600"
              )}
            />
          </span>
        </RailButton>
      </div>
    </aside>
  );
}
