/**
 * Tests des bureaux de Bruxelles et de Strasbourg lus dans le détail d'un
 * eurodéputé (`contactPoint` du mandat en cours), réponse JSON-LD simulée.
 */
import { describe, it, expect, vi } from 'vitest';
import { fetchMepDetail } from './parlement-europeen.js';

const SITE_BRUSSELS =
  'http://publications.europa.eu/resource/authority/site/ASP';
const SITE_STRASBOURG =
  'http://publications.europa.eu/resource/authority/site/LOW';

function jsonResponse(data: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: () => Promise.resolve(data),
  } as unknown as Response;
}

function mockMep(hasMembership: unknown[]) {
  return vi.fn().mockResolvedValue(
    jsonResponse({
      data: [{ identifier: '72779', bday: '1963-11-06', hasMembership }],
    }),
  ) as unknown as typeof fetch;
}

describe('fetchMepDetail : bureaux', () => {
  it('lit les bureaux de Bruxelles et de Strasbourg du mandat en cours', async () => {
    const fetchFn = mockMep([
      {
        id: 'membership/72779-m-16947',
        organization: 'org/ep-10',
        role: 'def/ep-roles/MEMBER_PARLIAMENT',
        memberDuring: { startDate: '2024-07-16' },
        contactPoint: [
          {
            officeAddress: '09E217',
            hasSite: SITE_BRUSSELS,
            hasTelephone: { hasValue: 'tel:+3222845446' },
          },
          {
            officeAddress: 'T09028',
            hasSite: SITE_STRASBOURG,
            hasTelephone: { hasValue: 'tel:+33388175446' },
          },
        ],
      },
    ]);

    const detail = await fetchMepDetail(fetchFn, '72779');

    expect(detail.offices).toEqual([
      { type: 'eu_spinelli_office', room: '09E217', phone: '+3222845446' },
      { type: 'eu_louise_weiss_office', room: 'T09028', phone: '+33388175446' },
    ]);
  });

  it('ignore les bureaux des mandats passés (autre législature)', async () => {
    const fetchFn = mockMep([
      {
        id: 'membership/72779-m-15078',
        organization: 'org/ep-8',
        role: 'def/ep-roles/MEMBER_PARLIAMENT',
        memberDuring: { startDate: '2014-07-01', endDate: '2019-07-01' },
        contactPoint: [{ officeAddress: '09E217', hasSite: SITE_BRUSSELS }],
      },
    ]);

    const detail = await fetchMepDetail(fetchFn, '72779');

    expect(detail.offices).toEqual([]);
  });

  it('garde un bureau sans téléphone et ignore les sites inconnus', async () => {
    const fetchFn = mockMep([
      {
        id: 'membership/1-m-16947',
        organization: 'org/ep-10',
        role: 'def/ep-roles/MEMBER_PARLIAMENT',
        memberDuring: { startDate: '2024-07-16' },
        contactPoint: [
          { officeAddress: 'X1', hasSite: 'http://example.org/site/ZZZ' },
          { officeAddress: '09E217', hasSite: SITE_BRUSSELS },
        ],
      },
    ]);

    const detail = await fetchMepDetail(fetchFn, '1');

    expect(detail.offices).toEqual([
      { type: 'eu_spinelli_office', room: '09E217', phone: null },
    ]);
  });

  it('associe chaque bâtiment à son type', async () => {
    const site = (code: string) =>
      `http://publications.europa.eu/resource/authority/site/${code}`;
    const fetchFn = mockMep([
      {
        id: 'membership/1-m-16947',
        organization: 'org/ep-10',
        role: 'def/ep-roles/MEMBER_PARLIAMENT',
        memberDuring: { startDate: '2024-07-16' },
        contactPoint: [
          { officeAddress: 'WB1', hasSite: site('WIB') },
          { officeAddress: 'S1', hasSite: site('SDM') },
          { officeAddress: 'H1', hasSite: site('HAV') },
          { officeAddress: 'P1', hasSite: site('PHS') },
          { officeAddress: 'C1', hasSite: site('WIC') },
          { officeAddress: 'E1', hasSite: site('WIE') },
          { officeAddress: 'X9', hasSite: site('XXX') },
        ],
      },
    ]);

    const detail = await fetchMepDetail(fetchFn, '1');

    expect(detail.offices.map((office) => office.type)).toEqual([
      'eu_willy_brandt_office',
      'eu_madariaga_office',
      'eu_havel_office',
      'eu_spaak_office',
      'eu_churchill_office',
      'eu_sophie_scholl_office',
    ]);
  });

  it("complète par la saisie manuelle un élu sans contactPoint dans l'API", async () => {
    const fetchFn = mockMep([
      {
        id: 'membership/256912-m-17031',
        organization: 'org/ep-10',
        role: 'def/ep-roles/MEMBER_PARLIAMENT',
        memberDuring: { startDate: '2024-07-16' },
        contactPoint: [],
      },
    ]);

    const detail = await fetchMepDetail(fetchFn, '256912');

    expect(detail.offices).toEqual([
      { type: 'eu_spinelli_office', room: '07H246', phone: null },
      { type: 'eu_madariaga_office', room: 'G01047', phone: null },
    ]);
  });

  it("un bureau publié par l'API l'emporte sur la saisie du même bâtiment", async () => {
    const fetchFn = mockMep([
      {
        id: 'membership/256912-m-17031',
        organization: 'org/ep-10',
        role: 'def/ep-roles/MEMBER_PARLIAMENT',
        memberDuring: { startDate: '2024-07-16' },
        contactPoint: [
          {
            officeAddress: '09X999',
            hasSite: SITE_BRUSSELS,
            hasTelephone: { hasValue: 'tel:+3222845000' },
          },
        ],
      },
    ]);

    const detail = await fetchMepDetail(fetchFn, '256912');

    expect(detail.offices).toEqual([
      { type: 'eu_spinelli_office', room: '09X999', phone: '+3222845000' },
      { type: 'eu_madariaga_office', room: 'G01047', phone: null },
    ]);
  });
});
