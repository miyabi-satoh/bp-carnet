<script lang="ts">
	import type { Snippet } from 'svelte';
	import { FORM_CARD_CLASS } from '#lib/styles.js';

	let { children }: { children: Snippet } = $props();
</script>

<!-- 未ログインで開く画面 (ログイン・サインアップ・パスワードの設定と再設定・メールアドレスの変更の確認) の本文を載せるカード。 -->
<div class={['w-full max-w-80', FORM_CARD_CLASS]}>
	{@render children()}
</div>
