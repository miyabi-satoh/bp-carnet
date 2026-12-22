<script lang="ts">
	import * as Field from '#lib/components/ui/field/index.js';
	import PasswordInput from '#lib/components/password-input.svelte';
	import RequiredMark from '#lib/components/required-mark.svelte';
	import * as m from '#lib/paraglide/messages.js';

	/** 今のパスワードを確かめる欄。メールアドレス・パスワードを変えるフォームに置く。 */
	let { value = $bindable() }: { value: string } = $props();
</script>

<Field.Field>
	<Field.FieldLabel for="current-password">
		{m.common_current_password_label()}<RequiredMark />
	</Field.FieldLabel>
	<PasswordInput id="current-password" autocomplete="current-password" bind:value required />
</Field.Field>
