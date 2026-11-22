# Kế hoạch xây dựng lại chức năng Đồng bộ (Sync) giữa App Laptop ↔ Web Điện thoại

> ✅ **Đã triển khai (2026-11-10).** Phần kế hoạch bên dưới được giữ lại làm
> tài liệu thiết kế; code thực tế nằm ở `src-tauri/src/domain/sync/`,
> `src-tauri/src/infra/commands/sync.rs` và `src/features/sync/SyncPanel.tsx`.
>
> 🔄 **Cập nhật 2026-11-22:** `sync.json` có thêm `completed_days` (các ngày
> local `YYYY-MM-DD` đã học xong, giữ 60 ngày) và `session_lock` (khóa mềm 2
> giờ: `client_id`, `device`, `acquired_at`, `expires_at`). Laptop và web đều
> phải lấy khóa trước khi mở phiên ôn và trả khóa khi xong, nên hai thiết bị
> không học cùng lúc. Ghi khóa/ngày hoàn thành không tăng `version`; push dữ
> liệu vẫn tăng và giữ nguyên hai trường này từ cloud. Snapshot gửi lên gồm
> hôm nay, ngày mai và ngày kia theo giờ local (mốc cắt là 00:00 ngày thứ ba).

## Tổng quan tình trạng hiện tại

### Đã có (✅)
- **Learn_Chinese_Web** (phiên bản cũ trên repo): Đã có đầy đủ sync từ phía Web
  - `github.ts` — Client GitHub Contents API (đọc/ghi `sync.json` trên private repo `LearnChineseSync`)
  - `sync.ts` — Logic SRS (port 1-1 từ Rust), cấu trúc `SyncFile`, merge kết quả
  - `storage.ts` — localStorage: config (owner/repo/token), snapshot cache, pending results
  - `App.tsx` + `Session.tsx` — UI hoàn chỉnh: pull → ôn → push kết quả lên cloud

### Chưa có (❌) — Cần xây dựng
- **Learn_Chinese_App** (Tauri desktop): Chưa có module sync nào
  - Chưa có `domain/sync` module (Rust) — chưa thể push flashcards lên GitHub
  - Chưa có `domain/sync` module (Rust) — chưa thể pull kết quả phone về DB
  - Chưa có config lưu GitHub token/repo trong `config.json`
  - Chưa có Tauri command nào cho sync
  - Chưa có UI sync trên frontend (Dashboard hoặc nút riêng)
  - `tauri.conf.json` CSP chưa mở `api.github.com`

## Luồng đồng bộ cần xây (theo README web đã mô tả)

```mermaid
sequenceDiagram
    participant DB as SQLite (app_database.db)
    participant App as Laptop App (Tauri)
    participant GH as GitHub (LearnChineseSync/sync.json)
    participant Web as Web Phone

    Note over App: Bước 1 — Laptop Push
    App->>DB: Lấy flashcards chưa xóa, chưa có lịch hoặc đến hạn trong 3 ngày tới
    App->>GH: Ghi sync.json (version mới, updated_by=laptop)

    Note over Web: Bước 2 — Phone Ôn
    Web->>GH: Đọc sync.json (pull)
    Web->>Web: Ôn bài (nhớ/quên)
    Web->>GH: Ghi sync.json (merge results, updated_by=phone)

    Note over App: Bước 3 — Laptop Pull
    App->>GH: Đọc sync.json
    App->>App: Kiểm tra updated_by=phone → có kết quả mới
    App->>DB: Cập nhật level/next_review theo kết quả phone
    App->>GH: Ghi sync.json (updated_by=laptop, xóa remembered flags)
```

## Cấu trúc file `sync.json` (quy ước đã có từ Web)

```json
{
  "version": 1731168000,      // UTC epoch, tăng đơn điệu
  "updated_by": "laptop",     // "laptop" | "phone"
  "updated_at": "2026-11-09T16:00:00Z",
  "cards": [
    {
      "id": 1,
      "hanzi": "你",
      "pinyin": "nǐ",
      "meaning": "bạn, anh, chị",
      "level": 3,
      "next_review": "2026-11-12T00:00:00Z",
      "remembered": true       // phone set khi ôn, laptop đọc rồi xóa
    }
  ]
}
```

---

## Kế hoạch chi tiết — 5 Phase

### Phase 1: Mở rộng Config (Rust + Frontend)

> [!NOTE]
> Thêm trường GitHub config vào `AppConfig` để lưu token/repo.

**1.1. Rust — `domain/config.rs`**
Thêm trường mới vào `AppConfig`:
```rust
pub struct AppConfig {
    pub theme: String,
    pub grammar_show_pinyin: bool,
    pub grammar_show_english: bool,
    // MỚI: Sync config
    pub sync_owner: Option<String>,     // default "HoanDC-Git"
    pub sync_repo: Option<String>,      // default "LearnChineseSync"
    pub sync_path: Option<String>,      // default "sync.json"
    pub sync_token: Option<String>,     // GitHub PAT (fine-grained, quyền Contents)
}
```

**1.2. Tauri command** — `infra/commands/config.rs`
- Sửa `get_app_config` / `save_app_config` để bao gồm trường sync
- Thêm command `save_sync_config` riêng (chỉ update phần sync, không ghi đè theme)

**1.3. Frontend — Settings UI**
- Thêm section "Đồng bộ điện thoại" vào sidebar hoặc Settings page
- Form: Owner, Repo, Path, Token (type=password)
- Nút "Lưu cấu hình" + "Xóa token"

---

### Phase 2: Module Sync Rust (domain + infra)

> [!IMPORTANT]
> Đây là module core — tương tác GitHub API từ Rust backend.

**2.1. `domain/sync/mod.rs`** — Logic sync thuần:
```rust
// Cấu trúc dữ liệu
pub struct SyncFile { version: u64, updated_by: String, updated_at: String, cards: Vec<SyncCard> }
pub struct SyncCard { id: i64, hanzi: String, pinyin: Option<String>, meaning: Option<String>,
                      level: i32, next_review: Option<String>, remembered: Option<bool> }

// Hàm core
pub fn build_sync_file(cards: Vec<Flashcard>, old_version: u64) -> SyncFile  // Laptop → push
pub fn apply_phone_results(db_cards: &mut Vec<Flashcard>, sync: &SyncFile)   // Phone → pull
pub fn next_version(now_sec: u64, remote_version: u64) -> u64
```

**2.2. `domain/sync/github.rs`** — GitHub API client (Rust, dùng `reqwest`):
```rust
pub struct GhConfig { owner: String, repo: String, path: String, token: String }
pub struct RemoteFile { sha: String, text: String }

pub async fn get_file(cfg: &GhConfig) -> Result<Option<RemoteFile>>
pub async fn put_file(cfg: &GhConfig, text: &str, sha: Option<&str>, message: &str) -> Result<String>
```

**2.3. Thêm dependency** — `Cargo.toml`:
```toml
reqwest = { version = "0.12", features = ["json", "rustls-tls"] }
```

**2.4. `infra/commands/sync.rs`** — Tauri commands:
```rust
#[tauri::command]
pub async fn sync_push(state: State<'_, AppState>) -> Result<SyncStatus, String>
// 1. Đọc flashcards chưa xóa, chưa có lịch hoặc đến hạn trong 3 ngày tới
// 2. Đọc sync.json hiện tại từ GitHub (nếu có)
// 3. Nếu updated_by == "phone" → apply_phone_results trước → update DB
// 4. Build SyncFile mới (updated_by=laptop) → PUT lên GitHub
// 5. Trả về SyncStatus { version, card_count, had_phone_results }

#[tauri::command]
pub async fn sync_pull(state: State<'_, AppState>) -> Result<SyncStatus, String>
// 1. Đọc sync.json từ GitHub
// 2. Nếu updated_by == "phone" → apply kết quả vào DB
// 3. Refresh cache
// 4. Trả status

#[tauri::command]
pub async fn sync_check(state: State<'_, AppState>) -> Result<SyncInfo, String>
// Chỉ đọc version + updated_by từ cloud, không ghi gì

#[tauri::command]
pub async fn sync_full(state: State<'_, AppState>) -> Result<SyncStatus, String>
// Pull (lấy kết quả phone nếu có) → rồi Push (đẩy bản mới nhất)
```

---

### Phase 3: CSP + Tauri Permissions

> [!WARNING]
> Không mở CSP thì Tauri sẽ chặn request tới `api.github.com`.

**3.1. `tauri.conf.json`** — Thêm vào CSP:
```
connect-src 'self' ipc: http://ipc.localhost ... https://api.github.com;
```

> Nhưng vì gọi GitHub API từ Rust (reqwest) chứ không từ frontend JS, nên thực tế **không cần sửa CSP**. Chỉ cần đảm bảo Tauri không chặn outbound HTTP từ Rust side — mặc định Tauri không chặn.

**3.2. Register commands** — `main.rs`:
```rust
// Thêm vào invoke_handler
sync::sync_push,
sync::sync_pull,
sync::sync_check,
sync::sync_full,
```

---

### Phase 4: Frontend UI — Nút Sync

**4.1. Thêm nút sync vào Sidebar hoặc Dashboard:**
- Icon đồng bộ ☁ trên Sidebar (hoặc trong DashboardPage)
- Trạng thái: Idle / Đang đồng bộ / Lỗi / Thành công
- Badge nhỏ khi có kết quả phone chưa pull

**4.2. Luồng UI:**
```
[Nút Đồng bộ] → invoke("sync_full")
  → Hiển thị spinner
  → Kết quả: "Đã đồng bộ: 245 thẻ, phone ôn 12 thẻ"
  → Refresh DashboardPage statistics
```

**4.3. Tùy chọn nâng cao (nice-to-have):**
- Auto-sync khi mở app (pull) + khi đóng app (push)
- Hiện cảnh báo khi cloud có bản phone mới hơn
- Nút "Đồng bộ ngay" nhỏ bên cạnh thống kê "Đến hạn hôm nay"

**4.4. Frontend stores:**
- Thêm `syncStore` (hoặc mở rộng `appStore`) lưu trạng thái sync:
  ```ts
  interface SyncState {
    status: 'idle' | 'syncing' | 'success' | 'error';
    lastSync: string | null;
    cloudVersion: number | null;
    cloudUpdatedBy: string | null;
    error: string | null;
  }
  ```

**4.5. Tauri invoke wrappers:**
```ts
// src/hooks/useSync.ts
export function useSync() {
  const syncFull = async () => await invoke<SyncStatus>('sync_full');
  const syncCheck = async () => await invoke<SyncInfo>('sync_check');
  // ...
}
```

---

### Phase 5: Auto-sync lifecycle hooks

**5.1. Sync khi mở app** — `main.rs` setup:
- Sau khi init DB + cache → gọi `sync_pull` tự động (silent)
- Nếu có kết quả phone → apply vào DB → log thông báo

**5.2. Sync khi đóng app** — Tauri window close event:
- Hook `on_window_event(WindowEvent::CloseRequested)`
- Gọi `sync_push` → đợi xong → rồi mới đóng app
- Timeout 10s: nếu mạng lỗi → đóng luôn + log warning

**5.3. Luồng hằng ngày hoàn chỉnh (giống README web):**
1. Mở app laptop → auto-pull (kéo kết quả phone về)
2. Thêm/sửa flashcards trên laptop
3. Đóng app → auto-push (đẩy snapshot mới lên cloud)
4. Mở web trên điện thoại → pull → ôn bài → push kết quả
5. Lần sau mở laptop → auto-pull lại…

---

## Tóm tắt file cần tạo/sửa

### Tạo mới:
| File | Mô tả |
|------|-------|
| `src-tauri/src/domain/sync/mod.rs` | Logic sync core: build SyncFile, apply phone results |
| `src-tauri/src/domain/sync/github.rs` | GitHub API client (reqwest) |
| `src-tauri/src/infra/commands/sync.rs` | 4 Tauri commands: push/pull/check/full |
| `src/hooks/useSync.ts` | Frontend hook gọi sync commands |
| `src/features/sync/SyncPanel.tsx` | UI panel/dialog đồng bộ |

### Sửa:
| File | Thay đổi |
|------|----------|
| `src-tauri/Cargo.toml` | Thêm `reqwest` dependency |
| `src-tauri/src/domain/mod.rs` | Thêm `pub mod sync;` |
| `src-tauri/src/domain/config.rs` | Thêm sync fields vào `AppConfig` |
| `src-tauri/src/infra/commands/mod.rs` | Thêm `pub mod sync;` |
| `src-tauri/src/main.rs` | Register sync commands + auto-sync hooks |
| `src/components/layout/Sidebar.tsx` | Thêm nút/icon sync |
| `src/stores/app.ts` | Thêm sync state |

---

## Ưu tiên triển khai

| Bước | Nội dung | Độ phức tạp |
|------|----------|-------------|
| **1** | Config + GitHub client (Rust) | ⬜⬜ Trung bình |
| **2** | Sync logic + Tauri commands | ⬜⬜⬜ Cao |
| **3** | Frontend UI (nút sync + settings) | ⬜⬜ Trung bình |
| **4** | Auto-sync lifecycle | ⬜ Thấp |
| **5** | Test end-to-end | ⬜⬜ Trung bình |

> [!TIP]
> Nên bắt đầu từ Phase 1 + 2 (backend) trước, test bằng Tauri dev console, rồi mới làm Phase 4 (UI). Phase 5 (auto-sync) làm cuối cùng khi flow thủ công đã ổn.
