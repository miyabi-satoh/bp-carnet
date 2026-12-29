import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { legalDocumentComponent, type LegalDocument } from '#lib/legal.js';

const DOCUMENTS: readonly LegalDocument[] = ['terms', 'privacy', 'pricing'];

describe('legalDocumentComponent', () => {
	it('題は画面の見出しが出すので、本文には入れない', () => {
		for (const document of DOCUMENTS) {
			expect(render(legalDocumentComponent(document, 'ja')).body, document).not.toContain('<h1');
		}
	});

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
	it('税込みの価格を載せる', () => {
		const { body } = render(legalDocumentComponent('pricing', 'ja'));
		expect(body).toContain('300\u00a0円（税込み）');
	});
});

describe('料金のページの販売価格 (アプリ)', () => {
	it('アプリ内課金の価格は、App Store の価格によると載せる', () => {
		const { body } = render(legalDocumentComponent('pricing', 'ja'));
		expect(body).toContain('App Store の価格');
	});
});
