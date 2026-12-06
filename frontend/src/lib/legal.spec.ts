import { render } from 'svelte/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { legalDocumentComponent, type LegalDocument } from '#lib/legal.js';

const DOCUMENTS: readonly LegalDocument[] = ['terms', 'privacy', 'pricing'];

describe('legalDocumentComponent', () => {
	it('本文の URL はどれもリンクにし、nofollow も付けない', () => {
		for (const document of DOCUMENTS) {
			const { body } = render(legalDocumentComponent(document, 'ja'));
			const links = [...body.matchAll(/<a [^>]*>/g)].map(([tag]) => tag);
			expect(links.length, document).toBeGreaterThan(0);
			for (const link of links) {
				expect(link, document).not.toContain('nofollow');
			}
			// mdsvex 1.x (PFM) は裸の URL をリンクにしないので、`<https://...>` と書く。
			const outsideLinks = body.replace(/<a [^>]*>.*?<\/a>/gs, '');
			expect(outsideLinks, document).not.toMatch(/https?:\/\//);
		}
	});
});

describe('料金のページの販売価格', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('インボイスの登録の日から、免税事業者の表示を税込みに切り替える', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-11-30T23:59:59+09:00'));
		expect(render(legalDocumentComponent('pricing', 'ja')).body).toContain('免税事業者');

		vi.setSystemTime(new Date('2026-12-01T00:00:00+09:00'));
		const { body } = render(legalDocumentComponent('pricing', 'ja'));
		expect(body).toContain('300\u00a0円（税込み）');
		expect(body).not.toContain('免税事業者');
	});
});

describe('料金のページの販売価格 (アプリ)', () => {
	it('アプリ内課金の価格は、App Store の価格によると載せる', () => {
		const { body } = render(legalDocumentComponent('pricing', 'ja'));
		expect(body).toContain('App Store の価格');
	});
});
