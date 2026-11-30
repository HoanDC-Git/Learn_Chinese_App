import { invoke } from "@tauri-apps/api/core";
import type {
  SaveSyncConfigInput,
  SessionLockStatus,
  SyncConfigView,
  SyncStatus,
} from "../types";

/**
 * Wrapper quanh các Tauri command sync. Toàn bộ token/GitHub request nằm ở
 * Rust backend; frontend chỉ nhận trạng thái và cấu hình đã che token.
 */
export function useSync() {
  const getConfig = () => invoke<SyncConfigView>("sync_get_config");

  const saveConfig = (input: SaveSyncConfigInput) =>
    invoke<SyncConfigView>("sync_save_config", { input });

  const clearToken = () => invoke<SyncConfigView>("sync_clear_token");

  const check = () => invoke<SyncStatus>("sync_check");

  const pull = () => invoke<SyncStatus>("sync_pull");

  const push = () => invoke<SyncStatus>("sync_push");

  const full = () => invoke<SyncStatus>("sync_full");

  // Khóa phiên học dùng chung với web: mỗi lúc chỉ một thiết bị được ôn.
  const acquireSession = () => invoke<SessionLockStatus>("sync_acquire_session");
  const releaseSession = () => invoke<void>("sync_release_session");
  const markDayCompleted = (day?: string | null) =>
    invoke<string>("sync_mark_day_completed", { day: day ?? null });

  return {
    getConfig,
    saveConfig,
    clearToken,
    check,
    pull,
    push,
    full,
    acquireSession,
    releaseSession,
    markDayCompleted,
  };
}
