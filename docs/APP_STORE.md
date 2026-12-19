# App Store 上架资料

在 App Store Connect 里逐项复制粘贴即可。字数都已按 Apple 的限制检查过。

## 基本信息

| 项目 | 填写 |
|---|---|
| Bundle ID | `app.echoday.diary` |
| SKU | `echoday-ios-1` |
| 主要语言 | 简体中文 |
| 分类 | 生活（Lifestyle）；次要分类可选“健康健美” |
| 价格 | 免费（如果改成付费，需要先签“付费 App 协议”） |
| 年龄分级 | 所有问题选“无”，结果是 4+ |
| 隐私政策网址 | `https://jackxue2026-cloud.github.io/voice-diary/privacy.html` |
| 支持网址 | `https://jackxue2026-cloud.github.io/voice-diary/support.html` |
| 版权 | `2026 你的名字或公司名` |

> 这两个网址需要仓库是公开的，并在仓库 Settings → Pages 里选择 `main` 分支的 `/docs` 文件夹。

## App 隐私（App Privacy）

- “你或你的第三方合作伙伴是否从此 App 收集数据？” → **否，我们不从此 App 收集数据**。
- 结果会显示为“未收集数据（Data Not Collected）”。

## 出口合规

已在 Info.plist 里写入 `ITSAppUsesNonExemptEncryption = NO`，上传后不会再问。

## 简体中文

- **名称**（≤30）：声日记 - 每天给自己留一段声音
- **副标题**（≤30）：私密的声音日记，只存在你的手机
- **宣传文本**（≤170）：按住说话，松开保存。每天最多 3 段，回放时连成一整天。没有账号、不联网、不上传，你的声音只属于你。
- **关键词**（≤100，逗号分隔）：声音日记,语音日记,录音,日记,每日,心情,回忆,私密,离线,时间胶囊,自言自语,备忘
- **描述**：

```
每天给自己留一段声音。十年后再听，会是另一种感觉。

声日记是一个私密的声音日记：
· 按住说话，松开保存。录得长就上滑锁定，可以放下手机慢慢说。
· 一天最多 3 段，早上、中午、睡前都行，回放时连成一整天。
· 顺手记下心情和地点，月历上每天一个小圆点，一眼看出这个月过得怎样。
· “一年前的今天”会在当天出现，让你听到过去的自己。

你的声音只属于你：
· 不需要账号，不联网，不上传，没有广告和统计。
· 所有录音只存在这台手机上。
· 随时导出完整备份，换手机时一键恢复，不会覆盖已有的录音。
· 误删的录音保留 30 天，可以找回。

支持简体中文、繁体中文和英文。
```

## 繁體中文

- **名稱**：聲日記 - 每天給自己留一段聲音
- **副標題**：私密的聲音日記，只存在你的手機
- **宣傳文字**：按住說話，放開儲存。每天最多 3 段，回放時連成一整天。沒有帳號、不連網、不上傳，你的聲音只屬於你。
- **關鍵字**：聲音日記,語音日記,錄音,日記,每日,心情,回憶,私密,離線,時間膠囊,自言自語,備忘
- **描述**：

```
每天給自己留一段聲音。十年後再聽，會是另一種感覺。

聲日記是一個私密的聲音日記：
· 按住說話，放開儲存。錄得長就上滑鎖定，可以放下手機慢慢說。
· 一天最多 3 段，早上、中午、睡前都行，回放時連成一整天。
· 順手記下心情和地點，月曆上每天一個小圓點，一眼看出這個月過得怎樣。
· 「一年前的今天」會在當天出現，讓你聽到過去的自己。

你的聲音只屬於你：
· 不需要帳號，不連網，不上傳，沒有廣告和統計。
· 所有錄音只存在這支手機上。
· 隨時匯出完整備份，換手機時一鍵還原，不會覆蓋已有的錄音。
· 誤刪的錄音保留 30 天，可以找回。

支援簡體中文、繁體中文和英文。
```

## English

- **Name**: Voice Diary - Private Journal
- **Subtitle**: A private voice journal
- **Promotional text**: Hold to talk, let go to save. Up to three recordings a day, played back as one. No account, no cloud, no tracking. Your voice stays on your phone.
- **Keywords**: voice,diary,journal,audio,daily,mood,memories,private,offline,recorder,time capsule,reflection
- **Description**:

```
Leave yourself a few words every day. Hear them again in ten years.

Voice Diary is a private voice diary:
· Hold to talk, let go to save. Slide up to lock for longer thoughts.
· Up to three recordings a day, played back together as one day.
· Add a mood and a place if you like. A calendar dot for every day shows how your month went.
· "On this day" brings back what you said a year ago.

Your voice is yours alone:
· No account, no network, no uploads, no ads, no analytics.
· Every recording stays on this phone.
· Export a full backup at any time and restore it on a new phone without overwriting anything.
· Deleted recordings are kept for 30 days in case you change your mind.

Available in Simplified Chinese, Traditional Chinese and English.
```

## 审核备注（App Review Notes）

```
Voice Diary is a fully offline voice diary. There is no login and no server.
To test: on the Today tab, press and hold the red button, speak, then release to save.
Slide up while holding to lock recording. Up to three recordings per day.
Location is optional and only requested when the user turns on "Save location" for a recording.
```

## 截图

需要 6.9 英寸（1320 × 2868）的 iPhone 截图 3 到 10 张。等 TestFlight 版本跑起来后，用真机或模拟器截：今天页、按住录音、回放页、回顾月历、设置页。
