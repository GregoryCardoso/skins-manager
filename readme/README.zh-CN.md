[Deutsch](README.de.md) · [English](../README.md) · [Español](README.es.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [Polski](README.pl.md) · [Português (Brasil)](README.pt-BR.md) · [Türkçe](README.tr.md) · [Русский](README.ru.md) · [Українська](README.uk.md) · [日本語](README.ja.md) · **简体中文** · [한국어](README.ko.md)

> 本译文由 AI 翻译，可能有错误。如果你发现了错误，请在 [Issues](https://github.com/GregoryCardoso/skins-manager/issues) 中告诉我们。

<p align="center">
  <img src="../desktop/build/logo.svg" alt="Skins Manager 标志" width="120">
</p>

<h1 align="center">Skins Manager</h1>

<p align="center">
  管好你的 CS2 皮肤：你花了多少钱、不亏本的最低售价，以及哪些物品卖得太久。
</p>

<p align="center">
  <img src="https://img.shields.io/github/v/release/GregoryCardoso/skins-manager?label=%E7%89%88%E6%9C%AC&color=0d6e62" alt="最新版本">
  <img src="https://img.shields.io/badge/%E5%B9%B3%E5%8F%B0-Windows-0d6e62" alt="平台：Windows">
  <img src="https://img.shields.io/badge/%E8%AF%AD%E8%A8%80-13-0d6e62" alt="13 种语言">
</p>

<p align="center">
  <a href="https://github.com/GregoryCardoso/skins-manager/releases/latest"><img src="https://img.shields.io/badge/%E4%B8%8B%E8%BD%BD_Windows_%E7%89%88-0d6e62?style=for-the-badge" alt="下载 Windows 版"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/screenshots/hero-inventory-dark.png">
    <img src="../assets/screenshots/hero-inventory-light.png" alt="按物品分组的 Skins Manager 库存" width="900">
  </picture>
</p>

<a id="contents"></a>

## 目录

- [这是什么](#about)
- [功能](#features)
- [截图](#screens)
- [安装](#install)
- [更新](#updates)
- [你的数据和备份](#data)
- [建议和问题](#feedback)
- [开发模式](#development)
- [架构](#architecture)
- [致谢](#credits)
- [许可](#license)

<a id="about"></a>

## 这是什么

Skins Manager 是一款**本地应用**，用来管理你的 CS2 库存：它会记录你为每件物品付了多少钱，显示不亏本的最低售价，并提醒你哪些物品卖不动。它还会记录你的商店余额和实际利润。

- 你的数据**只保存在你的电脑上**，存放在你自己的数据库中。没有服务器，也不需要登录。
- 个人使用免费，每份安装都是个人专属的。
- 它与 Valve 没有任何关系，也不会碰你的 Steam 账号。

<a id="features"></a>

## 功能

<!-- demo.gif: the animated demo goes here (assets/screenshots/demo.gif) once the file exists. -->

### 库存

- **带图片的物品目录：** 从带名称和图片的列表中选择每件物品，不用自己手动输入。目录随应用附带，可以在**设置**中更新。目录还包含胸章、大行动和锦标赛通行证，以及 Major 高光时刻挂件。
- **Float、Pattern 和 Phase：** 记录每件皮肤的详细信息，包括 Doppler 和 Gamma Doppler 的 Phase。你**获赠**（免费）的物品，成本为零。
- **保本价：** 对于你出售物品的每家商店，应用会算出扣除该商店手续费后仍能覆盖你成本的最低售价。
- **Trade lock：** 查看哪些物品仍被锁定，以及何时解锁。
- **周转：** 每件在售物品都会被标为*近期*、*周转中*或*滞销*，界限由你在**设置 → 周转界限**中设定。你可以只显示滞销的物品。
- **两种视图：** **分组**（每件物品一行，显示数量、平均成本和总成本；展开后可看到每一件）或**逐件**。**在售**和 **Holding** 两个标签页把你正在卖的物品和你特意持有的物品分开（**移入 Holding** 和**重新上架**；物品重新上架后，天数会重新开始计算）。
- **搜索、筛选和批量选择：** 按名称搜索，按状态和类别筛选，按存放时间排序，并可一次把多件物品移入 Holding。

<p align="center">
  <img src="../assets/screenshots/inventory-individual.png" alt="展开的库存行，显示 Float、Pattern、组件和 Trade lock" width="720">
</p>

### 组件和转换

- **Sticker 和挂件：** 每把武器最多可记录 5 个 Sticker 和 1 个挂件或 Sticker Slab，每位探员最多可记录 3 个布章。
- **从库存中应用：** 把你已有的物品（Sticker、挂件或布章）用在另一件物品上；它的成本会转到那件物品上，实际利润和余额不会变化。你可以撤销。
- **拆下挂件/slab：** 把挂件或 slab 重新变回单独的一件，成本由两者分摊。
- **开启武器箱、胶囊、包或终端机：** 你所开启物品的成本（以及武器箱钥匙的成本）会转到你获得的物品上。终端机可以从你的 Steam 商店购买，也可以记为损失。
- **转换为 Souvenir：** 库存中的普通皮肤会变为 Souvenir。购买代币的金额计入它的成本，旧 Sticker 被移除，由你记录金色 Sticker。你可以撤销。
- **封入 Sticker Slab：** 把库存中的 Sticker 变成 Sticker Slab，空 slab 的价格计入成本，然后用**从库存中应用**把它挂到武器上。你可以撤销。
- **从 Sticker Slab 取出：** 打碎库存中的 slab，Sticker 会带着 slab 的全部成本返回库存。你可以撤销。

<p align="center">
  <img src="../assets/screenshots/item-form.png" alt="带目录搜索和已应用 Sticker 的物品表单" width="720">
</p>

### 出售和销售

- 你可以在自己的任意商店**出售**物品：应用会显示保本价和你将收到的金额，并记录利润。
- **销售页面：** 每笔销售的利润、售出用时（从 Trade lock 结束时算起）、按商店和时间段筛选，以及汇总。
- **统计页面：** 每件已售物品的数量、平均售出用时、平均价格和成本、平均利润和总利润，以及利润率。可按时间段和商店筛选，点击某一行即可查看该物品的历史。
- **撤销出售**时会预览对商店余额的影响。

<p align="center">
  <img src="../assets/screenshots/sell-dialog.png" alt="显示保本价和实收净额的出售窗口" width="720">
</p>

<p align="center">
  <img src="../assets/screenshots/statistics.png" alt="显示各物品结果的统计页面" width="720">
</p>

### 汰换合同

- **合同：** 用库存中的皮肤组合合同，查看可能的结果，以及每个结果的概率和预测 float。需要 10 件皮肤，或用 5 件隐秘级皮肤换取匕首或手套。记录实际得到的皮肤及其真实 float：所用皮肤的成本会转到新皮肤上。如果挂件或 Sticker Slab 会丢失，应用会提醒你，记录也可以撤销。
- **测试汰换：** 混合使用库存和目录中的皮肤，查看成本、预期价值、盈利概率，以及是否比直接出售皮肤更划算。价格来自 CSFloat（使用你的密钥），或由你自己填写。库存、余额和实际利润都不会变化。
- **推荐：** 用你现有的皮肤找到的最划算的汰换、只缺价格的组合，以及即将凑齐的组合。它们是找到的最佳组合，并非保证。
- **已保存的汰换：** 给汰换起名保存，以后打开时会按当前价格重新计算。

<p align="center">
  <img src="../assets/screenshots/trade-up-contract.png" alt="显示完整合同及其可能结果的汰换合同页面" width="720">
</p>

<p align="center">
  <img src="../assets/screenshots/craft-test.png" alt="显示预期利润和可能结果的“测试汰换”标签页" width="720">
</p>

### 开箱

- **集中在一处：** 你的武器箱、胶囊、包和终端机，以及库存中的钥匙和开启每一件的按钮。
- **可能开出什么：** 根据目录显示每一件的内容；需要钥匙开启的武器箱还会显示 Valve 按稀有度公布的官方概率。
- **历史和汇总：** 你开启和获得了什么、花费了多少、损失了什么，并且可以撤销。

<p align="center">
  <img src="../assets/screenshots/case-openings.png" alt="显示武器箱可能开出什么的开箱页面" width="720">
</p>

### 实际利润

- **商店余额是算出来的：** 存入，加上已解冻的销售，减去购买，减去提现，加上调整。仍被冻结的销售显示为待结算，并附上解冻日期。
- **核对余额：** 输入商店网站上显示的余额，查看差额；如果你确认，就会记录一条带备注的调整。
- **存入和提现：** 记录你存入和取出的金额，以及每笔提现的手续费。
- **计算公式：** **实际利润**页面会展示结果是怎么得出的（已收到的提现，加上商店的可用余额和待结算余额，加上按成本计的库存，减去累计存入）。库存分为**在售库存（成本）** 和 **Holding 库存（成本）**。一切都以美元计算。

<p align="center">
  <img src="../assets/screenshots/real-profit.png" alt="显示计算公式和商店余额的实际利润页面" width="720">
</p>

### 市场价值（可选）

- 有了 CSFloat API 密钥，应用会在打开时获取你物品的 CSFloat 参考价（最多每 15 分钟一次），并在库存、**Holding** 和**实际利润**页面中显示**市场价值**和**未实现盈亏**。
- 这只是一个**估算值**，**不计入实际利润**：它不会改变保本价或库存成本。

<p align="center">
  <img src="../assets/screenshots/holding.png" alt="显示每件物品市场价值的 Holding 标签页" width="720">
</p>

### 从 CSFloat 导入（可选）

- 在**设置 → 集成**中粘贴你的 CSFloat API 密钥（它只保存在这台电脑上，不包含在备份中），然后使用**立即导入**。应用会导入你的购买、销售、存入和提现。
- 应用无法确定的内容会进入**导入 → 待核对**，你可以对每条记录进行关联、创建、保留或忽略。**完整扫描**会重新读取全部历史，不会产生重复，**撤销导入**可以撤销一整批导入。
- 你可以开启**打开应用时导入**。

<p align="center">
  <img src="../assets/screenshots/imports.png" alt="带“待核对”标签页的导入页面" width="720">
</p>

### 商店

- 创建你使用的商店，可使用 **42 种货币**中的任意一种，每家商店都有各自的卖出手续费（百分比、最低额和固定费用，从价格中扣除或加在价格之上）、取整方式、提现手续费和销售后的余额冻结期。
- **在此商店出售**决定每件物品的保本价显示在哪里。全新安装时只有 CSFloat 用于出售；Steam 和 CSMoney 是只用于购买的商店。

<p align="center">
  <img src="../assets/screenshots/stores.png" alt="显示商店卡片的商店页面" width="720">
</p>

### 语言、货币和设置

- **13 种语言：** English、Português (Brasil)、Español、Français、Italiano、Deutsch、Polski、Türkçe、Русский、Українська、日本語、简体中文和 한국어。物品名称也会以你的语言显示（保存的是英文名称）。英语和葡萄牙语由人工撰写；其余 11 种由 AI 翻译，可能有错误。
- **换算货币：** 你的余额和利润始终以美元计算，你可以从 42 种货币中选择一种，用于标有“≈”的金额。全新安装默认使用美元，不显示“≈”金额。
- **汇率：** 可以手动输入任意货币的汇率，也可以使用**更新汇率**。自动汇率来自 AwesomeAPI（实时），对于巴西雷亚尔，你也可以改用巴西中央银行的 PTAX。其他货币在 AwesomeAPI 支持时由它更新，否则由你自己输入。
- **浅色和深色主题**、键盘操作，以及能适应小窗口的布局。
- **备份**、**自动更新**和数据文件夹会在下文说明。

<p align="center">
  <img src="../assets/screenshots/settings.png" alt="显示语言和换算货币的设置页面" width="720">
</p>

<a id="screens"></a>

## 截图

截图是英文的；应用会显示为你的语言。

<table>
  <tr>
    <td><img src="../assets/screenshots/hero-inventory-dark.png" alt="库存，深色主题" width="420"><br><sub>库存（深色主题）</sub></td>
    <td><img src="../assets/screenshots/hero-inventory-light.png" alt="库存，浅色主题" width="420"><br><sub>库存（浅色主题）</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/inventory-individual.png" alt="库存的逐件视图" width="420"><br><sub>显示 Float、Pattern 和 Trade lock 的逐件视图</sub></td>
    <td><img src="../assets/screenshots/item-form.png" alt="物品表单" width="420"><br><sub>从目录中添加物品</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/sell-dialog.png" alt="出售窗口" width="420"><br><sub>出售：保本价和实收净额</sub></td>
    <td><img src="../assets/screenshots/sales.png" alt="销售页面" width="420"><br><sub>销售和售出用时</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/real-profit.png" alt="实际利润页面" width="420"><br><sub>实际利润和商店余额</sub></td>
    <td><img src="../assets/screenshots/holding.png" alt="Holding 标签页" width="420"><br><sub>Holding 和市场价值</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/stores.png" alt="商店页面" width="420"><br><sub>商店、手续费和货币</sub></td>
    <td><img src="../assets/screenshots/imports.png" alt="导入页面" width="420"><br><sub>从 CSFloat 导入</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/settings.png" alt="设置页面" width="420"><br><sub>语言、换算货币和设置</sub></td>
    <td><img src="../assets/screenshots/small-window-ja.png" alt="日语小窗口" width="420"><br><sub>小窗口，日语界面</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/statistics.png" alt="各物品的统计" width="420"><br><sub>各物品的统计</sub></td>
    <td><img src="../assets/screenshots/trade-up-contract.png" alt="汰换合同" width="420"><br><sub>汰换合同</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/craft-test.png" alt="测试汰换" width="420"><br><sub>测试汰换</sub></td>
    <td><img src="../assets/screenshots/case-openings.png" alt="开箱" width="420"><br><sub>开箱</sub></td>
  </tr>
</table>

<a id="install"></a>

## 安装

有两种方式。两种方式使用的数据是同一份。

### 方式 1：Windows 应用（推荐）

无需再安装其他任何东西。

1. 打开最新版本页面：<https://github.com/GregoryCardoso/skins-manager/releases/latest>
2. 在 **Assets** 下，下载以下文件中的**一个**：

   | 文件 | 适用于 |
   | --- | --- |
   | `SkinsManager-Setup-<版本>.exe` | **安装版（推荐）。** 安装应用，在桌面和开始菜单中添加快捷方式，并能自动更新（每次都会先询问你）。它不会要求管理员密码。 |
   | `SkinsManager-Portable-<版本>.exe` | **便携版。** 什么都不安装：双击该文件即可。它打开得稍慢一些，也不会自动更新；有新版本时只会通知你。 |

   该页面上的其他文件（`latest.yml` 和 `.blockmap`）供自动更新使用。你不需要它们。
3. 双击下载好的文件。
4. **如果你看到“Windows 已保护你的电脑”（Windows protected your PC）：** 点击**更多信息**，然后点击**仍要运行**。
   出现这个提示，是因为应用没有付费的数字签名，而不是因为它有病毒。每次出新版本时它都可能再次出现。
   请**只**从上面的官方页面下载应用，不要从其他网站下载。

### 方式 2：在浏览器中，从源代码运行

适合更喜欢在浏览器标签页中使用应用的人。

1. 从 <https://nodejs.org> 安装 **Node.js**（**LTS** 版本），按安装程序的默认选项一路继续即可。
2. 在最新版本页面（<https://github.com/GregoryCardoso/skins-manager/releases/latest>）的 **Assets** 下，下载 **Source code (zip)**。
3. 右键点击下载好的文件，选择**全部提取**。选一个长期使用的文件夹（例如“文档”）。
4. 打开解压后的文件夹，双击 **`start-app.bat`**。
   - 第一次运行时，它会下载所需内容并完成应用的设置。这需要联网，可能要几分钟。
   - 之后，应用会自动在浏览器中打开，地址是 `http://localhost:3001`。
5. 要关闭应用，请关闭那个黑色的 `start-app.bat` 窗口。

> 不要同时打开 Windows 应用和 `start-app.bat`：两者使用同一份数据，只能打开其中一个。

<a id="updates"></a>

## 更新

你可以在**设置 → 关于**中查看你的版本。

- **安装版：** 打开几秒后，应用会检查有没有新版本。你也可以用**设置 → 关于**中的**检查更新**按钮手动检查。如果有新版本，会弹出窗口说明有哪些变化：
  1. **下载并安装**或**以后再说**（选择“以后再说”后，下次打开应用时会再次询问）。下载期间，**继续使用应用**会隐藏窗口，进度会显示在任务栏上；
  2. 下载完成后：**重启并安装**或**关闭应用时安装**。
     如果你没有选择就关闭了窗口，则不会安装任何内容：下次打开应用时会再次提示更新（已下载的文件会被重复使用）。想再次看到这个窗口，请使用**检查更新**。

  没有你的回应，不会下载也不会安装任何内容，你的数据也会保留。
- **便携版：** 应用会告诉你有新版本，点击**打开下载页面**按钮即可前往正确的页面。下载新文件，用它代替旧文件。
- **在浏览器中：** 应用不会检查新版本。请下载新版本的 **Source code (zip)**，解压到一个新文件夹，然后使用其中的 `start-app.bat`。你的数据仍保存在 `%APPDATA%\SkinsManager` 中；之后你可以删除旧文件夹。

<a id="data"></a>

## 你的数据和备份

- 数据**只保存在你的电脑上**。不会向任何人发送。只有你主动请求的内容才会联网：物品目录及其图片、汇率、CSFloat 功能（使用你自己的密钥）和检查更新。
- 文件夹是 `%APPDATA%\SkinsManager`（通常是 `C:\Users\<你的用户名>\AppData\Roaming\SkinsManager`）。安装版、便携版和 `start-app.bat` 使用的都是这同一个文件夹。
- **备份：** 在**设置 → 备份**中，点击**导出备份**。把文件保存在安全的地方（例如 U 盘或云端），不要分享给别人：它包含你的全部数据。
- **恢复：** 在**设置 → 备份**中，点击**导入备份**并选择文件。应用会显示预览（日期、数据版本，以及其中有多少件物品、销售、商店、存入和提现），只有当你点击**替换我的数据**后，你的数据才会被替换。在此之前，应用会保留一份你当前数据的副本。
- 应用还会在导入备份之前，以及在为新版本升级你的数据之前自动制作副本，每种各保留最近的 10 份。**设置 → 备份**中的**打开文件夹**按钮会显示它们的位置。
- **卸载不会删除你的数据。** 如果你重新安装，一切都还在。要彻底删除所有数据，请删除 `%APPDATA%\SkinsManager` 文件夹（如果有想保留的内容，请先做好备份）。

<a id="feedback"></a>

## 建议和问题

发现了程序错误、翻译错误，或者有什么想法？请提交一个 **Issue**：<https://github.com/GregoryCardoso/skins-manager/issues>（有现成的葡萄牙语和英语表单）。
请不要附上你的备份文件，因为它包含你的个人数据。
目前不接受 Pull Request。

<a id="development"></a>

## 开发模式

<details>
<summary>适合想运行并修改代码的人</summary>

要求：Windows、**Node.js 20 或更高版本**和 PowerShell。如果脚本被拦截，请在 PowerShell 中用 `npm.cmd` 代替 `npm`。

```powershell
npm.cmd run install:all     # 安装根目录、后端和前端的依赖
npm.cmd run dev             # 前端在 http://localhost:3000，API 在 http://localhost:3001
```

- **示例数据库：** `npm.cmd run seed:dev` 会在 `backend\data\inventory.dev.sqlite` 中创建一个带虚构数据的临时数据库，`npm.cmd run dev:demo` 会用它运行应用。它从不会打开你真正的数据库。
- **桌面应用（Electron）：** 先运行一次 `npm.cmd run desktop:install`，再运行 `npm.cmd run desktop:dev`。`npm.cmd run desktop:dist` 会生成安装程序。
- **测试：** `npm.cmd run test:all` 会运行后端（Jest 和 Supertest）、前端（Vitest）和桌面（Jest）的测试套件。
- **配置：** `backend\.env.example` 中的变量只用于开发和测试（例如，`DB_PATH` 指向另一个数据库）。普通用户从不需要编辑它们：个人设置都在应用里。

</details>

<a id="architecture"></a>

## 架构

<details>
<summary>应用是如何构建的</summary>

```mermaid
flowchart LR
  UI["Electron 窗口或浏览器"] --> FE["Next.js 前端（静态导出）"]
  FE -->|"REST / JSON"| API["Express API"]
  API --> R["Routes"] --> MW["Middlewares"] --> C["Controllers"] --> S["Services"] --> M["Models"]
  M --> DB[("SQLite，位于 %APPDATA%\SkinsManager")]
  S --> CAT["CSGO-API：目录和图片"]
  S --> CSF["CSFloat：导入和市场价值（你的密钥）"]
  S --> FX["AwesomeAPI 和 PTAX：汇率"]
  UI --> GH["GitHub Releases：更新"]
```

- **后端：** Node.js 和 Express，分层结构：routes、middlewares、controllers（很薄）、services（全部业务规则，多为接收当前时间作为参数的纯函数）和 models（只有 SQL）。
- **数据库：** 通过 `better-sqlite3` 使用 SQLite，带版本化迁移。更新应用绝不会删除或损坏数据，每次迁移之前都会先做备份。
- **前端：** Next.js（App Router、TypeScript），使用 `output: 'export'`：静态页面，没有服务端渲染。所有逻辑都在后端，数据变化时界面会自动刷新。
- **桌面：** Electron，搭配 electron-builder（安装版和便携版）和 electron-updater（GitHub Releases）。它会使用 3001 到 3010 之间的空闲端口。
- **本地安全：** API 只接受 `Host` 为 `localhost` 或 `127.0.0.1` 的请求，并且每个会修改数据的路由都要求 `Content-Type: application/json`，以防止浏览器中打开的其他页面对你造成威胁。
- 金额以整数分保存，日期使用 ISO 8601（UTC）。

</details>

<a id="credits"></a>

## 致谢

物品目录和图片来自 ByMykel 的 [CSGO-API](https://github.com/ByMykel/CSGO-API)。
本项目与 Valve 没有关联。

<a id="license"></a>

## 许可

该应用**个人使用免费**。代码归作者所有：**保留所有权利**。
