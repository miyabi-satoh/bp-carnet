# 動作環境

料金と購入の条件のページ (`frontend/src/lib/legal/ja/pricing.md`) と紹介のページに載せる動作環境と、その根拠。

載せるのは、自動テストを通した環境と、そこから同じに動くと類推できる環境だけにする。
類推できるのは、アプリが頼る層 (ブラウザー・WebView・Capacitor など) が公式に対応していて、アプリがその層を迂回していない環境。
載せない環境でも、入れる・開くのは止めない (最低の版は、使う機能が動く技術上の下限で決める)。

## 今の動作環境

| 載せる環境 | 自動テスト | 類推の根拠 |
| --- | --- | --- |
| ウェブ: Chrome の最新版 | E2E と単体テスト (Chromium) | テストそのもの |
| ウェブ: Edge の最新版 | なし | Chrome と同じ Chromium のエンジンで動く。アプリは Edge だけに分ける処理を持たない |
| ウェブ: Safari の最新版 | なし (下のアプリのテストが、同じ WebKit で画面を通す) | アプリが使う Web の機能は Safari 16.4 以降で揃う (下の「Web の機能の下限」) |
| アプリ: iOS・iPadOS 16.4 以降 | シミュレーターの UI テスト (`just app-e2e`。App Store に出す前に、その時の最新の iOS で流す。2026-12-11 に iOS 27.2 で通した) | 下の「アプリ (iOS) の層」 |

## Web の機能の下限

- Tailwind CSS v4 は Safari 16.4・Chrome 111 以降を前提にしている (<https://tailwindcss.com/docs/compatibility>「Browser support」)。
- それより新しい機能は使わないか、使えないときの代わりを持つ。新しい API を使うときは互換性の表 (MDN・caniuse) で Safari 16.4 にあるかを確かめる (例: `AbortSignal.any` は Safari 17.4 からなので使わない。`frontend/src/lib/api/client.ts`)。

## アプリ (iOS) の層

- WebView (WKWebView): iOS の版の WebKit で、上の「Web の機能の下限」が当たる。iOS 16.4 の WebKit は Safari 16.4 と同じ。
- Capacitor 8: iOS 15.0 以降に対応 (<https://capacitorjs.com/docs/v8/main/reference/support-policy>「Minimum Supported Platforms」)。
- 自前のプラグイン (`mobile/plugins/`) と、それが頼るライブラリ:
  - `native-login`: GoogleSignIn 10 と AppAuth (iOS 15 以降)、LINE SDK 5 (iOS 15.0 以降)、AuthenticationServices (iOS 13 以降)。
  - `app-store-purchase`: StoreKit 2 (iOS 15 以降)。
  - どちらも iOS の版による分岐 (`#available`) を持たない。UI テストが通る版と同じ道を、16.4 でも通る。
- UI テストで通すのは、ID とパスワードのログイン・記録の登録・Google と LINE のログインの画面を出してキャンセル・Apple のサインインで Apple Account が無いときの扱い・購入の画面を出してキャンセル。承認と支払いそのものは、外部のアカウントが要るので通さない。

## 載せない環境

- Firefox: 自動テストが無く、Chrome・Safari とエンジンが違う。Tailwind の前提 (Firefox 128 以降) を満たせば開けるが、載せない。
- Android のアプリ: 作っていない。Android はブラウザー (Chrome) で使う。
- iOS 16.4 より前: 画面の組み方 (Tailwind v4) が崩れる。
