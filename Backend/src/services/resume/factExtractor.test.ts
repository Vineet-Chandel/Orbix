import test from 'node:test';
import assert from 'node:assert/strict';
import { extractPersonal, extractEducation, extractExperience, segmentSections } from './factExtractor.js';
test('missing optional fields do not fabricate linked identities or crash extraction', () => {
    const text = 'Candidate Name\nhttps://github.com/\nEducation\nUniversity';
    const sections = segmentSections(text);
    assert.equal(extractPersonal(text, sections).links.length, 0);
    assert.doesNotThrow(() => extractEducation(sections));
    assert.deepEqual(extractExperience(sections), []);
});
test('valid profile regex captures are preserved and remain unverified without proof', () => {
    const text = 'Candidate Name\nexample@example.test\nhttps://github.com/sample-user';
    const personal = extractPersonal(text, segmentSections(text));
    assert.equal(personal.email?.value, 'example@example.test');
    assert.equal(personal.links[0]?.username, 'sample-user');
    assert.equal(personal.links[0]?.verificationStatus, 'claimed_only');
});
