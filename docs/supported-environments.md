# 動作環境

料金と購入の条件のページ (`frontend/src/lib/legal/ja/pricing.md`) と紹介のページに載せる動作環境と、その根拠。

載せるのは、自動テストを通した環境と、そこから同じに動くと類推できる環境だけにする。
類推できるのは、アプリが頼る層 (ブラウザー・WebView・Capacitor など) が公式に対応していて、アプリがその層を迂回していない環境。
載せない環境でも、入れる・開くのは止めない (最低のバージョンは、使う機能が動く技術上の下限で決める)。

## 現在の動作環境

| 載せる環境 | 自動テスト | 類推の根拠 |
| --- | --- | --- |
| Web: Chrome の最新版 | E2E と単体テスト (Chromium) | テストそのもの |
| Web: Edge の最新版 | なし | Chrome と同じ Chromium のエンジンで動く。アプリは Edge だけに分ける処理を持たない |
| Web: Firefox の最新版 | E2E (Firefox。`frontend/playwright.config.ts` の `e2e-firefox`) | テストそのもの。Android の Firefox も同じエンジン (Gecko) で動く。iPhone・iPad の Firefox は WebKit で動くので、Safari の行が当たる |
| Web: Safari の最新版 | なし (下のアプリのテストが、同じ WebKit で画面を通す) | アプリが使う Web の機能は Safari 16.4 以降で揃う (下の「Web の機能の下限」) |
| アプリ: iOS・iPadOS 16.4 以降 | シミュレーターの UI テスト (`just app-e2e`。App Store に出す前に、その時の最新の iOS で実行する。2026-12-11 に iOS 27.2 で通した) | 下の「アプリ (iOS) の層」 |

## Web の機能の下限

- Tailwind CSS v4 は Safari 16.4・Chrome 111・Firefox 128 以降を前提にしている (<https://tailwindcss.com/docs/compatibility>「Browser support」)。
- それより新しい機能は使わないか、使えないときの代わりを持つ。新しい API を使うときは互換性の表 (MDN・caniuse) で Safari 16.4・Firefox 128 にあるかを確認する (例: `AbortSignal.any` は Safari 17.4 からなので使わない。`frontend/src/lib/api/client.ts`。View Transitions は Firefox 144 からなので、ないときは動きを付けずに開閉する。`frontend/src/lib/components/photo-lightbox.svelte`)。

## アプリ (iOS) の層

- WebView (WKWebView): iOS のバージョンの WebKit で、上の「Web の機能の下限」が当たる。iOS 16.4 の WebKit は Safari 16.4 と同じ。
- Capacitor 8: iOS 15.0 以降に対応 (<https://capacitorjs.com/docs/v8/main/reference/support-policy>「Minimum Supported Platforms」)。
- 自前のプラグイン (`mobile/plugins/`) と、それが頼るライブラリ:
  - `native-login`: GoogleSignIn 10 と AppAuth (iOS 15 以降)、LINE SDK 5 (iOS 15.0 以降)、AuthenticationServices (iOS 13 以降)。
  - `app-store-purchase`: StoreKit 2 (iOS 15 以降)。
  - どちらも iOS のバージョンによる分岐 (`#available`) を持たない。UI テストが成功するバージョンと同じ道を、16.4 でも通る。
- UI テストで通すのは、ID とパスワードのログイン・記録の登録・Google と LINE のログインの画面を出してキャンセル・Apple のサインインで Apple Account がないときの扱い・購入の画面を出してキャンセル・購入の利用規約を Safari で開く。承認と支払いそのものは、外部のアカウントが必要なので通さない。

## E2E で Firefox だけ違う所

E2E は Chromium と Firefox で同じシナリオを実行する。Firefox で外す・確認の仕方を変えるのは、Playwright の道具の都合だけで、アプリはブラウザーで分ける処理を持たない。

- Playwright の Firefox はスマホの端末定義 (`isMobile`) を持たないので、デスクトップの定義に Pixel 7 の画面の大きさとタッチを重ねる。
- 2本指の拡大は、Chromium の CDP でしか送れないので Chromium だけで実行する。拡大は Pointer Events だけで組んでいる (`frontend/src/lib/photo-zoom.svelte.ts`)。
- クリップボードは、読み取りの許可を与えられないので、書き込んだ文字列を控えて確認する (`frontend/e2e/line-login.e2e.ts`)。

## 載せない環境
- Android のアプリ: 作成していない。Android はブラウザー (Chrome) で使う。
- iOS 16.4 より前: 画面の組み方 (Tailwind v4) が崩れる。
