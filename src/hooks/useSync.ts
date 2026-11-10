import { invoke } from "@tauri-apps/api/core";
import type { SaveSyncConfigInput, SyncConfigView, SyncStatus } from "../types";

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

  return { getConfig, saveConfig, clearToken, check, pull, push, full };
}
