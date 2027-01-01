/**
 * Tests de google-news.ts : flux RSS fabriqué, lu par le parser SAX non strict
 * (sax 2). Couvre ce que la montée de sax pourrait changer : CDATA, entités
 * HTML, attributs sans guillemets, balises en majuscules, items incomplets.
 */
import { describe, it, expect, vi } from 'vitest';
import { fetchPressMentions } from './google-news.js';

function rss(items: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Flux</title>${items}</channel></rss>`;
}

function fetchReturning(body: string, ok = true): typeof fetch {
  return vi.fn().mockResolvedValue({
    ok,
    status: ok ? 200 : 429,
    text: async () => body,
  }) as unknown as typeof fetch;
}

describe('fetchPressMentions (parser SAX non strict)', () => {
  it('extrait titre, média et date d’un item en CDATA', async () => {
    const xml = rss(
      `<item><title><![CDATA[Jean Dupont visite le site - Le Journal]]></title>` +
        `<link>https://news.google.com/rss/articles/abc</link>` +
        `<pubDate>Fri, 01 Jan 2027 10:00:00 GMT</pubDate>` +
        `<source url="https://lejournal.fr">Le Journal</source></item>`,
    );

    const mentions = await fetchPressMentions(
      'off-1',
      'Jean',
      'Dupont',
      fetchReturning(xml),
    );

    expect(mentions).toEqual([
      {
        officialId: 'off-1',
        title: 'Jean Dupont visite le site',
        sourceName: 'Le Journal',
        sourceUrl: 'https://news.google.com/rss/articles/abc',
        publishedDate: '2027-01-01',
      },
    ]);
  });

  it('décode les entités HTML du titre', async () => {
    const xml = rss(
      `<item><title>Caf&eacute; &amp; l&rsquo;élu - Média</title>` +
        `<link>https://x.test/1</link><pubDate>Fri, 01 Jan 2027 10:00:00 GMT</pubDate></item>`,
    );

    const [mention] = await fetchPressMentions(
      'off-1',
      'Jean',
      'Dupont',
      fetchReturning(xml),
    );

    expect(mention.title).toBe('Café & l’élu');
    expect(mention.sourceName).toBe('Média');
  });

  it('met « Inconnu » comme média quand le titre n’a pas de suffixe', async () => {
    const xml = rss(
      `<item><title>Titre sans média</title><link>https://x.test/2</link>` +
        `<pubDate>Fri, 01 Jan 2027 10:00:00 GMT</pubDate></item>`,
    );

    const [mention] = await fetchPressMentions(
      'off-1',
      'Jean',
      'Dupont',
      fetchReturning(xml),
    );

    expect(mention.title).toBe('Titre sans média');
    expect(mention.sourceName).toBe('Inconnu');
  });

  it('accepte des balises en majuscules et un attribut sans guillemets', async () => {
    const xml = rss(
      `<ITEM><TITLE>Titre - Média</TITLE><LINK>https://x.test/3</LINK>` +
        `<PUBDATE>Fri, 01 Jan 2027 10:00:00 GMT</PUBDATE>` +
        `<source url=https://m.test>Média</source></ITEM>`,
    );

    const mentions = await fetchPressMentions(
      'off-1',
      'Jean',
      'Dupont',
      fetchReturning(xml),
    );

    expect(mentions).toHaveLength(1);
    expect(mentions[0].sourceUrl).toBe('https://x.test/3');
    expect(mentions[0].publishedDate).toBe('2027-01-01');
  });

  it('ignore un item sans lien', async () => {
    const xml = rss(
      `<item><title>Titre - Média</title><pubDate>Fri, 01 Jan 2027 10:00:00 GMT</pubDate></item>` +
        `<item><title>Gardé - Média</title><link>https://x.test/4</link>` +
        `<pubDate>Fri, 01 Jan 2027 10:00:00 GMT</pubDate></item>`,
    );

    const mentions = await fetchPressMentions(
      'off-1',
      'Jean',
      'Dupont',
      fetchReturning(xml),
    );

    expect(mentions.map((m) => m.title)).toEqual(['Gardé']);
  });

  it('renvoie [] sur une réponse HTTP en erreur, sans lever', async () => {
    const mentions = await fetchPressMentions(
      'off-1',
      'Jean',
      'Dupont',
      fetchReturning('<html>Too many requests</html>', false),
    );

    expect(mentions).toEqual([]);
  });
});
