import XCTest

/// アプリを iOS のシミュレーターで動かし、同梱した画面とネイティブの部品 (自前のプラグイン) を通す。
/// `just app-e2e` (frontend/scripts/run-ios-e2e.ts) が、使い捨ての backend とユーザーを用意してから流す
/// (docs/mobile-app.md「シミュレーターでの自動テスト」)。
///
/// 外部のアカウントが要る所 (Google・LINE・Apple の承認、App Store での支払い) は、iOS やライブラリの
/// 画面が出るところまでを確かめ、キャンセルして戻れることを見る。
final class AppUITests: XCTestCase {
    private var app: XCUIApplication!

    private var web: XCUIElement { app.webViews.firstMatch }

    /// システムの通知 (Google の承認の確かめ・Apple Account へのサインインなど) は、アプリでなく
    /// SpringBoard が出す。
    private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchEnvironment["E2E_DISABLE_ANIMATIONS"] = "1"
        app.launch()
    }

    override func tearDownWithError() throws {
        app.terminate()
    }

    // MARK: - テスト
    // 前のテストのログインはキーチェーンに残る。各テストは始めに `startSignedOut` か `startSignedIn` を呼び、
    // 1つだけでも、どの順でも通るようにする。

    func testSignInWithPasswordAndAddRecord() throws {
        startSignedOut()
        try signInWithPassword()

        element("手動で入力...").tap()
        try fill(labelStartingWith: "上の血圧", "128")
        try fill(labelStartingWith: "下の血圧", "84")
        try fill(labelStartingWith: "脈拍", "66")
        element("登録").tap()

        XCTAssertTrue(
            web.staticTexts.containing(NSPredicate(format: "label CONTAINS '脈拍 66'")).firstMatch
                .waitForExistence(timeout: 15),
            "登録した記録が一覧に出ない\n\(app.debugDescription)")
    }

    func testGoogleSignInCanBeCancelled() throws {
        startSignedOut()
        element("Googleでログイン").tap()
        // GoogleSignIn は ASWebAuthenticationSession を使うので、開く前に iOS が確かめる。
        let alert = springboard.alerts.containing(
            NSPredicate(format: "label CONTAINS 'accounts.google.com'")
        ).firstMatch
        XCTAssertTrue(alert.waitForExistence(timeout: 20), "Google の承認の確かめが出ない")
        dismiss(alert, with: "キャンセル")

        assertBackOnSignIn()
    }

    func testLineSignInCanBeCancelled() throws {
        startSignedOut()
        element("LINEでログイン").tap()
        // LINE のアプリが無いので、LINE SDK はアプリの中に Safari の画面 (SFSafariViewController) を出す。
        let cancel = app.buttons["キャンセル"].firstMatch
        XCTAssertTrue(cancel.waitForExistence(timeout: 20), "LINE のログインの画面が出ない")
        cancel.tap()

        assertBackOnSignIn()
    }

    func testAppleSignInWithoutAccountShowsError() throws {
        startSignedOut()
        element("Appleでサインイン").tap()
        // テストのシミュレーターは Apple Account にサインインしていないので、iOS がサインインを求める。
        let alert = springboard.alerts.firstMatch
        XCTAssertTrue(alert.waitForExistence(timeout: 20), "Apple Account へのサインインを求める通知が出ない")
        dismiss(alert, with: "閉じる")

        let error = element("ログインできませんでした")
        XCTAssertTrue(error.waitForExistence(timeout: 15), "ログインできなかった旨が出ない")
        web.buttons["閉じる"].tap()
        assertBackOnSignIn()
    }

    func testPurchaseSheetCanBeCancelled() throws {
        try startSignedIn()
        openPurchaseDialog()

        // App Store から商品を引けると、価格が出て購入へ進める。
        let agree = element("同意して購入へ進む")
        XCTAssertTrue(agree.waitForExistence(timeout: 30), app.debugDescription)
        XCTAssertEqual(waitUntilGone(query("価格を読み込んでいます..."), timeout: 30), .completed, "App Store の価格が出ない")
        agree.tap()

        // StoreKit の購入は、サインインしていないシミュレーターでは Apple Account へのサインインから始まる。
        // ADR: StoreKit のテスト用の設定 (Products.storekit) は使わない。`xcodebuild test` では効かないことがある
        // (docs/mobile-app.md「シミュレーターでの自動テスト」)。
        let signIn = springboard.alerts.firstMatch
        XCTAssertTrue(signIn.waitForExistence(timeout: 30), "購入の画面が出ない")
        dismiss(signIn, with: "キャンセル")

        // キャンセルは失敗として扱わず、確かめのダイアログを開いたまま残す。
        XCTAssertTrue(agree.waitForExistence(timeout: 15), "キャンセルの後に確かめのダイアログが閉じた")
        XCTAssertTrue(agree.isHittable)
    }

    func testPurchaseTermsOpenInSafari() throws {
        try startSignedIn()
        openPurchaseDialog()

        // 新しいタブで開くリンクは、アプリの画面 (capacitor://localhost) でなく、サーバーのページを Safari で開く。
        element("利用規約").tap()
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 30), "利用規約が Safari で開かない")
        // アドレス欄はホスト名だけを出すので、開いたページの見出しで見る。
        let heading = safari.webViews.firstMatch.descendants(matching: .any)["利用規約"].firstMatch
        XCTAssertTrue(heading.waitForExistence(timeout: 30), "Safari が利用規約のページを開いていない\n\(safari.debugDescription)")
        app.activate()
    }

    // MARK: - 操作

    private func waitUntilGone(_ element: XCUIElement, timeout: TimeInterval) -> XCTWaiter.Result {
        let gone = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: element)
        return XCTWaiter().wait(for: [gone], timeout: timeout)
    }

    private func openPurchaseDialog() {
        element("ユーザーメニュー").tap()
        element("設定").tap()
        element("読み取りを購入...").tap()
    }

    /// 画面の要素を、種類を問わずラベルで探す。待たない。
    private func query(_ label: String) -> XCUIElement {
        web.descendants(matching: .any)[label].firstMatch
    }

    /// `query` の要素が現れるまで待ち、無ければテストを止める。
    @discardableResult
    private func element(_ label: String, timeout: TimeInterval = 30) -> XCUIElement {
        let found = query(label)
        if !found.waitForExistence(timeout: timeout) {
            XCTFail("「\(label)」が見つからない\n\(app.debugDescription)")
        }
        return found
    }

    /// SpringBoard の通知のボタンを押して閉じる。出てすぐのタップは届かないことがあるので、閉じるまで押し直す。
    private func dismiss(_ alert: XCUIElement, with button: String) {
        for _ in 0..<5 {
            // 前のタップで閉じかけていれば、押さずに閉じるのを待つ。
            let target = alert.buttons[button]
            if target.exists { target.tap() }
            if waitUntilGone(alert, timeout: 3) == .completed { return }
        }
        XCTFail("通知が閉じない\n\(springboard.debugDescription)")
    }

    private func fill(labelStartingWith label: String, _ value: String) throws {
        let field = web.textFields.matching(NSPredicate(format: "label BEGINSWITH %@", label)).firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 15), "「\(label)」の欄が無い\n\(app.debugDescription)")
        field.tap()
        field.typeText(value)
    }

    private func signInWithPassword() throws {
        let env = ProcessInfo.processInfo.environment
        let username = try XCTUnwrap(env["E2E_USERNAME"], "E2E_USERNAME が無い (just app-e2e で流す)")
        let password = try XCTUnwrap(env["E2E_PASSWORD"], "E2E_PASSWORD が無い (just app-e2e で流す)")

        let user = web.textFields.firstMatch
        XCTAssertTrue(user.waitForExistence(timeout: 30))
        user.tap()
        user.typeText(username)
        let pass = web.secureTextFields.firstMatch
        pass.tap()
        pass.typeText(password)
        web.buttons["ログイン"].tap()
        XCTAssertTrue(element("ユーザーメニュー").exists)
    }

    /// 起動した画面が出そろうのを待ち、ログインしているかを返す。
    private func isSignedIn() -> Bool {
        let menu = query("ユーザーメニュー")
        let signIn = web.buttons["ログイン"].firstMatch
        let deadline = Date().addingTimeInterval(30)
        while Date() < deadline, !menu.exists, !signIn.exists {
            _ = signIn.waitForExistence(timeout: 1)
        }
        XCTAssertTrue(menu.exists || signIn.exists, "起動した画面が出ない\n\(app.debugDescription)")
        return menu.exists
    }

    /// ログインした画面から始める。前のテストのログインが残っていれば、そのまま使う。
    private func startSignedIn() throws {
        if !isSignedIn() { try signInWithPassword() }
    }

    /// ログイン画面から始める。前のテストのログインが残っていれば、ログアウトする。
    private func startSignedOut() {
        guard isSignedIn() else { return }
        element("ユーザーメニュー").tap()
        web.descendants(matching: .any)
            .matching(NSPredicate(format: "label BEGINSWITH 'ログアウト'")).firstMatch.tap()
        let confirm = web.buttons["ログアウト"].firstMatch
        if confirm.waitForExistence(timeout: 5) { confirm.tap() }
        waitForSignIn("ログアウトできない\n\(app.debugDescription)")
    }

    private func waitForSignIn(
        _ message: @autoclosure () -> String, file: StaticString = #filePath, line: UInt = #line
    ) {
        XCTAssertTrue(
            web.buttons["ログイン"].firstMatch.waitForExistence(timeout: 15), message(), file: file, line: line)
    }

    private func assertBackOnSignIn() {
        waitForSignIn("ログイン画面に戻らない\n\(app.debugDescription)\n\(springboard.debugDescription)")
        XCTAssertFalse(query("ログインしています...").exists)
    }
}
