import { client } from '#lib/api/client.js';
import { createFileHandoff } from '#lib/file-handoff.js';
import {
	type ApiFailure,
	type ApiResult,
	ensureOkRequest,
	type ErrorCode,
	unwrapRequest
} from '#lib/api/errors.js';
import type { components } from '#lib/api/schema.js';
import {
	fillPlaceholderTimes,
	importRowStatus,
	revalidateRow,
	settleNewRows,
	type ImportEntry,
	type ImportRow,
	type ImportRowStatus
} from '#lib/import.js';
import { isNativeApp } from '#lib/native-app.js';
import * as m from '#lib/paraglide/messages.js';
import { formatDateOnly, isValidDateTime } from '#lib/period.js';
import { resizeImage } from '#lib/ocr-image.js';
import { splitMeasuredAt } from '#lib/record-form.js';
import { dayPeriodAt, type PeriodThresholds } from '#lib/settings.js';
import { parseStrictInt } from '#lib/utils.js';

export type OcrResult = components['schemas']['OcrResult'];
export type OcrReading = components['schemas']['OcrReading'];

export type OcrQuota = components['schemas']['OcrQuotaResponse'];

export type OcrStatus = {
	/** 写真の読み取りが使えるか。取得できなければ `null` (分からない)。 */
	enabled: boolean | null;
	/** 読み取りの枠を使う順に並べたもの。無制限・無効 (または取得できない) なら `null` で、画面には出さない。 */
	quotas: OcrQuota[] | null;
	/** 全部の枠を足した残りが、買い足し1回分の20%以下か (使い切りを含む)。 */
	quotaLow: boolean;
	/** 読み取りを購入したことがあるか。使い切ったときの見出し・文を分けるのに使う。購入した人には、購入した分も
	 * 使い切ったと伝える (購入が効いていないと思わせないため)。 */
	purchased: boolean;
	/** 読み取りを買い足せるか (無料の枠に上限があり、ウェブは Stripe、アプリはアプリ内課金が有効)。 */
	topupAvailable: boolean;
	/** 写真を Gemini API に送ることに同意しているか。取得できなければ `null` (分からない)。 */
	consented: boolean | null;
	/** 取得できなかったときの、表示用の理由。 */
	failureMessage?: string;
};

/** 全部の枠を使い切ったか。無制限 (`null`) なら `false`。 */
export function quotasExhausted(quotas: OcrQuota[] | null): boolean {
	return quotas !== null && quotas.every((quota) => quota.remainingPercent === 0);
}

/** 全部の枠を使い切ったときの文。 */
export function budgetExhaustedMessage({ purchased }: Pick<OcrStatus, 'purchased'>): string {
	return purchased ? m.ocr_budget_exhausted_purchased() : m.error_ocr_budget_exhausted();
}

/** 写真を選ぶ `<input type="file">` の `accept`。撮影もできるかは OS に任せ、`capture` は付けない。 */
export const PHOTO_FILE_ACCEPT = 'image/*';

/** ホーム画面で選んだ、写真で記録のページへ渡す写真。 */
export const photoFileHandoff = createFileHandoff('/record/photo');

/** 状態が分からないときの値 (取得する前・取得できなかったとき)。分からないものは出さない側にそろえる
 * (通信エラー等で誤って買い足しの導線を出さないため)。 */
export const UNKNOWN_OCR_STATUS: Readonly<OcrStatus> = {
	enabled: null,
	quotas: null,
	quotaLow: false,
	purchased: false,
	topupAvailable: false,
	consented: null
};

/** `GET /api/v1/ocr/status` — 未ログイン以外は失敗させない。取得できなければ `UNKNOWN_OCR_STATUS` に理由を添えて返す。
 * 無効なら、枠の残りも買い足しも意味を持たないので、出さない値にそろえる (サーバーは無効でも枠を返す)。 */
export async function fetchOcrStatus(): Promise<OcrStatus> {
	const result = await unwrapRequest(client.GET('/api/v1/ocr/status'));
	if (!result.ok) return { ...UNKNOWN_OCR_STATUS, failureMessage: result.message };
	if (!result.data.enabled)
		return { ...UNKNOWN_OCR_STATUS, enabled: false, consented: result.data.consented };
	return {
		enabled: result.data.enabled,
		quotas: result.data.quotas ?? null,
		quotaLow: result.data.quotaLow,
		purchased: result.data.purchased,
		// アプリはアプリ内課金で売る (docs/payments.md)。`topupAvailable` は Stripe のもの。
		topupAvailable: isNativeApp ? result.data.appStoreTopupAvailable : result.data.topupAvailable,
		consented: result.data.consented
	};
}

/** 写真を Gemini API に送ることに同意する (docs/ocr.md)。 */
export function consentToOcr(): Promise<ApiResult> {
	return ensureOkRequest(client.POST('/api/v1/ocr/consent'));
}

/** 写真を Gemini API に送ることへの同意を取り消す。 */
export function withdrawOcrConsent(): Promise<ApiResult> {
	return ensureOkRequest(client.DELETE('/api/v1/ocr/consent'));
}

/** 写真の読み取りの失敗。`blocked` は、写真を選び直しても読み取れない失敗 (枠を使い切った、読み取りが無効)。
 * `needsOtherPhoto` は、同じ写真では読み取れない失敗 (画像として読めない・大きすぎる)。
 * どちらかなら、画面は同じ写真を読み取り直す「もう一度」を出さない。 */
export type PhotoReadFailure = ApiFailure & { blocked: boolean; needsOtherPhoto: boolean };

/** 写真を Gemini に送って血圧計液晶の読み取りを依頼する。アップロード前にブラウザ側で
 * リサイズする (`resizeImage`)。リサイズできないのは、ブラウザが画像を読めないとき (HEIC を読めない
 * ブラウザで iPhone の写真を選んだなど) なので、対応する形式を案内する。 */
export async function extractFromPhoto(
	file: File
): Promise<{ ok: true; data: OcrResult } | PhotoReadFailure> {
	let resized: Blob;
	try {
		resized = await resizeImage(file);
	} catch {
		return {
			ok: false,
			message: m.error_ocr_unsupported_mime_type(),
			blocked: false,
			needsOtherPhoto: true
		};
	}
	const result = await unwrapRequest(postPhoto(resized));
	if (result.ok) return result;
	return {
		...result,
		blocked: blocksReading(result.code),
		needsOtherPhoto:
			result.code === 'ocr_unsupported_mime_type' || result.code === 'ocr_image_too_large'
	};
}

function blocksReading(code: ErrorCode | undefined): boolean {
	switch (code) {
		case 'ocr_budget_exhausted':
		case 'ocr_disabled':
			return true;
		default:
			return false;
	}
}

async function postPhoto(resized: Blob) {
	const formData = new FormData();
	formData.append('image', resized, 'photo.jpg');

	// openapi-fetch は body が `FormData` のとき Content-Type を自身では設定しない
	// (ブラウザに boundary 付きの `multipart/form-data` を任せる)。
	return client.POST('/api/v1/ocr', {
		// FIX: openapi-typescript は multipart のボディを `{ image: string (binary) }` という
		// JSON 的な形で型付けするため、実際に渡す `FormData` とは型が一致しない
		// (openapi-typescript 側の型表現の限界であり、ランタイムの契約自体は OpenAPI スキーマ通り)。
		// @ts-expect-error -- 上記の理由による。
		body: formData
	});
}

/** 「まず疑う」の境界となる信頼度 (信頼度「中」の下限)。信頼度の3段階の表示と、複数行読み取りの
 * 「要確認」・初期状態のチェック (`memoRowsFromReadings`) で同じ値を使うため定数にしている。 */
const LOW_CONFIDENCE_THRESHOLD = 0.75;

export type ConfidenceLevel = 'high' | 'medium' | 'low';

/** 信頼度 (0.0-1.0) の3段階 (docs/ocr.md)。 */
export function confidenceLevel(confidence: number): ConfidenceLevel {
	if (confidence >= 0.9) return 'high';
	if (confidence >= LOW_CONFIDENCE_THRESHOLD) return 'medium';
	return 'low';
}

/** 手書きメモの複数行読み取り結果 1 行分。CSV の行 (`ImportRow`) に読み取り固有のものを足した
 * 形で、取り込みの一覧・確認・送信は CSV と同じ道を通る (`#lib/import.js`)。 */
export type MemoRow = ImportRow & {
	confidence: number;
	/** Gemini からの補足 (判読できない字など)。記録には取り込まない。 */
	note: string;
	/** アプリが決めた日付 (年の見当・「年」の欄)。`measuredOnDate` がこれと同じ行だけを「年」の欄で動かす
	 * (本人がシートで入れた日付は動かさない)。日付を読み取れなかった行は空。 */
	inferredDate: string;
};

/** 手書きメモの行の状態。CSV と同じ判定に、読み取りの自信の低さを足す (docs/import-export.md)。 */
export function memoRowStatus(row: MemoRow): ImportRowStatus {
	const status = importRowStatus(row);
	if (status !== 'ok') return status;
	return row.confidence < LOW_CONFIDENCE_THRESHOLD ? 'warn' : 'ok';
}

/** 手書きメモの行に添える「何をすればよいか」の文。仮の時刻を振ったことはここでは伝えない
 * (全行に並んで邪魔になるため。シートを開いたときだけ出す)。 */
export function memoRowNote(row: MemoRow): string | undefined {
	if (row.measuredOnDate === '') return m.import_rows_note_date_unread();
	if (row.rowError) return row.rowError;
	if (row.confidence < LOW_CONFIDENCE_THRESHOLD) return m.import_rows_note_low_confidence();
	return undefined;
}

/** 年の書かれていない月日。 */
type MonthDay = { month: number; day: number };

/** "MM-DD" を月日にする。形が違う・うるう年にも無い月日 (OCR 誤読による "02-31" 等) は `null`。 */
function parseMonthDay(measuredOn: string | null | undefined): MonthDay | null {
	const match = /^(\d{2})-(\d{2})$/.exec(measuredOn ?? '');
	if (!match) return null;
	const [month, day] = [Number(match[1]), Number(match[2])];
	const leapYear = 2024;
	return isValidDateTime(leapYear, month, day) ? { month, day } : null;
}

/** 隣の行と月がこれ以上離れていたら、間に年の変わり目があるとみなす (12月と1月は11離れる)。続けて書いた行の間は、
 * 年をまたぐ読み方とまたがない読み方のうち、短くなるほうとみて、半年を境にする。 */
const YEAR_TURN_MONTHS = 6;

/** 1ページの行の、最初の行の年からの差。手帳の行は続いた日付なので、年が変わるのは12月と1月の間を
 * 折り返す所だけとみなす。古い順のページは折り返すと次の年、新しい順のページは前の年になる。
 * 逆向きに離れる所は、折り返しを取り消すときだけ数える (月を1行だけ読み違えても、後ろの行の年は変わらない)。 */
function yearOffsets(dates: readonly (MonthDay | null)[]): number[] {
	const read = dates.filter((date) => date !== null);
	const steps = read.slice(1).map((date, i) => ({
		months: date.month - read[i].month,
		days: date.day - read[i].day
	}));
	const turns = steps.filter(({ months }) => Math.abs(months) >= YEAR_TURN_MONTHS);
	const direction = steps
		.filter((step) => !turns.includes(step))
		.reduce((sum, { months, days }) => sum + Math.sign(months || days), 0);
	// 並びの分かる行が無ければ (1月と12月の2行だけなど)、離れ方で決める。
	const newestFirst = direction < 0 || (direction === 0 && (turns[0]?.months ?? 0) > 0);

	let offset = 0;
	let previous: MonthDay | null = null;
	return dates.map((date) => {
		if (!date) return offset;
		const months = previous ? date.month - previous.month : 0;
		previous = date;
		if (Math.abs(months) >= YEAR_TURN_MONTHS) {
			const moved = offset - Math.sign(months);
			if (newestFirst ? moved <= 0 : moved >= 0) offset = moved;
		}
		return offset;
	});
}

/** 手書きメモの1ページ分の "MM-DD" に、今日 (個人設定のタイムゾーンでの日付) を基準に年を補い、
 * "YYYY-MM-DD" にする。手書きメモには年が書かれないことが多いため今年と仮定するが、それだと未来日に
 * なる場合 (昨年12月分のメモを年明けに読み込んだなど) は去年とみなす。もっと古い手帳は、一覧の「年」の欄で
 * 直してもらう (`shiftMemoRowsYear`)。
 *
 * 年は行ごとでなく、ページでまとめて決める。行ごとに決めると、去年の7月のページを7月15日に読んだときに
 * 前半だけが今年になり、今年の記録を去年の値で置き換えてしまうため。合わない日付 (未来日・その年に無い
 * うるう日) が1日だけで、ほかに合う日付が2日以上あれば、その行の読み違いとみなしてページの年は変えない。
 * 2日以上合わなければ去年のページとみる。読み違いが重なっただけでも去年になるが、逆に今年とみなすと、去年の
 * 値で今年の記録を置き換えてしまう。
 *
 * "MM-DD" として読めない行・決めた年に無い日付の行は空にする。行は「要確認」になり、日付を入れてもらう
 * (今日にすると、読めなかったことに気づかないまま今日の記録として取り込まれるため)。 */
export function inferMeasuredOnDates(
	measuredOn: readonly (string | null | undefined)[],
	today: Date
): string[] {
	const dates = measuredOn.map(parseMonthDay);
	const offsets = yearOffsets(dates);
	/** 最初の行の年を `firstYear` としたときの、各行の日付。 */
	const datesFrom = (firstYear: number) =>
		dates.map((date, i) => {
			const year = firstYear + offsets[i];
			return date && isValidDateTime(year, date.month, date.day)
				? new Date(year, date.month - 1, date.day)
				: null;
		});
	const candidates = [];
	// 新しいほうから、最も新しい行が去年になる年まで。
	const thisYear = today.getFullYear();
	for (let year = thisYear; year >= thisYear - 1 - Math.max(0, ...offsets); year--) {
		const page = datesFrom(year);
		const fits = new Set<string>();
		const misfits = new Set<string>();
		page.forEach((date, i) => {
			if (!dates[i]) return;
			(date && date <= today ? fits : misfits).add(`${offsets[i]}/${measuredOn[i]}`);
		});
		candidates.push({ page, fits: fits.size, misfits: misfits.size });
	}
	const chosen =
		candidates.find(({ fits, misfits }) => misfits === 0 || (misfits === 1 && fits >= 2)) ??
		candidates.reduce((best, next) => (next.misfits < best.misfits ? next : best));
	// 来年になるのは、月の読み違いを折り返しとみなした行だけなので、日付が読めなかったことにする
	// (残すと「年」の欄が来年になる)。
	return chosen.page.map((date) =>
		date && date.getFullYear() <= thisYear ? formatDateOnly(date) : ''
	);
}

/** 日付をアプリが決めたままの行 (本人がシートで日付を直していない行)。 */
function hasInferredDate(row: MemoRow): boolean {
	return row.inferredDate !== '' && row.measuredOnDate === row.inferredDate;
}

/** 手書きメモの行の年 (一覧の「年」の欄の値)。年の変わり目をまたぐページは新しいほうの年にする。
 * アプリが決めた日付の行が無ければ `null`。 */
export function memoRowsYear(rows: readonly MemoRow[]): number | null {
	let year: number | null = null;
	for (const row of rows) {
		if (hasInferredDate(row)) year = Math.max(year ?? 0, Number(row.measuredOnDate.slice(0, 4)));
	}
	return year;
}

/** 手書きメモの行の年を、「年」の欄で選んだ年に合わせてずらす。1ページの行は続いた日付なので、
 * アプリが決めた日付の行をすべて同じ年数だけずらす (12月から1月へまたぐページも、またいだまま移る)。
 * ずらした先に無い日付 (うるう日) は、そのまま出して「要確認」にする。 */
export function shiftMemoRowsYear(rows: MemoRow[], year: number): void {
	const current = memoRowsYear(rows);
	if (current === null || current === year) return;
	const delta = year - current;
	for (const row of rows) {
		if (!hasInferredDate(row)) continue;
		const shifted = Number(row.measuredOnDate.slice(0, 4)) + delta;
		row.measuredOnDate = `${String(shifted).padStart(4, '0')}${row.measuredOnDate.slice(4)}`;
		row.inferredDate = row.measuredOnDate;
		revalidateRow(row);
	}
}

/** 読み取り結果の脈拍を入力欄の値にする。液晶・メモに脈拍の記載が無いと Gemini は 0 を返す
 * (スキーマ上 null にできないため) が、そのまま出すと「脈拍0」と読み取れたように見えるため
 * 未入力扱いにする。 */
export function pulseFromReading(pulse: number): number | undefined {
	return pulse > 0 ? pulse : undefined;
}

/** Gemini の読み取り結果 (`OcrResult.readings`、PDF の `DocumentReadings.readings`) を、編集可能な `MemoRow[]` に変換する。
 * - 信頼度が `LOW_CONFIDENCE_THRESHOLD` 未満の行は初期状態でチェックを外す
 *   (誤読を誤って一括登録しないため)
 * - 脈拍 0 は未入力扱いにする (`pulseFromReading`)
 * - 時刻が読み取れなかった行には、朝/夜の時間帯に仮時刻を振る (`fillPlaceholderTimes`。行に書かれた朝・夜を優先する)。ユーザーが
 *   インポート前に必ず自分で確認・修正できるよう `<input type="time">` は編集可能にする */
export function memoRowsFromReadings(
	readings: OcrReading[],
	periods: PeriodThresholds,
	today: Date
): MemoRow[] {
	const inferredDates = inferMeasuredOnDates(
		readings.map((r) => r.measuredOn),
		today
	);
	const rows = readings.map((r, i): MemoRow => {
		// PDF の読み取り (`#lib/ocr-files.js`) は、年が書かれていれば年まで返す。年はアプリが決めたものでないので、
		// 「年」の欄では動かさない。
		const fullDate = /^\d{4}-\d{2}-\d{2}$/.test(r.measuredOn ?? '') ? (r.measuredOn ?? '') : '';
		const measuredOnDate = fullDate || inferredDates[i];
		return {
			keep: true,
			measuredOnDate,
			inferredDate: fullDate ? '' : measuredOnDate,
			time: r.time?.trim() ?? '',
			// 日付が無い行には仮の時刻を振らない (`fillPlaceholderTimes`)。
			timeIsPlaceholder: !r.time?.trim() && measuredOnDate !== '',
			periodHint: r.period ?? undefined,
			systolic: String(r.systolic),
			diastolic: String(r.diastolic),
			pulse: String(pulseFromReading(r.pulse) ?? ''),
			confidence: r.confidence,
			note: r.note ?? '',
			memo: r.memo ?? ''
		};
	});
	fillPlaceholderTimes(rows, periods);
	settleNewRows(rows, memoRowStatus);
	return rows;
}

/** 取り込みで置き換えられる既存の記録から、メモを行に引き継ぐ。
 * 同じ日・同じ朝/夜の枠で収縮期・拡張期が一致する記録があれば、そのメモで行のメモを上書きする
 * (手帳から読み取った文章より、画面から書いたメモを優先する)。記録1件は1行にだけ引き継ぎ、
 * 時刻まで一致する記録を先に対応づける。メモの無い記録は対象にしない。
 * `canCarry` が `false` の行 (取得を待つ間にメモが編集された行など) には引き継がない。 */
export function carryOverMemos<Row extends ImportRow>(
	rows: Row[],
	existing: ImportEntry[],
	periods: PeriodThresholds,
	canCarry: (row: Row) => boolean = () => true
): void {
	// 何年分ものファイルでも待たせないよう、日付と血圧値で引けるようにしておく。
	const remaining = new Map<string, { time: string; memo: string }[]>();
	const keyOf = (date: string, systolic: number | null, diastolic: number | null) =>
		`${date} ${systolic} ${diastolic}`;
	for (const entry of existing) {
		if (entry.memo === '') continue;
		const { measuredOnDate, time } = splitMeasuredAt(entry.measuredAtLocal);
		const key = keyOf(measuredOnDate, entry.systolic, entry.diastolic);
		const candidates = remaining.get(key);
		if (candidates) candidates.push({ time, memo: entry.memo });
		else remaining.set(key, [{ time, memo: entry.memo }]);
	}

	const carried = new Set<Row>();
	for (const sameTime of [true, false]) {
		for (const row of rows) {
			// 取り込めない行 (値域違反・整数でない値など) には引き継がない。
			if (row.rowError || carried.has(row) || !canCarry(row)) continue;
			const period = dayPeriodAt(row.time, periods);
			if (period === undefined) continue;
			const candidates = remaining.get(
				keyOf(row.measuredOnDate, parseStrictInt(row.systolic), parseStrictInt(row.diastolic))
			);
			const index =
				candidates?.findIndex(({ time }) =>
					sameTime ? time === row.time : dayPeriodAt(time, periods) === period
				) ?? -1;
			if (!candidates || index < 0) continue;
			row.memo = candidates[index].memo;
			carried.add(row);
			candidates.splice(index, 1);
		}
	}
}
