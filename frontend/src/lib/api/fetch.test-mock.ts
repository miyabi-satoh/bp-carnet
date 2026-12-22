// 単体テストで `fetch` に替えるもの。openapi-fetch は作ったときの `fetch` を握るので、`./client` より先に import する。
// 戻すのは、使うテストの `afterAll` の `vi.unstubAllGlobals()`。
import { vi } from 'vitest';

export const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal('fetch', fetchMock);
