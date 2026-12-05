import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Cloud,
  CloudOff,
  Eye,
  EyeOff,
  FolderGit2,
  KeyRound,
  Loader2,
  RefreshCw,
  Settings2,
  Smartphone,
  UploadCloud,
  X,
} from "lucide-react";
import { useSync } from "../../hooks";
import { useAppStore } from "../../stores";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { cn } from "../../lib/utils";
import type { SyncConfigView, SyncStatus } from "../../types";

type BusyAction = "load" | "save" | "check" | "pull" | "push" | "full" | "clear" | null;
type Message = { kind: "ok" | "err"; text: string } | null;

const EMPTY_FORM = {
  owner: "",
  repo: "",
  path: "sync.json",
  token: "",
};

function errorText(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return "Có lỗi xảy ra, hãy thử lại.";
}

function fmtVersion(version: number | null): string {
  if (!version) return "—";
  return new Date(version * 1000).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtUpdatedAt(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function actionMessage(status: SyncStatus, action: "check" | "pull" | "push" | "full"): string {
  if (!status.configured) {
    return "Chưa cấu hình owner/repo/token. Mở phần Cấu hình GitHub bên dưới.";
  }

  const applied =
    status.applied_results > 0
      ? ` Đã nhận ${status.applied_results} kết quả ôn từ điện thoại.`
      : "";

  if (action === "check") {
    if (!status.exists) {
      return "Cloud chưa có file sync. Bấm Đồng bộ ngay để tạo bản đầu tiên.";
    }
    return `Cloud có ${status.card_count} thẻ (bản ${fmtVersion(status.version)}).`;
  }

  if (action === "pull") {
    if (!status.exists) {
      return "Cloud chưa có file sync. Hãy đẩy bản từ laptop lên trước.";
    }
    return status.applied_results > 0
      ? `Đã kéo ${status.applied_results} kết quả ôn từ điện thoại về máy. Bấm Đồng bộ ngay để đẩy bản mới lên cloud.`
      : "Cloud không có kết quả mới từ điện thoại.";
  }

  if (action === "push") {
    return `Đã đẩy ${status.card_count} thẻ lên cloud (bản ${fmtVersion(status.version)}).${applied}`;
  }

  return `Đã đồng bộ ${status.card_count} thẻ lên cloud (bản ${fmtVersion(status.version)}).${applied}`;
}

export function SyncPanel() {
  const { syncOpen, setSyncOpen } = useAppStore();
  const sync = useSync();
  const queryClient = useQueryClient();

  const [config, setConfig] = useState<SyncConfigView | null>(null);
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [message, setMessage] = useState<Message>(null);
  const [showToken, setShowToken] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);

  const refreshQueries = () => {
    queryClient.invalidateQueries({ queryKey: ["flashcards"] });
    queryClient.invalidateQueries({ queryKey: ["srs"] });
  };

  useEffect(() => {
    if (!syncOpen) return;
    let cancelled = false;

    setBusy("load");
    setMessage(null);
    setShowToken(false);

    (async () => {
      try {
        const loaded = await sync.getConfig();
        if (cancelled) return;

        setConfig(loaded);
        setForm({
          owner: loaded.owner,
          repo: loaded.repo,
          path: loaded.path,
          token: "",
        });
        setConfigOpen(!loaded.configured);

        if (loaded.configured) {
          const cloud = await sync.check();
          if (!cancelled) setStatus(cloud);
        } else {
          setStatus(null);
        }
      } catch (error) {
        if (!cancelled) {
          setMessage({ kind: "err", text: errorText(error) });
        }
      } finally {
        if (!cancelled) setBusy(null);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncOpen]);

  useEffect(() => {
    if (!syncOpen) return;
    const closable = !busy || busy === "load" || busy === "check";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && closable) setSyncOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [syncOpen, busy, setSyncOpen]);

  if (!syncOpen) return null;

  const closable = !busy || busy === "load" || busy === "check";

  const close = () => {
    if (closable) setSyncOpen(false);
  };

  const runAction = async (action: "check" | "pull" | "push" | "full") => {
    if (busy) return;
    if (!config?.configured) {
      setConfigOpen(true);
      setMessage({
        kind: "err",
        text: "Chưa cấu hình owner/repo/token. Điền phần Cấu hình GitHub rồi lưu.",
      });
      return;
    }

    setBusy(action);
    setMessage(null);
    try {
      const nextStatus =
        action === "check"
          ? await sync.check()
          : action === "pull"
            ? await sync.pull()
            : action === "push"
              ? await sync.push()
              : await sync.full();

      setStatus(nextStatus);
      setMessage({ kind: "ok", text: actionMessage(nextStatus, action) });
      if (action !== "check") {
        refreshQueries();
        if (nextStatus.applied_results > 0) setConfigOpen(false);
      }
    } catch (error) {
      setMessage({ kind: "err", text: errorText(error) });
      if (action === "pull" || action === "push" || action === "full") {
        // Full sync có thể đã ghi kết quả phone vào DB trước khi lỗi mạng.
        refreshQueries();
      }
    } finally {
      setBusy(null);
    }
  };

  const saveConfig = async () => {
    if (busy) return;
    setBusy("save");
    setMessage(null);
    try {
      const saved = await sync.saveConfig({
        owner: form.owner,
        repo: form.repo,
        path: form.path,
        token: form.token.trim() || undefined,
      });
      setConfig(saved);
      setForm({
        owner: saved.owner,
        repo: saved.repo,
        path: saved.path,
        token: "",
      });

      if (saved.configured) {
        setConfigOpen(false);
        try {
          const cloud = await sync.check();
          setStatus(cloud);
          setMessage({
            kind: "ok",
            text: `Đã lưu cấu hình. ${actionMessage(cloud, "check")}`,
          });
        } catch (checkError) {
          setStatus(null);
          setMessage({
            kind: "err",
            text: `Đã lưu cấu hình nhưng chưa kiểm tra được cloud: ${errorText(checkError)}`,
          });
        }
      } else {
        setConfigOpen(true);
        setStatus(null);
        setMessage({
          kind: "err",
          text: "Đã lưu owner/repo/path nhưng chưa có token. Nhập token GitHub để bật đồng bộ.",
        });
      }
    } catch (error) {
      setMessage({ kind: "err", text: errorText(error) });
    } finally {
      setBusy(null);
    }
  };

  const clearToken = async () => {
    if (busy) return;
    if (!window.confirm("Xóa token GitHub khỏi máy này? Bạn sẽ cần nhập lại token mới để đồng bộ.")) {
      return;
    }

    setBusy("clear");
    setMessage(null);
    try {
      const cleared = await sync.clearToken();
      setConfig(cleared);
      setStatus(null);
      setConfigOpen(true);
      setMessage({ kind: "ok", text: "Đã xóa token khỏi máy." });
    } catch (error) {
      setMessage({ kind: "err", text: errorText(error) });
    } finally {
      setBusy(null);
    }
  };

  const checkBusy = busy === "check";
  const actionBusy = busy === "pull" || busy === "push" || busy === "full";

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
      <button
        type="button"
        aria-label="Đóng bảng đồng bộ"
        className="absolute inset-0 bg-zinc-950/45 backdrop-blur-sm cursor-default"
        onClick={close}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sync-panel-title"
        className="relative w-full max-w-xl max-h-[calc(100vh-2rem)] overflow-y-auto scrollbar-thin rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-[0_24px_80px_rgba(15,23,42,0.22)] p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="sync-panel-title"
                className="text-xl font-bold text-zinc-900 dark:text-zinc-100"
              >
                Đồng bộ điện thoại
              </h2>
              <p className="text-sm text-zinc-500 dark:text-zinc-400">
                Qua file <span className="font-mono">sync.json</span> trên GitHub private
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={close}
            disabled={!closable}
            aria-label="Đóng"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/40 p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-base font-semibold text-zinc-800 dark:text-zinc-200">
              {status?.exists ? (
                <Cloud className="w-[18px] h-[18px] text-indigo-500" />
              ) : (
                <CloudOff className="w-[18px] h-[18px] text-zinc-400" />
              )}
              Trạng thái cloud
            </div>
            <button
              type="button"
              onClick={() => runAction("check")}
              disabled={!!busy || !config?.configured}
              title="Kiểm tra lại cloud"
              aria-label="Kiểm tra lại cloud"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors disabled:opacity-40"
            >
              <RefreshCw className={cn("w-[18px] h-[18px]", checkBusy && "animate-spin")} />
            </button>
          </div>

          {busy === "load" ? (
            <p className="mt-3 text-sm text-zinc-500 dark:text-zinc-400 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Đang kiểm tra cloud…
            </p>
          ) : !config?.configured ? (
            <p className="mt-3 text-sm text-zinc-500 dark:text-zinc-400">
              Chưa cấu hình. Nhập owner, repo và token GitHub ở phần bên dưới để bắt đầu.
            </p>
          ) : !status ? (
            <p className="mt-3 text-sm text-zinc-500 dark:text-zinc-400">
              Chưa kiểm tra được cloud. Bấm nút làm mới để thử lại.
            </p>
          ) : !status.exists ? (
            <p className="mt-3 text-sm text-zinc-500 dark:text-zinc-400">
              Cloud chưa có file sync. Lần đồng bộ đầu tiên sẽ tạo file mới.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
                  {status.card_count}
                  <span className="ml-1.5 text-sm font-medium uppercase tracking-wider text-zinc-400">
                    thẻ
                  </span>
                </span>
                <span className="text-sm text-zinc-500 dark:text-zinc-400">
                  bản {fmtVersion(status.version)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-zinc-500 dark:text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  {status.updated_by === "phone" ? (
                    <Smartphone className="w-3.5 h-3.5 text-amber-500" />
                  ) : (
                    <FolderGit2 className="w-3.5 h-3.5 text-emerald-500" />
                  )}
                  Cập nhật bởi {status.updated_by === "phone" ? "điện thoại" : "laptop"}
                </span>
                <span className="text-zinc-300 dark:text-zinc-700">•</span>
                <span>{fmtUpdatedAt(status.updated_at)}</span>
              </div>
              {status.updated_by === "phone" && (
                <div className="mt-2 flex items-start gap-2 rounded-xl border border-amber-200/70 dark:border-amber-900/50 bg-amber-50/80 dark:bg-amber-950/30 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
                  <Smartphone className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>Cloud đang chứa kết quả ôn từ điện thoại. Bấm “Đồng bộ ngay” để áp dụng và đẩy bản mới lên.</span>
                </div>
              )}
            </div>
          )}
        </div>

        {message && (
          <div
            className={cn(
              "mt-4 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-sm",
              message.kind === "ok"
                ? "border-emerald-200/70 dark:border-emerald-900/50 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300"
                : "border-rose-200/70 dark:border-rose-900/50 bg-rose-50/80 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300"
            )}
          >
            {message.kind === "ok" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{message.text}</span>
          </div>
        )}

        <div className="mt-5 space-y-2.5">
          <Button
            onClick={() => runAction("full")}
            disabled={!!busy || !config?.configured}
            className="w-full h-12 text-base"
          >
            {busy === "full" ? (
              <Loader2 className="w-[18px] h-[18px] animate-spin" />
            ) : (
              <RefreshCw className="w-[18px] h-[18px]" />
            )}
            Đồng bộ ngay
          </Button>

          <div className="grid grid-cols-2 gap-2.5">
            <Button
              variant="secondary"
              onClick={() => runAction("pull")}
              disabled={!!busy || !config?.configured}
              className="h-11 text-base"
            >
              {busy === "pull" ? (
                <Loader2 className="w-[18px] h-[18px] animate-spin" />
              ) : (
                <Cloud className="w-[18px] h-[18px]" />
              )}
              Kéo kết quả
            </Button>
            <Button
              variant="secondary"
              onClick={() => runAction("push")}
              disabled={!!busy || !config?.configured}
              className="h-11 text-base"
            >
              {busy === "push" ? (
                <Loader2 className="w-[18px] h-[18px] animate-spin" />
              ) : (
                <UploadCloud className="w-[18px] h-[18px]" />
              )}
              Đẩy lên cloud
            </Button>
          </div>
          <p className="text-sm leading-relaxed text-zinc-500 dark:text-zinc-400 text-center">
            “Đồng bộ ngay” kéo kết quả điện thoại về trước, rồi đẩy các thẻ mới
            và thẻ đến hạn hôm nay, ngày mai hoặc ngày kia lên cloud.
          </p>
        </div>

        <div className="mt-5 border-t border-zinc-100 dark:border-zinc-800 pt-4">
          <button
            type="button"
            onClick={() => setConfigOpen((open) => !open)}
            className="w-full flex items-center justify-between gap-3 text-base font-semibold text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-zinc-50 transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Settings2 className="w-[18px] h-[18px] text-zinc-400" />
              Cấu hình GitHub
              {config?.configured && (
                <span className="text-sm font-medium uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  đã kết nối
                </span>
              )}
            </span>
            <ChevronDown
              className={cn(
                "w-4 h-4 text-zinc-400 transition-transform duration-200",
                configOpen && "rotate-180"
              )}
            />
          </button>

          {configOpen && (
            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-zinc-500 dark:text-zinc-400">
                    Owner
                  </span>
                  <Input
                    value={form.owner}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, owner: event.target.value }))
                    }
                    placeholder="HoanDC-Git"
                    autoComplete="off"
                    className="h-11 text-base"
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-zinc-500 dark:text-zinc-400">
                    Repo private
                  </span>
                  <Input
                    value={form.repo}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, repo: event.target.value }))
                    }
                    placeholder="LearnChineseSync"
                    autoComplete="off"
                    className="h-11 text-base"
                  />
                </label>
              </div>

              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-zinc-500 dark:text-zinc-400">
                  Đường dẫn file
                </span>
                <Input
                  value={form.path}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, path: event.target.value }))
                  }
                  placeholder="sync.json"
                  autoComplete="off"
                  className="h-11 text-base font-mono"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 flex items-center justify-between gap-2 text-sm font-medium text-zinc-500 dark:text-zinc-400">
                  <span className="inline-flex items-center gap-1.5">
                    <KeyRound className="w-4 h-4" />
                    Token GitHub (PAT quyền Contents)
                  </span>
                  {config?.token_set && (
                    <span className="text-emerald-600 dark:text-emerald-400">đã lưu</span>
                  )}
                </span>
                <div className="relative">
                  <Input
                    type={showToken ? "text" : "password"}
                    value={form.token}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, token: event.target.value }))
                    }
                    placeholder={
                      config?.token_set
                        ? "Để trống để giữ token đã lưu"
                        : "github_pat_..."
                    }
                    autoComplete="off"
                    className="h-11 pr-11 text-base"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken((shown) => !shown)}
                    aria-label={showToken ? "Ẩn token" : "Hiện token"}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors"
                  >
                    {showToken ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
                  </button>
                </div>
              </label>

              <div className="flex items-center gap-2">
                <Button
                  onClick={saveConfig}
                  disabled={!!busy}
                  size="sm"
                  className="flex-1 h-11 text-base"
                >
                  {busy === "save" ? (
                    <Loader2 className="w-[18px] h-[18px] animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-[18px] h-[18px]" />
                  )}
                  Lưu cấu hình
                </Button>
                {config?.token_set && (
                  <Button
                    variant="ghost"
                    onClick={clearToken}
                    disabled={!!busy}
                    size="sm"
                    className="h-11 text-base text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                  >
                    {busy === "clear" ? (
                      <Loader2 className="w-[18px] h-[18px] animate-spin" />
                    ) : (
                      <KeyRound className="w-[18px] h-[18px]" />
                    )}
                    Xóa token
                  </Button>
                )}
              </div>

              <p className="text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">
                Token chỉ lưu trong <span className="font-mono">data/config.json</span> trên máy
                này và chỉ gửi tới <span className="font-mono">api.github.com</span>. Token cần
                quyền <span className="font-medium">Contents: Read and write</span> trên đúng repo
                sync.
              </p>
            </div>
          )}
        </div>

        {actionBusy && (
          <div className="mt-4 flex items-center justify-center gap-2 text-sm text-zinc-500 dark:text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            Đang trao đổi với GitHub, đừng đóng app…
          </div>
        )}
      </div>
    </div>
  );
}
