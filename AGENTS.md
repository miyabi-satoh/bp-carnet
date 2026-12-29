# AGENTS.md

## プロジェクトルール

- 要件・仕様・運用のルールは、このリポジトリに置いていない。

## コードの規約

フォーマッタ・リンタ (`just ci`) が強制しないが、このコードベースが既に採用している書き方。新規実装は既存コードの中の似た処理を探し、その書き方に合わせること。

- コメントと生成物 (`openapi.json` など) から指す文書は、このリポジトリの中のもの (`docs/<テーマ>.md`・`DEVELOPMENT.md`・`AGENTS.md`) だけにする。

### コメント

共通の「ドキュメント・コメントの書き方」に、このリポジトリでは次が加わる。

- 定数のdocコメントの例は `src/api/records.rs` の `MAX_IMPORT_RECORDS`、「なぜ」を書くdocコメントの例は同じファイルの `stored_local_datetime`。

### Backend (Rust)

- **エラー型**: `AppError` (`src/error.rs`) の1箇所に集約する。バリアントは実際にそれを生成する箇所ができた時点で追加する (投機的に増やさない、`src/error.rs` の `AppError` のdocコメント)。各バリアントは `status_and_code()` で `(StatusCode, 機械可読なcode文字列)` に対応させる。この `code` は frontendが表示文言を引くための契約なので、変更時はfrontend側の対応 (→ i18nの節) も確認する。
- **エラーのログ**: tracing のエラー欄は `error = %error_chain_line(&err)` (`src/lib.rs`) で書く。`%err` (Display) だと原因が落ち、`?err` (Debug) は長く詳しさがまちまちなため。
- **リクエスト抽出**: 生の `axum::extract::{Json,Path,Query,Multipart}` は使わず、`AppJson`/`AppPath`/`AppQuery`/`AppMultipart` (`src/error.rs`) を使う。抽出失敗時も共通のエラーenvelopeで返すため。
- **API定義**: 各ハンドラに `#[utoipa::path]` を付け、ステータスコードごとに日本語で説明を書く (`src/api/records.rs` の各ハンドラが例)。JSONフィールドは `#[serde(rename_all = "camelCase")]` でcamelCaseにする。リクエスト/レスポンスの型を変更したら `just api-types` を実行し、生成される `openapi.json`・`frontend/src/lib/api/schema.d.ts` の差分もコミットする (frontendの型がAPIの実装と静かに乖離しないようにするため)。
- **可視性**: `src/lib.rs` のモジュールは、crate の外 (`main.rs`・`tests/`) から使うものだけ `pub mod` にし、それ以外は `pub(crate) mod` にする。テストでしか使わない項目には `#[cfg(test)]` を付ける (付けないと本体ビルドで dead_code になる)。
- **DB操作**: `sqlx::query!`/`query_scalar!` 等のコンパイル時検査マクロを使う。SQLを変更したら `just sqlx-prepare` を実行し `.sqlx/` の差分もコミットする。
- **マイグレーション**: main に入れたものは、コメントも含めて書き換えない。チェックサムが変わり、適用済みの本番が起動に失敗するため。コメントの文書の参照などは、書いた当時のもの。
- **テスト**: 実装ファイル内に `#[cfg(test)] mod tests` で同居させる。DBが絡むテストは `#[sqlx::test]` を使う (`src/auth.rs` の `mod tests` が例)。`.unwrap()` ではなく `.expect("失敗理由")` を使う (失敗理由は英語・日本語のどちらでもよく、揃えない)。テスト名は `authenticate_succeeds_with_correct_password` のように、何を検証しているかが読んで分かる文にする。
- **テストの置き場所**: 共通の「テストの層」を、このリポジトリでは次のとおり守る。
  - ルールの内容 (値域・振り分け・紐付けの規則・退会予約の起点など) は、その処理の `#[cfg(test)] mod tests` で確認する。
  - `tests/api/` は HTTP を通す統合テスト。
  - すべての API にかかる守り (認証・権限・CSRF) は、`tests/api/guards.rs` の API の一覧の表で実行する。

### Frontend (Svelte)

- 双方向バインディングは `bind:value` (または `bind:value={getter, setter}`) を使う。`value={x} onchange={...}` のような手動同期で代替しない。
- shadcn-svelte由来のコンポーネントをラップする場合、`type Props = ButtonProps & {...}` のように既存Propsを拡張し、使わないpropsは `...restProps` でそのまま下層に渡す (`frontend/src/lib/components/loading-button.svelte` が例)。
- shadcn-svelte の部品 (`frontend/src/lib/components/ui/`) を直すときは、取得し直し (`shadcn-svelte add`) で上書きされて消えることを考えに入れ、直した所に理由をコメントで残す。
- `bind:this` と命令的なメソッドで開くダイアログ・シートは、開くメソッドを `show(...)` にそろえる。shadcn-svelte の `Dialog.Trigger` (開くボタンの部品) と名前がぶつからず、HTML の `<dialog>.show()` と同じ語で読めるため。引数の有無で名前は変えない (`show()`・`show(target)`)。
- 応答待ちの表示は `loading-indicator.svelte` (画面・ダイアログ本文) と `loading-button.svelte` (操作の送信待ち) を使う。スピナーは shadcn-svelte の `ui/spinner` だけを使い、`animate-spin` を直接書いた自前のスピナーを作成しない。
  - 設定画面の一覧行のように、ボタンコンポーネントでは見た目を作成できない場所は例外とし、その要素に `aria-busy` を付けて中に `Spinner` を置く (`routes/settings/+page.svelte` のCSVエクスポートが例)。
- 入力欄の検証は、ブラウザに任せられるものは任せる。
  - 必須は欄の `required` (`aria-required` は使わない)。最小文字数を決めている欄には `minlength` を付ける (確認入力の欄には付けない。長さは元の欄で止まるため)。
  - `maxlength` は付けない。貼り付けたときに黙って切られるため、上限は自前のエラーで伝える。
  - フォームに `novalidate` は付けない。未入力はブラウザの吹き出しに任せる。
  - 自前のエラー (`field-error-list.svelte`) は、ブラウザで表せない検証に使う。値域 (収縮期 60〜260 等)・欄をまたぐ検証 (収縮期 > 拡張期)・確認入力の一致・文字数の数え方が違うもの (ブラウザは UTF-16 の単位)。
  - 例外: 取り込みの行を直すシート (`import-row-sheet.svelte`) は、開いた時点から必須のエラーも自前で出す。一覧の「要確認」と同じ判定を使うため。送信しようとするとブラウザの吹き出しも出て、同じことを二度伝える。
  - 吹き出しがブラウザの表示言語で出ること (ページの `lang` に従わない) と、ブラウザが送信を止める間は自前のエラーが同じ送信で出そろわないことは、受け入れる。
- Tailwind の任意値クラスで数値を直接書かない (`text-[13px]` 等)。数値指定のクラスが増えると収拾がつかなくなるため、デザインの寸法とぴったり合わせず、定義済みクラス (`text-sm`・`gap-4` 等) から近いものを選ぶ。定義済みクラスで吸収できる 1〜2px の差は、デザインとの不一致として扱わない。shadcn-svelte 由来のコードと、`calc()`・`dvh`/`vh` のように定義済みクラスで表せないものは除く。
  - `pnpm run lint` の `frontend/scripts/check-tailwind-arbitrary.ts` が、数値に限らず任意値 (`h-(--x)`・`grid-cols-[1fr_auto]` など) と任意プロパティ (`[mask-type:luminance]`) を止める。`data-[state=open]:` のような任意値の variant と、`calc()`・`dvh`/`vh`・`inherit` の値は通す。shadcn-svelte の部品 (`components/ui/`) は対象外。
  - 色も任意値で書かない (`bg-[#06C755]` 等)。`layout.css` のトークンにする。ブランドの指定色のようにテーマで変えない色も同じ。
  - 画面の端の帯 (safe area) を避ける余白は、`env()` を直接書かず `layout.css` のユーティリティ (`pt-safe-*`・`pb-safe-*`・`pb-safe-max-*`・`px-safe`・`top-safe`・`h-safe-top`) を使う。
- 使い方のページの画像 (`help.e2e.ts` で撮る画面) に写る見た目や文言を変えたら、`just help-shots` で撮り直し、画像の差分も同じ PR でコミットする。撮った日の日付が写る画像があり、撮るたびに差分が出るので、機械の検査では見張れない。

### 画面

画面は `ui-preferences` skill に従う。このリポジトリでの差は次のとおり。

- 題・ボタン・ラベルなどの短い文は、`layout.css` が要素と部品 (`data-slot`) で文節の切れ目で折る (`word-break: auto-phrase`)。タグや部品で決まらない短い文 (一覧の行のリンクなど) は、ユーティリティの `break-phrase` を付ける。説明文・本文には付けない。
- 書き出しと読み込みのボタンは、体言止めにせず「CSVファイルへ書き出す」「ファイルから読み込む...」にする。macOS のアプリのメニューが「書き出す」「読み込む」の形で、体言止め (「書き出し」) は見慣れないため。

`ui-preferences` の合格条件の「機械が見る」項目は、次の検査が見る (見る範囲と理由は各ファイルの冒頭)。

- `pnpm run lint` の `frontend/scripts/check-wording.ts`: 括弧・外来語の語末の長音。
- 単体テストの `frontend/src/lib/messages.spec.ts`: 数字と単位の間の空白。
- `pnpm run lint` の `frontend/scripts/check-markup.ts`: `text-wrap: balance`・`pretty`・`word-break: auto-phrase` (`break-phrase` を含む)・`placeholder`。auto-phrase・placeholder を使うときは、スクリプトの中のそれぞれの許可リスト (`ALLOWED_AUTO_PHRASE`・`ALLOWED_PLACEHOLDERS`) に追加する。
- アイコンと文字の縦のずれ (`ui-preferences` skill の `scripts/measure-icon-text.mjs`) は、画面を撮って測るので lint に入れない。アイコンと文字を並べる所を作成する・変えたときに実行する。

### E2E (Playwright)

画面の操作はページオブジェクト (`frontend/e2e/pages/`) に置き、テストは「何を確かめるか」だけを書く。
画面の構成が変わったときに直す場所を1か所にするため。`home-page.ts` と `photo-page.ts` が例。

- 画面ごとに1クラス (`HomePage`・`PhotoPage`)。コンストラクタは `page` だけを受け取り、テストの中で `new` する。
- 複数の画面に出る部品 (記録フォームのシート・期間の切り替え・離れる前の確認など) は、部品のクラスにして画面のクラスから持つ。
  - 部品のクラスの名前とファイル名は、対応する Svelte コンポーネントに合わせる (`bp-stats-summary.svelte` → `BpStatsSummary`)。コンポーネントに分かれていない部品 (ヘッダー) は、置き場所から名前を付けてコメントに書く (`LayoutHeader`)。
  - テストから部品を直接 `new` しない。部品を使う画面には、画面のクラスを作成する。
  - 部品のコンストラクタは、`page` のほかに、置かれた画面ごとに違うもの (見出しの文言・相手のユーザーなど) を受けてよい (`LeaveConfirmDialog`)。
- 要素は `Locator` を返す getter (引数が必要なものはメソッド) にする。部品の外枠 (`root`) は readonly のフィールドでよい。
  - 探し方 (`getByRole` と `ja.*` の文言) はページオブジェクトの中にだけ書く。
  - ただし、次の2つはテストに書いてよい。取り出した要素の中の文言を確認するもの (`row.getByText(ja.import_rows_fixed_badge)`) と、画面全体での件数を確認するもの (`page.getByRole('alertdialog')` が0件、同じ文言が1件だけ)。
  - 一覧の行のように、テストが取り出した要素を引数に受け取るメソッドはよい (`ImportRows.fixSystolic(row, ...)`)。
- 操作は画面の言葉のメソッドにする (`openAddSheet`・`pickPhoto`)。
  - シート・ダイアログを開く操作は、その部品のオブジェクトを返す。別の画面へ移る操作は、移った先の画面のオブジェクトを返す。移った先の URL を確認するのが目的のテスト (ログインしていないと戻される、など) は、テストで `page.goto`・`page.waitForURL` してよい。
  - 操作を続けるための待ち (ページの移動、画面が出そろう・閉じるまでの `expect(...).toBeVisible()`/`toBeHidden()`) は中で完了させてよい。
  - ただし API の応答を確認する操作と画面移動が重なるところ (取り込みの確定・写真からの登録) は、応答の待ち・検査と `waitForURL` をテストに並べて書き、ページオブジェクトはクリックまでを持つ。同じ確認画面を CSV と写真で共有していて移動先が違い、確認したい応答 (成功・409) もテストごとに違うため。
- 結果の確認 (`expect`) はテストに書く。
- API での準備・モック・撮影 (`takeHelpShot`) はテスト側に残す (`api-helpers.ts`・`ocr-mocks.ts`・`help-shots.ts`)。

### i18n (Paraglide)

基盤は docs/architecture.md「表示言語 (i18n)」。ここではキーの命名規則と、本文・ロケールの扱いを定める。

- キーはフラットな snake_case にする (Paraglide のメッセージキーがそのまま関数名になるため、ネストしたオブジェクトは使わない)。
- 命名パターンは `<画面 or コンポーネント名>_<要素>_<種別>`。ただし複数の画面・コンポーネントで同じ文言を使うものは、横断プレフィックスにまとめて重複させない (`error_` のほか、記録の項目ラベルは `record_`、汎用の操作ラベルやユーザーID・パスワードの欄のように画面をまたぐ文言は `common_`)。
  - まとめるのは、意味が固定の語 (提供元名・区切りの「・」など) と、同じ部品・処理が使う文言。見出しやエラー文のように、画面の文脈で訳が分かれうるものは、文言が同じでも画面ごとのキーのままにする。
  - 画面名は route名 (`login`・`report` 等) かコンポーネント名を使う。
  - 種別のサフィックス例: `_label`・`_button`・`_title`・`_description`・`_error_title`・`_error_description`
  - 例: `login_forgot_password_link`・`report_print_button`・`import_preview_confirm_button`
- API エラーの表示文言のキーは `error_<code>` にし、`AppError::status_and_code()` が返す `code` (`src/error.rs`) とそのまま対応させる (`not_found` → `error_not_found`)。個々の API 呼び出し側で文言を個別に用意しない。
  - `code` を追加したら、`frontend/src/lib/api/errors.ts` の `ERROR_CODES` と `MESSAGES` にも追加する。一覧にない `code` は `error_generic` で表示される。
- 通して読む文章 (規約類・使い方の本文) はキーにせず、言語ごとの Markdown に書き、mdsvex でコンポーネントにする (`#lib/legal/<言語>/*.md`・`#lib/help/<言語>/*.md`)。
  - 本文の中のボタン名など、画面の文言は `{m.xxx()}` で差し込み、コピーしない。Markdown は型検査の対象外なので、打ち間違いは本文を描くテスト (`help.spec.ts`) で検出する。
- 日付の書式 (`toLocaleString` 等・`Intl.*`) や並べ替え (`localeCompare`) に渡すロケールは、`'ja-JP'` と直書きせず `getLocale()` (`#lib/paraglide/runtime.js`) を使う。言語を追加したときに表示言語に追従させるため。
  - 表示に使わない書式 (日時の部品を取り出すための `'en-US'` など) は対象外。

## Codex レビューの依頼

依頼文で対象から外す生成物は `openapi.json`・`frontend/src/lib/api/schema.d.ts`・`.sqlx/**`・`frontend/src/lib/components/ui/**`・`frontend/static/third-party-licenses/**`・`frontend/static/help/**` (使い方の画像)・`mobile/ios/App/CapApp-SPM/Package.swift`・ロックファイル (`Cargo.lock`・`frontend/pnpm-lock.yaml`・`Package.resolved`)。
