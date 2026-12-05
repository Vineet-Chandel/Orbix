import test from 'node:test';
import assert from 'node:assert/strict';
import { containsForbiddenAdminStorage } from '../utils/adminStorageScan';

test('admin storage scan ignores comments but not code beside them', () => {
    assert.equal(containsForbiddenAdminStorage('// localStorage, sessionStorage, orbix_token, document.cookie\nconst csrf = null;'), false);
    assert.equal(containsForbiddenAdminStorage('/* localStorage */ window.localStorage.setItem("token", value)'), true);
    assert.equal(containsForbiddenAdminStorage('const url = "https://example.test"; document /* comment */ . cookie = value'), true);
});
test('admin scan rejects direct, bracket, optional and literal storage references', () => {
    for (const code of ['sessionStorage.getItem("token")', 'window["localStorage"]', 'document["cookie"]', 'document?.cookie', 'window.document.cookie', 'globalThis["document"]["cookie"]', '(document).cookie', 'const key = "orbix_token"', 'const { cookie } = document', 'const value = `localStorage`']) {
        assert.equal(containsForbiddenAdminStorage(code), true, code);
    }
});
