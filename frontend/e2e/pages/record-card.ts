import type { Locator } from '@playwright/test';
import { ja } from '../helpers';

/** 文言を正規表現の中でそのまま読ませる (ラベルの「...」を任意の文字にしない)。 */
function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 記録カード (record-card.svelte)。ホームと管理者の閲覧に出る。 */
export class RecordCard {
	/** ボタンの読み上げ (「{measuredAt} の記録を編集...」など) の、日時の後ろ。 */
	static readonly EDIT_LABEL = new RegExp(
		`${escapeRegExp(ja.record_card_edit_label.replace('{measuredAt}', ''))}$`
	);
	static readonly DELETE_LABEL = new RegExp(
		`${escapeRegExp(ja.record_card_delete_label.replace('{measuredAt}', ''))}$`
	);

	constructor(readonly root: Locator) {}

	get editButton(): Locator {
		return this.root.getByRole('button', { name: RecordCard.EDIT_LABEL });
	}

	/** ゴミ箱。 */
	get deleteButton(): Locator {
		return this.root.getByRole('button', { name: RecordCard.DELETE_LABEL });
	}
}
