<script lang="ts">
	import * as Dialog from '#lib/components/ui/dialog/index.js';

	let { title, description }: { title: string; description: string } = $props();
</script>

<!-- 操作が済んだあとに、ダイアログの中身を差し替えて出す結果 (見出し・説明と閉じるボタン)。 -->
<Dialog.Header>
	<Dialog.Title>{title}</Dialog.Title>
	<!-- 説明には、ユーザー ID (長いメールアドレスなど) が入ることがある。 -->
	<Dialog.Description class="wrap-anywhere">{description}</Dialog.Description>
</Dialog.Header>
<Dialog.Footer showCloseButton />
