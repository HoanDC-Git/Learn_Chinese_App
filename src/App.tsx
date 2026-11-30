import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Layout } from "./components/layout/Layout";
import { useAppStore } from "./stores";
import type { SyncStatus, TabId } from "./types";
import { ReviewPage } from "./features/review/ReviewPage";
import { ManagePage } from "./features/manage/ManagePage";
import { DashboardPage } from "./features/dashboard/DashboardPage";
import { GrammarPage } from "./features/grammar/GrammarPage";
import { DictionaryPage } from "./features/dictionary/DictionaryPage";
import { TrashPage } from "./features/trash/TrashPage";
import { DecompositionPage } from "./features/decomposition/DecompositionPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

// StrictMode chạy effect 2 lần ở dev; chỉ auto-pull một lần mỗi phiên app.
let autoPullStarted = false;

function AppContent() {
  const { activeTab } = useAppStore();
  const appQueryClient = useQueryClient();

  // Mở app: kéo kết quả điện thoại về trước khi người dùng bắt đầu ôn.
  useEffect(() => {
    if (autoPullStarted) return;
    autoPullStarted = true;

    invoke<SyncStatus>("sync_pull")
      .then((status) => {
        if (status.applied_results > 0) {
          appQueryClient.invalidateQueries({ queryKey: ["flashcards"] });
          appQueryClient.invalidateQueries({ queryKey: ["srs"] });
          console.info(`Auto sync: applied ${status.applied_results} phone results`);
        }
        // Ngày hoàn thành từ thiết bị kia cũng có thể vừa đổi dù không có
        // kết quả ôn nào cần áp vào DB.
        appQueryClient.invalidateQueries({ queryKey: ["srs", "studyDayPlans"] });
      })
      .catch((error) => {
        // Im lặng khi chưa cấu hình/mất mạng — panel Đồng bộ sẽ báo lỗi cụ thể.
        console.warn("Auto sync pull failed:", error);
      });
  }, [appQueryClient]);

  // Mount each page lazily on first visit, then keep it mounted (hidden).
  // This preserves scroll/search state and avoids reload flashes on tab switch.
  const [visited, setVisited] = useState<TabId[]>(["review"]);
  useEffect(() => {
    setVisited((prev) => (prev.includes(activeTab) ? prev : [...prev, activeTab]));
  }, [activeTab]);

  const wrapClass = (tab: TabId) =>
    activeTab === tab
      ? "flex-1 flex flex-col min-h-0 overflow-hidden page-enter"
      : "hidden";

  return (
    <Layout>
      {/* Review stays mounted (hidden) so an in-progress SRS session is never lost on tab switch */}
      <div className={wrapClass("review")}>
        <ReviewPage />
      </div>
      {visited.includes("dashboard") && (
        <div className={wrapClass("dashboard")}>
          <DashboardPage />
        </div>
      )}
      {visited.includes("dictionary") && (
        <div className={wrapClass("dictionary")}>
          <DictionaryPage />
        </div>
      )}
      {visited.includes("decomposition") && (
        <div className={wrapClass("decomposition")}>
          <DecompositionPage />
        </div>
      )}
      {visited.includes("grammar") && (
        <div className={wrapClass("grammar")}>
          <GrammarPage />
        </div>
      )}
      {visited.includes("manage") && (
        <div className={wrapClass("manage")}>
          <ManagePage />
        </div>
      )}
      {visited.includes("trash") && (
        <div className={wrapClass("trash")}>
          <TrashPage />
        </div>
      )}
    </Layout>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppContent />
    </QueryClientProvider>
  );
}
