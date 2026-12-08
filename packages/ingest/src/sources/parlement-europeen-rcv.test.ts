/**
 * Tests de parlement-europeen-rcv.ts : les deux variantes du XML RCV de la
 * législature 8 (extraits réduits de PV-8-2016-01-20-RCV et
 * PV-8-2018-04-18-RCV, structure et attributs d'origine), et la recherche du
 * XML français dans les métadonnées du document.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  fetchRcvXml,
  fetchRcvXmlUrl,
  parseRcvXml,
  rcvDocumentId,
} from './parlement-europeen-rcv.js';

// Variante jusqu'au 31/05/2017 : Identifier + PoliticalGroup.Member.Name.
const XML_2016 = `<?xml version="1.0" encoding="UTF-8"?>
<PV.RollCallVoteResults Sitting.Date="2016-01-20" Document.Language="XL"><RollCallVote.Result Identifier="63115" Date="2016-01-20 12:53:17"><RollCallVote.Description.Text><a href="#reds:iPlRp/A-8-2015-0370" data-rel="reds">A8-0370/2015</a> -  Claude Moraes - Vote unique</RollCallVote.Description.Text><Result.For Number="590"><Result.PoliticalGroup.List Identifier="ENF"><PoliticalGroup.Member.Name MepId="5332">Le Pen Marine</PoliticalGroup.Member.Name><PoliticalGroup.Member.Name MepId="6474">Philippot</PoliticalGroup.Member.Name></Result.PoliticalGroup.List><Result.PoliticalGroup.List Identifier="ALDE"><PoliticalGroup.Member.Name MepId="5682">Ali</PoliticalGroup.Member.Name></Result.PoliticalGroup.List></Result.For><Result.Against Number="35"><Result.PoliticalGroup.List Identifier="GUE/NGL"><PoliticalGroup.Member.Name MepId="5916">Mélenchon</PoliticalGroup.Member.Name></Result.PoliticalGroup.List></Result.Against><Result.Abstention Number="74"><Result.PoliticalGroup.List Identifier="NI"><PoliticalGroup.Member.Name MepId="1529">Le Pen Jean-Marie</PoliticalGroup.Member.Name></Result.PoliticalGroup.List></Result.Abstention></RollCallVote.Result><RollCallVote.Result Identifier="63116" Date="2016-01-20 12:54:02"><RollCallVote.Description.Text>B8-0044/2016 - Proposition de résolution</RollCallVote.Description.Text><Result.For Number="1"><Result.PoliticalGroup.List Identifier="GUE/NGL"><PoliticalGroup.Member.Name MepId="5916">Mélenchon</PoliticalGroup.Member.Name></Result.PoliticalGroup.List></Result.For></RollCallVote.Result></PV.RollCallVoteResults>`;

// Variante à partir du 01/06/2017 : Number + Member.Name, horodatage final.
const XML_2018 = `<?xml version="1.0" encoding="UTF-8"?>
<PV.RollCallVoteResults Sitting.Date="2018-04-18" Document.Language="XL"><RollCallVote.Result Date="2018-04-18" Number="1."><RollCallVote.Description.Text><a href="#reds:iPlRp/A-8-2018-0145" data-rel="reds">A8-0145/2018</a> -  Danuta Maria Hübner - vote unique 18/04/2018 12:03:35.000</RollCallVote.Description.Text><Result.For Number="492"><Result.PoliticalGroup.List Identifier="ENF"><Member.Name MepId="6474">Philippot</Member.Name></Result.PoliticalGroup.List></Result.For><Result.Against Number="14"><Result.PoliticalGroup.List Identifier="NI"><Member.Name MepId="1529">Le Pen</Member.Name><Member.Name>Sans identifiant</Member.Name></Result.PoliticalGroup.List></Result.Against><Result.Abstention Number="0"></Result.Abstention></RollCallVote.Result></PV.RollCallVoteResults>`;

describe('parseRcvXml', () => {
  it('reads the 2014-2017 variant (Identifier, PoliticalGroup.Member.Name)', () => {
    const votes = parseRcvXml(XML_2016, '2016-01-20');
    expect(votes).toHaveLength(2);
    expect(votes[0]).toMatchObject({
      rank: 1,
      date: '2016-01-20',
      title: 'A8-0370/2015 - Claude Moraes - Vote unique',
    });
    expect(votes[0]!.voters).toEqual([
      { mepId: '5332', printedName: 'Le Pen Marine', position: 'for' },
      { mepId: '6474', printedName: 'Philippot', position: 'for' },
      { mepId: '5682', printedName: 'Ali', position: 'for' },
      { mepId: '5916', printedName: 'Mélenchon', position: 'against' },
      { mepId: '1529', printedName: 'Le Pen Jean-Marie', position: 'abstain' },
    ]);
    expect(votes[1]).toMatchObject({ rank: 2 });
  });

  it('reads the 2017-2019 variant (Number, Member.Name) and strips the timestamp', () => {
    const votes = parseRcvXml(XML_2018, '2018-04-18');
    expect(votes).toHaveLength(1);
    expect(votes[0]!.title).toBe(
      'A8-0145/2018 - Danuta Maria Hübner - vote unique',
    );
    // Un votant sans MepId est ignoré.
    expect(votes[0]!.voters).toEqual([
      { mepId: '6474', printedName: 'Philippot', position: 'for' },
      { mepId: '1529', printedName: 'Le Pen', position: 'against' },
    ]);
  });

  it('returns no vote for a file without roll-call result', () => {
    expect(parseRcvXml('<PV.RollCallVoteResults/>', '2016-01-18')).toEqual([]);
  });
});

function jsonResponse(data: unknown, status = 200): Response {
  return {
    ok: status < 400,
    status,
    json: () => Promise.resolve(data),
  } as unknown as Response;
}

describe('fetchRcvXmlUrl', () => {
  it('builds the document id of a sitting', () => {
    expect(rcvDocumentId(8, '2016-01-20')).toBe('PV-8-2016-01-20-RCV');
  });

  it('returns the French XML manifestation', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse({
        data: [
          {
            is_realized_by: [
              {
                is_embodied_by: [
                  {
                    is_exemplified_by:
                      'distribution/reds_iPlPv_Rcv/PV-8-2016-01-20-RCV/PV-8-2016-01-20-RCV-FNL_en.xhtml',
                  },
                ],
              },
              {
                is_embodied_by: [
                  {
                    is_exemplified_by:
                      'distribution/reds_iPlPv_Rcv/PV-8-2016-01-20-RCV/PV-8-2016-01-20-RCV-FNL_fr.pdf',
                  },
                  {
                    is_exemplified_by:
                      'distribution/reds_iPlPv_Rcv/PV-8-2016-01-20-RCV/PV-8-2016-01-20-RCV-FNL_fr.xml',
                  },
                ],
              },
            ],
          },
        ],
      }),
    ) as unknown as typeof fetch;

    await expect(fetchRcvXmlUrl(fetchFn, 8, '2016-01-20')).resolves.toBe(
      'https://data.europarl.europa.eu/distribution/reds_iPlPv_Rcv/PV-8-2016-01-20-RCV/PV-8-2016-01-20-RCV-FNL_fr.xml',
    );
    expect(
      String((fetchFn as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]),
    ).toContain('/plenary-session-documents/PV-8-2016-01-20-RCV');
  });

  it('returns null when the sitting has no RCV document (404)', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(jsonResponse(null, 404)) as unknown as typeof fetch;
    await expect(fetchRcvXmlUrl(fetchFn, 8, '2016-01-18')).resolves.toBeNull();
  });

  it('throws on other HTTP errors', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(jsonResponse(null, 500)) as unknown as typeof fetch;
    await expect(fetchRcvXmlUrl(fetchFn, 8, '2016-01-20')).rejects.toThrow(
      '500',
    );
  });
});

describe('fetchRcvXml', () => {
  it('sends a precise Accept-Language: the server answers 500 to Node default "*"', async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve('<PV.RollCallVoteResults/>'),
    }) as unknown as typeof fetch;
    await expect(
      fetchRcvXml(
        fetchFn,
        'https://data.europarl.europa.eu/distribution/x_fr.xml',
      ),
    ).resolves.toBe('<PV.RollCallVoteResults/>');
    const init = (fetchFn as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0][1] as RequestInit;
    expect(init.headers).toEqual({ 'Accept-Language': 'fr' });
  });

  it('throws on HTTP error', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue({ ok: false, status: 500 }) as unknown as typeof fetch;
    await expect(fetchRcvXml(fetchFn, 'https://x/y_fr.xml')).rejects.toThrow(
      '500',
    );
  });
});
