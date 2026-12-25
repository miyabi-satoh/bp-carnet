// ダイアログの単体テスト (*.svelte.spec.ts) で共有する開き方と探し方。
import type { ComponentProps } from 'svelte';
import { render } from 'vitest-browser-svelte';
import DialogHarness from '#lib/components/dialog.test-harness.svelte';

/** `component` のダイアログを開くボタンと並べて描き、押して開く。`args` は `show()` に渡す。
 * 閉じた後に開き直すときは、戻り値の画面の「open」のボタンを押す。 */
export async function openDialog(
	component: ComponentProps<typeof DialogHarness>['component'],
	options: Omit<ComponentProps<typeof DialogHarness>, 'component'> = {}
) {
	const screen = await render(DialogHarness, { component, ...options });
	await screen.getByRole('button', { name: 'open' }).click();
	return screen;
}

/** 右上の ×。結果画面の「閉じる」と文言が同じなので、shadcn の slot で探す。 */
export function closeIcon(): HTMLButtonElement {
	const button = document.querySelector<HTMLButtonElement>('[data-slot=dialog-close]');
	if (!button) throw new Error('× が見つからない');
	return button;
}
