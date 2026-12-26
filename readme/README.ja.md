[Deutsch](README.de.md) · [English](../README.md) · [Español](README.es.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [Polski](README.pl.md) · [Português (Brasil)](README.pt-BR.md) · [Türkçe](README.tr.md) · [Русский](README.ru.md) · [Українська](README.uk.md) · **日本語** · [简体中文](README.zh-CN.md) · [한국어](README.ko.md)

> この翻訳はAIによるもので、誤りが含まれている可能性があります。誤りを見つけたら、[Issues](https://github.com/GregoryCardoso/skins-manager/issues)で報告してください。

<p align="center">
  <img src="../desktop/build/logo.svg" alt="Skins Managerのロゴ" width="120">
</p>

<h1 align="center">Skins Manager</h1>

<p align="center">
  CS2のスキンを管理しましょう。いくらで買ったか、損をしない最低価格、そして長く売れ残っているものがひと目でわかります。
</p>

<p align="center">
  <img src="https://img.shields.io/github/v/release/GregoryCardoso/skins-manager?label=%E3%83%90%E3%83%BC%E3%82%B8%E3%83%A7%E3%83%B3&color=0d6e62" alt="最新バージョン">
  <img src="https://img.shields.io/badge/%E3%83%97%E3%83%A9%E3%83%83%E3%83%88%E3%83%95%E3%82%A9%E3%83%BC%E3%83%A0-Windows-0d6e62" alt="プラットフォーム：Windows">
  <img src="https://img.shields.io/badge/%E8%A8%80%E8%AA%9E-13-0d6e62" alt="13言語">
</p>

<p align="center">
  <a href="https://github.com/GregoryCardoso/skins-manager/releases/latest"><img src="https://img.shields.io/badge/Windows%E7%89%88%E3%82%92%E3%83%80%E3%82%A6%E3%83%B3%E3%83%AD%E3%83%BC%E3%83%89-0d6e62?style=for-the-badge" alt="Windows版をダウンロード"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/screenshots/hero-inventory-dark.png">
    <img src="../assets/screenshots/hero-inventory-light.png" alt="アイテムごとにグループ表示したSkins Managerのインベントリ" width="900">
  </picture>
</p>

<a id="contents"></a>

## 目次

- [Skins Managerとは](#about)
- [機能](#features)
- [スクリーンショット](#screens)
- [インストール](#install)
- [アップデート](#updates)
- [データとバックアップ](#data)
- [ご意見・ご報告](#feedback)
- [開発モード](#development)
- [アーキテクチャ](#architecture)
- [クレジット](#credits)
- [ライセンス](#license)

<a id="about"></a>

## Skins Managerとは

Skins Managerは、CS2のインベントリを管理するための**ローカルアプリ**です。各アイテムをいくらで買ったかを記録し、損をせずに売れる最低価格を表示し、売れずに残っているアイテムを知らせます。ストアごとの残高と実利益も管理します。

- データは**お使いのコンピューターの中だけ**に、専用のデータベースとして保存されます。サーバーもログインもありません。
- 個人利用は無料で、インストールごとに個人用として使います。
- Valveとは無関係で、Steamアカウントには一切触れません。

<a id="features"></a>

## 機能

<!-- demo.gif: the animated demo goes here (assets/screenshots/demo.gif) once the file exists. -->

### インベントリ

- **画像つきのアイテムカタログ：** 名前と画像が並んだ一覧からアイテムを選べるので、すべてを手で入力する必要はありません。カタログはアプリに同梱されていて、**設定**で更新できます。ピンバッジ、オペレーションと大会のパス、Majorのハイライトチャームも含まれます。
- **Float、Pattern、Phase：** 各スキンの詳細を記録できます。DopplerとGamma DopplerのPhaseにも対応しています。**受取**（無料で受け取ったもの）のアイテムは原価が0になります。
- **損益分岐価格：** 販売するストアごとに、そのストアの手数料を引いても支払った額を回収できる最低価格を計算します。
- **Trade lock：** どのアイテムがまだロック中か、いつ解除されるかがわかります。
- **回転：** 販売中のアイテムはそれぞれ*新着*、*回転中*、*滞留*のいずれかで表示され、基準は**設定 → 回転の基準**で決められます。滞留中のアイテムだけを表示することもできます。
- **2つの表示：** **グループ表示**（アイテムごとに1行で、数量、平均原価、原価合計を表示。展開すると1個ずつ見られます）と**個別表示**です。**販売中**と**Holding**のタブで、売っているものと、あえて持ち続けているものを分けます（**Holdingに移す**と**販売に戻す**。アイテムを販売に戻すと、日数は最初から数え直されます）。
- **検索、フィルター、複数選択：** 名前で検索し、状態やカテゴリで絞り込み、経過日数で並べ替え、複数の個体をまとめてHoldingに移せます。

<p align="center">
  <img src="../assets/screenshots/inventory-individual.png" alt="Float、Pattern、コンポーネント、trade lockを表示した、展開済みのインベントリの行" width="720">
</p>

### コンポーネントと変換

- **Stickerとチャーム：** 1つの武器につき、Stickerを最大5個と、チャームまたはSticker Slabを1個、1人のエージェントにつきパッチを最大3個まで記録できます。
- **在庫から適用：** すでに持っているアイテム（Sticker、チャーム、パッチ）を別のアイテムに使います。その原価はアイテムに移り、実利益と残高は変わりません。取り消すこともできます。
- **チャーム／slabを分離：** チャームやslabを、もう一度独立した1個に戻します。原価は2つに按分されます。
- **ケース、カプセル、パッケージ、ターミナルを開ける：** 開けたもの（とケースのキー）の原価が、手に入れたアイテムに移ります。ターミナルのアイテムは、Steamストアで購入したものとして、または損失として記録できます。
- **Souvenirに変換：** 在庫の通常スキンがSouvenirになります。トークンに支払った金額が原価に加算され、古いStickerは外れ、金色のStickerを記録します。取り消すこともできます。
- **Sticker Slabに封入：** 在庫のStickerをSticker Slabにします。空のslabの価格が原価に加算され、その後は**在庫から適用**で武器に付けられます。取り消すこともできます。
- **Sticker Slabから取り出す：** 在庫のslabを割ると、slabの原価をすべて引き継いだStickerが戻ります。取り消すこともできます。

<p align="center">
  <img src="../assets/screenshots/item-form.png" alt="カタログ検索と適用済みStickerを表示したアイテムのフォーム" width="720">
</p>

### 販売と販売ページ

- 自分のどのストアでもアイテムを**販売**できます。アプリが損益分岐価格と受取額を表示し、利益を記録します。
- **販売ページ：** 販売ごとの利益、売れるまでにかかった日数（trade lockの終了時から数えます）、ストアや期間での絞り込み、まとめを表示します。
- **統計ページ：** 販売したアイテムごとに、個数、売れるまでの平均日数、平均価格と平均原価、平均利益と合計利益、利益率を表示します。期間とストアで絞り込め、行をクリックするとアイテムの履歴を見られます。
- **販売を取り消す**ときは、ストア残高への影響をプレビューで確認できます。

<p align="center">
  <img src="../assets/screenshots/sell-dialog.png" alt="損益分岐価格と受取純額を表示した販売ウィンドウ" width="720">
</p>

<p align="center">
  <img src="../assets/screenshots/statistics.png" alt="アイテムごとの結果を表示した統計ページ" width="720">
</p>

### トレードアップ契約

- **契約：** 在庫のスキンで契約を組み、起こりうる結果とそれぞれの確率、予測floatを確認できます。必要なのは10個、ナイフやグローブの場合はコバート5個です。出たスキンを実際のfloatと一緒に記録すると、使ったスキンの原価が新しいスキンに移ります。チャームやSticker Slabが失われる場合はアプリが警告し、記録は取り消せます。
- **クラフトを試す：** 在庫とカタログのスキンを組み合わせて、原価、期待値、利益が出る確率、スキンを売るより得かどうかを確認できます。価格はCSFloatから取得するか（自分のキーが必要）、自分で入力します。在庫、残高、実利益は変わりません。
- **おすすめ：** 手持ちのスキンで見つかったお得なクラフト、価格だけが足りないもの、あと少しで揃うものを表示します。見つかった中で最良の組み合わせであり、保証ではありません。
- **保存済みクラフト：** クラフトに名前を付けて保存し、後で現在の価格で再計算して開けます。

<p align="center">
  <img src="../assets/screenshots/trade-up-contract.png" alt="完成した契約と起こりうる結果を表示したトレードアップ契約ページ" width="720">
</p>

<p align="center">
  <img src="../assets/screenshots/craft-test.png" alt="期待利益と起こりうる結果を表示した「クラフトを試す」タブ" width="720">
</p>

### ケースの開封

- **すべてを1か所に：** ケース、カプセル、パッケージ、ターミナルを、在庫のキーと、それぞれを開けるボタンと一緒に表示します。
- **出る可能性のあるもの：** カタログに基づく中身を表示します。キーで開けるケースでは、レアリティごとのValve公式確率も表示します。
- **履歴とまとめ：** 開けたものと手に入れたもの、使った金額、失われた分を表示します。取り消すこともできます。

<p align="center">
  <img src="../assets/screenshots/case-openings.png" alt="ケースから出る可能性のあるものを表示したケースの開封ページ" width="720">
</p>

### 実利益

- **ストア残高は自動で計算されます：** 入金に、解除済みの販売を足し、購入と出金を引き、調整を加えたものです。まだ保留されている販売は保留中として、解除日とともに表示されます。
- **残高を確認：** ストアのウェブサイトに表示されている残高を入力すると差額がわかり、確定すると、メモ付きの調整が記録されます。
- **入金と出金：** 入れた額と引き出した額を、出金ごとの手数料とともに記録します。
- **計算式：** **実利益**ページには、結果がどう組み立てられているかが表示されます（受け取った出金に、各ストアの利用可能額と保留中の額、原価ベースの在庫を足し、入金の合計を引いたもの）。在庫は**販売中の在庫（原価）** と **Holdingの在庫（原価）** に分かれます。すべて米ドルで計算されます。

<p align="center">
  <img src="../assets/screenshots/real-profit.png" alt="計算式とストア残高を表示した実利益ページ" width="720">
</p>

### 市場価値（任意）

- CSFloatのAPIキーがあれば、アプリを開いたときにアイテムのCSFloat参考価格を取得し（最短で15分おき）、インベントリ、**Holding**、**実利益**ページに**市場価値**と**未実現損益**を表示します。
- これはあくまで**推定値**で、**実利益には含まれません**。損益分岐価格や在庫の原価も変わりません。

<p align="center">
  <img src="../assets/screenshots/holding.png" alt="各アイテムの市場価値を表示したHoldingタブ" width="720">
</p>

### CSFloatからのインポート（任意）

- **設定 → 連携**でCSFloatのAPIキーを貼り付け（キーはこのコンピューターに保存され、バックアップには含まれません）、**今すぐインポート**を使います。購入、販売、入金、出金が取り込まれます。
- アプリが確実に判断できないものは**インポート → 要確認**に入り、記録ごとに紐づける、作成する、残す、無視する、のいずれかを選べます。**全件スキャン**は履歴全体をもう一度読み込み、重複は作られません。**インポートを取り消す**で、1回分のインポートを元に戻せます。
- **アプリを開いたときにインポート**を有効にできます。

<p align="center">
  <img src="../assets/screenshots/imports.png" alt="「要確認」タブを表示したインポートページ" width="720">
</p>

### ストア

- 使っているストアを、**42種類の通貨**のどれでも作成できます。ストアごとに、販売手数料（割合、最低額、固定額で、価格から差し引くか価格に上乗せするか）、端数処理、出金手数料、販売後の残高の保留期間を設定できます。
- **このストアで販売する**で、各アイテムの損益分岐価格をどこに表示するかを選びます。新規インストールでは、販売に使うのはCSFloatだけで、SteamとCSMoneyは購入専用のストアとして用意されます。

<p align="center">
  <img src="../assets/screenshots/stores.png" alt="ストアのカードを表示したストアページ" width="720">
</p>

### 言語、通貨、設定

- **13言語：** English、Português (Brasil)、Español、Français、Italiano、Deutsch、Polski、Türkçe、Русский、Українська、日本語、简体中文、한국어に対応しています。アイテム名もお使いの言語で表示されます（保存されるのは英語の名前です）。英語とポルトガル語は人の手で書き、ほかの11言語はAIで翻訳したため、誤りが含まれている可能性があります。
- **換算通貨：** 残高と利益は常に米ドルで計算され、「≈」付きの金額に使う通貨を42種類から選べます。新規インストールは米ドルで始まり、「≈」の金額は表示されません。
- **為替レート：** 任意の通貨のレートを入力するか、**レートを更新**を使います。自動レートはAwesomeAPI（リアルタイム）から取得され、ブラジルレアルではブラジル中央銀行のPTAXに切り替えることもできます。そのほかの通貨は、AwesomeAPIが対応していればそこから更新され、対応していなければ手入力します。
- **ライトテーマとダークテーマ**、キーボード操作、小さなウィンドウに合わせて変わるレイアウトに対応しています。
- **バックアップ**、**自動アップデート**、データフォルダーについては、このあとで説明します。

<p align="center">
  <img src="../assets/screenshots/settings.png" alt="言語と換算通貨を表示した設定ページ" width="720">
</p>

<a id="screens"></a>

## スクリーンショット

スクリーンショットは英語です。アプリはお使いの言語で表示されます。

<table>
  <tr>
    <td><img src="../assets/screenshots/hero-inventory-dark.png" alt="インベントリ（ダークテーマ）" width="420"><br><sub>インベントリ（ダークテーマ）</sub></td>
    <td><img src="../assets/screenshots/hero-inventory-light.png" alt="インベントリ（ライトテーマ）" width="420"><br><sub>インベントリ（ライトテーマ）</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/inventory-individual.png" alt="インベントリの個別表示" width="420"><br><sub>Float、Pattern、trade lockを表示した個別表示</sub></td>
    <td><img src="../assets/screenshots/item-form.png" alt="アイテムのフォーム" width="420"><br><sub>カタログからアイテムを追加</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/sell-dialog.png" alt="販売ウィンドウ" width="420"><br><sub>販売：損益分岐価格と受取純額</sub></td>
    <td><img src="../assets/screenshots/sales.png" alt="販売ページ" width="420"><br><sub>販売と、売れるまでの日数</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/real-profit.png" alt="実利益ページ" width="420"><br><sub>実利益とストア残高</sub></td>
    <td><img src="../assets/screenshots/holding.png" alt="Holdingタブ" width="420"><br><sub>Holdingと市場価値</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/stores.png" alt="ストアページ" width="420"><br><sub>ストア、手数料、通貨</sub></td>
    <td><img src="../assets/screenshots/imports.png" alt="インポートページ" width="420"><br><sub>CSFloatからのインポート</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/settings.png" alt="設定ページ" width="420"><br><sub>言語、換算通貨、設定</sub></td>
    <td><img src="../assets/screenshots/small-window-ja.png" alt="日本語の小さなウィンドウ" width="420"><br><sub>小さなウィンドウ（日本語）</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/statistics.png" alt="アイテムごとの統計" width="420"><br><sub>アイテムごとの統計</sub></td>
    <td><img src="../assets/screenshots/trade-up-contract.png" alt="トレードアップ契約" width="420"><br><sub>トレードアップ契約</sub></td>
  </tr>
  <tr>
    <td><img src="../assets/screenshots/craft-test.png" alt="クラフトのテスト" width="420"><br><sub>クラフトのテスト</sub></td>
    <td><img src="../assets/screenshots/case-openings.png" alt="ケースの開封" width="420"><br><sub>ケースの開封</sub></td>
  </tr>
</table>

<a id="install"></a>

## インストール

方法は2つあります。どちらもデータは同じです。

### 方法1：Windowsアプリ（おすすめ）

ほかに何もインストールする必要はありません。

1. 最新バージョンのページを開きます：<https://github.com/GregoryCardoso/skins-manager/releases/latest>
2. **Assets**の下から、次のファイルのうち**どれか1つ**をダウンロードします。

   | ファイル | 対象 |
   | --- | --- |
   | `SkinsManager-Setup-<バージョン>.exe` | **インストーラー（おすすめ）。** アプリをインストールし、デスクトップとスタート メニューにショートカットを作成し、自動で更新されます（更新の前には必ず確認します）。管理者パスワードは求められません。 |
   | `SkinsManager-Portable-<バージョン>.exe` | **ポータブル版。** 何もインストールしません。ファイルをダブルクリックするだけです。起動に少し時間がかかり、自動更新はされません。新しいバージョンが出たときに知らせるだけです。 |

   そのページにあるほかのファイル（`latest.yml`と`.blockmap`）は、自動アップデートで使われます。ダウンロードは不要です。
3. ダウンロードしたファイルをダブルクリックします。
4. **「Windows によって PC が保護されました」（Windows protected your PC）と表示されたら：** **詳細情報**をクリックし、続けて**実行**をクリックします。
   この警告が出るのは、アプリに有料のデジタル署名がないためで、ウイルスが入っているからではありません。新しいバージョンのたびにもう一度表示されることがあります。
   アプリは、上の公式ページ**だけ**からダウンロードし、ほかのサイトからは絶対にダウンロードしないでください。

### 方法2：ブラウザーで、コードから

ブラウザーのタブでアプリを使いたい方向けです。

1. <https://nodejs.org>から**Node.js**の**LTS**版をインストールします（インストーラーの標準オプションのまま進めれば大丈夫です）。
2. 最新バージョンのページ（<https://github.com/GregoryCardoso/skins-manager/releases/latest>）の**Assets**の下から、**Source code (zip)** をダウンロードします。
3. ダウンロードしたファイルを右クリックし、**すべて展開**を選びます。ずっと使える場所のフォルダー（たとえば`ドキュメント`）を選んでください。
4. 展開したフォルダーを開き、**`start-app.bat`**をダブルクリックします。
   - 初回は、必要なものをダウンロードしてアプリを準備します。インターネット接続が必要で、数分かかることがあります。
   - その後、アプリが自動でブラウザーに表示されます。アドレスは`http://localhost:3001`です。
5. アプリを終了するには、黒い`start-app.bat`のウィンドウを閉じます。

> Windowsアプリと`start-app.bat`を同時に開かないでください。どちらも同じデータを使うため、開けるのはどちらか一方だけです。

<a id="updates"></a>

## アップデート

バージョンは**設定 → アプリについて**で確認できます。

- **インストーラー版：** 起動の数秒後に、アプリが新しいバージョンを探します。**設定 → アプリについて**の**更新を確認**ボタンで確認することもできます。新しいバージョンがあると、変更内容を示すウィンドウが表示されます。
  1. **ダウンロードしてインストール**または**今はしない**（「今はしない」を選ぶと、次にアプリを開いたときにまた確認します）。ダウンロード中は、**アプリを使い続ける**でウィンドウを隠せて、進捗はタスクバーに表示され続けます。
  2. ダウンロードの後：**再起動してインストール**または**アプリを閉じるときにインストール**。
     何も選ばずにウィンドウを閉じた場合は、何もインストールされません。次にアプリを開いたときに、もう一度アップデートが提案されます（ダウンロード済みのファイルは再利用されます）。ウィンドウをもう一度表示するには、**更新を確認**を使ってください。

  確認なしに、ダウンロードやインストールが行われることはなく、データはそのまま残ります。
- **ポータブル版：** アプリが新しいバージョンを知らせ、**ダウンロードページを開く**ボタンで正しいページに移動します。新しいファイルをダウンロードして、古いファイルの代わりに使ってください。
- **ブラウザーで使う場合：** アプリは新しいバージョンを探しません。新しいバージョンの**Source code (zip)** をダウンロードして新しいフォルダーに展開し、その中の`start-app.bat`を使ってください。データは`%APPDATA%\SkinsManager`に残るので、そのあと古いフォルダーを削除しても構いません。

<a id="data"></a>

## データとバックアップ

- データは**お使いのコンピューターの中だけ**にあります。誰にも送信されません。インターネットに出るのは、ご自身が求めたものだけです。アイテムカタログとその画像、為替レート、CSFloatの機能（ご自身のキーを使用）、アップデートの確認です。
- フォルダーは`%APPDATA%\SkinsManager`です（通常は`C:\Users\<ユーザー名>\AppData\Roaming\SkinsManager`）。インストーラー版、ポータブル版、`start-app.bat`は、すべて同じこのフォルダーを使います。
- **バックアップ：** **設定 → バックアップ**で**バックアップをエクスポート**をクリックします。ファイルはUSBメモリやクラウドなど安全な場所に保管し、共有しないでください。すべてのデータが含まれています。
- **復元：** **設定 → バックアップ**で**バックアップをインポート**をクリックし、ファイルを選びます。アプリがプレビュー（日付、データのバージョン、アイテム、販売、ストア、入金、出金の件数）を表示し、**データを置き換える**をクリックして初めてデータが置き換えられます。その前に、アプリは現在のデータのコピーを保存します。
- アプリは、バックアップをインポートする前と、新しいバージョンに合わせてデータを更新する前にも、自動でコピーを作り、それぞれ最新の10件を保管します。**設定 → バックアップ**の**フォルダーを開く**ボタンで保存場所を確認できます。
- **アンインストールしてもデータは削除されません。** もう一度インストールすれば、すべてそのまま残っています。完全に削除したい場合は、`%APPDATA%\SkinsManager`フォルダーを削除してください（残したいものがあれば、先にバックアップを取ってください）。

<a id="feedback"></a>

## ご意見・ご報告

不具合や翻訳の誤りを見つけた、またはアイデアがある場合は、**Issue**を作成してください：<https://github.com/GregoryCardoso/skins-manager/issues>（ポルトガル語と英語の用意されたフォームがあります）。
バックアップファイルには個人データが含まれるため、添付しないでください。
現在、プルリクエストは受け付けていません。

<a id="development"></a>

## 開発モード

<details>
<summary>コードを実行して変更したい方向け</summary>

必要なもの：Windows、**Node.js 20以降**、PowerShell。スクリプトがブロックされる場合は、PowerShellで`npm`の代わりに`npm.cmd`を使ってください。

```powershell
npm.cmd run install:all     # ルート、バックエンド、フロントエンドの依存パッケージをインストール
npm.cmd run dev             # フロントエンドは http://localhost:3000、APIは http://localhost:3001
```

- **サンプルのデータベース：** `npm.cmd run seed:dev`で、架空のデータが入った使い捨てのデータベースを`backend\data\inventory.dev.sqlite`に作成し、`npm.cmd run dev:demo`でそのデータベースを使ってアプリを実行します。実際のデータベースは開きません。
- **デスクトップアプリ（Electron）：** 最初に`npm.cmd run desktop:install`を1回実行し、そのあと`npm.cmd run desktop:dev`を実行します。`npm.cmd run desktop:dist`でインストーラーを作成します。
- **テスト：** `npm.cmd run test:all`で、バックエンド（JestとSupertest）、フロントエンド（Vitest）、デスクトップ（Jest）のテストスイートを実行します。
- **設定：** `backend\.env.example`の変数は、開発とテスト専用です（たとえば、`DB_PATH`は別のデータベースを指します）。通常のユーザーが編集する必要はありません。個人の設定はアプリの中にあります。

</details>

<a id="architecture"></a>

## アーキテクチャ

<details>
<summary>アプリの構成</summary>

```mermaid
flowchart LR
  UI["Electronのウィンドウまたはブラウザー"] --> FE["Next.jsのフロントエンド（静的エクスポート）"]
  FE -->|"REST / JSON"| API["Express API"]
  API --> R["Routes"] --> MW["Middlewares"] --> C["Controllers"] --> S["Services"] --> M["Models"]
  M --> DB[("SQLite（%APPDATA%\SkinsManager内）")]
  S --> CAT["CSGO-API：カタログと画像"]
  S --> CSF["CSFloat：インポートと市場価値（ご自身のキー）"]
  S --> FX["AwesomeAPIとPTAX：為替レート"]
  UI --> GH["GitHub Releases：アップデート"]
```

- **バックエンド：** Node.jsとExpressで、レイヤーに分けています。routes、middlewares、controllers（薄く保つ）、services（ビジネスルールのすべて。多くは現在時刻を引数として受け取る純粋関数）、models（SQLのみ）です。
- **データベース：** `better-sqlite3`経由のSQLiteで、バージョン管理されたマイグレーションを使います。アプリを更新してもデータが削除されたり壊れたりすることはなく、マイグレーションの前には必ずバックアップを作成します。
- **フロントエンド：** Next.js（App Router、TypeScript）の`output: 'export'`で、静的ページとして出力し、サーバーサイドレンダリングは使いません。ロジックはすべてバックエンドにあり、データが変わると画面は自動で更新されます。
- **デスクトップ：** Electronに、electron-builder（インストーラー版とポータブル版）とelectron-updater（GitHub Releases）を組み合わせています。3001から3010までの空いているポートを使います。
- **ローカルのセキュリティ：** APIは、`Host`が`localhost`または`127.0.0.1`のリクエストだけを受け付けます。データを変更するルートはすべて`Content-Type: application/json`が必須で、ブラウザーで開いている他のページから守ります。
- 金額は整数のセントで、日付はISO 8601（UTC）で保存します。

</details>

<a id="credits"></a>

## クレジット

アイテムカタログと画像は、ByMykelの[CSGO-API](https://github.com/ByMykel/CSGO-API)によるものです。
このプロジェクトはValveとは無関係です。

<a id="license"></a>

## ライセンス

このアプリは**個人利用であれば無料**です。コードは作者に帰属します：**すべての権利を留保します**。
