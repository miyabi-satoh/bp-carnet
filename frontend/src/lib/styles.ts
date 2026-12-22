/** 一覧や設定を縦に並べるページの外枠。下の余白は、読むページ (`pb-safe-8`) と操作するページ (`pb-safe-5`) で使う側が付ける。 */
export const PAGE_CLASS = 'mx-auto flex max-w-2xl flex-col px-5';

/** カードの上に置くセクションの見出し。設定画面と、管理者による利用者の
 * 閲覧ページで使う。 */
export const SECTION_TITLE_CLASS = 'mb-2 text-sm font-bold text-muted-foreground';

/** カードの中の一覧の1行。設定画面と使い方の目次で使う。行の文言は短い文なので、文節の切れ目で折る (`break-phrase`)。 */
export const LIST_ROW_CLASS =
	'flex min-h-13 w-full items-center justify-between gap-2 px-4 py-3 text-left text-base break-phrase transition-colors outline-none hover:bg-muted focus-visible:bg-muted disabled:pointer-events-none disabled:opacity-50';

/** 一覧の行 (`LIST_ROW_CLASS` など) を区切り線を挟んで並べるカード。設定画面・使い方の目次・ライセンスで使う。 */
export const LIST_CARD_CLASS = 'divide-y overflow-hidden rounded-lg raised bg-card';

/** 画面・シートの下端のボタンの帯で、主な操作のボタンに付ける影。 */
export const FOOTER_PRIMARY_CLASS = 'shadow-soft dark:shadow-none';

/** 入力欄 (`Input`) と同じ見た目のネイティブの select。幅は使う側で付ける。管理画面の OCR 上限と、
 * 写真で記録の手帳の年で使う。 */
export const FIELD_SELECT_CLASS =
	'h-11 rounded-sm border border-input bg-field px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm';
