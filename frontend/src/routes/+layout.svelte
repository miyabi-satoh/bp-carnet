<script lang="ts">
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { ModeWatcher, mode } from 'mode-watcher';
	import CircleQuestionMarkIcon from '@lucide/svelte/icons/circle-question-mark';
	import LogOutIcon from '@lucide/svelte/icons/log-out';
	import SettingsIcon from '@lucide/svelte/icons/settings';
	import UsersIcon from '@lucide/svelte/icons/users';
	import { fetchBetaNotice, isPublicRoute, userInitial } from '#lib/auth.js';
	import { clearSharedFiles, isNativeApp, setStatusBarDark } from '#lib/native-app.js';
	import { startTopupSync } from '#lib/app-store-purchase.js';
	import { isAnalyticsRoute, startWebAnalytics } from '#lib/web-analytics.js';
	import * as Avatar from '#lib/components/ui/avatar/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import BetaBadge from '#lib/components/beta-badge.svelte';
	import ModeToggle from '#lib/components/mode-toggle.svelte';
	import WithTooltip from '#lib/components/with-tooltip.svelte';
	import TooltipProvider from '#lib/components/tooltip-provider.svelte';
	import LoadFailureScreen from '#lib/components/load-failure-screen.svelte';
	import AppUpdateScreen from '#lib/components/app-update-screen.svelte';
	import { appUpdate } from '#lib/app-update.svelte.js';
	import { canReloadNow, requestReload } from '#lib/sw-update.svelte.js';
	import LogoutDialog from '#lib/components/logout-dialog.svelte';
	import NavigationProgress from '#lib/components/navigation-progress.svelte';
	import { pageTitle } from '#lib/page-title.js';
	import { reloadIgnoringInput } from '#lib/leave-guard.svelte.js';
	import { watchOtherTabs } from '#lib/session-tabs.js';
	import * as m from '#lib/paraglide/messages.js';

	let { children } = $props();

	/** 共通ヘッダーの代わりに、丸い戻るボタンと見出しを自前で置くページ
	 * (設定とその下の画面・ユーザー管理・写真で記録。利用者の閲覧ページはユーザー管理に揃える)。
	 * 印刷用レポートも、戻り方をほかの画面とそろえるためここに入れる (デザインから変えた)。
	 * 買い足しの購入結果は、見出しだけを置く (行き先はカードの中のボタン)。 */
	const OWN_HEADER_ROUTES: readonly string[] = [
		'/record/photo',
		'/report',
		'/settings',
		'/settings/import',
		'/settings/change-email',
		'/settings/change-password',
		'/admin/users',
		'/admin/users/[id]',
		'/payments/ocr-topup/result'
	];

	let showHeader = $derived(
		!appUpdate.required &&
			!page.data.loadFailure &&
			!page.error &&
			!isPublicRoute(page.route.id) &&
			!OWN_HEADER_ROUTES.includes(page.route.id ?? '')
	);

	/** プロフィール画像が無い・読み込めないときにアバターに出す1文字。 */
	let avatarInitial = $derived(userInitial(page.data.user));

	/** 「オープンβテスト中」のバッジを出すか。 */
	let betaNotice = $state(false);
	let betaNoticeRequested = false;

	// ヘッダーを初めて出すときに1回だけ問い合わせる (`+layout.ts` の load は遷移のたびに走るため、そこには置かない)。
	// ログイン画面から入った場合もレイアウトは作り直されないので、ページを開いた1回で済む。
	$effect(() => {
		if (!showHeader || betaNoticeRequested) return;
		betaNoticeRequested = true;
		fetchBetaNotice().then((enabled) => (betaNotice = enabled));
	});

	// アクセス解析は、ログインしていない画面だけで数える (docs/architecture.md「アクセス解析」)。
	$effect(() => {
		if (isAnalyticsRoute(page.route.id)) {
			void startWebAnalytics(() => isAnalyticsRoute(page.route.id));
		}
	});

	// 画面のライト・ダークを端末と別に選べるので、ステータスバーの文字色も画面に合わせる。
	$effect(() => {
		if (mode.current === undefined) return;
		void setStatusBarDark(mode.current === 'dark').catch(() => {});
	});

	// アプリ内課金で、前の起動で送れなかった取引と起動中に届く取引をサーバーに送る (docs/payments.md
	// 「アプリ内課金」)。送るにはログインが要るので、ログインしてから始める。
	$effect(() => {
		if (isNativeApp && page.data.user) startTopupSync();
	});

	// 別のタブで違う人がログインし直したら (ログアウトも)、前の人の画面を残さない。
	const userId = $derived(page.data.user?.id);
	$effect(() => {
		if (isNativeApp || userId === undefined) return;
		return watchOtherTabs(userId, reloadIgnoringInput);
	});

	let logoutDialog = $state<ReturnType<typeof LogoutDialog> | null>(null);

	// docs/architecture.md: Service Worker はセキュアコンテキストでだけ登録する (URL を自前で判定しない)。
	// セキュアコンテキストでないときは登録処理ごと読み込まないよう、動的に import する。
	// アプリは画面を同梱しているので登録しない (docs/mobile-app.md)。
	onMount(() => {
		// 前の起動で共有シートを閉じたときに残した、書き出しのファイルを消す。
		if (isNativeApp) void clearSharedFiles();
		if (isNativeApp || !window.isSecureContext || !('serviceWorker' in navigator)) return;
		import('virtual:pwa-register').then(({ registerSW }) =>
			registerSW({ immediate: true, onNeedReload: requestReload })
		);
	});

	// 新しい版に切り替わったら、入力・送信・読み取りの結果のある画面を離れてから読み込み直す (`holdReload`)。
	$effect(() => {
		if (canReloadNow()) window.location.reload();
	});
</script>

<svelte:head>
	<title>{pageTitle(page.route.id, page.params.slug)}</title>
	<link rel="icon" href={favicon} />
</svelte:head>

<ModeWatcher />
<NavigationProgress />

<TooltipProvider>
	{#if showHeader}
		<header class="flex items-center justify-between p-5 pt-safe-5 pb-3 print:hidden">
			<div class="flex items-center gap-2">
				<a href={resolve('/')} class="text-xl font-bold text-foreground">{m.app_name()}</a>
				{#if betaNotice}
					<BetaBadge />
				{/if}
			</div>
			<div class="flex items-center gap-2">
				<ModeToggle />
				<!-- アバターのトリガーからログアウト・個人設定を開く。アカウント削除はすぐ押せる場所に置かず、
				     設定画面の中だけにする。 -->
				<DropdownMenu.Root>
					<WithTooltip label={m.layout_user_menu_label()}>
						{#snippet children(tooltipProps)}
							<DropdownMenu.Trigger
								{...tooltipProps}
								aria-label={m.layout_user_menu_label()}
								class="rounded-full"
							>
								<!-- デザインのアバターには枠線が無いため、Avatar 既定の枠 (after:border) を消す。 -->
								<Avatar.Root class="size-11 after:border-0">
									<!-- Google のプロフィール画像は、リファラ付きだと読み込みを拒まれることがあるため送らない。 -->
									<Avatar.Image
										src={page.data.user?.avatarUrl ?? undefined}
										alt=""
										referrerpolicy="no-referrer"
									/>
									<Avatar.Fallback
										class="bg-secondary text-base font-bold text-secondary-foreground"
									>
										{avatarInitial}
									</Avatar.Fallback>
								</Avatar.Root>
							</DropdownMenu.Trigger>
						{/snippet}
					</WithTooltip>
					<!-- 既定の幅は開くボタン (アバター) に揃い、項目が折り返すため、中身の幅にする。 -->
					<DropdownMenu.Content align="end" class="w-auto">
						<DropdownMenu.Item onclick={() => goto(resolve('settings'))}>
							<SettingsIcon />
							{m.settings_title()}
						</DropdownMenu.Item>
						<DropdownMenu.Item onclick={() => goto(resolve('help'))}>
							<CircleQuestionMarkIcon />
							{m.help_title()}
						</DropdownMenu.Item>
						<!-- 管理画面の入口はここだけ (設定画面には置かない)。全画面から届き、管理者以外にはそもそも
						     出さないため (docs/authentication.md)。 -->
						{#if page.data.user?.role === 'admin'}
							<DropdownMenu.Item onclick={() => goto(resolve('admin/users'))}>
								<UsersIcon />
								{m.admin_users_menu_link()}
							</DropdownMenu.Item>
						{/if}
						<DropdownMenu.Separator />
						<DropdownMenu.Item onclick={() => logoutDialog?.show()}>
							<LogOutIcon />
							{m.common_logout_button()}
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			</div>
		</header>
	{/if}
	{#if appUpdate.required}
		<AppUpdateScreen />
	{:else if page.data.loadFailure}
		<LoadFailureScreen failure={page.data.loadFailure} />
	{:else}
		{@render children()}
	{/if}

	<LogoutDialog bind:this={logoutDialog} />
</TooltipProvider>
