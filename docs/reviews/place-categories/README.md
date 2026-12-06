# 名前で探した場所に、自分のカテゴリーを付けて保存する

Issue [#158](https://github.com/Greek-Academy/Let-s-go-anywhere/issues/158) のローカル確認用です。
名前検索から、訪問記録を作らずに「行きたい」へ追加できます。カテゴリーは複数選択・未指定で保存でき、保存後は詳細画面から編集できます。

画像と検索結果は架空のサンプルです。実在する場所の施設情報・所在地を確認したものではありません。

## 確認する3つの操作

1. [行きたい](http://127.0.0.1:5158/#/saved) →「場所を検索して行きたいに追加」→「高尾山」を検索。所在地を確認し、「自然」「アウトドア」を選んで保存する。「行ったところ」は増えません。
2. 再読み込み後に、保存した場所の詳細→「カテゴリーを編集」で変更する。未指定への変更・キャンセルも試せます。AIの特徴表示は本人のカテゴリーと別のままです。
3. 同じ場所を「行ったところ」に追加して評価を付け、カテゴリーを変更してから「行きたい」を解除する。訪問記録から詳細を開くと分類・評価が残り、記録日も変わりません。再びいいねしても分類を引き継ぎます。

おすすめは次回の通常検索の後に反映されます。分類の編集だけでは検索しません。通常の検索結果は引き続き上に表示され、プロフィールで選択中の趣味は変わりません。

| 分類を選ぶ                                 | 保存一覧                                                  |
| ------------------------------------------ | --------------------------------------------------------- |
| ![カテゴリーを複数選択](select-mobile.png) | ![本人のカテゴリーが表示された保存一覧](saved-mobile.png) |

| 編集する                             | 再読み込み後の詳細                                           |
| ------------------------------------ | ------------------------------------------------------------ |
| ![カテゴリーの編集](edit-mobile.png) | ![本人のカテゴリーとAIの特徴を分けて表示](detail-mobile.png) |

## 保存・共有・費用

- `WebSpot.manualCategories` に `values` と `updatedAt` を追加しました。AIの `tags`、検索時の `hobby / matchedHobbies`、施設の出典・確認状態とは別に扱います。
- 選択肢は既存の趣味・好みの17分類を共通化しています。選択数と、おすすめ検索へ送る上位3分類の上限は別です。
- 未編集の旧データは、`likedFor` が空配列の場合を含め従来の集計を維持します。本人が新たに未指定を保存した場合は、AIタグ、なければ検索時の趣味分類へ戻します。
- 最新の分類編集を同じ場所のいいね・訪問記録へ反映します。空の選択も更新日時と共に残し、古いコピーとの統合で解除したカテゴリーが復活しないようにします。
- いいね・訪問を一度だけ集計し、5段階評価を優先します。低評価・中立評価に分類を付けても、強い好みにはしません。
- 本人のカテゴリーをAPI応答から取り込まず、共有用データへも追加しません。端末内の既存保存方式を使います。壊れた保存データの保護は維持します。
- 設定・編集でAPIを呼ばず、自動再検索もしません。名前検索は既存の検索処理を使います。新しい有料サービスは追加していません。

## このworktreeでの起動

作業ディレクトリ：`/Users/seyamayoshihiko/orca/workspaces/letsgoanywhere/issue-158`

Node.js 24.20.0 / npm 11.19.0。このworktree内に `npm ci --no-audit --no-fund` で独立した `node_modules` を導入済みです。他のworktreeの依存関係へのリンクはありません。

以下を別々のターミナルで起動します。既に起動している場合は、同じポートで重複起動せず確認用URLを開いてください。

```bash
npm run research:demo -- --port 4158 --data-dir .local-research/issue-158-demo
```

```bash
DRIVEPLUS_SEARCH_BACKEND_PORT=4158 npm run dev -- --host 127.0.0.1 --port 5158 --strictPort
```

- フロントエンド：<http://127.0.0.1:5158/#/saved>
- 検索バックエンド：4158番、`--demo` の架空サンプル。APIキー・本番の検索サービス・Firebaseは使用しません。
- mainの4181番サーバーへ接続しません。5158番のブラウザ保存領域も他ポートと分かれます。
- Viteの監視対象からテスト成果物・検証用コピーを外しています。並行テストが生成するHTMLで、操作中のアプリが再読み込みされることを防ぎます。

## 検証

型チェック、アプリ／確認ツールのビルド、整形、配信物検証を実施しました。

```bash
npm run format:check
npm run build
npm run build:review
npm run verify:preview
npm run test:research
npm run test:public-search
npm run test:release-backup
env -u CI PLAYWRIGHT_PORT=5258 npm run test:preview -- --workers=2
CI=true PLAYWRIGHT_DISCOVERY_PORT=5358 PLAYWRIGHT_DISCOVERY_BACKEND_PORT=4258 npm run test:discovery-search
CI=true PLAYWRIGHT_REVIEW_PORT=4458 npm run test:review
```

2026-12-05のカテゴリー機能実装時の結果（後続の表示修正は下記）：

| 検証                                                         | 結果                                   |
| ------------------------------------------------------------ | -------------------------------------- |
| 型チェック・アプリビルド・確認ツールビルド・整形・配信物検証 | 成功                                   |
| アプリ全体のブラウザ検査                                     | 612件成功、復旧訓練3件スキップ（下記） |
| 検索連携                                                     | 216件成功                              |
| 確認ツール                                                   | 54件成功                               |
| 検索処理                                                     | 87件成功                               |
| 公開検索                                                     | 15件成功                               |
| バックアップ処理                                             | 9件成功                                |
| #159統合コピーの季節ロジック                                 | 9件成功                                |
| #159統合コピーの季節・カテゴリー・相互動作                   | 36件成功                               |

新規の分類テストはロジック10ケース×3構成と画面6ケース×3構成です。上記の全体／検索連携に含まれます。5158番での追加の手動相当確認でも、名前検索1回、分類変更後の再読み込み、保存1件・訪問0件、ページエラー0件を確認しました。テスト成果物のHTMLを生成しても、開いている確認画面が再読み込みされないことも確認済みです。

`test:preview` の復旧訓練3件は「コミット済みで変更のないビルド」を要求します。上記の全体検証時は未コミットだったため、ローカル実行ではスキップしました。`CI=true` で実行した際は、この前提条件で停止することを確認しました。配信物の `dirty` を偽装したり、検証条件を弱めたりしていません。コミット後のクリーンなビルドで実行する対象です。

検証はPC／スマホ幅のChromiumとスマホ幅のWebKitです。320px幅・文字拡大・キーボードフォーカス・キャンセル・保存保護も含みます。実機iPhoneと有料APIは未検証です。

## 趣味設定画面の表示修正

ローカル確認で報告された、趣味カードの途中に下部ボタンが重なる問題をWebKitでも再現しました。縮小表示するスマホ枠の中で `position: sticky` の位置がずれ、カードがボタンの下側にも見えていました。

`src/styles.css` の趣味設定専用ルールを変更し、趣味一覧だけをスクロールさせ、案内・次へ・スキップは下部の別領域に配置します。`tests/onboarding-layout.spec.ts` では画面サイズ3種類を各ブラウザで確認し、全10項目の選択、カードとボタンが重ならないこと、再読み込み後の選択維持、次画面への遷移を検証します。

確認先：<http://127.0.0.1:5158/#/onboarding/1>。再読み込みし、趣味一覧を下までスクロールして「写真」「車・ドライブ」を選べることを確認してください。

```bash
npm run build
env -u CI PLAYWRIGHT_PORT=5258 npm run test:preview -- tests/onboarding-layout.spec.ts tests/flows.spec.ts tests/navigation-accessibility.spec.ts --workers=2
```

修正後の結果：型チェック・ビルド・変更ファイルの整形チェックが成功。上記ブラウザテスト57件（新規9件・既存48件）が成功しました。5158番でもWebKitのPC表示で最下段まで選択でき、ボタンの下にカードがはみ出さないことを確認しています。

PR #159も `src/styles.css` を変更しますが、末尾への季節表示用ルール追加なので今回の修正箇所とは離れています。事前の3方向の差分比較と実際のマージの両方で、CSSに競合がないことを確認しました。

## カテゴリー編集ボタンの最終調整

「カテゴリーを編集」を「運転の準備を確認」と共通の `PrimaryButton` に変更しました。横幅いっぱい・高さ47px・文字13pxの緑色ボタンとし、鉛筆アイコンと上部の余白を追加しています。

型チェック・ビルド・整形チェックが成功し、カテゴリー関連のブラウザテスト18件も成功しました。5158番のChromium／WebKit画面でも、比較対象と幅・高さ・文字サイズが一致し、編集画面の表示とキャンセル後のフォーカス復帰が動作することを確認しています。

```bash
CI=true PLAYWRIGHT_DISCOVERY_PORT=5358 PLAYWRIGHT_DISCOVERY_BACKEND_PORT=4258 npm run test:discovery-search -- categories.spec.ts
```

ユーザーによるローカル動作確認でも問題がないことを確認済みです。

## PR #159を含むmainとの統合（2026-12-06）

GitHubから取得した `origin/main` は `0d81e9beb8129fa2db18c4380c4fa9f769fb0034`（PR #159のマージコミット）です。`94f25bc` を親に持つマージコミット `fdfd08b` でこの専用ブランチへ統合し、元の実装コミットを履歴に保持しています。ローカルmain・他のworktreeは変更していません。

- 競合は `WebSearchState.tsx` の先頭importの1か所です。`filterSeasonalResult`・`useJapanDate` とカテゴリー保存用ヘルパーを保持し、不要になった `withoutDriveTravel` のimportを除いて解消しました。
- `WebSpotDetail.tsx` は検索時の季節表示と保存記録の表示を維持し、その上で本人の最新カテゴリーを解決します。`placeIdentity.ts` は季節ごとの出典・推薦理由と、本人の分類の更新日時を独立して統合します。`webSearch.ts` は旧形式、季節情報付き、本人のカテゴリー付き、それらの併存を読み込めます。
- #159の最終修正 `04d9c00` も含みます。今年の状況・期間の優先、季節と通年の重複候補、地名と花見の判別を維持しています。
- `category-season-compat.spec.ts` を追加しました。カテゴリー編集と保存互換性、低評価の優先、季節終了後の除外、通年の推薦理由の維持、日付切り替え時の通常検索・好み検索、保存解除後の訪問記録への引き継ぎを検証します。日付変更やカテゴリー編集で検索リクエストが増えないことも確認します。
- 5158番の画面と4158番のサンプルバックエンドへ統合後のコードを反映済みです。名前検索・分類変更・再読み込み後の保持を確認し、保存1件・訪問0件、ページエラー0件・外部通信0件でした。

統合後の結果：型チェック・アプリ／確認ツールのビルド・整形・配信物検証が成功しました。今回はコミット済みのクリーンなビルドで、復旧訓練を含めスキップなしです。

| 検証                                 | 結果      |
| ------------------------------------ | --------- |
| アプリ全体のブラウザ回帰             | 624件成功 |
| 検索連携（季節×カテゴリー9件を含む） | 252件成功 |
| 確認ツール                           | 54件成功  |
| 検索バックエンド                     | 105件成功 |
| 公開検索（模擬API・ローカルD1）      | 16件成功  |
| バックアップ・復旧                   | 9件成功   |
| 写真処理（外部通信なし）             | 6件成功   |
| 駅データ取り込みの検証               | 2件成功   |

以下は本番API・本番Firebaseを使わない再実行手順です。

```bash
npm run format:check
npm run build
npm run build:review
npm run verify:preview -- --for-upload
CI=true PLAYWRIGHT_PORT=5258 npm run test:preview -- --workers=2
CI=true PLAYWRIGHT_DISCOVERY_PORT=5358 PLAYWRIGHT_DISCOVERY_BACKEND_PORT=4258 npm run test:discovery-search
CI=true PLAYWRIGHT_REVIEW_PORT=4458 npm run test:review
npm run test:research
npm run test:public-search
npm run test:release-backup
npm run test:photos
node --test scripts/import-stations.test.mjs
```

`--for-upload` は生成物の検査だけを行い、アップロードしません。公開検索のビルドも `--dry-run` で、デプロイは行いません。

## 変更ファイル

| 役割                           | ファイル                                                                                                                                                   |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 分類の選択肢・検証・優先順位   | `src/domain/placeCategories.ts`（新規）、`src/domain/preferenceQuery.ts`                                                                                   |
| 保存・解除・同じ場所の分類同期 | `src/domain/placeCategoryState.ts`（新規）、`src/domain/placeIdentity.ts`、`src/domain/visitedPlaces.ts`、`src/state/WebSearchState.tsx`                   |
| 保存データ互換性・好み集計     | `src/domain/webSearch.ts`、`src/domain/placePreferences.ts`                                                                                                |
| 名前検索の共通化               | `src/components/PlaceSearch.tsx`（新規）、`src/components/VisitedPlaceSearch.tsx`                                                                          |
| 分類表示・編集                 | `src/components/PlaceCategoryEditor.tsx`、`src/components/placeCategories.css`（新規）、`src/screens/Saved.tsx`、`src/screens/WebSpotDetail.tsx`           |
| 訪問記録への引き継ぎ           | `src/components/VisitButton.tsx`                                                                                                                           |
| 自動テスト                     | `tests/place-categories.spec.ts`、`tools/discovery-search/tests/categories.spec.ts`、`tools/discovery-search/tests/category-season-compat.spec.ts`（新規） |
| ローカル環境の分離             | `playwright.discovery-search.config.ts`、`vite.config.ts`                                                                                                  |
| 趣味設定の表示修正・回帰検査   | `src/styles.css`、`tests/onboarding-layout.spec.ts`（新規）                                                                                                |
| 操作・検証記録                 | この文書と画面画像4点                                                                                                                                      |

依存パッケージとロックファイルの変更はありません。PR #159統合後のコードをこのworktreeの専用ブランチからレビューに提出します。force push・PRのマージ・本番デプロイは行いません。
