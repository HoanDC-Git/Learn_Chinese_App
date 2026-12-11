import { pinyin, customPinyin } from "pinyin-pro";

// Người dùng thường muốn chữ "了" đứng một mình hoặc không rõ ngữ cảnh đọc là "le" thay vì "liǎo"
customPinyin({
  "了": "le",
  "了解": "liǎo jiě",
  "了不起": "liǎo bù qǐ",
  "不了了之": "bù liǎo liǎo zhī",
  "了不得": "liǎo bu de",
  "只得": "zhǐ dé",
  "舍不得": "shě bu de",
  "巴不得": "bā bu de",
  "恨不得": "hèn bu de",
  "怪不得": "guài bu de",
  "少不得": "shǎo bu de",
  "要不得": "yào bu de",
  "怨不得": "yuàn bu de",
  "由不得": "yóu bu de",
  "不见得": "bú jiàn de",
  "受得了": "shòu de liǎo",
  "受不了": "shòu bu liǎo",
});

type DeReading = "de" | "dé" | "děi";

/**
 * Các từ chứa 得 có cách đọc cố định. pinyin-pro đọc đúng phần lớn từ ghép
 * nhưng đọc sai âm nhẹ "de" ở một số từ (值得, 懂得, 听得懂...) và luôn trả
 * về "dé" khi 得 đứng một mình, nên cần bảng tra riêng.
 */
const DE_WORDS: Record<string, DeReading> = {
  // de (âm nhẹ)
  "觉得": "de",
  "记得": "de",
  "值得": "de",
  "懂得": "de",
  "晓得": "de",
  "舍得": "de",
  "使得": "de",
  "显得": "de",
  "变得": "de",
  "懒得": "de",
  "认得": "de",
  "免得": "de",
  "省得": "de",
  "亏得": "de",
  "落得": "de",
  "恨不得": "de",
  "巴不得": "de",
  "怪不得": "de",
  "舍不得": "de",
  "了不得": "de",
  "不见得": "de",
  "少不得": "de",
  "要不得": "de",
  "怨不得": "de",
  "由不得": "de",
  "来得及": "de",
  "靠得住": "de",
  "看得起": "de",
  "对得起": "de",
  "说得过去": "de",
  "听得懂": "de",
  "听得见": "de",
  "拿得出手": "de",
  "买得起": "de",
  "吃得起": "de",
  "住得起": "de",
  "玩得起": "de",
  "经得起": "de",
  "受得了": "de",
  "受不了": "de",
  "看得见": "de",
  "记得住": "de",

  // dé (đạt được)
  "得到": "dé",
  "获得": "dé",
  "取得": "dé",
  "赢得": "dé",
  "夺得": "dé",
  "求得": "dé",
  "博得": "dé",
  "购得": "dé",
  "争得": "dé",
  "应得": "dé",
  "兼得": "dé",
  "乐得": "dé",
  "难得": "dé",
  "心得": "dé",
  "只得": "dé",
  "得分": "dé",
  "得奖": "dé",
  "得病": "dé",
  "得救": "dé",
  "得手": "dé",
  "得益": "dé",
  "得知": "dé",
  "得意": "dé",
  "得罪": "dé",
  "得力": "dé",
  "得逞": "dé",
  "得志": "dé",
  "得名": "dé",
  "得空": "dé",
  "得胜": "dé",
  "得悉": "dé",
  "得体": "dé",
  "得失": "dé",
  "得当": "dé",
  "得出": "dé",
  "得以": "dé",
  "得利": "dé",
  "得主": "dé",
  "得宠": "dé",
  "得计": "dé",
  "得势": "dé",
  "得便": "dé",
  "得闲": "dé",
  "得法": "dé",
  "得劲": "dé",
  "不得了": "dé",
  "不得不": "dé",
  "不得": "dé",
  "不得已": "dé",
  "得不偿失": "dé",
  "一举两得": "dé",
  "哭笑不得": "dé",
  "求之不得": "dé",
  "各得其所": "dé",
  "心安理得": "dé",
  "自得其乐": "dé",
  "唾手可得": "dé",
  "千虑一得": "dé",
  "怡然自得": "dé",
  "悠然自得": "dé",
  "洋洋自得": "dé",
  "自鸣得意": "dé",
  "春风得意": "dé",
  "得意洋洋": "dé",
  "得天独厚": "dé",
  "得心应手": "dé",
  "得意忘形": "dé",
  "得过且过": "dé",
  "得寸进尺": "dé",
  "得道多助": "dé",
  "彼得": "dé",
  "乍得": "dé",
  "得农": "dé",
  "得人心": "dé",
  "得天下": "dé",

  // děi (phải, cần)
  "非得": "děi",
  "总得": "děi",
  "必得": "děi",
  "得亏": "děi",
  "得了吧": "děi",
};

/**
 * Động từ/tính từ thường đứng ngay trước 得 bổ ngữ ("V得..."). Khi từ cuối
 * của mệnh đề trước 得 nằm trong danh sách này, 得 đọc là "de".
 */
const COMPLEMENT_HEADS = new Set(
  [
    // Động từ một âm tiết
    "说 讲 唱 跳 跑 走 写 做 干 吃 喝 睡 穿 戴 看 听 学 想 玩 洗 刷 擦",
    "考 病 哭 笑 忙 累 闲 急 气 长 变 涨 跌 飞 游 骑 开 坐 站 躺 蹲 爬 摔",
    "撞 打 骂 夸 逼 催 追 躲 藏 等 找 丢 捡 买 卖 借 还 送 收 放 拿 提 推",
    "拉 抱 背 扛 搬 修 建 画 弹 吹 读 念 教 问 答 回 到 来 去 出 进 上 下",
    "起 过 给 让 叫 使 用 住 想 爱 恨 怕",
    // Tính từ một âm tiết
    "大 小 多 少 好 早 晚 快 慢 远 近 高 低 难 冷 热 亮 暗 响 重 轻 红 绿",
    "白 黑 老 美 丑 胖 瘦 香 臭 甜 酸 苦 辣 咸 淡 贵 破 坏 新 旧 乱 空 满",
    "湿 吵 困 饿 渴 饱 醉 醒 死 活 对 错 疼 痛 痒 冻 吓",
    // Tính từ / trạng thái nhiều âm tiết
    "高兴 快乐 开心 难过 伤心 生气 着急 紧张 激动 感动 兴奋 惊讶 吃惊 害怕",
    "担心 害羞 失望 后悔 奇怪 得意 骄傲 自豪 满足 幸福 痛苦 痛快 舒服 难受",
    "麻烦 轻松 辛苦 认真 努力 积极 安静 热闹 大方 小气 热情 客气 礼貌 粗心",
    "细心 耐心 聪明 勤快 诚实 善良 勇敢 健康 强壮 虚弱 整齐 模糊 干净 漂亮",
    "清楚 明白 流利 方便 正式 厉害 充分 简单 容易 精彩 复杂 困难 成功 失败",
    "负责 可靠 安全 危险 好吃 好看 好听 好玩 可爱 有趣 无聊 新鲜 便宜 昂贵",
    "暖和 凉快 寒冷 炎热 干燥 潮湿 明亮 黑暗 拥挤 宽松 疲惫 劳累",
    // Động từ nhiều âm tiết
    "准备 打扫 收拾 照顾 安排 解释 介绍 表演 比赛 工作 学习 复习 预习 练习",
    "讨论 商量 决定 解决 发现 发明 创造 研究 调查 检查 修理 帮助 支持 反对",
    "同意 拒绝 接受 参加 访问 参观 旅游 休息 起床 睡觉 吃饭 喝水 看书 写字",
    "唱歌 跳舞 跑步 游泳 打球 上课 下课 考试 迟到 请假 加班 出差 开会 上网",
    "看电视 听音乐 玩游戏 做饭 洗碗 扫地 洗衣服 买东西 看电影 散步 爬山 骑车",
    "开车 坐车 走路 回家 增长 提高 降低 增加 减少 扩大 缩小 改变 改善 进步",
    "退步 发展 成长 长大 变好 变坏 完成 结束 开始 继续 坚持 放弃 遇到 碰到",
    "感到 知道 认识 了解 喜欢 讨厌",
  ]
    .join(" ")
    .split(/\s+/)
    .filter(Boolean),
);

const CLAUSE_DELIMITERS = new Set([
  "，",
  ",",
  "。",
  "；",
  ";",
  "！",
  "!",
  "？",
  "?",
  "、",
  "：",
  ":",
]);

const segmenter = new (Intl as any).Segmenter("zh-CN", { granularity: "word" });

function lastWord(text: string): string {
  const segments = Array.from(segmenter.segment(text)) as { segment: string }[];
  for (let i = segments.length - 1; i >= 0; i--) {
    const segment = segments[i].segment.trim();
    if (segment) return segment;
  }
  return "";
}

function lastClauseStart(text: string, index: number): number {
  for (let i = index - 1; i >= 0; i--) {
    if (CLAUSE_DELIMITERS.has(text[i])) return i + 1;
  }
  return 0;
}

function getDeReadings(text: string): Map<number, DeReading> {
  const readings = new Map<number, DeReading>();

  // Ưu tiên từ dài trước để "不得不" không bị "不得" ghi đè.
  const words = Object.keys(DE_WORDS).sort((a, b) => b.length - a.length);
  for (const word of words) {
    const offset = word.indexOf("得");
    if (offset === -1) continue;

    let from = 0;
    while (true) {
      const at = text.indexOf(word, from);
      if (at === -1) break;

      const index = at + offset;
      if (!readings.has(index)) readings.set(index, DE_WORDS[word]);
      from = at + 1;
    }
  }

  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "得" || readings.has(i)) continue;

    // Thẻ chỉ có một chữ 得: mặc định đọc "dé" (đạt được).
    if (text.trim() === "得") {
      readings.set(i, "dé");
      continue;
    }

    // 得 bổ ngữ: từ ngay trước là động từ/tính từ ("跑得快", "说得好").
    const clause = text.slice(lastClauseStart(text, i), i);
    if (COMPLEMENT_HEADS.has(lastWord(clause))) {
      readings.set(i, "de");
      continue;
    }

    // 得了... (động từ 得 + 了): "得了奖", "得了一场病". Trừ 了解.
    if (text[i + 1] === "了" && !text.startsWith("了解", i + 1)) {
      readings.set(i, "dé");
      continue;
    }

    // Còn lại 得 đứng một mình mang nghĩa "phải" (děi).
    readings.set(i, "děi");
  }

  return readings;
}

export function convertPinyin(text: string): string {
  if (!text) return "";

  // Get pinyin array for the whole text first to preserve polyphone context
  const pinyinArray = pinyin(text, { toneType: "symbol", type: "array" });

  const deReadings = getDeReadings(text);
  for (const [index, reading] of deReadings) {
    if (index >= pinyinArray.length) continue;
    pinyinArray[index] = reading;

    // Sau 得 bổ ngữ, 了 đọc là "liǎo" (跑得了, 受不了, 忙得了不得).
    if (
      reading === "de" &&
      text[index + 1] === "了" &&
      index + 1 < pinyinArray.length
    ) {
      pinyinArray[index + 1] = "liǎo";
    }
  }

  // Use Intl.Segmenter to segment Chinese text into words
  const segments = Array.from(segmenter.segment(text)).map(
    (s: any) => s.segment,
  );

  let currentIndex = 0;
  const result = segments.map((word) => {
    const wordLen = word.length;
    // Group the characters' pinyin based on segment boundaries
    const wordPinyin = pinyinArray
      .slice(currentIndex, currentIndex + wordLen)
      .join("");
    currentIndex += wordLen;
    return wordPinyin;
  });

  return result.join(" ").replace(/\s+/g, " ").trim();
}
