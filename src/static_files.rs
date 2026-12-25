//! SvelteKit (SPA) のビルド成果物の配信。

use axum::{
    extract::State,
    http::{HeaderName, HeaderValue, StatusCode, Uri, header},
    response::{IntoResponse, Response},
};
use rust_embed::RustEmbed;

use crate::security_headers;
use crate::seo;
use crate::state::AppState;

/// `frontend/build/` は SvelteKit (adapter-static, SPA fallback: `index.html`) の
/// ビルド成果物を配置する場所。release ビルド時にバイナリへ埋め込まれる
/// (debug ビルドではディスクから直接読む)。
///
/// ADR: `.woff` を除く。fontsource の CSS は woff2 と woff の両方を参照するが、woff は
/// woff2 非対応ブラウザ向けの互換ファイルで、現行ブラウザは読まない。日本語フォント
/// (M PLUS Rounded 1c) は1ウェイトあたり woff2 だけで約1.6MBあり、両形式を埋め込むと
/// 実行ファイルが倍近く膨らむため、実際に使われる woff2 のみを埋め込む。
#[derive(RustEmbed)]
#[folder = "frontend/build/"]
#[exclude = "*.woff"]
struct Assets;

const INDEX_HTML: &str = "index.html";

const X_ROBOTS_TAG: HeaderName = HeaderName::from_static("x-robots-tag");

/// API 以外の全リクエストを受けるフォールバックハンドラ。
/// - 埋め込みアセットに一致するパスがあればそれを返す
/// - 一致しなければ SPA のエントリーポイントとして index.html を返す
///
/// index.html には、パスに応じた検索エンジン向けのタグを差し込む (`seo`)。
/// 存在しないパスも 200 で index.html を返すため、noindex で索引から外す。
pub async fn handler(State(state): State<AppState>, uri: Uri) -> Response {
    let request_path = uri.path();
    let path = request_path.trim_start_matches('/');
    let path = if path.is_empty() { INDEX_HTML } else { path };

    let analytics = !state.cloudflare_analytics_token.is_empty();
    // `/index.html` の直接の要求は、SPA の枠としてほかのパスと同じに扱う (索引の対象は `/`)。
    match Assets::get(path).filter(|_| path != INDEX_HTML) {
        Some(file) => serve(path, file, analytics),
        None => match Assets::get(INDEX_HTML) {
            Some(file) => serve_index(&state.public_url, request_path, file, analytics),
            None => StatusCode::NOT_FOUND.into_response(),
        },
    }
}

pub async fn sitemap(State(state): State<AppState>) -> Response {
    (
        [
            (header::CONTENT_TYPE, "application/xml"),
            (header::CACHE_CONTROL, "no-cache"),
        ],
        seo::sitemap(&state.public_url),
    )
        .into_response()
}

pub async fn robots(State(state): State<AppState>) -> Response {
    (
        [
            (header::CONTENT_TYPE, "text/plain; charset=utf-8"),
            (header::CACHE_CONTROL, "no-cache"),
        ],
        seo::robots(&state.public_url),
    )
        .into_response()
}

/// index.html を、`request_path` 向けのタグを `</head>` の前に差し込んで返す。
/// 毎回の文字列の組み立ては 20KB 足らずで、キャッシュするほどの費用ではない。
fn serve_index(
    public_url: &str,
    request_path: &str,
    file: rust_embed::EmbeddedFile,
    analytics: bool,
) -> Response {
    let Ok(html) = std::str::from_utf8(&file.data) else {
        return serve(INDEX_HTML, file, analytics);
    };
    let tags = seo::head_tags(public_url, request_path);
    // CSP のハッシュは差し込む前の index.html から求めるので、差し込むタグにスクリプトがあると止められる。
    debug_assert!(!tags.contains("<script"), "差し込むタグにスクリプトがある");
    let body = seo::inject(html, &tags);
    let mut response = (
        [
            (header::CONTENT_TYPE, "text/html".to_string()),
            (header::CACHE_CONTROL, "no-cache".to_string()),
        ],
        [(
            header::CONTENT_SECURITY_POLICY,
            // 差し込む前の index.html から求める。差し込むタグに紛れ込んだスクリプトまで許さないため。
            security_headers::page_csp(Some(html), analytics),
        )],
        body,
    )
        .into_response();
    if seo::is_noindex(request_path) {
        response
            .headers_mut()
            .insert(X_ROBOTS_TAG, HeaderValue::from_static("noindex"));
    }
    response
}

/// 画面の CSP は、index.html 以外のファイルにも付ける。Service Worker の中の通信は、そのスクリプトの応答の
/// CSP に従うため (docs/architecture.md「セキュリティヘッダー」)。
fn serve(path: &str, file: rust_embed::EmbeddedFile, analytics: bool) -> Response {
    let mime = mime_guess::from_path(path).first_or_octet_stream();
    let cache_control = if path.starts_with("_app/immutable/") {
        // content-hash 付きファイルは恒久キャッシュ可能
        "public, max-age=31536000, immutable"
    } else {
        // index.html など、更新をすぐ反映したいもの
        "no-cache"
    };

    (
        [
            (header::CONTENT_TYPE, mime.as_ref().to_string()),
            (header::CACHE_CONTROL, cache_control.to_string()),
        ],
        [(
            header::CONTENT_SECURITY_POLICY,
            security_headers::page_csp(None, analytics),
        )],
        file.data,
    )
        .into_response()
}
