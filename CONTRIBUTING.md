# 開発・レビューの進め方

## 利用者に伝わる説明を先に書く

最新の全体整理は[今できることと次に進めること](docs/PROJECT_STATUS.md)とIssue #1を参照します。Issue数やテスト件数だけを進捗として扱いません。

- 開発前：できるようになること、今やる理由、今回の範囲、追加費用、完了の基準を平易に説明します。
- 開発後：変更の目的と影響、ユーザーが試す1〜3操作、期待する結果、開発側の検証、未確認事項を分けます。画面確認が不要なら理由を説明します。
- 保存データ・外部送信・費用への影響は、画面変更の有無にかかわらず記載します。正常系・失敗時・既存機能への影響を何で確認したか示し、件数は補足にします。
- ユーザーにコードの読解を求めず、期待する体験になっているかを確認してもらいます。ブラウザ相当の検証と実機、本物の情報とサンプル、実送信とデモを区別します。
- 既存の承認・保留指示を引き継ぎます。未決定事項が必要な場合は、具体的な判断材料を揃えて相談します。
- 一部実装のIssueには残作業を残します。受け入れ条件を満たしたIssueは、根拠と残る別Issueを記録して完了に整理します。

## Issueは課題と対応方針が伝わるように書く

新しいIssueは[Issueテンプレート](.github/ISSUE_TEMPLATE/task.yml)に沿って、**どんな課題があるか → どう対応したいか → 何ができたら完了か**の順で書きます。タイトルも、利用者の困りごとや改善後の状態が分かる日本語にします。専門用語だけで済ませず、必要なら画面・操作・期待する結果を具体例で示します。方法が未定の調査は、分かっていることと調べたいことを分けます。

同じ課題の修正・確認は既存Issueへ追記し、細かい作業ごとに新しいIssueを増やしません。独立して完了を判断できる課題だけを分けます。古い前提や長い経緯を本文へ積み重ねず、本文は現在の課題・対応方針・残作業に更新し、過去の判断はコメントや記録に残します。画面画像は役に立つ場合に添え、個人情報やAPIキーを含めません。

完了時はマージしたPRと確認結果を記録します。方針変更・重複・保留案の整理で閉じる場合は「対応しない（not planned）」等の理由を使い、未実装を完了扱いにしません。必要な残作業は、引き継ぎ先の本文へ記載してから元Issueを閉じます。再開できる履歴を保ち、Issue整理のためにコード・保存データ・ブランチを削除しません。[2026年11月のIssue整理記録](docs/reviews/issue-cleanup-2026-11-07/README.md)を参照してください。

## 実装をレビュー可能にする

利用者にとって一つの目的を持つ変更を、一つのPRにまとめます。同じ目的の修正・調整・確認結果は既存のPRへ追加し、細かい追加作業ごとに新しいPRを増やしません。担当者が確認するまでは関連Issueを開いたままにします。

PRのタイトルは「何を実装したか」だけでなく、利用者ができるようになることが分かる名前にします。本文は[PRテンプレート](.github/pull_request_template.md)に沿って、**背景・課題 → 実装した解決策 → 画面画像 → 確認結果**の順に書きます。画面変更は実際のスクリーンショットを本文に直接貼り、可能なら変更前後を比較します。画像には見るべき点とサンプル情報の区別を添えます。画面の変わらない文書・依存ライブラリ更新では、その理由を書けば画像は不要です。

方針が変わったらPRのタイトル・本文を現在の実装に合わせて書き直します。却下された案や作業の時系列を本文の中心にしません。確認をお願いする操作は1〜3個とし、CIの成否・未確認事項・公開WebとiPhoneへの反映状況を明記します。自動更新PRも、レビューを依頼する段階で目的・必要性・確認状況を日本語で要約します。

独立した変更は分けますが、レビュー待ちのPRを積み重ねて依存関係を増やす運用は原則避けます。継続して同じ機能を直す場合は既存PRを更新します。どうしても依存PRが必要な場合は親ブランチをbaseにし、読む順序・依存するPR・それぞれの目的を一覧で示します。複数Issueをまとめる場合も各Issueの範囲と残作業を記録し、全体を完了扱いにしません。CIは`main`および`codex/**`をbaseにしたPRで実行します。

不要なPRを閉じる前に、未マージの変更が後継PRに含まれることを確認します。後継がない変更は保留理由と復元先を残します。PRを閉じることと、コード・ブランチ・保存データの削除は別です。[2026年11月の整理記録](docs/reviews/pr-consolidation/README.md)を参照してください。

## 環境を揃える

Node.jsは`.nvmrc`の24.20.0、npmは`package.json`の11.19.0を使用します。Node.js 24.20.0にはこのnpmが同梱されています。nvmを使う場合は次の手順です。

```bash
nvm install
nvm use
npm ci
npx playwright install chromium webkit
```

Linuxでブラウザの依存パッケージも入れる場合は`npx playwright install --with-deps chromium webkit`を使用します。

GitHub ActionsのUbuntu 24.04では、`scripts/install-ci-browser-deps.mjs`でブラウザのOS依存パッケージと日本語フォントを準備します。APTの索引取得は60秒、パッケージ取得は120秒で区切り、失敗時はUbuntu公式の`archive.ubuntu.com`へ一度だけ切り替えます。取得済みファイルを再利用し、ダウンロードが完了してからネットワークを使わずにインストールするため、パッケージ展開中には取得用の時間制限を適用しません。両方の取得先で失敗した場合はCIを失敗させ、テストを省略して成功扱いにはしません。このスクリプトは使い捨てのGitHubランナー専用です。

## Issueから確認待ちまで

1. Issueの完了条件と依存関係を読み、人間の決定を要する事項と開発で進められる範囲を確認します。
2. `codex/issue-番号-内容`等の作業ブランチを作り、対象の変更と必要な検証を実施します。
3. PRに背景・課題、実装した解決策、画面画像、確認結果、試す操作を記載します。関連Issueをリンクし、レビュー前に自動で閉じる指定は付けません。
4. CIの`Build and browser tests`を確認し、IssueにPR・CI実行・画像等の証跡と再現手順を投稿します。
5. Issueに`状態:確認待ち`を付け、担当者が確認します。人間の承認が必要な項目が残る場合は、その項目を明記します。

## 手元での確認

利用者に渡す確認画面は実検索を使います。作業ブランチで次のコマンドを実行すると、そのブランチの検索サーバーとアプリをまとめて起動します。API設定はブランチ内を優先し、ファイルがなければ同じGitリポジトリの元チェックアウトから読みます。キーのコピーは不要です。

```bash
npm run dev:live -- --check  # 設定確認のみ。外部検索は行わない
npm run dev:live -- --port 5173
```

必要な設定は `.env.brave.local`、`.env.gemini.local`、`.env.routes.local`、`.env.photos.local` です。未設定・接続失敗では停止し、サンプルには切り替えません。確認画面での自動検索・検索操作には通常のAPI利用料金が発生します。検索結果は実APIから取得しますが、保存先はブラウザ内です。

紹介スポットなどのFirebase機能を確認するブランチでは、既存のAuth / Firestore Emulatorを起動したうえで `npm run dev:live -- --mode emulator --port 5193` を使います。登録済みデータを保持し、サンプルの再投入は不要です。本番Firebaseへの接続とは別です。

毎回の指定を省略する場合は、Git管理外の `.env.live.local` に `DRIVEPLUS_LIVE_PORT=5173` と、必要に応じて `DRIVEPLUS_LIVE_MODE=emulator` を記入します。起動ログのURLと実検索接続確認を確認してから、対象機能を操作します。起動スクリプトのない既存ブランチでは、元チェックアウトの `scripts/dev-live.mjs` を `node /path/to/original/scripts/dev-live.mjs --project "$PWD" --port 5173` として利用できます。

以下の自動テストは引き続きサンプル／通信モックを使います。実データでの確認結果と区別して報告してください。

```bash
npm run format:check
npm run build
npm run build:review
npm run verify:preview
CI=true PLAYWRIGHT_PORT=5176 npm run test:preview
CI=true npm run test:review
npm run test:report
```

`test:preview` はビルド済みの静的ファイルでVite previewを起動します。開発中にVite開発サーバーで確認する場合は `npm run test:e2e` を使います。PC・スマートフォン幅のChromiumと、スマートフォン幅のWebKitで操作フローを確認します。WebKitはPlaywrightのブラウザエンジンで、実機Safari・Androidの動作を保証するテストではありません。

起動中の開発サーバーから分離して確認する場合は、`CI=true PLAYWRIGHT_PORT=5175 npm run test:e2e`を使用します。CIでは既存サーバーを再利用せず、指定したポートで対象チェックアウトのアプリを起動します。

成功した各テストには「操作後の画面」を添付します。失敗した場合はスクリーンショットとPlaywrightの操作トレースを残します。HTMLレポートは`playwright-report/`、個別の実行成果物は`test-results/`です。これらはGitの追跡対象外です。

主要画面の一覧画像を更新する場合は、別ターミナルで`npm run dev`を起動したうえで`npm run capture:ui`を実行します。保存先は`docs/screenshots/`です。

## GitHubで結果を見る

PRのChecksからCI実行を開くと、各ステップの成功／失敗とログを確認できます。Artifactsの`playwright-report`をダウンロード・展開し、このプロジェクトで次のように開きます。

```bash
npx playwright show-report /path/to/extracted/playwright-report
```

掲載情報入力ツールの結果は別の `content-review-report` Artifactに保存します。ローカルでは `npx playwright show-report review-playwright-report` で確認できます。入力・テストには架空のデータを使い、実際の確認メモや許諾記録をリポジトリ・CI成果物へ含めないでください。

成功画面は各テストの添付から、失敗時の操作経過はトレースから確認できます。失敗時は`browser-failure-details`も保存します。Artifactsの保持期間は14日です。期間を超えて残す確認画像・要約は、PRに含めた`docs/`へのリンクとともにIssueへ記録します。

CIはPRと`main`更新で、固定したNode.js・ロックファイルを使い、整形、型チェック、ビルド、配信物検査、ビルド済みアプリのブラウザテストを実行します。すべて成功した場合だけ `static-preview-<SHA>` に配信ファイルを保存します。自動デプロイは行いません。設定・メタデータ・後日の配信手順は [静的検証版のガイド](docs/STATIC_PREVIEW.md) を参照してください。

依存関係の変更はDependabotが週次でPRを作り、同じ検証とレビューを通します。ランタイムを変更する場合は`.nvmrc`、`packageManager`、`engines`と起動手順をまとめて更新してください。

GitHubの「必須チェック」や承認人数はリポジトリ管理者の設定で決まります。このCI追加だけではマージ制限を変更しません。レビュー運用ではCI成功と担当者の確認後にマージしてください。

## 参照

地域・希望からの情報取得の最小検証は[検索検証の手順](docs/SPOT_SEARCH_PILOT.md)を参照します。`npm run research:demo` は無料の架空サンプル、`npm run research` はキー準備後に明示操作で実APIを利用する独立したローカル画面です。実APIキーはCIに登録しません。`npm run test:research` と `npm run test:research:ui` は外部APIを使わず検査します。

既存の「見つける」への接続は[Web検索の操作ガイド](docs/DISCOVERY_WEB_SEARCH.md)を参照します。`npm run test:discovery-search` は5178番のアプリと4183番の無料サンプルサーバーで、保存・出典・詳細まで検査します。4181番の実検索サーバーと利用回数には触れません。レポートは `discovery-search-report/`、CI Artifactも同名です。

- [Playwright：CIとHTMLレポート](https://playwright.dev/docs/ci-intro)
- [Node.js公式の配布情報](https://nodejs.org/dist/index.json)
- [actions/setup-node](https://github.com/actions/setup-node)
- [actions/upload-artifact](https://github.com/actions/upload-artifact)
