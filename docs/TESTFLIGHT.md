# 装到 iPhone：TestFlight 设置步骤

一次性设置，大约 20 分钟。之后每次只需在 GitHub 点一下按钮。

## 1. Apple 开发者账号
注册 [Apple Developer Program](https://developer.apple.com/programs/enroll/)（99 美元/年），等待审核通过。

## 2. 在 App Store Connect 创建 App
[App Store Connect](https://appstoreconnect.apple.com) → App → “+” → 新建 App
- 平台：iOS
- 名称：留声（之后可改）
- 主要语言：简体中文
- 套装 ID（Bundle ID）：`app.echoday.diary`
  如果列表里没有，先到 [Identifiers](https://developer.apple.com/account/resources/identifiers/list) 新建一个 App ID，填这个值。
- SKU：随便填，例如 `echoday`

## 3. 生成 API 密钥（让云端打包可以签名和上传）
App Store Connect → 用户和访问 → 集成 → App Store Connect API → 团队密钥 → “+”
- 名称：GitHub Actions
- 访问权限：管理（Admin）。云端自动签名需要创建证书和描述文件，只有 Admin 权限的密钥可以做到
- 下载 `.p8` 文件（只能下载一次），记下 **密钥 ID** 和页面上方的 **Issuer ID**

团队 ID（Team ID）在 [Membership](https://developer.apple.com/account#MembershipDetailsCard) 页面。

## 4. 把密钥放进 GitHub
仓库 → Settings → Secrets and variables → Actions → New repository secret，添加 4 个：

| 名称 | 内容 |
| --- | --- |
| `ASC_KEY_ID` | 密钥 ID |
| `ASC_ISSUER_ID` | Issuer ID |
| `ASC_KEY_P8` | 用文本编辑器打开 .p8 文件，复制全部内容（含 BEGIN/END 行） |
| `APPLE_TEAM_ID` | 团队 ID |

这些密钥只存在 GitHub 的加密存储里，不会出现在代码中。

## 5. 打包上传
仓库 → Actions → iOS build → Run workflow → 勾选 “Upload to TestFlight” → Run。
约 30–40 分钟后，在 App Store Connect 的 TestFlight 页能看到这个版本（首次可能还要等 Apple 处理 10–30 分钟）。

## 6. 装到手机
iPhone 上从 App Store 安装 “TestFlight”，在 App Store Connect → TestFlight → 内部测试 里把自己加为测试员，手机上即可安装。

## 费用说明
私有仓库每月有 2000 分钟免费 GitHub Actions 额度，macOS 按 10 倍计算，相当于每月约 200 分钟 macOS，大约够 5–6 次打包。超出后按量计费，或可以把仓库改为公开（代码公开，但不含任何个人数据和密钥）来获得不限量的免费额度。
