/**
 * Tests de la reprise de téléchargement des archives de questions AN
 * (`downloadArchive`) : le serveur coupe les gros fichiers, on reprend par
 * requête `Range`.
 */
import { describe, it, expect, vi } from 'vitest';
import { downloadArchive } from './an-activite.js';

function truncatedResponse(head: Uint8Array, total: number): Response {
  let sent = false;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (!sent) {
        sent = true;
        controller.enqueue(head);
        return;
      }
      controller.error(new Error('terminated'));
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'content-length': String(total) },
  });
}

describe('downloadArchive', () => {
  it("reprend par Range après une coupure et recolle l'archive", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        truncatedResponse(new Uint8Array([1, 2, 3, 4]), 10),
      )
      .mockResolvedValueOnce(
        new Response(new Uint8Array([5, 6, 7, 8, 9, 10]), {
          status: 206,
          headers: { 'content-length': '6' },
        }),
      ) as unknown as typeof fetch;

    const buffer = await downloadArchive('https://example.test/a.zip', fetchFn);

    expect([...buffer]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(fetchFn).toHaveBeenLastCalledWith('https://example.test/a.zip', {
      headers: { Range: 'bytes=4-' },
    });
  });

  it('repart de zéro si le serveur ignore Range et renvoie tout le fichier', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(truncatedResponse(new Uint8Array([1, 2]), 4))
      .mockResolvedValueOnce(
        new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 200,
          headers: { 'content-length': '4' },
        }),
      ) as unknown as typeof fetch;

    const buffer = await downloadArchive('https://example.test/a.zip', fetchFn);

    expect([...buffer]).toEqual([1, 2, 3, 4]);
  });

  it('fait une seule requête sans content-length', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        new Response(new Uint8Array([7, 8]), { status: 200 }),
      ) as unknown as typeof fetch;

    const buffer = await downloadArchive('https://example.test/a.zip', fetchFn);

    expect([...buffer]).toEqual([7, 8]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
