import type { ConversationSourceLink } from '@/shared/ipc/assistantApi';

/** A sentence-level view of the citations present in an answer. */
export type ClaimCitation = {
  text: string;
  markers: number[];
  validMarkers: number[];
  invalidMarkers: number[];
};

export type ClaimCitationAudit = {
  claims: ClaimCitation[];
  citedClaimCount: number;
  uncitedClaimCount: number;
  invalidMarkerCount: number;
};

const SENTENCE_BOUNDARY = /(?<=[。！？!?])|(?<=\.)(?=\s|$)/;

/**
 * Splits an answer into claim-sized sentences without interpreting their truth.
 * Fenced code is ignored; markdown list markers and blockquote prefixes are stripped
 * from the start of each sentence so only the claim text remains.
 */
export function splitClaimSentences(answer: string): string[] {
  const withoutCode = answer.replace(/```[\s\S]*?```/g, ' ');
  return withoutCode
    .split(/\r?\n/)
    .map(line => line.replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+|>\s*)/, ''))
    .flatMap(line => line.split(SENTENCE_BOUNDARY))
    .map(sentence => sentence.trim())
    .filter(sentence => sentence.length > 0);
}

/**
 * Attributes existing `[S#]` markers to the sentence that contains them. This is a
 * diagnostic step for claim-level citation checks; it does not judge whether a source
 * semantically supports a claim.
 */
export function claimCitationAudit(
  answer: string,
  sources: Map<number, ConversationSourceLink>
): ClaimCitationAudit {
  const claims = splitClaimSentences(answer).map(sentence => {
    const markers = [...sentence.matchAll(/\[S(\d+)\]/g)].map(match => Number(match[1]));
    const validMarkers = markers.filter(marker => sources.has(marker));
    const invalidMarkers = markers.filter(marker => !sources.has(marker));
    return { text: sentence, markers, validMarkers, invalidMarkers };
  });
  const citedClaimCount = claims.filter(claim => claim.validMarkers.length > 0).length;
  return {
    claims,
    citedClaimCount,
    uncitedClaimCount: claims.length - citedClaimCount,
    invalidMarkerCount: claims.reduce((total, claim) => total + claim.invalidMarkers.length, 0),
  };
}
