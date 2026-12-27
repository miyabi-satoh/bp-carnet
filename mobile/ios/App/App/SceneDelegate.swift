import UIKit

// ここに scene(_:openURLContexts:) や scene(_:continue:) を書くと、App.swift の onOpenURL などが呼ばれなくなる
// (Google・LINE のログインから戻れなくなる)。
class SceneDelegate: UIResponder, UIWindowSceneDelegate {}
