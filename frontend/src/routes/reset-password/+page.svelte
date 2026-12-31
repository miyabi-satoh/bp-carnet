<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { completePasswordReset, requestPasswordReset } from '#lib/auth.js';
	import { EmailLinkState } from '#lib/email-link.svelte.js';
	import AuthCard from '#lib/components/auth-card.svelte';
	import AuthPageHeader from '#lib/components/auth-page-header.svelte';
	import BackToLoginLink from '#lib/components/back-to-login-link.svelte';
	import CenteredScreen from '#lib/components/centered-screen.svelte';
	import EmailLinkExpired from '#lib/components/email-link-expired.svelte';
	import EmailRequestForm from '#lib/components/email-request-form.svelte';
	import LoadingIndicator from '#lib/components/loading-indicator.svelte';
	import NewPasswordForm from '#lib/components/new-password-form.svelte';
	import NoticeDialog from '#lib/components/notice-dialog.svelte';
	import PageResult from '#lib/components/page-result.svelte';
	import * as m from '#lib/paraglide/messages.js';
	import { takeResetEmail } from '#lib/reset-email.js';
	import LockIcon from '@lucide/svelte/icons/lock';

	/** 再設定のメールのリンク。`token` が無ければ再設定の申し込みを受け付ける。 */
	const link = new EmailLinkState('password-reset');
	const { token, fromApp } = link;

	/** ログイン画面で入れてあったメールアドレス。 */
	const initialEmail = takeResetEmail();

	/** 再設定できたらフォームを結果に差し替える。 */
	let done = $state(false);
	let errorDialog = $state<ReturnType<typeof NoticeDialog> | null>(null);

	onMount(link.check);

	async function handleRequest(email: string) {
		const result = await requestPasswordReset(email);
		if (!result.ok) {
			errorDialog?.show(m.reset_password_request_error_title(), result.message);
		}
		return result.ok;
	}

	async function handleComplete(password: string) {
		if (token === null) return;
		const result = await completePasswordReset(token, password);
		if (!result.ok) {
			if (link.expireOn(result)) return;
			errorDialog?.show(m.reset_password_error_title(), result.message);
			return;
		}
		done = true;
	}
</script>

<CenteredScreen>
	<AuthPageHeader icon={LockIcon} title={m.reset_password_title()} />
	{#if token === null}
		<EmailRequestForm
			{initialEmail}
			submitLabel={m.reset_password_request_submit_button()}
			sentTitle={m.reset_password_sent_title()}
			sentDescription={m.reset_password_sent_description()}
			onsubmit={handleRequest}
		/>
	{:else}
		{#if link.usable === null}
			<LoadingIndicator />
		{:else if !link.usable}
			<EmailLinkExpired
				description={m.reset_password_expired_description()}
				retryHref={resolve('reset-password')}
				retryLabel={m.reset_password_expired_retry_button()}
			/>
		{:else if done}
			<AuthCard>
				<PageResult
					title={m.reset_password_done_title()}
					description={fromApp ? m.email_link_return_to_app_description() : undefined}
				/>
			</AuthCard>
		{:else}
			<NewPasswordForm
				passwordLabel={m.common_new_password_label()}
				confirmLabel={m.common_new_password_confirm_label()}
				submitLabel={m.reset_password_submit_button()}
				onsubmit={handleComplete}
			/>
		{/if}
	{/if}
	<!-- アプリに戻る人に、ブラウザのログイン画面へのリンクは出さない。 -->
	{#if !(done && fromApp)}
		<BackToLoginLink />
	{/if}
</CenteredScreen>

<NoticeDialog bind:this={errorDialog} />
