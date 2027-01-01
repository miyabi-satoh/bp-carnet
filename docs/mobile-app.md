# モバイルアプリ (iPhone・iPad)

ウェブ版の SPA を Capacitor で包んだ iOS アプリ。
ウェブ版の仕組みは変えず、アプリ用の受け付け方をサーバーの横に追加している。
ビルドとシミュレータでの動かし方は DEVELOPMENT.md。

## 置き場所

- `mobile/ios`: Xcode のプロジェクト。`mobile/ios/App/App/public` (同梱する画面) は `cap sync` が `frontend/build` からコピーする生成物。
- `frontend/capacitor.config.ts`: Capacitor の設定。`ios.path` で `mobile/ios` を指す。
  - 設定とプラグインの依存は `frontend/package.json` の側に置く。Capacitor は `cap sync` を走らせる側の `package.json` からプラグインを探すため。
  - Capacitor の本体とプラグインは `frontend/node_modules` のソースからビルドする。Xcode で開く・ビルドする前に、`pnpm install` と `cap sync ios` (`just app-sync`) を済ませる。
  - Capacitor やプラグインを上げたら、`cap sync ios` が書く `mobile/ios/App/CapApp-SPM/` の `Package.swift`・`symlinks/capacitor-ios` と `mobile/plugins/*/Package.swift`、Xcode が解決し直す `Package.resolved` もコミットする。`just ci` の `ios-packages-check` が、どちらかの入れ漏れを止める。
- `mobile/plugins/native-login`: Google・LINE・Apple のログインを呼ぶ自前のプラグイン (Swift)。JS 側は `frontend/src/lib/native-login.ts`。
- `mobile/plugins/app-store-purchase`: アプリ内課金 (StoreKit 2)。JS 側は `frontend/src/lib/app-store-purchase.ts` (→ docs/payments.md)。
- `frontend/src/lib/native-app.ts`: アプリの中かどうかの判定と、ネイティブの機能の呼び分け。
- アプリの ID は `com.amiiby.bpcarnet`。対応は iOS 16.4 以降。
- iPhone は縦向きだけにする (`Info.plist` の `UISupportedInterfaceOrientations`)。横向きは高さが足りず、シートやフォームが画面に収まらないため。iPad はすべての向きに対応する (`~ipad`)。

## シミュレーターでの自動テスト

`just app-e2e` (`frontend/scripts/run-ios-e2e.ts`) が、使い捨ての backend とユーザーを用意し、その URL を埋め込んだアプリを iOS のシミュレーターで UI テスト (`mobile/ios/App/AppUITests`) に通す。
動作環境に載せるアプリのバージョンの根拠になる (docs/supported-environments.md)。

- 実行するのは App Store に出す前。アプリは画面を同梱するので、アプリの内容が変わるのはバージョンを出すときだけ。`just ci` と CI には入れない (macOS が要り、1回に5分ほどかかる)。
- 必要なもの: Xcode と、その Xcode と同じバージョンの iOS のシミュレーター (`xcodebuild -downloadPlatform iOS`)。バージョンがずれると、テストを動かす側が iOS のアクセシビリティを読み込めずに落ちる (Xcode 27.2 と iOS 27.0 で、2026-12-11)。
- 初めて起動したシミュレーターでは、テストからのアプリの起動がすべて「does not have a process ID」で落ちることがある (Xcode 27.2・iOS 27.2、2026-12-11)。同じシミュレーターで再実行すると通る。先にアプリを入れて一度起動しておいても防げなかった。
- シミュレーターは `IOS_SIMULATOR_ID` で選べる。なければ、いちばん新しい iOS の iPhone を使う。結果は `frontend/test-results/ios.xcresult`。
- 終わったら (落ちても、Ctrl-C で止めても)、公開版の画面 (`just app-sync` と同じ) にビルドし直す。テストの backend を指したままアーカイブしないため。ビルドし直しの途中の Ctrl-C でビルドし直しも止まる。ビルドし直せなかったとき (通知が出る) と、端末を閉じて止めたときは、`just app-sync` でビルドし直す。
- テストは iOS の画面 (通知のボタンなど) を日本語の名前で探すので、シミュレーターの言語が日本語でなければ、日本語にして起動し直す (戻さない。ふだん英語で使うシミュレーターなら、`IOS_SIMULATOR_ID` で別のものを選ぶ)。
- 通すもの:
  - ID とパスワードのログインと、記録の登録。
  - Google のログイン: iOS の確認 (ASWebAuthenticationSession) が出て、キャンセルで戻る。
  - LINE のログイン: LINE SDK の画面 (LINE のアプリがないので Safari の画面) が出て、キャンセルで戻る。
  - Apple のサインイン: Apple Account にサインインしていないシミュレーターで、iOS がサインインを求め、閉じるとログインできなかった旨を出す。
  - 購入: App Store から価格が引け、購入の画面 (Apple Account へのサインイン) が出て、キャンセルしても確認のダイアログが残る。
  - 購入の利用規約のリンクが Safari でサーバーのページを開く。
- 承認と支払いは、外部のアカウントが必要なので通さない。backend は、ボタンが出るよう仮の値で Google・LINE・Apple とアプリ内課金を有効にする。
- StoreKit のテスト用の設定 (`Products.storekit`) は使わない。`xcodebuild test` では効かず、本物の App Store に問い合わせることがある (Apple の開発者フォーラム 826971)。Xcode から手で動かすときの購入の確認に使う。

### アニメーションの終わりを待つ停止

XCTest は、操作の前後に、UIKit のアニメーションがすべて終わるのを 60 秒まで待つ。
iOS 27 では、キーボードが出るときなどに、始まりが2回・終わりが1回だけ届くことがあり、届くとその起動の間は数が合わないまま、操作のたびに 60 秒止まる ([ほかのアプリで通知を記録した調査](https://github.com/jubishop/groceries/pull/50))。
出力には「App animations complete notification not received」が続く。テストは落ちないので、1件に 17 分かかった回もあった (2026-12-23)。

- UI テストでは、アプリを環境変数 `E2E_DISABLE_ANIMATIONS=1` で起動し、UIKit のアニメーションを切る (`AppDelegate.swift`。Debug のビルドだけが読む)。
  - ログインと記録の登録のテストを、切る前と後で 15 回ずつ実行すると、UIKit が付けたアニメーションは 15 回の合計で 2,233 個から 0 個になった (iPhone 18 Pro のシミュレーター・iOS 27.3、2026-12-24)。切る前の 15 回でも停止は起きなかったので、停止の回数では比べていない。
  - ウェブの画面の CSS のアニメーションと、別のプロセスの画面 (iOS の通知・Safari) には効かない。
- 1件が 3 分を超えたら、xcodebuild がそのテストを失敗にし、残りのテストを続ける。全体の結果も失敗になる。
- 止まったテストがあれば、名前と回数を実行の最後に出す。

## 画面は同梱する

- 画面はアプリに同梱し、サーバーから読み込まない。通信が切れても画面は出る。
- コードは `frontend/` をウェブと共用し、ビルドだけを変える (`just app-sync`)。
- アプリの中かどうかは `Capacitor.isNativePlatform()` で見る (`isNativeApp`)。アプリの中では:
  - API の呼び先を公開 URL にする (`API_ORIGIN`)。`VITE_APP_API_ORIGIN` で開発用のサーバーに差し替えられる (`just app-sync-dev`)。
  - Service Worker を登録しない。
- 画面のオリジンは `capacitor://localhost` になる。サーバーから見ると別のサイトで、これが下の認証のつくりを決めている。

## 認証: Cookie の代わりにトークン

アプリの画面は別のサイトなので、`SameSite=Strict` のセッション Cookie は送られず、同一オリジンのチェック (docs/architecture.md「CSRF」) でも弾かれる。
そのためアプリはトークンで認証する。

- ログインが完了すると、サーバーはトークンを返す (`src/app_token.rs`)。
  - アプリはキーチェーンにしまい (`whenUnlockedThisDeviceOnly`。バックアップから別の端末へは移らない)、毎回 `Authorization: Bearer` で送る (`frontend/src/lib/api/client.ts`)。
  - サーバーは SHA-256 のハッシュだけを `app_tokens` に持つ (ユーザー・`session_generation`・作成日時・最終利用日時)。
- 失効はセッションとそろえる。
  - 最終利用から `[session] expiry_days` 日 (既定 30)。
  - パスワードの変更で `users.session_generation` がずれたとき。変更した端末のトークンだけは新しい世代に載せ替える。
  - 凍結・アカウントの削除 (`ON DELETE CASCADE`)・ログアウト (`POST /api/v1/app/auth/logout`)。
- `AuthUser` (`src/auth.rs`) は、`Authorization: Bearer` があればトークンで、なければセッションで判定する。両方あるときはトークンだけを見る。

### CORS と同一オリジンのチェック

- CORS は `capacitor://localhost` だけを許し、`Authorization`・`Content-Type`・`X-App-Version` を通す。Cookie は許さない (credentials なし)。
- preflight (OPTIONS) には、同一オリジンのチェックより外側の CORS の層で答える。
- `Origin: capacitor://localhost` のリクエストは、同一オリジンのチェックから外す。
  - ログインの入口はまだトークンを持たないので、トークンの有無ではなく出どころで見る。
  - アプリの WebView はサーバーの Cookie を送らず、ログインの証しはアプリが自分で付けるトークンだけなので、なりすましの操作に使われる Cookie がない。
- `Origin` は偽れるので、出どころの判定 (`app_token::is_from_app`) は表示を変えることとバージョンの確認にだけ使う。

## ログインの入口

`/api/v1/app/auth/...` (`src/api/app_auth.rs`)。
名寄せ・同意の記録・凍結や削除予約の扱いは、ウェブのログインと同じ処理を通し、最後にセッションの代わりにトークンを返す。
各方式の詳細は docs/authentication.md。

- ID とパスワード (`/app/auth/login`): ウェブと同じ照合とレートリミット。
- Google (`/app/auth/google`): Google Sign-In を offline モードで使い、サーバー用の認可コード (`serverAuthCode`) を受け取る。
  - 認可コードはウェブ用のクライアントに宛てて発行される。サーバーはウェブ用のクライアント ID・シークレットで引き換え、ウェブと同じく ID トークンで本人を確認する。
  - アプリには iOS 用のクライアント ID と、宛先のウェブ用のクライアント ID を埋め込む (どちらも秘密ではない)。
  - ID トークンをアプリから受け取って確認する形にしないのは、手元で署名を確認する必要が出るため。認可コードは使い捨てで、引き換えにシークレットが必要なので `nonce` も必要ない。
- LINE (`/app/auth/line`): LINE SDK の ID トークンを、ウェブと同じ LINE の検証エンドポイントで確認する。
  - SDK はリフレッシュトークンを渡さないので、一緒に受け取るアクセストークンを、退会や連携の解除のときの連携の取り消しに使う。
  - 保存する前に、アクセストークンの持ち主 (`/v2/profile`) が ID トークンの `sub` と同じか確認する。別の人のものを保存すると、その人の連携を取り消してしまうため。
- Apple (`/app/auth/apple`): iOS 標準の Sign in with Apple で得た認可コードを、`client_id` をアプリの Bundle ID にして引き換える (`redirect_uri` は付けない)。
  - 名前は最初の承認のときだけ Apple が渡すので、アプリが名・姓を一緒に送る。
  - アプリに `com.apple.developer.applesignin` の entitlement を付けている。ボタンは `/auth/providers` の `appleAppEnabled` で出す (ウェブの `appleEnabled` とは必要な設定が違う)。
- `nonce` (LINE・Apple): ID トークンの使い回しを防ぐ。
  - ログインを始めるたびにアプリが `POST /app/auth/nonce` で受け取り、SDK に渡す。サーバーは ID トークンの `nonce` と照らし、一度使ったら消す (`src/app_login_nonce.rs`。10分で切れ、プロセスのメモリにだけ持つ)。
  - Apple にはハッシュにせずそのまま渡す。サーバーが発行した値そのものと照らすため。

### メールのリンクを使う手続き

- サインアップ・パスワードの再設定・メールアドレスの変更は、メールのリンクがブラウザで開くので、ブラウザで完了してからアプリでログインしてもらう (Universal Links は作成しない)。
- アプリからの申し込みなら、メールのリンクに `app=1` を付ける (`src/api/email_link.rs`)。リンクの先の画面は、完了したらウェブのホーム画面やログイン画面へ進めず、アプリに戻るよう案内する。

## ネイティブの機能に替えるもの

WebView のままでは動かないものを、`frontend/src/lib/native-app.ts` で呼び分ける。

- 印刷: `window.print()` は何もしないので、iOS の印刷を呼ぶ `@capgo/capacitor-printer` の `printWebView` に替える。
- CSV の書き出し: ダウンロード (`a[download]`) は何もしないので、キャッシュのディレクトリにファイルを書き、共有シートで渡す。渡したらファイルを消す。取りやめたときは、共有シートで別の送り先を選び直せるので、次の書き出しかアプリの起動のときに消す (`clearSharedFiles`)。
- Google・LINE・Apple のログイン: ウェブのリダイレクトだとアプリの外の Safari が開いて戻れないので、上のネイティブの入口を使う。
- ステータスバー: 既定は端末の外観に従うので、画面のライト・ダークに合わせて `SystemBars.setStyle` で文字色を変える。
- 言語: `Info.plist` の `CFBundleDevelopmentRegion`・`CFBundleLocalizations` を `ja` だけにする。iOS はアプリが対応する言語から OS の部品 (写真の選択・共有シート・日付のピッカーなど) の言語を選ぶため。
- OCR 枠の買い足しは、アプリではアプリ内課金で売る。サーバーが受け付けないとき (`/ocr/status` の `appStoreTopupAvailable` が `false`) は導線を出さない (→ docs/payments.md)。
- ログイン画面の紹介ページ (`[server] intro_url`) へのリンクは、アプリには出さない。紹介ページはウェブでの買い足しを案内しており、アプリ内課金の外へ導くことになるため (App Review Guidelines 3.1.1)。

## 通信できないとき

- 画面は同梱なので出る。ログインの確認 (`/auth/me`) が届かなければ、ページの本文の代わりにつながらない旨と再試行のボタンを出す (`frontend/src/routes/+layout.ts` の `loadFailure`)。
- サーバーが 5xx を返したときも同じ形で出し、ログイン画面へは送らない。セッションやトークンは有効なままかもしれないため。ウェブも同じ。
- 登録・保存などの操作でサーバーから応答がなかったとき (時間の上限で打ち切ったときも) は、汎用の文でなく、通信の状態を確認するよう伝える (`frontend/src/lib/api/errors.ts` の `requestFailure`)。待っても直らず、何をすればよいかが分からないため。ウェブも同じ。

## 古いバージョンのアプリ

利用者が更新するまで古いバージョンが残るので、API を変えて合わなくなったバージョンには更新を促す。

- アプリは API の呼び出しに自分のバージョン (`CFBundleShortVersionString`) を `X-App-Version` で付ける。
- サーバーは、アプリからの `/api/` の呼び出しで、バージョンが `[mobile_app] min_version` より古いか、バージョンがないものを 426 (`app_update_required`) で断る (`src/app_version.rs`)。設定がなければ見ない。ウェブからの呼び出しは見ない。
- アプリは 426 を受けると、どの画面の代わりにも更新を促す画面を出す (`frontend/src/lib/app-update.svelte.ts`)。
- 断りの応答にもアプリが読めるよう、この層は CORS の層の内側に置いている。
