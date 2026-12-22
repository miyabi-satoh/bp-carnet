<script lang="ts">
	import { onMount } from 'svelte';
	import { requestSignup } from '#lib/auth.js';
	import { AuthProvidersState } from '#lib/auth-providers.svelte.js';
	import AuthPageHeader from '#lib/components/auth-page-header.svelte';
	import BackToLoginLink from '#lib/components/back-to-login-link.svelte';
	import BetaNotice from '#lib/components/beta-notice.svelte';
	import CenteredScreen from '#lib/components/centered-screen.svelte';
	import EmailRequestForm from '#lib/components/email-request-form.svelte';
	import LoadingIndicator from '#lib/components/loading-indicator.svelte';
	import LoadFailureScreen from '#lib/components/load-failure-screen.svelte';
	import NoticeDialog from '#lib/components/notice-dialog.svelte';
	import TermsConsentNote from '#lib/components/terms-consent-note.svelte';
	import * as m from '#lib/paraglide/messages.js';
	import MailIcon from '@lucide/svelte/icons/mail';

	const authProviders = new AuthProvidersState();
	let errorDialog = $state<ReturnType<typeof NoticeDialog> | null>(null);

	onMount(authProviders.load);

	async function handleSubmit(email: string) {
		const result = await requestSignup(email);
		if (!result.ok) {
			errorDialog?.show(m.signup_error_title(), result.message);
		}
		return result.ok;
	}
</script>

{#if authProviders.failure}
	<LoadFailureScreen failure={authProviders.failure} onretry={authProviders.load} />
{:else}
	<!-- デザインに無い画面のため、ResetPassword と同じ組み方 (見出し + カード1枚) に揃える。 -->
	<CenteredScreen>
		<AuthPageHeader icon={MailIcon} title={m.signup_title()} />

		{#if authProviders.providers === null}
			<LoadingIndicator />
		{:else}
			{#if authProviders.providers.betaNotice}
				<BetaNotice />
			{/if}
			<EmailRequestForm
				submitLabel={m.signup_submit_button()}
				sentTitle={m.signup_sent_title()}
				sentDescription={m.signup_sent_description()}
				onsubmit={handleSubmit}
			>
				{#snippet beforeSubmit()}
					<!-- 確認メールは外国の事業者から送るので、パスワードの設定ではなくこの申し込みで同意をもらう
				     (docs/authentication.md)。 -->
					<TermsConsentNote message={m.terms_consent_signup} />
				{/snippet}
			</EmailRequestForm>
			<BackToLoginLink />
		{/if}
	</CenteredScreen>
{/if}

<!-- 登録の申し込みの失敗を出す。 -->
<NoticeDialog bind:this={errorDialog} />
