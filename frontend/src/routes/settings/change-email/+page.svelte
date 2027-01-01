<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { requestEmailChange } from '#lib/auth.js';
	import { halfWidthInput } from '#lib/half-width.js';
	import { cn } from '#lib/utils.js';
	import { FORM_CARD_CLASS, PAGE_CLASS } from '#lib/styles.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import CurrentPasswordField from '#lib/components/current-password-field.svelte';
	import FieldErrorList from '#lib/components/field-error-list.svelte';
	import LoadingButton from '#lib/components/loading-button.svelte';
	import NoticeDialog from '#lib/components/notice-dialog.svelte';
	import PageHeader from '#lib/components/page-header.svelte';
	import EmailSentNotice from '#lib/components/email-sent-notice.svelte';
	import RequiredMark from '#lib/components/required-mark.svelte';
	import * as m from '#lib/paraglide/messages.js';

	/** パスワードを持つアカウントだけ、今のパスワードを求める (パスワードの変更と同じ理由。
	 * docs/authentication.md)。 */
	const passwordUsable = page.data.user?.passwordUsable ?? false;

	let newEmail = $state('');
	let currentPassword = $state('');
	let loading = $state(false);
	/** 入力中の欄にエラーを出し続けないよう、一度送信するまでは欄の下に何も出さない。 */
	let submitted = $state(false);
	/** 今と同じアドレスか。サーバーも断るが、応答からは理由が分からないので、送る前に欄の下で伝える。
	 * ユーザーIDは小文字で保存されているので、小文字にそろえて比べる。 */
	let sameAsCurrent = $derived(newEmail.trim().toLowerCase() === page.data.user?.username);
	let newEmailError = $derived(
		submitted && sameAsCurrent ? m.settings_change_email_same_error() : undefined
	);
	/** 送れたら、送った先を出して中身を差し替える。 */
	let sentTo = $state<string | null>(null);
	let errorDialog = $state<ReturnType<typeof NoticeDialog> | null>(null);
	let newEmailInput = $state<HTMLInputElement | null>(null);

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (loading) return;
		submitted = true;
		if (sameAsCurrent) return;

		const email = newEmail.trim();
		loading = true;
		let result: Awaited<ReturnType<typeof requestEmailChange>>;
		try {
			result = await requestEmailChange(email, passwordUsable ? currentPassword : null);
		} finally {
			loading = false;
		}
		if (!result.ok) {
			errorDialog?.show(m.settings_change_email_error_title(), result.message);
			return;
		}
		sentTo = email;
	}

	/** 送り先を直す。入れた値は残し、パスワードは入れ直してもらう。押したボタンが消えるので、メール欄に移る。 */
	async function editEmail() {
		currentPassword = '';
		sentTo = null;
		await tick();
		newEmailInput?.focus();
	}
</script>

<!-- パスワードの変更 (settings/change-password) と同じく、カード1枚に欄を縦に並べる。 -->

<div class={cn(PAGE_CLASS, 'pb-safe-5')}>
	<PageHeader backHref={resolve('settings')} title={m.settings_change_email_button()} />

	<div class={FORM_CARD_CLASS}>
		{#if sentTo !== null}
			<EmailSentNotice
				title={m.settings_change_email_sent_title()}
				description={m.settings_change_email_sent_description()}
				{sentTo}
				appNote={m.settings_change_email_sent_app_note()}
				onedit={editEmail}
			/>
		{:else}
			<form onsubmit={handleSubmit}>
				<Field.FieldGroup class="gap-3.5">
					<Field.Field>
						<Field.FieldTitle>{m.settings_change_email_current_label()}</Field.FieldTitle>
						<p class="text-base break-all text-subtle-foreground">{page.data.user?.username}</p>
					</Field.Field>
					<Field.Field>
						<Field.FieldLabel for="new-email">
							{m.settings_change_email_new_label()}<RequiredMark />
						</Field.FieldLabel>
						<Input
							id="new-email"
							type="email"
							autocomplete="email"
							aria-invalid={newEmailError !== undefined}
							aria-describedby={newEmailError ? 'new-email-error' : undefined}
							{@attach halfWidthInput}
							bind:value={newEmail}
							bind:ref={newEmailInput}
							required
						/>
						<FieldErrorList id="new-email-error" messages={[newEmailError]} />
					</Field.Field>
					{#if passwordUsable}
						<CurrentPasswordField bind:value={currentPassword} />
					{/if}
					<Field.Field class="mt-1.5">
						<LoadingButton type="submit" class="w-full text-base" {loading}>
							{m.settings_change_email_submit_button()}
						</LoadingButton>
					</Field.Field>
				</Field.FieldGroup>
			</form>
		{/if}
	</div>
</div>

<NoticeDialog bind:this={errorDialog} />
