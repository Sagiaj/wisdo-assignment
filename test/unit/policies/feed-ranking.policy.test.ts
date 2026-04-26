import { strict as assert } from 'assert';
import { FEED_SCORING } from '../../../src/policies';

describe('FeedScoringWeights', () => {
  it('page weight + age weight sum to 1', () => {
    assert.equal(FEED_SCORING.pageWeight + FEED_SCORING.ageWeight, 1);
  });

  it('page weight is 80% as per spec', () => {
    assert.equal(FEED_SCORING.pageWeight, 0.8);
  });
});
