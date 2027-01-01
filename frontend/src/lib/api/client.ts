import createClient from 'openapi-fetch';
import { adminVerification } from '#lib/admin-verification.svelte.js';
import { appUpdate } from '#lib/app-update.svelte.js';
import { errorCode, type ErrorCode, NoResponseError } from '#lib/api/errors.js';
import { gotoIgnoringBusy } from '#lib/leave-guard.svelte.js';
import { loginUrlFrom } from '#lib/login-next.js';
import type { paths } from '#lib/api/schema.js';
import { API_ORIGIN, appToken, appVersion, isNativeApp } from '#lib/native-app.js';

/** 問い合わせを打ち切るまでの時間。サーバーが応えないまま待ち続け、読み込み中から抜けられなくなるのを防ぐ。 */
const REQUEST_TIMEOUT_MS = 30_000;
/** Gemini で読み取る問い合わせは、サーバーが Gemini を待つ上限 (90秒、src/ocr.rs) より長く待つ。 */
const OCR_TIMEOUT_MS = 120_000;
/** Gemini で読み取る問い合わせ (写真・ファイル・表の列の見分け)。 */
const OCR_PATHS: ReadonlySet<string> = new Set([
	'/api/v1/ocr',
	'/api/v1/ocr/document',
	'/api/v1/ocr/table-columns'
]);

/** `timeoutMs` で打ち切る `fetch`。打ち切ったときも、通信エラーと同じく
 * `NoResponseError` で reject する (画面は通信の確認を促す)。
 * ADR: `AbortSignal.any` は使わない。アプリは iOS 16.4 から動かすため (Safari 17.4 から)。 */
async function fetchWithTimeout(input: Request, timeoutMs: number): Promise<Response> {
	const controller = new AbortController();
	const abort = () => controller.abort();
	const timer = setTimeout(abort, timeoutMs);
	if (input.signal.aborted) abort();
	else input.signal.addEventListener('abort', abort, { once: true });
	try {
		return await fetch(new Request(input, { signal: controller.signal }));
	} catch (error) {
		throw new NoResponseError('no response from the server', { cause: error });
	} finally {
		clearTimeout(timer);
		input.signal.removeEventListener('abort', abort);
	}
}

function timeoutFor(path: string): number {
	return OCR_PATHS.has(path) ? OCR_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
}

// openapi.json のパスは `/api/v1/...` を含む (backend 側で nest した prefix がそのまま
// ドキュメントに載る) ため、baseUrl はオリジンだけで良い (ウェブは空)。
export const client = createClient<paths>({
	baseUrl: API_ORIGIN,
	fetch: (request) => fetchWithTimeout(request, timeoutFor(new URL(request.url).pathname))
});

// アプリは Cookie を使えないので、トークンを付けて送る。版も付けて、古い版をサーバーが断れるようにする
// (docs/mobile-app.md)。
if (isNativeApp) {
	client.use({
		async onRequest({ request }) {
			await addAppHeaders(request.headers);
			return request;
		},
		async onResponse({ response }) {
			await noticeUpdateRequired(response);
			return response;
		}
	});
}

// 使っている途中でログインや管理画面の確認コードが切れたら、ログイン画面・確認コードの入力へ戻す。
// 画面を開くときの確認 (`+layout.ts`・管理画面の読み込み) だけで見ていると、同じ画面の操作では
// 断られた理由が出るだけで、入り直す道が無いため。
client.use({
	async onResponse({ request, response }) {
		await leaveIfSessionEnded(new URL(request.url).pathname, response);
		await noticeAdminVerificationExpired(response);
		return response;
	}
});

/** ログインの確認 (`/auth/me`) は `+layout.ts` が自分で扱う (ログイン画面でも呼ぶので、ここで送ると回り続ける)。 */
const SESSION_CHECK_PATH = '/api/v1/auth/me';

async function leaveIfSessionEnded(path: string, response: Response): Promise<void> {
	if (response.status !== 401 || path === SESSION_CHECK_PATH) return;
	// 401 には、パスワードの誤りなど、ログインの切れ以外のコードもある (src/error.rs)。
	if ((await responseErrorCode(response)) !== 'unauthorized') return;
	// 同じ画面の問い合わせが揃って切れていたときに、ログイン画面への移動を重ねない。
	// 保存などの送信中でも移る (送り直しても同じく断られる)。入力していれば、離れる前の確認は出す。
	// ログインの後は、今の画面を開き直す (`next`)。
	leaving ??= gotoIgnoringBusy(loginUrlFrom(location), { replace: true }).finally(
		() => (leaving = undefined)
	);
	await leaving;
}

/** 管理画面の確認コードの期限 (1時間) が切れて断られたら、確認コードの入力に戻す。 */
async function noticeAdminVerificationExpired(response: Response): Promise<void> {
	if (response.status !== 403) return;
	if ((await responseErrorCode(response)) === 'admin_verification_required')
		adminVerification.expired = true;
}

/** 応答のエラーの本文の `code`。本文を読めなければ `undefined`。後で呼び出し側も本文を読めるよう、写しを読む。 */
async function responseErrorCode(response: Response): Promise<ErrorCode | undefined> {
	const body: unknown = await response
		.clone()
		.json()
		.catch(() => null);
	return errorCode(body);
}

/** 進んでいるログイン画面への移動。 */
let leaving: Promise<void> | undefined;

async function addAppHeaders(headers: Headers): Promise<void> {
	const version = await appVersion();
	if (version) headers.set('X-App-Version', version);
	// 呼び出し側が付けたもの (保存し損ねたトークンの失効) を優先する。
	if (headers.has('Authorization')) return;
	const token = await appToken();
	if (token) headers.set('Authorization', `Bearer ${token}`);
}

/** 版が古いと断られたら、更新を促す画面に替える。 */
async function noticeUpdateRequired(response: Response): Promise<void> {
	if (response.status !== 426) return;
	if ((await responseErrorCode(response)) === 'app_update_required') appUpdate.required = true;
}

/** `client` を使えない呼び出し (JSON 以外の応答) 用の `fetch`。呼び先とログインの証しを `client` とそろえる。 */
export async function apiFetch(path: `/api/v1/${string}`): Promise<Response> {
	const headers = new Headers();
	if (isNativeApp) await addAppHeaders(headers);
	const request = new Request(`${API_ORIGIN}${path}`, {
		credentials: 'same-origin',
		headers
	});
	const response = await fetchWithTimeout(request, timeoutFor(path));
	if (isNativeApp) await noticeUpdateRequired(response);
	await leaveIfSessionEnded(path, response);
	return response;
}
