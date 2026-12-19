# 声日记 · Voice Diary

每天留下一段声音。一年后听见一年前的自己，十年后听见十年前的想法。

A private, offline daily voice diary for iPhone (Android-ready). No account, no server, no analytics.

## 现状

| | |
| --- | --- |
| 平台 | iOS 优先（Expo SDK 58 / React Native，原生录音与界面，不是网页套壳） |
| 语言 | 简体中文、繁體中文、English（新增语言 = 加一个文件，见 `src/i18n`） |
| 数据 | 全部在手机本地；备份为标准 .zip（.m4a + manifest.json），不依赖本 App 也能打开 |

## 目录

```
src/core/       纯逻辑（无设备依赖，全部有自动化测试）
  dates.ts        日期、时区、跨天、“那年今日”、闰日
  repo.ts         一天一段、重录不覆盖、最近删除、合并规则
  sql.ts          只增不改的数据库迁移；旧版 App 拒绝打开新版数据
  zip.ts          流式 ZIP/ZIP64 读写（1 MB 分块，十年录音也不爆内存）
  backup.ts       导出、检查、恢复（先校验 CRC，再落盘，再入库）
  library.ts      文件布局、每段录音旁的 JSON 副本、从文件重建数据库
src/platform/   设备层：录音、播放、文件、SQLite、定位、提醒、备份分享
src/app/        界面（Expo Router）：今天、回忆、月历、当天、设置、最近删除
src/i18n/       轻量多语言与日期格式
tests/          Vitest：41 项（时区、跨天、重录、恢复、损坏、空间不足、ZIP64、翻译完整性）
docs/           真机检查清单、TestFlight 发布步骤
```

`*.web.ts` 只用于在浏览器里预览界面（设计评审截图），不会进入 iPhone 安装包。

## 数据不丢的设计

1. 录音直接写进 Documents（不是缓存目录），每 10 分钟自动封存一段；崩溃最多影响当前这一段。
2. 每次开始录音先写一个“进行中”记录；下次打开 App 自动找回没来得及保存的录音。
3. 来电、Siri、其他 App 抢麦克风：已录部分立即封存，可以继续录或直接完成。
4. 重录不覆盖：旧录音进“最近删除”保留 30 天，可一键换回。
5. 每段录音旁边有一份 JSON 副本；数据库损坏时自动挪到一边并从文件重建。
6. 恢复备份永远是合并：同一段跳过，同一天有冲突时两份都保留。
7. 数据库迁移只增不改，旧版本 App 遇到新版本数据会拒绝打开而不是破坏它。
8. 录音文件在 iPhone 的 iCloud / 电脑备份范围内（由系统设置决定，App 本身不上传）。

## 命令

```bash
npm ci --legacy-peer-deps
npm run check            # 类型检查 + 全部测试
npx expo start --web     # 浏览器预览界面（模拟数据）
```

iOS 打包：GitHub → Actions → “iOS build” → Run workflow。见 [docs/TESTFLIGHT.md](docs/TESTFLIGHT.md)。
