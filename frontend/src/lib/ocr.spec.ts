import { describe, expect, it, vi } from 'vitest';
import * as m from '#lib/paraglide/messages.js';

vi.mock('#lib/api/client.js', () => ({ client: { GET: vi.fn(), POST: vi.fn() } }));
// 写真の縮小はブラウザの API に頼るので、読み取りの失敗の扱いだけを見るテストでは素通しにする。
vi.mock('#lib/ocr-image.js', () => ({ resizeImage: vi.fn(async (file: File) => file) }));
import { client } from '#lib/api/client.js';
import { NoResponseError } from '#lib/api/errors.js';
import { resizeImage } from '#lib/ocr-image.js';
import {
	budgetExhaustedMessage,
	carryOverMemos,
	confidenceLevel,
	extractFromPhoto,
	fetchOcrStatus,
	inferMeasuredOnDates,
	memoRowNote,
	memoRowStatus,
	memoRowsFromReadings,
	memoRowsYear,
	shiftMemoRowsYear,
	type MemoRow,
	type OcrReading
} from './ocr';
import type { ImportEntry } from '#lib/import.js';
import { DEFAULT_PERIOD_THRESHOLDS } from '#lib/settings.js';
import { respond } from '#lib/api/client.test-helpers.js';

describe('fetchOcrStatus', () => {
	it('成功したレスポンスをそのまま返す', async () => {
		vi.mocked(client.GET).mockReturnValue(
			respond(200, {
				enabled: true,
				quotas: [{ kind: 'free', purchasedAt: null, remainingPercent: 15 }],
				quotaLow: true,
				purchased: true,
				topupAvailable: true,
				consented: true
			})
		);
		expect(await fetchOcrStatus()).toEqual({
			enabled: true,
			quotas: [{ kind: 'free', purchasedAt: null, remainingPercent: 15 }],
			quotaLow: true,
			purchased: true,
			topupAvailable: true,
			consented: true
		});
	});

	it('無効なら、枠の残りと買い足しを出さない値にする', async () => {
		vi.mocked(client.GET).mockReturnValue(
			respond(200, {
				enabled: false,
				quotas: [{ kind: 'free', purchasedAt: null, remainingPercent: 15 }],
				quotaLow: true,
				purchased: true,
				topupAvailable: true,
				consented: true
			})
		);
		expect(await fetchOcrStatus()).toEqual({
			enabled: false,
			quotas: null,
			quotaLow: false,
			purchased: false,
			topupAvailable: false,
			consented: true
		});
	});

	it('失敗時は有効か・同意したかを「分からない」、買い足しを「出さない」にする (通信エラー等で誤って導線を出さない)', async () => {
		vi.mocked(client.GET).mockRejectedValue(new NoResponseError());
		expect(await fetchOcrStatus()).toEqual({
			enabled: null,
			quotas: null,
			quotaLow: false,
			purchased: false,
			topupAvailable: false,
			consented: null,
			failureMessage: m.error_no_response()
		});
	});
});

describe('extractFromPhoto', () => {
	const photo = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
	const failWith = (status: number, error: object) =>
		vi.mocked(client.POST).mockReturnValue(respond(status, { error: { message: 'x', ...error } }));

	it('枠を使い切った・読み取りが無効の失敗は、選び直しても読み取れない (blocked)', async () => {
		for (const code of ['ocr_budget_exhausted', 'ocr_disabled']) {
			failWith(429, { code });
			expect(await extractFromPhoto(photo)).toMatchObject({ ok: false, code, blocked: true });
		}
	});

	it('読み取りの失敗は blocked にしない', async () => {
		failWith(502, { code: 'ocr_upstream_error' });
		expect(await extractFromPhoto(photo)).toMatchObject({
			ok: false,
			blocked: false,
			needsOtherPhoto: false
		});
	});

	it('サーバーが写真を画像として読めない・大きすぎると答えたら、別の写真が要る (needsOtherPhoto)', async () => {
		for (const code of ['ocr_unsupported_mime_type', 'ocr_image_too_large']) {
			failWith(400, { code });
			expect(await extractFromPhoto(photo)).toMatchObject({
				ok: false,
				blocked: false,
				needsOtherPhoto: true
			});
		}
	});

	it('ブラウザが写真を読めない (HEIC など) ときは、送らずに対応する形式を案内する', async () => {
		vi.mocked(resizeImage).mockRejectedValueOnce(
			new DOMException('decode failed', 'InvalidStateError')
		);
		vi.mocked(client.POST).mockClear();

		expect(await extractFromPhoto(photo)).toEqual({
			ok: false,
			message: m.error_ocr_unsupported_mime_type(),
			blocked: false,
			needsOtherPhoto: true
		});
		expect(client.POST).not.toHaveBeenCalled();
	});

	it('通信エラーは blocked にしない', async () => {
		vi.mocked(client.POST).mockRejectedValue(new NoResponseError());
		expect(await extractFromPhoto(photo)).toEqual({
			ok: false,
			message: m.error_no_response(),
			blocked: false,
			needsOtherPhoto: false
		});
	});
});

describe('confidenceLevel', () => {
	it('is high from 0.9', () => {
		expect(confidenceLevel(1)).toBe('high');
		expect(confidenceLevel(0.9)).toBe('high');
	});

	it('is medium from 0.75 (the low-confidence threshold) up to 0.9', () => {
		expect(confidenceLevel(0.89)).toBe('medium');
		expect(confidenceLevel(0.75)).toBe('medium');
	});

	it('is low below 0.75', () => {
		expect(confidenceLevel(0.74)).toBe('low');
		expect(confidenceLevel(0)).toBe('low');
	});
});

describe('inferMeasuredOnDates', () => {
	const infer = (measuredOn: string | null | undefined, today: Date) =>
		inferMeasuredOnDates([measuredOn], today)[0];
	const now = new Date(2026, 8, 7); // 2026-09-07 (ローカル時刻)

	it('assumes the current year when the resulting date is not in the future', () => {
		expect(infer('09-05', now)).toBe('2026-09-05');
	});

	it('treats today as not-yet-future (does not roll back)', () => {
		expect(infer('09-07', now)).toBe('2026-09-07');
	});

	it('rolls back one year when the current-year date would be in the future', () => {
		// 12月分のメモを年明けに読み込んだケースを想定。
		expect(infer('12-31', now)).toBe('2025-12-31');
	});

	it('今年・去年のどちらにも無い月日は、今日にせず空にする (行を「要確認」にするため)', () => {
		// "02-31" は Date コンストラクタに渡すと繰り上がって 3/2 や 3/3 になってしまうが、
		// そもそも実在しない日付なので OCR の誤読とみなす。
		// 2026年・2025年 (今年・去年) はどちらもうるう年ではないため "02-29" もここに含まれる。
		expect(infer('02-31', now)).toBe('');
		expect(infer('00-00', now)).toBe('');
		expect(infer('13-01', now)).toBe('');
		expect(infer('02-29', now)).toBe('');
	});

	it('resolves a leap day to last year when this year does not have one but last year does', () => {
		const nonLeapNow = new Date(2025, 8, 7); // 2025-09-07 (2025年はうるう年でない、2024年はうるう年)
		expect(infer('02-29', nonLeapNow)).toBe('2024-02-29');
	});

	it('"MM-DD" でなければ、今日にせず空にする', () => {
		expect(infer('', now)).toBe('');
		expect(infer(null, now)).toBe('');
		expect(infer(undefined, now)).toBe('');
	});
});

describe('手帳の年', () => {
	const now = new Date(2026, 8, 7);
	const rowsFor = (measuredOn: (string | null)[], today = now) =>
		memoRowsFromReadings(
			measuredOn.map((date) => reading({ measuredOn: date })),
			DEFAULT_PERIOD_THRESHOLDS,
			today
		);
	const datesFor = (measuredOn: (string | null)[], today: Date) =>
		rowsFor(measuredOn, today).map((row) => row.measuredOnDate);

	it('去年の同じ月のページは、今日より前の月日の行も含めて、1ページをまとめて去年にする', () => {
		const july15 = new Date(2026, 6, 15);
		const rows = rowsFor(['07-01', '07-15', '07-16', '07-31'], july15);

		expect(rows.map((row) => row.measuredOnDate)).toEqual([
			'2025-07-01',
			'2025-07-15',
			'2025-07-16',
			'2025-07-31'
		]);
		expect(memoRowsYear(rows)).toBe(2025);
	});

	it('12月から1月へ折り返す所だけを、年の境にする', () => {
		const january5 = new Date(2027, 0, 5);
		expect(datesFor(['12-30', '12-31', '01-01', '01-02'], january5)).toEqual([
			'2026-12-30',
			'2026-12-31',
			'2027-01-01',
			'2027-01-02'
		]);
		// 去年の年末年始のページ。1月の後ろの行が先の日付になるので、1年前へまとめて移る。
		expect(datesFor(['12-31', '01-01', '01-06', '01-07'], january5)).toEqual([
			'2025-12-31',
			'2026-01-01',
			'2026-01-06',
			'2026-01-07'
		]);
	});

	it('新しい順に書いたページでも、1月から12月へ戻る所を年の境にする', () => {
		expect(datesFor(['01-02', '01-01', '12-31', '12-30'], new Date(2027, 0, 5))).toEqual([
			'2027-01-02',
			'2027-01-01',
			'2026-12-31',
			'2026-12-30'
		]);
	});

	it('月を読み違えた1行があっても、ほかの行の年は変えない', () => {
		const july15 = new Date(2026, 6, 15);
		// 7月を1月と読み違えた行。折り返したとみなした先は来年で、ありえないので、日付の無い「要確認」にする。
		const rows = rowsFor(['07-08', '01-09', '07-10', '07-11'], july15);
		expect(rows.map((row) => row.measuredOnDate)).toEqual([
			'2026-07-08',
			'',
			'2026-07-10',
			'2026-07-11'
		]);
		expect(memoRowsYear(rows)).toBe(2026);
		// 7月を9月と読み違えた行。
		expect(datesFor(['07-08', '09-09', '07-10', '07-11'], july15)).toEqual([
			'2026-07-08',
			'2026-09-09',
			'2026-07-10',
			'2026-07-11'
		]);
	});

	it('年の変わり目をまたぐページは、新しいほうの年を欄に出す', () => {
		expect(memoRowsYear(rowsFor(['12-30', '01-02']))).toBe(2026);
		expect(memoRowsYear(rowsFor(['09-01']))).toBe(2026);
	});

	it('日付の入った行が無ければ、年は無い', () => {
		expect(memoRowsYear(rowsFor([null]))).toBeNull();
	});

	it('選んだ年へ、すべての行を同じ年数だけずらす。日付の無い行はそのまま', () => {
		const rows = rowsFor(['12-30', '01-02', null]);
		shiftMemoRowsYear(rows, 2019);

		expect(rows.map((row) => row.measuredOnDate)).toEqual(['2018-12-30', '2019-01-02', '']);
		expect(memoRowsYear(rows)).toBe(2019);
	});

	it('本人がシートで入れた日付は動かさず、欄の年にも数えない', () => {
		const rows = rowsFor(['09-01', '09-02', null]);
		rows[1].measuredOnDate = '2030-01-01';
		rows[2].measuredOnDate = '2019-03-05';
		shiftMemoRowsYear(rows, 2019);

		expect(rows.map((row) => row.measuredOnDate)).toEqual([
			'2019-09-01',
			'2030-01-01',
			'2019-03-05'
		]);
		expect(memoRowsYear(rows)).toBe(2019);
	});

	it('日付も時刻も読めなかった行には、仮の時刻を振ったことにしない', () => {
		const [row] = memoRowsFromReadings(
			[reading({ measuredOn: null, time: null })],
			DEFAULT_PERIOD_THRESHOLDS,
			now
		);
		expect(row.time).toBe('');
		expect(row.timeIsPlaceholder).toBe(false);
	});

	it('ずらした先に無いうるう日は「要確認」にし、戻せば解ける', () => {
		const rows = memoRowsFromReadings(
			[reading({ measuredOn: '02-29' })],
			DEFAULT_PERIOD_THRESHOLDS,
			new Date(2025, 8, 7)
		);
		shiftMemoRowsYear(rows, 2023);
		expect(rows[0].measuredOnDate).toBe('2023-02-29');
		expect(memoRowStatus(rows[0])).toBe('error');

		shiftMemoRowsYear(rows, 2020);
		expect(rows[0].measuredOnDate).toBe('2020-02-29');
		expect(memoRowStatus(rows[0])).toBe('ok');
	});

	it('日付を読み取れなかった行は、今日にせず「要確認」にして外し、日付を入れるよう添える', () => {
		const [row] = rowsFor([null]);

		expect(row.measuredOnDate).toBe('');
		expect(memoRowStatus(row)).toBe('error');
		expect(row.keep).toBe(false);
		expect(memoRowNote(row)).toBe(m.import_rows_note_date_unread());
	});
});

function reading(overrides: Partial<OcrReading> = {}): OcrReading {
	return {
		measuredOn: '09-05',
		time: '07:30',
		systolic: 128,
		diastolic: 82,
		pulse: 70,
		confidence: 0.9,
		...overrides
	};
}

describe('memoRowStatus', () => {
	const row = (overrides: Partial<MemoRow>): MemoRow => ({
		keep: true,
		measuredOnDate: '2026-09-05',
		inferredDate: '2026-09-05',
		time: '07:30',
		systolic: '128',
		diastolic: '82',
		pulse: '',
		confidence: 0.9,
		note: '',
		memo: '',
		...overrides
	});

	it('CSV と同じ判定に、読み取りの自信の低さを足す', () => {
		expect(memoRowStatus(row({}))).toBe('ok');
		expect(memoRowStatus(row({ confidence: 0.5 }))).toBe('warn');
		// 仮の時刻を振っただけでは知らせない。
		expect(memoRowStatus(row({ timeIsPlaceholder: true }))).toBe('ok');
		// 直さないと取り込めない行が先。
		expect(memoRowStatus(row({ confidence: 0.5, rowError: 'x' }))).toBe('error');
	});
});

describe('memoRowsFromReadings', () => {
	const now = new Date(2026, 8, 7);

	it('carries over the reading values as editable row state', () => {
		const [row] = memoRowsFromReadings([reading()], DEFAULT_PERIOD_THRESHOLDS, now);
		expect(row).toMatchObject({
			measuredOnDate: '2026-09-05',
			time: '07:30',
			systolic: '128',
			diastolic: '82',
			pulse: '70',
			confidence: 0.9
		});
	});

	it('keeps a full date as read, without treating its year as inferred (PDF)', () => {
		const rows = memoRowsFromReadings(
			[reading({ measuredOn: '2024-12-30' }), reading({ measuredOn: '09-05' })],
			DEFAULT_PERIOD_THRESHOLDS,
			now
		);
		expect(rows.map((row) => [row.measuredOnDate, row.inferredDate])).toEqual([
			['2024-12-30', ''],
			['2026-09-05', '2026-09-05']
		]);
		// 「年」の欄で動くのは、年をアプリが決めた行だけ。
		shiftMemoRowsYear(rows, 2025);
		expect(rows.map((row) => row.measuredOnDate)).toEqual(['2024-12-30', '2025-09-05']);
	});

	it('unchecks low-confidence rows by default (< 0.75)', () => {
		const [highConf, lowConf] = memoRowsFromReadings(
			[reading({ confidence: 0.8 }), reading({ confidence: 0.6 })],
			DEFAULT_PERIOD_THRESHOLDS,
			now
		);
		expect(highConf.keep).toBe(true);
		expect(lowConf.keep).toBe(false);
	});

	it('treats pulse 0 as not-entered, matching the single-shot dialog', () => {
		const [row] = memoRowsFromReadings([reading({ pulse: 0 })], DEFAULT_PERIOD_THRESHOLDS, now);
		expect(row.pulse).toBe('');
	});

	it('balances placeholder times between morning and evening per date when time is missing', () => {
		const rows = memoRowsFromReadings(
			[
				reading({ measuredOn: '09-05', time: '' }),
				reading({ measuredOn: '09-05', time: '' }),
				reading({ measuredOn: '09-06', time: '' })
			],
			DEFAULT_PERIOD_THRESHOLDS,
			now
		);
		// 日付ごとに件数を数え直すので、1行しかない 09-06 は朝になる。
		expect(rows.map((row) => row.time)).toEqual(['07:00', '21:00', '07:00']);
	});

	it('puts an untimed row in the period written beside it', () => {
		const rows = memoRowsFromReadings(
			[reading({ measuredOn: '09-05', time: '', period: 'evening' })],
			DEFAULT_PERIOD_THRESHOLDS,
			now
		);
		expect(rows.map((row) => [row.time, row.periodHint])).toEqual([['21:00', 'evening']]);
	});

	it('sets rowError for readings outside the valid range (CSVインポートと共通の値域チェック)', () => {
		const [row] = memoRowsFromReadings(
			[reading({ systolic: 300 })],
			DEFAULT_PERIOD_THRESHOLDS,
			now
		);
		expect(row.rowError).toBeTruthy();
	});

	it('leaves rowError unset for readings within the valid range', () => {
		const [row] = memoRowsFromReadings([reading()], DEFAULT_PERIOD_THRESHOLDS, now);
		expect(row.rowError).toBeUndefined();
	});

	it('takes the memo text written in the notebook, keeping Gemini notes separate', () => {
		const [withMemo, withoutMemo] = memoRowsFromReadings(
			[reading({ memo: '頭痛あり', note: '字がかすれている' }), reading()],
			DEFAULT_PERIOD_THRESHOLDS,
			now
		);
		expect(withMemo).toMatchObject({ memo: '頭痛あり', note: '字がかすれている' });
		expect(withoutMemo.memo).toBe('');
	});
});

describe('carryOverMemos', () => {
	function memoRow(overrides: Partial<MemoRow> = {}): MemoRow {
		return {
			keep: true,
			measuredOnDate: '2026-09-05',
			inferredDate: '2026-09-05',
			time: '07:00',
			systolic: '128',
			diastolic: '82',
			pulse: '',
			confidence: 0.9,
			note: '',
			memo: '',
			...overrides
		};
	}

	function entry(overrides: Partial<ImportEntry> = {}): ImportEntry {
		return {
			measuredAtLocal: '2026-09-05T07:00',
			systolic: 128,
			diastolic: 82,
			pulse: undefined,
			memo: '薬を飲んだ',
			...overrides
		};
	}

	it('carries the memo of a record in the same date, period and blood pressure', () => {
		const rows = [memoRow({ time: '07:30' })];
		carryOverMemos(
			rows,
			[entry({ measuredAtLocal: '2026-09-05T06:15' })],
			DEFAULT_PERIOD_THRESHOLDS
		);
		expect(rows[0].memo).toBe('薬を飲んだ');
	});

	it('prefers the memo written on screen over the text read from the notebook', () => {
		const rows = [memoRow({ memo: '頭痛' })];
		carryOverMemos(rows, [entry()], DEFAULT_PERIOD_THRESHOLDS);
		expect(rows[0].memo).toBe('薬を飲んだ');
	});

	it('does not carry across a different date, period or blood pressure', () => {
		const rows = [memoRow({ memo: '頭痛' })];
		carryOverMemos(
			rows,
			[
				entry({ measuredAtLocal: '2026-09-06T07:00' }),
				entry({ measuredAtLocal: '2026-09-05T21:00' }),
				entry({ systolic: 130 }),
				entry({ diastolic: 80 })
			],
			DEFAULT_PERIOD_THRESHOLDS
		);
		expect(rows[0].memo).toBe('頭痛');
	});

	it('ignores records without a memo, keeping the text read from the notebook', () => {
		const rows = [memoRow({ memo: '頭痛' })];
		carryOverMemos(rows, [entry({ memo: '' })], DEFAULT_PERIOD_THRESHOLDS);
		expect(rows[0].memo).toBe('頭痛');
	});

	it('gives each record to one row, matching the same time first', () => {
		const rows = [memoRow({ time: '07:00' }), memoRow({ time: '07:01' })];
		carryOverMemos(
			rows,
			[
				entry({ measuredAtLocal: '2026-09-05T07:01', memo: '2回目' }),
				entry({ measuredAtLocal: '2026-09-05T07:00', memo: '1回目' })
			],
			DEFAULT_PERIOD_THRESHOLDS
		);
		expect(rows.map((row) => row.memo)).toEqual(['1回目', '2回目']);
	});

	it('skips rows that canCarry rejects, leaving the record for the next matching row', () => {
		const rows = [memoRow({ memo: '入力中' }), memoRow({ time: '07:01' })];
		carryOverMemos(rows, [entry()], DEFAULT_PERIOD_THRESHOLDS, (row) => row.memo !== '入力中');
		expect(rows.map((row) => row.memo)).toEqual(['入力中', '薬を飲んだ']);
	});

	it('does not carry to a row that cannot be imported', () => {
		const rows = [
			memoRow({ systolic: '128.0' }),
			memoRow({ time: '07:01', rowError: '上の血圧は整数で入力してください' })
		];
		carryOverMemos(
			rows,
			[entry(), entry({ measuredAtLocal: '2026-09-05T07:01' })],
			DEFAULT_PERIOD_THRESHOLDS
		);
		expect(rows.map((row) => row.memo)).toEqual(['', '']);
	});

	it('does not carry to a row outside both periods', () => {
		const rows = [memoRow({ time: '12:00' })];
		carryOverMemos(
			rows,
			[entry({ measuredAtLocal: '2026-09-05T12:00' })],
			DEFAULT_PERIOD_THRESHOLDS
		);
		expect(rows[0].memo).toBe('');
	});
});

describe('budgetExhaustedMessage', () => {
	it('購入したことがあれば、購入した分も使い切ったと伝える', () => {
		expect(budgetExhaustedMessage({ purchased: true })).toBe(m.ocr_budget_exhausted_purchased());
	});

	it('購入したことがなければ、無料の分を使い切ったと伝える', () => {
		expect(budgetExhaustedMessage({ purchased: false })).toBe(m.error_ocr_budget_exhausted());
	});
});
